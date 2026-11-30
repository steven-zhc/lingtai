The changes all sit in the board, in `apps/board/src/lib/task.ts` and `apps/board/src/app/standing.tsx` / `on-your-branch.tsx`. Nothing changes in `packages/domain`, and no ADR is contradicted. This note covers three decisions the ticket leaves open: where the claim-time body comes from, what the fallback draws when that body has no table, and how the *On your branch* row is carried in the view.

## 1. The claim-time body is read from the stream's envelopes, not added to the fold

The ticket fold drops `body`. The `TicketClaimed`/`TicketContinued` case builds `claims`, `lifecycle`, `runs`, `cutFrom`, `title` and `kind`, and nothing else (`packages/domain/src/ticket.ts:563-603`). Adding a field there would change `reduceTicket`. That voids every ticket snapshot: *"one encoded state per `(stream, reducer, version)`"* (`packages/event-store/src/snapshots.ts:2-3`). It would also widen a domain type for one placeholder.

You don't need to. `standingOf(own, runs)` already receives the ticket's own envelopes (`apps/board/src/lib/task.ts:1253`) and is the page's path (`task.ts:2196`). Derive it there:

- Add `claimBody: string | null` to `StandingView` (`task.ts:527`).
- Its value is the `body` of the **last** `TicketClaimed` or `TicketContinued` in `own` whose `data.body !== undefined`.
- `null` means no event carried one. The schema says what absence means: *"Absent means the event was written before this field existed — not that the body was empty, which is `''`"* (`packages/domain/src/events.ts:256-259`, and the same at `:287-290`).
- Skip events with no `body` instead of stopping at them. A pre-field continuation after a claim that carried a body still leaves that body as "the last answer seen".
- Keep `''` as `''`. It is a real answer with no table in it.

`ticketOpening` lives in `standing.tsx:690`, and `lib/` should not import from `app/`. So carry the string and call `ticketOpening` in `standing.tsx`.

## 2. With no table in the claim-time body, the fallback draws the resolved shape

Today's fallback is `<TicketContext opening={null} body={null} taskId={taskId} pending />` (`standing.tsx:1300`). The three lines are drawn on `pending || opening === null` (`standing.tsx:752`). The answered no-table case is the link *The whole ticket ↓* (`standing.tsx:746-750`).

"No placeholder at all" is not the same as "draw nothing". An empty fallback that becomes a link when GitHub answers is still a jump, only smaller. So, when `claimBody !== null && ticketOpening(claimBody) === null`, the fallback draws exactly what the answer will draw: the link.

- Give `TicketContext` an `expectsOpening: boolean` (default `true`).
- Change the link branch's condition to `opening === null && (!pending || !expectsOpening)`.
- Keep `pending` true in that fallback. The wrapper's `arrive` class (`standing.tsx:741`) is keyed on `pending`, and the arrival should still animate once, not twice.
- With `claimBody === null`, or a body whose table parses, the fallback is unchanged: three lines.

The children branch (`standing.tsx:1301-1316`) is untouched. A failed read still shows `problem` in place (`standing.tsx:742-745`), whichever fallback stood before it.

## 3. The merged row carries its main-side commit as its own field

`WhereOnBranch.mergeCommit` is `{ sha, on, inBranch }` (`task.ts:1001`). Every case fills it from `landing.mergeCommit` (`task.ts:1034`, `:1100`, `:1112`, `:1124`, `:1147`, `:1174`, `:1196`). The view hard-codes the `<dt>Merge commit</dt>` label (`on-your-branch.tsx:36-44`).

- Add `intoMain: { sha: string; at: 'merge' | 'head' } | null` beside `mergeCommit`. Every case sets it to `null` except `merged`.
- `merged` and `merging` share one block (`task.ts:1157-1158`). Set `intoMain` only when `holder.kind === 'merged'`, because the ticket asks for the `merged` case. While the PR is `merging`, the "still being checked" text (`task.ts:1167-1168`) is the honest one.
- Fill it from `pr.ended` (`packages/domain/src/pr.ts:167-173`):
  - `mergeSha` not null → `{ sha: mergeSha.slice(0,7), at: 'merge' }`.
  - otherwise → `{ sha: ended.headSha.slice(0,7), at: 'head' }`.
  - `pr.ended === null` on a `merged` holder (the existing `when` already allows for it, `task.ts:1161`) → `intoMain: null`, and the row stays as it is today. Don't invent a commit.
- In `OnYourBranchView`, when `intoMain !== null`:
  - the first row's label becomes *Landed as*, still `<sha> on <on>`, with the `· in` suffix as today;
  - then add *Merged into `<branch.main>` as `<sha>`* for `merge`, or *On `<branch.main>` at `<sha>`* for `head`.
  - Use `input.branch.main` (`task.ts:1026`), not the literal `main`. Carry its name in `intoMain` so the view needn't be handed `branch`.
- With `intoMain === null` the label stays *Merge commit*. That keeps #1323's decision for the open-PR row byte-for-byte.

## 4. The body box: what counts as failed is decided in `standingOf`, and the section is deleted

- Replace `bodyOutcome` (`task.ts:550`, `:1329-1332`) with `bodyWriteFailed: { detail: string } | null`. Set it only when all of these hold:
  - `body.outcome === 'failed'`;
  - the existing `bodyAfterWait === lastWait` match holds;
  - `life.status === 'blocked'`, which is the state the page calls *waiting on you* (`task.ts:459`).

  Keeping the decision in the view model means a test of `standingOf` can check it without a render.
- Delete the *Body update record* section (`standing.tsx:1453-1465`). In its place, draw one sentence inside the waiting card. It has no heading, no event names and no state word. For example: *The issue on GitHub was not updated: `<detail>`. It still waits on your answer.*
- Body writes come from `writeSection` (`packages/conductor/src/write-section.ts:1-4`, *"so `resolve-wait.ts` can write one"*). A held answer is how a failed write keeps the ticket waiting: *"a body write that failed (#1260)"* (`ticket.ts:1386`). That is why the `blocked` condition still catches the case the ticket cares about.
- On a retry: a write later found on read-back appends an `IssueUpdated` after the failure (`write-section.ts:121-131`). That becomes `last.body`, and the sentence goes away by itself. No extra rule is needed.

## Tests and snapshots

- **Placeholder:** render `Standing` with `pending` and three `claimBody` values (no table, `''`, `null`) plus one with a table. Check the skeleton and the link with one selector each.
- **Commits:** add to `apps/board/unit/where-on-branch.test.tsx`, which already builds `status: 'merged'` PRs (`:67`). Cover `ended.mergeSha` set, `null`, and `ended` absent.
- **Body sentence:** test `standingOf` for the landed and waiting cases, then render once.
- **Snapshots:** the `unit/task-page.test.tsx` snapshots change only where a fixture has a recorded body write or a merged PR. Name those in the commit.
- All of this is unit work. Nothing here needs `pnpm test:integration`.
