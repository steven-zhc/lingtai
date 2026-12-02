# #1653: design note

## The decision the ticket leaves open: how does the right column load something "when opened"?

The right column is drawn by the layout. `TaskBody` → `DeferredStanding` → `<aside className="tright">` (`standing.tsx:2186-2214`), inside `layout.tsx`. A layout cannot do this in either of the two obvious ways:

- **A query parameter.** Next does not pass `searchParams` to a layout, and does not re-render one on a soft navigation. The layout's own comment says so: *"Next does not re-render a layout on a navigation, so switching tabs reads none of what is here: that is the whole point of the split, and the child's loader must never call `loadTask`"* (`layout.tsx`, head comment).
- **A streamed part (a promise started in the layout).** That is a read on every page load, which is exactly what the Watch-out row forbids.

`children` cannot carry it either: it is drawn inside the record (`<div className="rbody">{children}</div>`, `layout.tsx`, the `record=` prop), which is the left column.

**So: two parallel-route slots under `p/[project]/ticket/[n]/`, `@whole` and `@events`.** A slot is a page of its own. It receives `searchParams`, is re-rendered on navigation, and reads only when its parameter says it is open:

- `?whole=1` opens the whole ticket.
- `?events=1` opens the events. This keeps the name the old `/history?events=1` used (`history/page.tsx:20,38`).

Each slot has the same three files:

- `page.tsx` for `/p/<project>/ticket/<n>`.
- `attempt/[k]/page.tsx` for `/attempt/k`. It must exist. Without it, a soft navigation to an attempt leaves the slot as it was, and on that page the open/close link points at a URL the slot does not match.
- `default.tsx` returns `null` and reads nothing.

Both pages in a slot export one shared component. With no parameter it returns `null` without calling anything.

The layout passes `whole` and `events` (the slot props) through `TaskBody` into `DeferredStanding`, the same way `record` is passed now:

- `whole` goes where the two `The whole ticket ↓` links are now (`standing.tsx:793`, `:823`).
- `events` goes under the `The ticket so far` heading (`standing.tsx:2192-2195`).

**The toggles are drawn by the layout, and the slots draw only the opened content.** Each toggle is a small `'use client'` link that builds its href from `usePathname()` and `useSearchParams()`, adding or removing its one parameter. It works without JavaScript because those hooks render on the server. The events toggle shows `task.events` as its count, a figure `loadTask` already has (`task.ts:2655-2661`, `events: own.length`). Do not use a `<details>` element: it would open with nothing loaded.

Tab links stay bare (`attemptTabPath`). Switching attempts therefore closes whatever was open, which is accepted. The Done-when test pins the tab hrefs exactly.

**Precisely what stays separate.** `loadTask` already reads the ticket stream: `readOwn(taskId)` at `task.ts:2455`, to fold it. What only `loadTicketTab` does is turn that stream into rows:

- `groupHistory(own, …)` (`task.ts:2882`)
- `prNamesFor(project, own)` (`:2881`)
- `planFor(project)` for a triaged wait (`:2876`)

The loader test should assert on those calls, not on `eventStore.read`, or it asserts something false. Pin it the way `unit/timing-load-task.test.ts:306-320` pins `loadTicketTab`, against the slot components:

- With no parameter: neither `loadTicketTab` nor `loadTicketAnswer` is called.
- With `events=1`: `loadTicketTab` is called once and `loadTicketAnswer` is not.
- With `whole=1`: `loadTicketAnswer` is called and `loadTicketTab` is not.

The body comes from `loadTicketAnswer`. The layout's `loadTaskAnswer` already awaits it (`task.ts:2808`), and the old route says it is *"Shared with the layout's read"* (`history/page.tsx:25`), so opening the whole ticket costs no second GitHub call.

**This cannot be fully checked before the merge.** Next 16 rejects a slot missing `default.tsx` at build time, and the only test that runs the Next build is `apps/release/integration/build.test.ts`, in the integration half (803 s, out of reach in a pass). The unit check that stands in for it: a test that walks `src/app/p/[project]/ticket/[n]/` and asserts that:

- every `@slot` directory has a `default.tsx`;
- every slot has a `page.tsx` at each path where `children` has one.

Reuse the `resolves()` walker in `unit/no-old-routes.test.ts:12-28`. Say in the PR that the build check is still owed after the merge.

## What moves

- **`Ticket`** (`ticket-tab.tsx:21-75`) stays as the component, drawn by `@whole` inside `Deferred`, as `TicketTab` does now (`ticket-tab.tsx:91-112`).
  - Its `problem` / `askedGitHub` sentence is the "GitHub cannot be read" edge, and it is already there (`:63-67`).
  - Drop the inner `<details className="tbody">` (`:46-53`): the link that opened the panel already disclosed it.
  - The events list (`:116-134`) moves to `@events` without its `<details>`, for the same reason.
  - `TicketTab` and `ticket-tab.tsx`'s export of it go.
- **The record with no attempt.**
  - `TabKey` becomes `{ attempt: number }` (`tabs.ts:9`).
  - `defaultTabOf` returns `null` where it returned `'ticket'` (`tabs.ts:31`).
  - `loadDefaultTab` returns a third kind, `none`, and loads nothing (`tab-view.ts:24-37`). The root `page.tsx` draws nothing for it.
  - The layout passes `record={null}` when `task.runs` is empty. That covers the edge "the record is empty and not drawn".
  - `RecordTabRow` loses the `events` prop and the two links (`record-tab-row.tsx:82-83`). `selectedOf` loses its `ticket` and `sandbox` arms (`:34-35`).
  - Nothing opens on its own when there is no attempt. The slot would need the run count to do that, which is a read.
- **Sandbox into Recipe.** `loadAttemptTab` already holds the reduced attempt state, `states[n - 1]` (`task.ts:2696`, `:2716`), and `ticketState` / `claims` come from the same `readAttempts` (`:2340`). So the `SandboxView` is a computation on data already read:
  - Compute `sandboxViewOf(state, project, over)` there, plus the `PathRoots` from `loadSandboxTab` (`:2779`).
  - Lift the `over` rule into one pure helper used by `loadAttemptTab`: `claims[i].ended && runId !== held`, or `n < count` (`:2784` and `readAttemptStates`, `:2744-2755`).
  - Add `sandboxView` and `roots` to `AttemptTabDetail`, and draw `SandboxPanel` (`sandbox-panel.tsx:393`) inside the Recipe `<details>` (`attempt-tab.tsx:199-207`), after `RecipeGiven`.
  - `SandboxPanel` is a server component that reaches `node:path` (`sandbox-panel.tsx:1-5`), and `AttemptTab` is a server component, so the client graph does not change.
  - **Failure edge.** Wrap the `sandboxViewOf` call in the loader. If it throws, store a refusal sentence in place of the view, and have Recipe say it. The rest of the tab draws.
  - Then delete `readAttemptStates`, `loadSandboxTab`, `SandboxTabDetail`, `sandbox-tab.tsx`, `sandboxTabPath` and `attemptOfQuery`. Check: the sandbox route is their only caller.
- **Opening Recipe from a URL.** The attempt page and the default page read `?recipe=1` (pages do get `searchParams`) and pass `recipeOpen` to `AttemptTab`, which renders `<details open>`.

## Redirects: in `src/proxy.ts`, not route pages

The proxy already matches `/p/:path*` (`proxy.ts:34`), does no IO, and is unit-tested by calling it directly (`no-old-routes.test.ts:43-48`). So the routes can be deleted and the redirects tested without a server. Use 307, as the proxy's existing redirect does (`proxy.ts:29`): the targets will move again with #1654, and a cached 308 would hold the old one.

| Old URL | Redirects to |
|---|---|
| `…/ticket/<n>/history` | `…/ticket/<n>?whole=1` |
| `…/ticket/<n>/history?events=1` | `…/ticket/<n>?events=1` |
| `…/ticket/<n>/sandbox?attempt=k` | `…/ticket/<n>/attempt/k?recipe=1` |
| `…/ticket/<n>/sandbox` with no attempt, or one that does not parse | `…/ticket/<n>?recipe=1` |

The last row lands on the default attempt (deciding, else newest), not strictly the newest. The proxy cannot know the newest without IO, and that is accepted. A ticket with no attempt then has no record, and the parameter does nothing.

Also:

- Rewrite the proxy's head comment: *"Under `/p/…` it does no more than pass the pathname on"* stops being true.
- In `unit/no-old-routes.test.ts`, add `history` and `sandbox` to the paths that resolve to no page, plus a `describe` for the four redirects.
- `tabOfFragment`: `#record-ticket` becomes `?whole=1` on the ticket page; `#attempt-N` and other `#record-*` stay as they are (`tabs.ts:66-72`). `LegacyFragment` builds the href from the new return type (`record-tab-row.tsx:104-117`).

**Other callers that would otherwise link to a deleted route:**

- The board card's system line, `${historyPath(id)}?events=1` (`page.tsx:324`), becomes the ticket path with `?events=1`.
- `not-found.tsx:46,66-67` and the `sandbox` address kind (`address-kind.ts:15,29`): the proxy redirects before not-found can see these, so remove the branch and its cases in `unit/not-found.test.tsx` and `unit/address-kind.test.ts`.
- `historyPath`: replace it with something like `ticketPanelPath(t, 'whole' | 'events')`.
- Run `grep -rn "historyPath\|sandboxTabPath\|'ticket'\|'sandbox'" apps/board` again after the change. The tests listed in the ticket's Evidence, plus `unit/paths.test.ts`, follow.

## The ADR

The change contradicts ADR 0118 §2 as written:

- *"The record is one tab per subject: Ticket, then each attempt"*
- *"else Ticket"*
- *"The Ticket tab is the issue as GitHub has it …"*

These are at `doc/decisions/0118-a-hold-explains-itself.md:363-380`, and nothing in the file mentions a sandbox in Recipe. The repo's own rule makes this an edit to 0118 in place, not a superseding file: *"one ADR per topic, in `doc/decisions/` from 0100 … A decision that changes is an edit to its topic's ADR"* (`CLAUDE.md`, opening section). The append-only rule covers `doc/decisions-archive/`, and the ticket's own *"0118 §2 (amended)"* agrees.

Rewrite those bullets to say:

- The record is attempts only, and is absent with no attempt.
- The whole ticket and the ticket's events open in the right column, each read only when it is opened.
- Recipe carries the sandbox the attempt ran in.

Keep *"Only the open tab is sent"*, and extend it to cover the two panels.

## Out of this change

- The stepper (#1654). Leave `visibleAttempts` and the *earlier attempts* control as they are.
- The attempt's step rows and record row (#1655).
