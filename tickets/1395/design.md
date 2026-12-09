# #1395: design note

**Where the code is now.** The ticket's line numbers have moved. In `packages/project/src/pr.ts`: `readPrDraft` is at `:609`, `backfillDraft` at `:637`, `readDraftOn` at `:677` and `readUnheldFixLandings` at `:727`. The sweep's call is at `packages/conductor/src/pr.ts:1342`, and `landNow`'s is at `packages/conductor/src/conduct.ts:4004`. The backfill exists in two places: `packages/daemon/src/backfill-draft.ts`, and its call at `packages/daemon/src/reconcile.ts:824`. Its ports are wired at `apps/cli/src/daemon.ts:543` (`draft: draftPorts(eventStore)`). ADR 0131 §2 already says what this ticket builds — *"The draft is a PR in the `draft` state, not a list computed on a read"* — so no ADR changes.

## Decisions the ticket does not make

### 1. `readUnheldFixLandings`: get candidates from the integration events, not from `landingsStarted`

There are two traps in the ticket's wording, "the ticket ids `landingsStarted` names".

- **The ids are stream ids, not issue numbers.** An integration event's `ticketId` is the ticket's stream id. `landingsInFlight` reads it directly with `store.read(started.ticketId)` (`pr.ts:571`). `PrFixLanded.ticket` and `pr.tickets[].ticket` are the issue, as the comment at `packages/conductor/src/ticket/commands.ts:935` says: *"`PrDraftTicketAdded.ticket` is the issue … never the stream's id."*
  - Convert each id with `parseTicketStream` (`packages/domain/src/streams.ts:36`).
  - Drop any id that does not parse or whose `project` is not this one.
  - Read the ticket with `ticketStream(project, issue)`, exactly as today.
- **`landingsStarted` drops tickets that did land.** It keeps only each ticket's *last* integration event, and if that event is a refusal other than `unexpected` it emits nothing for the ticket (`packages/domain/src/pr.ts:1171-1180`). So a ticket that succeeded on the PR branch and was later re-attempted and refused (for example `no-commits`) disappears. Today's code still finds that ticket, because `reduceTicket(...).landed.base === pr.prBranch` decides it (`pr.ts:741`). That breaks the Done-when promise that the result "equals today's".
  - **Decision:** the candidates are the distinct `ticketId`s of every `IntegrationAttempted`, `IntegrationRefused` or `IntegrationSucceeded` event on `integrationStream(project, pr.prBranch)`. This is one read, and no other stream is read.
  - Everything after that stays as it is today: the `pr.tickets` skip, `state.landed.base !== pr.prBranch`, `landedSeq`, and the sort.
  - A ticket that was refused or is still in flight is skipped by its own stream, as the ticket's Edges section says.
  - Add a unit case for the success-then-refusal sequence, beside the read-counting test.

`landedSeq` **stays**: `readUnheldFixLandings` still uses it (`pr.ts:742`). `teamSince` (`domain/src/pr.ts:1093`) is only used by `readDraftOn` (`pr.ts:686`), so it goes.

### 2. `landNow` stops asking GitHub

At `conduct.ts:4002`, `options.client.listOpenIssues()` exists only to build the candidate list for `readUnheldFixLandings`. Delete it along with the list.

This changes two things, and both are wanted:
- A GitHub outage no longer turns the mend into `notMerged: 'unreachable'`. Only the store can fail it now.
- A fix ticket whose issue was closed after it landed is now mended. Today it is not, because closed issues are not "open issues".

### 3. The board's `readDraftOf` reads the draft itself and no longer checks the other PRs

`readProjectPrs` skips a PR in `draft`: `if (pr.status === 'draft') continue` (`apps/board/src/lib/prs.ts:78`). So the draft cannot be derived from the `prs` the board already holds.

- `readDraftOf(project)` calls `readDraftTickets(project, eventStore)`.
- Drop its `recipe` and `prs` parameters. All four callers (`:152`, `:203`, `:329`, `:458`) already check `modeOf(recipe) !== 'team'` before calling it.
- Drop the `unread` short-circuit (`:103-104`). It existed because the computed draft treated every PR's tickets as held. The draft is now one stream's state, and a lower PR that could not be read is drawn as its own error card.
- Keep `Effect.catch` → `{ error }`. A failed read of a PR stream or a title still means "could not be read".
- `listPrs` walks the PR streams a second time on these pages. The ticket's Out of scope section accepts that cost.

### 4. `readDraftTickets(project, store)`

- Put it in `packages/project/src/pr.ts`, beside `readDraft`, as an `Effect.gen`. Do not add `async` and do not raise the ratchet.
- For each entry, read `ticketStream(project, t.ticket)`, run `reduceTicket`, and return `{ ticket, mergeCommit: t.mergeCommit, title: state.title ?? '#' + ticket }`. `PrDraftTicketAdded` already carries `mergeCommit` (`domain/src/pr.ts:44-45`), so `PrDraftTicket` (`pr.ts:584`) keeps its shape.
- **Order changes.** The order is now the order on the stream (`draft` is *"in the order they joined"*, `domain/src/pr.ts:44`), replacing `readDraftOn`'s sort by landing time (`pr.ts:719-720`).
  - Landings join in landing order.
  - A closed PR's handed-back tickets (`ticketsHandedBack`, `domain/src/pr.ts:1043`, appended at `pr.ts:526`) come after the tickets already there.
  - Accept this; it is not a change to what is shown.

### 5. The team → solo refusal

- In `change.ts:190-192`:
  - keep `(yield* listPrs(project, store)).filter(isOpen)`, because `modeSwitchMessage` takes a list;
  - replace `readDraftOn` with `readDraft(project, store)`. The message uses only `t.ticket` (`change.ts:98`), so it needs no titles.
- Narrow `modeSwitchMessage`'s `draft` parameter to `readonly { readonly ticket: string }[]`.
- `personalOf` (`:71`) stays for the message's wording. Its comment mentions `readPrDraft`; reword it.
- Delete `ChangeOptions.candidates` (`:59-65`) and the refusal at `:182-188`, which says *"this caller cannot read what has landed"*.
- In `apps/board/src/app/actions.ts:1169-1176`, remove the `candidates` closure and the `EVERY_LANDED_ROW_DAYS` and `readTasksEffect` imports at `:78`, if nothing else in that file uses them.

## Deletions the ticket does not list

- **Daemon:**
  - `packages/daemon/src/backfill-draft.ts` and `packages/daemon/unit/backfill-draft.test.ts`, whole;
  - `ReconcileOptions.draft` (`reconcile.ts:305`) and the import at `:99`;
  - `draft: draftPorts(eventStore)` at `apps/cli/src/daemon.ts:543`.
- **`draftPorts`** (`apps/cli/src/pr-ports.ts:64-77`) goes. Move its `recipe` closure into `livePrPorts` (`:89`), which still needs `recipe`.
- **`EVERY_LANDED_ROW_DAYS`** (`packages/projector/src/task-view.ts:1034`): after the three removals (`prs.ts:19`, `actions.ts:78`, `pr-ports.ts:32`) nothing uses it, so delete it. The mentions in `tickets/1319/design.md`, `1321.md`, `1328.md` and `1394.md` are historical design notes. Leave them.
- **Comments count for the Done-when `git grep`**, which runs over `packages apps`. Reword:
  - `packages/conductor/src/ticket/commands.ts:935`, which names `readDraftOn`;
  - `change.ts:70`, which names `readPrDraft`;
  - `pr-ports.ts:60-62`;
  - `conductor/src/pr.ts:782`, if it refers to the computed draft.
- **`pr-resolve.ts:157-165`**: the merge back's "ours" becomes `readDraftTickets(ask.project, ports.store)`, mapped as today. The comment above it ("the draft, which holds exactly the landed tickets no PR holds yet") is still true.
  - A merge back runs while a PR is in review. Submit refuses `open-pr` while a PR is open (`pr.ts:187-190`), so the highest PR is never `requested` at that point, and `readDraft` returning `[]` matches today's answer.

## Tests

Every Done-when item can be checked with the unit half. Nothing here depends on `pnpm test:integration`.

- **Read counting:** wrap `createMemoryEventStore()` so `read` and `head` record the stream id, and assert on the recorded set:
  - `pr-…` streams plus exactly the two draft tickets' `ticket-…` streams for `readDraftTickets`;
  - `int-…-<prBranch>` plus the named tickets for `readUnheldFixLandings`.
- **Replace, do not adapt:**
  - `packages/project/unit/pr.test.ts`: the `readPrDraft` block (`:276-314`) and `backfillDraft (#1394)` (`:408-474`);
  - `change-recipe-mode.test.ts`;
  - the `candidates` stubs in `packages/conductor/unit/pr-*.test.ts`.
- **`pr-sweep.test.ts:305-474`:** its fixtures must now append integration events on the PR branch's lane for each fix ticket. That is the only setup the new candidate source adds. Write those events with the ticket's stream id in `ticketId`, as the integrator does.
- **`packages/conductor/unit/land-draft.test.ts`** already reads `readDraft` and stays.

## Settled by the log, not by this note

Whether the backfill ran before this lands is the hold's question, not the code's. What settles it is `PrDraftTicketAdded` events with `from: null` on the highest `pr-<project>-<n>` stream, appended by the start that ran #1394's code. Startup reconciliation runs before the effect that records `ConductorStarted`, so those events sit **before** the `ConductorStarted` whose commit includes #1394 (after the previous start's), not after it.
