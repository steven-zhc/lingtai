# #1620 — the shape

## 1. Find out what acceptance actually saw. Do this before writing any code

The design says the page answers 200 and draws `TaskBody`. In this tree, nothing on the ticket route can throw `notFound()` for a known project:

- **`layout.tsx:333` and `:336`.** These fire only for an id that does not parse, or for a project that `knowable` refuses. `task.ts:2062-2067` says: *"the one thing a 404 may rest on … without asking GitHub"*.
- **`layout.tsx:356` (`if (!task) notFound()`).** `loadTask` returns null only when `loadTicketBase` does (`task.ts:2463`). That happens only for an unparsed id or an unregistered project (`task.ts:1950-1955`). It never happens for empty events.
- **`page.tsx:28` (`read.status === 'missing'`).** `loadDefaultTab` chooses `'ticket'` when there are no runs (`tabs.ts:30-31`). `loadTicketTab` returns null only when `loadTicketBase` does (`task.ts:2864-2867`), so the same rule applies.

The likeliest explanation is that the 200 page was the task page all along. The root `app/not-found.tsx` is a server component that reads the address from `PATH_HEADER` (`not-found.tsx:83-86`). With a ticket address it renders *Nothing on ticket #n* / *The log has nothing on ticket #n.* (`not-found.tsx:47-55`). Next serializes a segment's not-found element into the RSC payload of a page that rendered normally. So that text can sit in the inline `self.__next_f` script of a 200 response while the visible `<main>` is `TaskBody`. The local `/p/lingtai/ticket/9999` in the ticket's Design section draws the task page, which supports this.

Settle it on the production build:

```
curl -s -o /tmp/999.html -w "%{http_code}\n" localhost:<port>/p/<known>/ticket/999
```

Then check where *Nothing on ticket* appears. It may appear only inside `<script>` (the payload), or inside the visible `<main>`: does `<main>` carry `detail…` (`layout.tsx:221`) or `ErrorPage`'s markup?

- **Payload only.** Routing needs no fix. Say so in the PR with the curl output; that answers the ticket's *find why*. The rest of this note is the change.
- **Visible `ErrorPage`.** One of the four `notFound()` calls above fired after the shell flushed, which explains the status of 200. Find which one by logging around each, fix it, and add a unit test for that predicate. This is the one case where the routing changes. Look first at `page.tsx:28`: it renders inside the layout's already-flushed shell, and a throw there is the only one that lands after the first byte.

## 2. Where the change goes

The log-only decision already exists. `layout.tsx:260` passes `untouched={task.events === 0}` into `DeferredStanding`. That value is decided before the first byte, from `readOwn` (`task.ts:2209`), and makes no GitHub request. Do not add another read. The "no extra GitHub request" Done-when holds as long as nothing new calls `loadTaskAnswer` or `@lingtai/github`. The layout already starts `github` without awaiting it (`layout.tsx:341`).

Everything else goes in `apps/board/src/app/standing.tsx`. GitHub's answer is the existing `g` / `Gh` (`standing.tsx:51-68`), and the four states are a function of `untouched` plus that answer:

| state | when | value |
|---|---|---|
| 1 | not answered yet | `Gh` fallback |
| 2 | issue found | `a.ticket.found === true` |
| 3 | no such issue | `a.ticket.found === false` (the existing `missingOf`, `:1072`) |
| 4 | GitHub could not be asked | `a.ticket.found === null` |

Write the classifier once, beside `missingOf`/`unknownOf` (`:1072-1074`), and have every untouched branch read it.

- **Title (`:1212-1225`).** When untouched and the answer gives no title, draw *Ticket #n*, both in the fallback and in states 3 and 4. Today an untouched missing ticket reaches *GitHub did not answer, so the title is not on this page* (`:1219-1220`): it has `askedGitHub: true` and `title: null` (`task.ts:2040-2045`). That is the first of the three wrong things the Design lists. Leave touched tickets on today's wording.
- **Meta line (`:1285-1301`).**
  - The fallback for untouched tickets gets `· asking GitHub…`.
  - State 3 replaces `<span className="refusal">` (`:1296`) with muted text: *GitHub has no issue #n either*.
  - State 4 gets *GitHub could not be asked*.
  - State 2 appends *not in Lingtai's log yet* to `facts(...)`.
  - When untouched, drop the lead state word in states 1, 3 and 4. The mock's title is *Ticket #n*, not *Queued*.
- **The note box.** Make it a new component, placed where the opening (`:1302`) is drawn. The opening already returns null for state 3 (`:1317`).
  - It renders only when `untouched`, inside its own `Gh`, so the fallback is state 1's text.
  - Use a white card with `--rule` border and `--radius`, and the section-heading class for *Not in Lingtai yet*. Take every colour and size from `doc/design/the-board-style.md`. Add no new colour, and do not reuse the `refusal` class or `ErrorPage`.
  - **Links:** *All tickets* goes to `homePath(project)` (`lib/paths.ts`). *Open #n on GitHub ↗* goes to `subject.url`, which is built from the register with no GitHub (`task.ts:1967`).
  - **Issues on GitHub ↗:** derive it from that same URL by dropping the trailing `/<n>`. There is no list-URL helper beside `issueUrl` (`board.ts:2318`). Where `url` is null (a `db` project), omit the link rather than inventing one.
- **Moves.** Today `open` offers moves in state 4 (`:1077-1079`, `!missingOf(a)`), and `:2321-2323` says so in its comment: *"a GitHub that could not be asked says so and offers the moves, as it always did (#113)"*.
  - Change the untouched predicate to *found === true*, then fix that comment.
  - Also check the queued branch at `:1965` and the panel at `:1603`/`:1625`, which read `missingOf` directly. Every place that offers *Run it now*, *Edit the prompt* or *Close the ticket* must use the same predicate. Grep for `missingOf(` and replace each use with the classifier.

## 3. The decision the ticket does not spell out: hiding Discussion without remounting it

Discussion is deliberately never inside a boundary. `:1335-1336` says *"it stays where it is whatever the answer says or the first event does"*, and `:2323-2325` says *"the component tree is the same for every `events`: … an unsent question survives the ticket's first event."*

The design shows Discussion in state 2 but not in states 1, 3 and 4. So for an untouched ticket its visibility depends on GitHub's answer. The obvious way to do that is `<Gh>{a => found ? discussion : null}</Gh>`. That puts Discussion under a `Suspense` only while untouched. When the queue's first event arrives, `Follow` re-renders, `untouched` turns false, Discussion moves out of the boundary and remounts, and a question typed in state 2 is lost. That is exactly the invariant those comments protect.

**Decision:** keep Discussion's element at its one position for every ticket, inside a small client wrapper that is always present. Give the wrapper a `shown: boolean | Promise<boolean>` prop:

- touched tickets: `true`;
- untouched tickets: `g.then(a => a.ticket.found === true)`, or the resolved boolean when `g` is already resolved, as tests pass it (`layout.tsx:194`).

The wrapper renders its children in a `<div hidden={!shown}>` and never suspends. A promise starts hidden and is resolved with `useEffect`/`then`. React only reconciles the `hidden` attribute, so nothing remounts.

The cost is that in state 2 Discussion appears at hydration plus the GitHub answer, not in the first byte. A hidden Discussion is still in the markup, so the render test checks for the `hidden` wrapper rather than for absence. Moves need nothing like this: they are already inside `Gh` for untouched tickets (`:1077-1080`), and they carry no typed state worth keeping.

## 4. Tests (unit, all reachable)

- `unit/task-page.test.tsx` already covers `untouched`. Add four renders of `TaskBody`/`DeferredStanding` with `events: 0`:
  - **State 1:** an unresolved `g`, or `pending`.
  - **States 2-4:** a resolved `TaskAnswer` with `found` `true`, `false` and `null` (`askedGitHub: true`, `problem` set) respectively.
  - **For each,** assert the note text and its buttons, the title and meta wording, *no* `refusal` class in state 3, Discussion's wrapper `hidden` in states 1, 3 and 4 and not hidden in state 2, and no move buttons in states 1, 3 and 4.
- One render with `events > 0` asserts that no note appears.
- **"Never waits on GitHub":** a test where `g` never resolves and the render still completes with the note in state 1.
- **The 200:** a layout-level test that `TaskLayout` for a registered project with an empty stream does not throw Next's not-found error. Stub `knowable`/`loadTask` the way `task-layout-spans.test.ts` does.
  - The HTTP status itself is the Done-when's `curl` on the production build. The Next build is `apps/release/integration/build.test.ts`, which is out of reach in a pass. The unit claim that stands in for it is *no `notFound()` is reached*.
- **`attempt/99` and unknown project:** routing does not change, so these stay covered by #1574's existing tests. Re-run them and do not add new ones, unless part 1 finds a visible `ErrorPage`.

## 5. Edges this settles

- **Read that fails.** `readProject` throws (`task.ts:1953`, `:2065`). Leave that alone: it is still the error page, never a 404.
- **Stale page.** `Follow` re-renders on the first append, and the wrapper above makes it keep Discussion.
- **No ADR contradicted.** The relevant ADR is 0118: *"GitHub answering that there is no such issue is said on the page, in place of the state and the moves; it is not a 404"* (`doc/decisions/0118-a-hold-explains-itself.md:393-396`), and the design keeps it. Withdrawing moves in state 4 changes `standing.tsx`'s comment, not the ADR. If you want 0118 to say it, edit its topic file in place: since 0100 the rule is one ADR per topic, edited in place (CLAUDE.md).
- **Not-found page.** Leave `not-found.tsx` alone (#1573 and #1574 are out of scope), even though part 1 may show it renders on every ticket page.
