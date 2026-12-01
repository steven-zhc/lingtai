## Design note for #1574: the not-found page explains misses inside a known project

### Where the change goes

The pages don't change. Each of the five `notFound()` calls the ticket lists stays where it is and unchanged: `ticket/[n]/page.tsx:24,28`, `layout.tsx:330,336,356`, `attempt/[k]/page.tsx:26,28,32`, `history/page.tsx:25,31`, `sandbox/page.tsx:21,45`. The ticket's *"pass what was asked from each page"* is already done by #1573's header. `proxy.ts:21-25` copies the pathname of every `/p/…` request into `x-lingtai-path` (`lib/address.ts:5`), and `not-found.tsx:24` reads it. So the change is in three files:

1. **`lib/address.ts`**: add a pure parser next to `projectNamed`. It takes the pathname and returns one of:
   - `{ kind: 'ticket-number', project }`: the ticket segment fails `/^[1-9]\d*$/`, the same test as `ticketIdOf`, `paths.ts:42-50`.
   - `{ kind: 'attempt-segment', project, n }`: the attempt segment fails `attemptOfSegment`, `lib/tabs.ts:75-77`.
   - `{ kind: 'attempt', project, n, attempt }`.
   - `{ kind: 'sandbox', project, n, attempt: number | null }`.
   - `{ kind: 'ticket', project, n }`: covers `/ticket/<n>` and `/ticket/<n>/history`.
   - `{ kind: 'other', project }`: anything else under `/p/<project>/`.

   Call `ticketIdOf` and `attemptOfSegment` instead of copying their regexes, so the 404 parser and the page parser can't disagree about what parses. Keep the file free of IO, as its header says (`address.ts:2-3`). It may import `paths.ts` and `tabs.ts` because both are pure (`paths.ts:6-7`).
2. **`proxy.ts`**: it also forwards `request.nextUrl.search` in a second header (for example `x-lingtai-search`). The reason: the sandbox tab names its attempt in `?attempt=` (`paths.ts:67-71`, `sandbox/page.tsx:46`), and `PATH_HEADER` carries only the pathname (`proxy.ts:24`). Add a second header rather than appending the query to `PATH_HEADER`. `projectNamed`'s `^\/p\/([^/]+)` (`address.ts:9`) would read `/p/x?attempt=9` as a project called `x?attempt=9`, and the page's facts line prints the header as the address (`not-found.tsx:69`). Without the query, the sandbox title would have to say *"no such attempt"* without the number, which is the vagueness this ticket exists to remove. The proxy still does no IO.
3. **`app/not-found.tsx`**: when `projectNamed` names a registered project (the existing `names?.includes(named)` branch, `not-found.tsx:31-32`), it switches on the parsed kind and makes at most one log read. Unknown project and no address keep #1573's page exactly as it is.

### The decision that isn't obvious: the page decides from the address and the read, never from which `notFound()` fired

Next gives a not-found boundary no params and no reason (`not-found.tsx:3-4`), so the page can't know whether the layout's `!task` or a tab's `missing` sent it. Don't try to route that information through. The address says what was asked. The ticket's own stream says what exists. The text comes from those two. Here's why that's enough:

- **`!task` and the History tab's `missing` aren't "the log has nothing on the ticket" today.** `loadTask` returns null only when `loadTicketBase` does (`task.ts:2463`, *"The only thing that decides a 404"*). `loadTicketBaseOf` returns null only for an id that doesn't parse or a project `readProject` doesn't know (`task.ts:1950-1955`). `loadTicketTab` has the same rule (`task.ts:2867`, *"Null only for an id a 404 may rest on (`knowable`)"*). A reset log gives `own = []` and a non-null base, so the ticket page renders with no attempts. It doesn't 404. These branches are reached only if a project is unregistered between `knowable` (`layout.tsx:335`) and the next read.

  The ticket's edge *"a ticket whose stream is gone"* is therefore implemented as a result of the read, not as a kind of address. If the stream read returns zero events, the explanation is *the log has nothing on ticket #3*, whatever the address was. Don't change what makes `loadTask` null to make this case reachable: changing which addresses are 404s is out of scope.
- **Count attempts the way the tabs count them.** Use `reduceTicket(own).claims.length`, where `own = eventStore.read(ticketStream(project, n))`. Attempt tabs are numbered by `claims` (`task.ts:2241-2244`; `runs` maps one-to-one onto `reduced`, `:2295-2298`; `runs[n - 1]`, `:2697`). The sandbox tab is numbered by the same `claims` (`task.ts:2744-2746`, `states[selected - 1]`, `:2782`).

  Read the ticket stream only. Don't call `readAttempts`: it also reads every claim's stream and the spend rows (`task.ts:2234-2240`), which is more than the one read the ticket allows. Don't import `lib/task.ts` from `not-found.tsx` at all. It imports `githubClientFor` (`task.ts:4`) and `@lingtai/github` (`task.ts:102`), and keeping it out of the import graph is the cheapest way to make *"never a GitHub read"* hold by construction. `readOwn` isn't exported anyway (`task.ts:2210`). Import `eventStore` from `@lingtai/event-store` and `reduceTicket` from `@lingtai/domain` directly, the way `task.ts:10-50` and `:98` do.

### What each kind draws

| kind | title | read | explanation | primary |
|---|---|---|---|---|
| `ticket-number` | *No ticket at this address* | none | *Ticket numbers are whole numbers from 1.* | the project's tickets (`homePath(project)`, `paths.ts:80-81`) |
| `attempt-segment` | *No attempt at this address* | stream | *ticket #3 has 2 attempts* | the ticket (`ticketPath`) |
| `attempt` | *comic-r4 has no attempt 9 of ticket #3* | stream | *ticket #3 has 2 attempts* | the ticket |
| `sandbox` with an attempt number | the same title as `attempt` | stream | the same | the sandbox tab, newest attempt (`sandboxTabPath(t)`) |
| `ticket` or `sandbox` without a number | *Nothing on ticket #3* | stream | see below | the project's tickets |
| `other` | *Nothing at this address* (as today) | none | the projects list (as today) | as today |

The explanation follows these rules for every kind that reads the stream, in this order:

1. **The read throws**: *The log could not be read.* The button goes to the project's tickets. The title still names the object from the address. Catch the error inside `not-found.tsx`: a throw from this boundary would replace the 404 with the error page (`not-found.tsx:5-6`). Never say *"does not exist"* after a failed read (#113).
2. **Zero events**: *The log has nothing on ticket #3.* The button goes to the project's tickets.
3. **Zero claims**: *Ticket #3 has no attempts yet.* The button goes to the ticket.
4. **The attempt asked for is ≤ the claim count**: the attempt was started between the page's read and this one. Say *attempt 9 has started since — open it*, with the button on `attemptTabPath(t, 9)`. Don't print *"has 9 attempts"* under a title that says it has no attempt 9. The status stays 404, and the next load is the real page (the ticket's *"a page that becomes valid a second later"* edge).
5. **Otherwise**: *Ticket #3 has N attempt(s).*

Keep secondary and help as #1573 left them (*Add a repository*, the projects list), unless the visual check against `NotFoundObject` says otherwise. The facts line stays the address. No *checked GitHub* line, as the ticket says.

What the screen shows depends on what the log holds. Two things settle it: the ticket stream's events (an empty stream means rule 2), and the count of `TicketClaimed` in it as `reduceTicket` folds it into `claims`. Don't reason it out from the board's card.

### Costs and edges

- **Page time**: one `eventStore.read`, only on a 404 inside a registered project, beside the `readRegistered` the page already makes (`not-found.tsx:26`). Start both together. A page that exists pays nothing, since the proxy only adds a header.
- **Restarts, two passes, pause, retry**: none apply. This is a read on a page that writes nothing.
- **Ratchet**: `apps/board` isn't in `PACKAGES` (`packages/domain/unit/effect-ratchet.test.ts:38-52`), so the `async` `NotFound` is not a regression. Don't add an `Effect.run*` to make it one.
- **ADRs**: nothing here goes against 0118 §2 or #113. The 404 still rests on the address and the registry, and the log only chooses the sentence.

### Tests

- Extend `unit/not-found.test.tsx`. It already mocks `next/headers`, `next/server` and `locks.ts` (`:5-9`). Add a hoisted mock of `@lingtai/event-store`'s `eventStore.read`, and one test per row of the table and per explanation rule, each asserting the title, the explanation and the primary `href`.
- Add a separate `unit/` test for the parser in `address.ts`, covering every kind including `/ticket/abc/attempt/2`, which must come out as `ticket-number`.
- **No GitHub**: in the same file, mock `@lingtai/github` and `@lingtai/conductor/filter` with functions that throw, stub `globalThis.fetch` with `vi.fn()`, run every kind, and assert that the fetch stub and the GitHub mocks were never called. This stays unit by 0060 §1: no network, no process.
- **`GET …/attempt/99` still answers 404** needs a running server, so it's integration (803 s; it can't be reached in a pass). What stands in for it at the unit level: `attempt/[k]/page.tsx:32` is unchanged, and the new `not-found.tsx` never throws (the read-fails test above). Say so in the commit, and leave the HTTP check to the post-merge integration run.
- `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck`, and `HOME=/nonexistent pnpm test`.
