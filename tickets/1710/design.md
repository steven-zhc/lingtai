# #1710: the shape

## Where it goes

There are three source files. Two are the ones the ticket names: `packages/domain/src/failure/flaky.ts` and `packages/conductor/src/flaky-port.ts`. The third is the two call sites in `packages/conductor/src/conduct.ts`, at `:4837-4848` and `:4891-4897`. Nothing else in `packages/` or `apps/` reads `BaseRecord`, `BacklogRow` or `baseRecords`. `rg '\bBaseRecord\b|\bBacklogRow\b|baseRecords'` finds only those two source files and `packages/domain/unit/flaky-verdict.test.ts`. So both interfaces are deleted, along with their `@lingtai/domain` export. Do not leave them in place unused.

## Decisions the ticket leaves open

**1. `FlakyReads` loses `store` and `stream`, not just `backlog`.** The ticket names `baseRecords`, `backlog` and "the `BaseChecked` read". But the `BaseChecked` read is the only thing `store` and `stream` are used for. Their doc comments say so: `flaky-port.ts:14-17` *"The project's integration stream, where `BaseChecked` is appended"*, and the read is at `:36-58`. After the change, `FlakyReads` is `{ diffPaths, head }`. The call at `conduct.ts:4837` passes only those two. Its `store` and `stream: () => integrationStream(project, attemptBase())` go. The comment above it at `:4835-4836` says *"The base is worked out when the check asks, not here"*. That explained the lazy `stream`, so either reword it for `diffPaths` alone or delete it. `integrationStream` is still used at `conduct.ts:4276`, so keep its import.

`verifyFlakyPortOf` currently takes `Pick<FlakyReads, 'diffPaths' | 'backlog'>` (`flaky-port.ts:83`). Change it to `Pick<FlakyReads, 'diffPaths'>`. After both call sites change, `readBacklogEffect` (`conduct.ts:117`) has no other caller in `conduct.ts`: its only uses are `:4844` and `:4896`. Delete that import, or `pnpm lint` will flag it.

**2. The "proof" lines leave the passed evidence, and the evidence gets no new wording.** Today a pass returns `['red then green; let through as flaky:', ...proofs]` (`flaky.ts:144`). Each proof is `"<entry>: failed in BaseChecked on <sha>"` or `"<entry>: backlog row …"` (`:102`, `:109`). Without condition 3 there are no proofs. Replace `proofs` with the failing test names, one per line: `red then green; let through as flaky:\n<entry>…`. Nothing parses this string. The finding's `claim` (`flakyClaim`, `flaky.ts:20`) is unchanged, and the backlog row is keyed on that (`flaky.ts:8-9`, *"the same flake on a later attempt must land on the same row"*). The board's `isFlakyFinding` (`flaky.ts:32`) reads `claim`, never `evidence`.

**3. The order of the reads in `flakyPortOf`.** `flaky-port.ts:33` says *"The tests are named first: when they cannot be, nothing else is read."* Keep that guard on what remains: `diffPaths` and `head`. Don't simplify it to reading the diff unconditionally. `flakyVerdict` returns red for unnamed tests before it looks at `diffPaths` (`flaky.ts:84`), so an unconditional read would be a `git diff` nobody uses.

**4. `verifyFlakyPortOf` keeps its loop and changes only the check inside it.** Remove `:92-93` and the `backlog.some(...)` test at `:98-100`. Keep the per-case `findings.push` at `:101-107`, because that is what the action files. The ticket's Fix says the rule is the same on both sides. In practice, condition 2 at `:89` already returns red whenever the script is in the diff, and a ticket's own script always is (`:79-80`, *"A ticket's script is committed in its own diff, so (2) holds for none of its own"*). So the pass branch is reached only for a script this diff did not touch. Rewrite the doc comment at `:75-77` ("the same three conditions … (3) the backlog already names the use case as flaky") to describe two conditions.

## Doc comments that also describe condition 3

These must change with the code, or they will contradict it:

- `flaky.ts:5`: *"the conductor does the reads (the diff's paths, the base's records, the backlog)"*
- `flaky.ts:35` and `:43`: both name "condition 3"; they are deleted with their interfaces.
- `flaky.ts:92`: the condition-3 comment block.

The Done-when grep for *has not failed on the base before* / *has not failed before* catches `flaky.ts:112`, `flaky-port.ts:99` and `flaky-verdict.test.ts:70,73`. It does not catch these comments.

## ADR 0108 §17: do not edit it here

In this worktree, `doc/decisions/0108-a-refusal-buys-a-round.md:432-439` still says *"only when all three hold … (3) that test has failed on the base before"*. The amendment the ticket quotes is commit `93433af5b` (*"0108: red then green on a test outside the diff is flaky the first time too…"*). It is on `main` and not an ancestor of this worktree's `HEAD` (`git merge-base --is-ancestor 93433af5b HEAD` says it is not). It reaches `steven-zhc/studio` when `main` is merged in.

So this ticket's diff must not touch 0108. Writing the same amendment again here would conflict with `93433af5b` on the 18 lines it changed. The code follows the amended text, not the copy in this tree. This is not an ADR contradiction that needs a superseding file: the decision has already been made, and this change follows it.

## The tests

- **`packages/domain/unit/flaky-verdict.test.ts`**
  - The `holds()` fixture at `:20-26` builds `baseRecords: [seenOnBase]`. It loses both fields, and `seenOnBase` and the `BaseRecord` import go.
  - `:70-73` ("is red when the test has not failed on the base before") becomes the ticket's first Done-when: the verdict passes on input that has no history at all, and its findings carry `flakyClaim(ENTRY, COMMAND)`.
  - `:78-80` (a green record proves nothing) and `:86` (a backlog row counts as proof) are deleted.
  - `:92-93` ("is red when a read failed") keeps only its `diffPaths: null` half, and the unnamed-tests case if it has one.
  - `:103-104` passes `baseRecords: records` for another purpose. Read it before deleting it, in case what it asserts (the per-test `failureScenario` slicing) still applies, in which case keep the assertion without that field.
- **`packages/conductor/unit/flaky-port.test.ts`**
  - `:27`, `:32`, `:39` and `:45` exist only for condition 3 and the `store` read; delete them.
  - `:59` ("a backlog or diff read that fails answers red") becomes "a diff read that fails answers red".
  - Add one case: a red then green with no events and no backlog passes, which is the #1696 shape. Also add an assertion that a head read failing is still not a reason for red (`flaky.ts:63`).
- **`packages/conductor/unit/verify-flaky-port.test.ts`**: the cases that build a backlog go. Keep the case where the script is in the diff and comes back red, and add one where the script is outside the diff and passes with one finding per red case.

All of these are unit tests: no store, git or `$HOME` (`flaky-port.test.ts:16` uses an in-memory `read`). `HOME=/nonexistent pnpm test` and `pnpm typecheck` fully cover this change, so `pnpm test:integration` is not needed for it.

## What the log will show

On the next attempt where a test outside the diff goes red then green, the attempt continues instead of stopping. To confirm after a restart, look at that attempt's stream. The `build` step's outcome should carry evidence beginning *"red then green; let through as flaky:"* with no `BaseChecked`/backlog proof line. That attempt should also file one minor finding whose `claim` starts with `flaky: `. A daemon started before the merge keeps the three-condition rule until `lingtai restart`. Check the restart's `ConductorStarted.commit` before reading a stop as a regression.
