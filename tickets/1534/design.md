# #1534: continuation review measured from the last reviewed head

## Where it goes

Three files change. The tests go in two existing unit files. Nothing here needs `pnpm test:integration`.

1. **`packages/conductor/src/attempts.ts:734` `reviewedHeadOf`** gets a new rule for the case with no merge. The rule for the case with a merge stays as it is.
2. **`packages/conductor/src/conduct.ts:1502`, `:1578`, `:1669`, `:1840`** carry one more fact onto `from`. The continuation copy at `:6119` carries it too.
3. **`packages/conductor/src/run-attempt.ts:1607`**: `reviewedSha` is seeded, and `reviewedHeadStands` (`:2112`) learns where that value came from.

## The decision the ticket leaves open: how the run knows the seeded review refused

The ticket's Watch out needs the run to tell whether the seeded head came from a review that refused. The value it seeds from is a bare string today: `readonly reviewedHead?: string` (`run-attempt.ts:1098`). Inside one `runAttempt`, `:2609` sets `reviewedSha` whatever the verdict was. It checks `read && !clippedRead && checking === null` and nothing about passed or refused. So the in-pass invariant ("only after a review that passed") is not enforced at `:2609`. It holds only because you cannot reach `proposed`/`BaseMoved` on an unchanged head after a refusal. A seed breaks that.

**The log already records the verdict.** A completed `verdict` action carries `result.assessment.verdict: 'accepted' | 'refused'` (`packages/domain/src/action.ts:33`). So:

- **`reviewedHeadOf` returns `{ head: string; refused: boolean } | null`** instead of `string | null`. `refused` is true when any `verdict` action of that review step completed with `assessment.verdict === 'refused'`. A pipeline stops at its first failed verdict (`run-attempt.ts:2591-2592`), so one refusal settles it.
- `conduct.ts` maps the result onto `from` as `reviewedHead` (unchanged name and type, so the #1274 readers at `run-attempt.ts:1612`, `:2416` and `:2483` do not move) plus a new `reviewedHeadRefused?: true`.
- In `runAttempt`, add `let seededFromRefusal = options.from?.reviewedHeadRefused === true` beside `reviewedSha`. Set it only when the seed is actually applied.
  - **Cleared** wherever `reviewedSha` is assigned by this pass: `:2609`, and each `reviewedSha = null` at `:1769`, `:2203`, `:2218`, `:2233`.
  - `reviewedHeadStands` becomes `reviewedSha !== null && reviewedSha === onSha && !seededFromRefusal`. Now the carry at `:2207` happens only on a head that a review passed, or one this pass read itself.
- Do not make the seed conditional on the verdict. The refused case is the one the ticket is about, since a `FixRefusal` grant always follows a refusal. That seed must reach the review context through `contextFor` (`:1707`). Only the carry is withheld.

The reason for the flag: a single "seed only from a pass" rule would drop the delta in exactly the 52 continuations the ticket counts. Never seeding the carry would add a review that isn't needed after a passed review plus a disjoint move, which the Edges keep.

## `reviewedHeadOf`'s new rule

Walk `stepOutcomesOf` for the last `review` outcome where `reviewerRanIn` (`attempts.ts:358`) is true. Then:

- **A merge (`conflictedIn` / `movedIn`) follows it:** today's #1274 body, unchanged. It returns `{ head, refused }` with the same head it returns now.
- **No merge follows it:** skip back past any running review that does not count, and answer the last one that does. This mirrors `:2604-2611`, which leaves `reviewedSha` standing across a clipped read or a check rather than clearing it. A review does not count when:
  - it was clipped: `reviewSummaryOf(o)?.clipped !== undefined` (`packages/domain/src/action.ts:433`, #892);
  - it was a check (#1251). In the log, a check is a review whose nearest earlier `implement` outcome has a completed `commit` action with `outcome._tag === 'AlreadyDone'`. That is the same read `alreadyDoneOf` makes (`attempts.ts:331-354`), whose comment says *"The `CheckDone` route is not the source: its append is best-effort"*. Use the implement outcome, not the route.
  - With no counting review, answer `null`.
- The head is the review's own `verdict` action `onSha`, read as `:743-745` reads it now.

The doc comment at `:726-732` (*"before a base merge no review has read since"*) has to say both cases afterwards.

## Seeding in `runAttempt`

Next to `:1607`: `reviewedSha = options.from?.reviewedHead ?? null` when `options.from?.landedOnBase === undefined`. Otherwise it stays `null`, and `mergedSinceReview` takes over as it does at `:1612`. Rewrite the comment *"Never shared between passes"* to say a continuation restores it from the log (#1534). The `reviewCarriedTo` comment's *"Never shared between passes"* (`:1621-1625`) stays true and stays as written.

The conflict round at `:2483` already guards on `reviewedSha === null && mergedSinceReview === null`. With a seed it skips its own assignment, and `applyConflictMerge` takes `reviewedSha ?? mergedSinceReview?.reviewed` (`:1757`). That is the same head, so `mergedSinceReview.reviewed` comes out identical. The overlap may differ: `:2484` writes `overlap: []`, while `:1758-1770` builds it from `baselineApproved`. Pin `mergedSinceReview` exactly in the test. If the overlap differs, make the seed yield to `:2483` (seed after it, or skip seeding when `options.from.conflict` is set) rather than change `applyConflictMerge`.

A person's approval (#1279) needs no change. `approvedHeadStands` is tested first at `:2190`.

## What is already downstream and must not change

The delta section, the demotion and the re-raise rule are all driven by `context.reviewedSha` plus `context.recheck`:

- `recheck` is restored from `options.from?.findings` (`run-attempt.ts:1588`).
- The demotion prefix is `FIX_PREFIX = 'outside the fix — was '` (`packages/actions/src/diff-hunks.ts:156`).
- The sentence that must disappear is gated on `deltaShown` (`packages/actions/src/agent-action.ts:463-467`).

So the conductor change is only to get `reviewedSha` into the first review's context. Do not touch the `actions` package. The empty-delta, failed-read and rewritten-history paths are #671's, and they are reached as they are today.

## A new attempt

`startNewAttempt` releases with `{ _tag: 'NewAttempt' }` (`conduct.ts:6594`). The next claim gets a fresh `runId`, and `reviewedHeadOf` is handed only that run's events (`conduct.ts:1669`, `runEvents`). The test should build the new attempt's `from` the way `conduct.ts` does and assert the first review's context has no `reviewedSha`. If the new attempt's `from` is built from `releasedEvents` (`:1502`, `:1578`) of the old run, that is the bug to stop at. Check which branch a `NewAttempt` release takes before writing the test. What settles it in the log: the new run's `RunPrompted` for `review` has no `## What the fix changed`.

## Tests, all unit

- `packages/conductor/unit/attempts.test.ts`, the `describe('reviewedHeadOf (#1274)')` block from `:931`:
  - Existing expectations become `{ head, refused: false }`.
  - Add: the no-merge head; skipping back over a clipped review and over a check; `null` when only those ran; `refused: true` from a refused `assessment`.
- `packages/conductor/unit/a-base-that-moved.test.ts`. Its `walk` already takes a `from` (see `:335-343`).
  - A grant continuation with `reviewedHead` has `reviewSaw[0].reviewedSha` equal to it.
  - A continuation with `reviewedHeadRefused` and `moved('base-1', [])` visits `review` twice. Compare `:349-360`, which asserts one review.
  - The same continuation without the flag carries the review.
  - The conflict-round `mergedSinceReview` is pinned. `unit/a-conflict-round-starts-merged.test.ts` already reads `reviewedHead`, so put it there.
  - `:335`'s *"does not name it for a continuation that is a fix round"* passes no `reviewedHead`, so it stays green. It no longer says what its name says: rename it to say *no reviewed head on the log*.
- `packages/actions/unit/agent-action.test.ts`: the prompt and demotion assertions in Done when. Use a context with `reviewedSha` set and `round: 0`, which is what a continuation's first review has. Check that nothing there gates the delta on `round > 0`. If something does, that gate is part of this change.

No new IO and no `async` are needed, so `effect-ratchet.baseline.json` does not move.
