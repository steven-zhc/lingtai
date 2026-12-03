# #1635 design: where the pr-fix opening sits in the `ci` step

## 1. It goes inside the `ci` step's red branch, before the wait is returned

A PR is walked only while it is `in-progress`. `walkPr` returns at once otherwise (`packages/conductor/src/pr.ts:1005`, `if (state === null || state.status !== 'in-progress') return`). `resume` serves a PR only if it is `requested`/`in-progress`, has a `pending`, or owes a fix, a description or a catch-up (`pr.ts:1247-1255`). So once `walkPr` records the `ci-red` `PrWaiting` (`pr.ts:1029-1040`), nothing walks the `ci` step again on its own.

The opening therefore sits in `ciStep`'s `case 'red'`, in this order:

1. After `recordPrChecked` (`pr.ts:733-743`).
2. Before the `return { kind: 'wait', reason: 'ci-red', … }` (`pr.ts:744-752`).

What this means for each edge in the ticket:

- **Crash between `PrFixOpening` and `PrFixOpened`.** The PR is still `in-progress`, so `resume` walks `ci` again and reaches the marker look. The re-run and the failure read are both once per head and are skipped: `rerun === undefined` at `pr.ts:713`, and `current?.failureRead?.headSha !== target` at `pr.ts:727`.
- **Crash after `PrFixOpened`, before the wait is recorded.** Same path. `PrFixOpened` for the head makes the opening a no-op, and the wait is recorded.
- **A look or create that fails.** This one does *not* retry "the next sweep" on its own: the step answers the wait with the detail, and that wait ends the walk. The retry is ***Check again*** (`lingtai pr retry`). `serveRetry` puts the walk back on `ci` (`pr.ts:1067-1073`, *"the branch is where Lingtai left it … In progress walks again — check again for a CI wait"*), and that lands straight on `PrFixOpening`.
  - Do **not** answer `again` instead. That would leave a red PR showing In progress with no word to anyone, against 0131 §6 item 4.
  - The ticket's "next sweep tries again" is read as "the next walk of the `ci` step". Say this in the code comment.

**The step's own catch-all must not swallow this.** `read.pipe(Effect.catch(…))` turns every non-`PermissionDenied` error into `{ kind: 'again' }` (`pr.ts:775-781`, *"Any other failed read is no verdict: nothing is appended"*). The opening must catch its own failures into the wait detail before they reach that catch.

That includes a `PermissionDenied` from `createIssue` or `listIssuesSince`. If it escapes, `walkPr` turns it into a `denied` wait (`pr.ts:1010-1019`) and drops `ci-red`. `movesToProgress` keys on `ci-red` (`packages/domain/src/pr-fix.ts:107-108`), and the red is still the true reason. So a denial becomes `could not open the pr-fix: <message>` on the `ci-red` wait.

## 2. Read `failureRead` from the state, not from the local `rows`

`rows` exists only in a sweep that just did the read (`pr.ts:727-731`). After a crash or a *Check again*, the read is already on the log. So re-read the PR after `recordPrChecked` and use `state.failureRead` where `failureRead.headSha === target`. If it is null for the target, open nothing.

"Every check read" means every row has `failure`. Each row is either `failure` or `unread`, never absent (`packages/domain/src/events.ts:2730-2735`, *"so a later pr-fix opens only when every failing check was read"*).

**The unread detail:** append ` — no pr-fix opened: <name>: <unread>; …` to today's detail string at `pr.ts:747-749`, after the `not re-run` clause.

## 3. The draft must be given the wait the step is about to record

`prFixDraft` fills Problem/Want and lists the failing checks only when all three hold:

- `pr.status === 'waiting'`
- `pr.wait.reason === 'ci-red'`
- `pr.checks.headSha === wait.headSha`

(`apps/board/src/lib/pr-page.ts:135`, `:146-149`.) Inside the step, the folded state has the red `PrChecked`'s checks, but it is still `in-progress` with `wait: null`. A draft built from that state comes out with an empty Problem row and no checks.

The conductor must pass `{ ...state, status: 'waiting', wait: <the PrWaiting payload it is about to return> }`. Build that payload once (`step: 'ci'`, `reason: 'ci-red'`, `detail`, `headSha: target`) and use the same value for the overlay and for the `return`. Keep `prFixDraft`'s rule as it is, so `prFixTicketLink` does not change.

**Name the PR with `prName(state, prHostOf(recipe))`**, the same call `resume` uses (`pr.ts:1258`), so the title matches the page's *"PR #88"*.

## 4. What moves into `@lingtai/domain`

The ticket lists `cut`/`cell`/`row`/`checkLine`. `prFixDraft` also reaches board-only names, and those move too:

- `failingChecks` (`apps/board/src/lib/pr-board.ts:254-261`)
- `waitWord` (`pr-board.ts:198-199`), with `WAIT_WORDS` (`:167`) and `STEP_LABELS` (`:185`)
- `POSTER` (`pr-page.ts:479`)
- `wellFormed` (`pr-page.ts:92-93`)

The `Keep` type moves as well, plus a domain constant for the first tier.

Rules for the move:

- **`pr-board.ts` and `pr-page.ts` re-export them**, so none of their other importers change.
- **`TIERS` stays in the board.** It is URL fitting.
- **New file: `packages/domain/src/pr-fix-draft.ts`.** Like `pr-fix.ts`, it may import types only (`pr-fix.ts:1-9`, *"It imports types only … so a client graph may import it"*), because the board's client graph imports domain.
- **The `failure` input is a `PrCiFailureRead` payload.** The `## CI failure` section goes after Evidence, one `### <check name>` per row: job, step, command, annotations as `path:line: message`, then the fenced excerpt.
- **Neutralise every string from the failure, not only the excerpt.** That is job, step, command, annotation path/message and check name: `<!--` → `<! --`, and `wellFormed` for lone surrogates. A command or annotation carrying `<!-- lingtai:pr-fix pr=… -->` would otherwise make the marker look find the wrong issue.
- **Fence each excerpt** with one more backtick than its longest backtick run (minimum three).
- **The 65 536 cap belongs to the domain function**, so the pure test covers it. Measure the whole body including the marker line. Cut the longest excerpt first, with `cut`, until it fits.
- **The daemon calls `body(all, 0)`**: every check and no "N more" line. It is not bound by the URL limit.

## 5. State and events

**New state field.** One field in `PrState`, keyed by head and **never cleared**, the way `ciReruns` is (`packages/domain/src/pr.ts:80-87`, *"Nothing clears it — not `PrInProgress`, not `PrCiFollowing`"*). For example:

`prFixes: Record<headSha, { marker, at: Date, issue: number | null }>`

- `PrFixOpening` sets the entry with `issue: null`.
- `PrFixOpened` fills in `issue`.
- #1636 counts the entries with a number.
- Do not put it beside `failureRead`. `PrCiFollowing` clears that field for another head (`pr.ts:344`), which would lose the half-done record when the head moves and comes back.

**Transitions.** Write them in `packages/domain/src/pr.ts` in the shape of `ciFailureReadTransition` (`pr.ts:1059-1067`):

- the `walking(state)` guard;
- `headSha === state.following`;
- `PrFixOpening`: return null when an entry for the head exists;
- `PrFixOpened`: return null when that head's `issue` is already set.

Append them through `@lingtai/project` as `recordPrCiFailureRead` does (`packages/project/src/pr.ts:668-680`).

**Event registration.** Register both events in three places, or the event-table tests go red:

- `EVENTS`, and `EVENT_AT` as `['outside']` (`events.ts:3509`);
- `scripts/events.ts`'s appender table, with an anchor (`packages/domain/scripts/events.ts:366-369`);
- the stream-prefix table, as `['pr-']` (`scripts/events.ts:673`).

**The `since` for the look** is `PrFixOpening`'s `at` minus one hour. That is the split's `SKEW_MS` (`packages/conductor/src/split-ticket.ts:114`, `:247`), which also covers a look made days later on *Check again*.

## 6. The write and the reads in the step

**One uninterruptible span** (`Effect.uninterruptible`, as `writeChild` does at `split-ticket.ts:355-356`) covers:

1. append `PrFixOpening`;
2. `listIssuesSince` and match on `body.includes(marker)`;
3. `createIssue` if nothing matched;
4. on a create failure, look by marker again;
5. append `PrFixOpened`.

Both looks sit inside the span. That way an interruption cannot land between a lost-response create and the look that would find it.

**Create body and labels:**

- Body: draft body, a blank line, then the marker as the last line, the shape of the split's `expectedBody` (`split-ticket.ts:324`).
- Labels: `[PR_FIX_LABEL]` only (`packages/domain/src/pr-fix.ts:13`); 0131 §8 says a pr-fix *"needs no other kind label"*.
- Assignee: `assigneeTakenFor(recipe)` (`packages/recipe/src/settings.ts:498-501`), the same function the board's button uses (`pr-page.ts:29`). When it returns null, leave `assignees` out.

**Bound the read, not the write.** `bounded` wraps GitHub reads by name and spreads everything else through (`pr.ts:1270-1330`). Its doc says *"A push is not bounded: it is a write, and the drain waits for it on purpose"* (`:1273`).

- Add `listIssuesSince` to `bounded`'s `github` map, so a look cannot hold the drain.
- Leave `createIssue` unbounded, for the same reason as the push.

So the "timed-out create" in the Done-when is the client's own failure. In the unit test, it is a fake `createIssue` that records the issue and then fails.

**A project whose tickets are not on GitHub opens nothing.** `ticketSourceOf(recipe) !== 'github'` is the check `pr.ts:396` already makes as `ticketsAreIssues`. In that case:

- no `PrFixOpening`;
- the detail gets ` — no pr-fix opened: this project's tickets are not GitHub issues`.

The ticket does not cover this case. Opening a db ticket from the daemon would be a second write path that 0131 §6 never decided, and the board's button already gives such a project a command instead of a URL (`pr-page.ts:219-225`).

**Rewrite the `createIssue` comment** at `packages/github/src/client.ts:531-538`. The ticket's `:484-491` is stale. The comment should name every caller: the backlog accept, the approved split's child creation (`packages/conductor/src/split-ticket.ts`) and the PR `ci` step's pr-fix (0131 §6), and drop *"Nothing decides on its own"*.

## 7. Tests

- **Domain, pure, new file.** Section content; the fence-length rule; `<!--` neutralised in an excerpt *and* in a command; lone surrogate → U+FFFD; the 65 536 cap cutting the longest excerpt first.
- **Board.** `apps/board/unit/pr-page.test.tsx` stays unchanged and green. That is the check that `prFixTicketLink` did not move.
- **Conductor, in `packages/conductor/unit/pr-ci.test.ts`.** Its fixture already builds an optional `failureOf` (`:70-71`, `:105-109`), so add `createIssue`/`listIssuesSince` to its fake GitHub (`:169`).
  - Existing red tests with no `failureOf` record every row unread, so they open nothing and stay as they are.
  - Any existing test whose `failureOf` reads every check will now reach `createIssue`. Expect to give its fake one.
  - Cover each Done-when case: the all-read open; a second serve that creates nothing; a create that fails after recording, then found by marker; a log stopped after `PrFixOpening` (seed it with the memory store), then served, found by marker with zero creates; one unread check giving no `PrFixOpening` and naming the check in the detail; the denied create keeping the `ci-red` reason.

Everything here is unit-level: a fake GitHub and `createMemoryEventStore()`. `pnpm test:integration` is not needed for any of it.

## 8. ADR

This matches 0131 §6 items 3–4 as rewritten on 2026-12-01. Nothing here contradicts an accepted ADR. The one undecided case, a project whose tickets are not GitHub issues, is settled in §6 as "open nothing". If the operator wants something else there, it is an edit to 0131.
