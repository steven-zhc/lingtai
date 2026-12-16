# #1824: design note for `acceptance-red`

## The shape

The change makes two decisions: a new proposal variant, and one predicate that the proposal and all three `verifyRed` sites read.

### 1. `AcceptanceRed` is a new proposal variant, not a field on `BuildRed`

The router finds a reason from the proposal's tag alone. `judgeWhenOfTag(tag: StoredProposal['_tag'])` (`packages/domain/src/proposal.ts:61`) maps `BuildRed` to `'red'` at `:63-64`, and `whenOf` in `packages/conductor/src/proposed-route.ts:52-53` and the board's `judgeVerdicts` in `apps/board/src/lib/progress.ts:397` both call it with `proposal._tag` only. A flag on `BuildRed` could not reach either of them, so the change needs a new variant.

- Add `AcceptanceRed = z.object({ _tag: z.literal('AcceptanceRed'), output: z.string() })` beside `BuildRed` (`proposal.ts:103`). It carries the same payload, so every renderer has the same `output` to quote.
- Register it everywhere `BuildRed` is registered in that file: the union (`:327`), the field list (`:355`), the stored/partial schema (`:377`) and the switch at `:419`.
- Add `'acceptance-red'` to `JudgeWhen` (`:27-43`). Map `case 'AcceptanceRed': return 'acceptance-red'`.
- Old `BuildRed` events from a red `verify:` are not touched. They keep the tag `BuildRed`, so they keep meaning `red`. That covers the ticket's *the log* edge without any read-side special case. `StoredJudgeWhen` (`:53`) spreads `JudgeWhen.options`, so it picks up the new value without an edit.
- Update the `JudgeWhen` comment (*"The fifteen reasons"*, `:23`) and the one on `WHEN_ROWS` (*"a fifteenth reason does not compile"*, `packages/conductor/src/judge-agent.ts:164`) to sixteen.

### 2. One predicate, read off the step outcome, decides both the proposal and `verifyRed`

Today the same test is written twice:

- `packages/conductor/src/run-attempt.ts:3195-3200`: `arrived.step === 'build' && … decidingAction(arrived.outcome)?.plugin === 'verify'`
- `packages/conductor/src/conduct.ts:914-920`, `lastEndedBuiltByVerify`: `last.step === 'build' && decidingAction(last)?.plugin === 'verify'`

**The decision:** add `stoppedByVerify(outcome: StepOutcome): boolean` to `packages/domain/src/action.ts`, beside `decidingAction` (`:474`). It returns `outcome.step === 'build' && decidingAction(outcome)?.plugin === 'verify'`. Three places call it:

1. **`nextOf`, to choose the proposal.**
   - `fellShortAs` already holds the deciding action (`packages/domain/src/attempt-next.ts:225-243`), and `verdictFellShort` hands `verdictRefusedAs` only `action.name` (`:249`).
   - Pass the plugin as well, or the predicate's answer. The `build` cell at `:484-485` then returns `AcceptanceRed` where the deciding action is `verify`, and `BuildRed` otherwise.
   - Only a `Completed` verdict reaches that cell. A `verify` that returns `EnvironmentFailed` still becomes `environment` (`:253-256`). That is what 0108 §18 says: *"a seed that ran and did not take is `acceptance-red`"*, and an environment that did not start is `environment`.
2. **`run-attempt.ts:3195`**: replace the inline condition with the predicate. Keep the `step === 'implement' && arrived !== undefined && arrived.outcome !== undefined` guards around it.
3. **`conduct.ts:914`**: `lastEndedBuiltByVerify` keeps its pop-the-`implement`-tail logic (`:917-918`) and calls the predicate for its last line.

**Why `verifyRed` reads the outcome and not the new tag.** A run released before the restart has a `BuildRed` on its log for what was a `verify:` red. Suppose `verifyRed` were derived from `proposal._tag === 'AcceptanceRed'`. A cut-off fixer resumed onto the new code would then read `false` at `conduct.ts:1719`. The cases agent would be filtered out at `run-attempt.ts:3374` (`again.verifyRed !== true && action.kind === 'acceptance'`). That loses the cases agent's review, which is exactly the trap the ticket warns about. The step outcome reads the same before and after this change, so deriving from it is correct for old and new runs alike. It is also the only way the three sites agree by construction rather than by care.

The carriers are not renamed. `verifyRed` stays the field on the `again` object (`run-attempt.ts:1078`), on `ActionContext.again` (`packages/actions/src/action.ts:560`), on the released `rerun` (`conduct.ts:1720`, `:6817-6818`) and on `redo` (`run-attempt.ts:3359`). The released continuation is written down and read back across a restart, and a rename would make a continuation written by the old daemon carry a field the new one ignores. A rename is a separate ticket if anyone wants one.

### 3. The built-in and the round

- **`BUILT_IN_FOR`** (`packages/domain/src/failure/respond.ts:914`): add `'acceptance-red': 'same-worktree'`. Comment it with 0108 §18's own words: *"A declared judge, line by line (§25); where none is declared, as `red`"*.
- **`offerFor`'s switch** (`respond.ts:723-731`): `case 'AcceptanceRed':` takes the same `round('fix-lines', 'implement', proposal.output.trim() !== '')` as `BuildRed`. That makes it spend `refusalFixes` with no new bound. The switch's `never` default (*"a new `Proposal` variant left without a cell here is a `tsc` error"*, `:721-722`) makes sure this case is not forgotten.
- **`brief` tickets:** `fixRoundsLeft` is counted from rounds, not from the tag (`run-attempt.ts:1760-1761`). A brief ticket's acceptance therefore still lands red after its rounds, exactly as today.

### 4. Where `AcceptanceRed` must follow `BuildRed`, and where it must not

`tsc` names the exhaustive switches. These are the ones it will **not** name, or where the right answer is not "copy `BuildRed`":

- **`sandboxRefusedOr`** (`attempt-next.ts:452-458`): add `AcceptanceRed` to the four tags that a refused host turns into `SandboxRefused`. Otherwise a `verify:` whose browser was blocked by the sandbox would buy a fix round that no agent can win.
- **`KIND_OF_PROPOSAL`** (`packages/domain/src/problems.ts:83-93`) is a `Record<string, …>`, so `tsc` will not catch a missing entry. Add `AcceptanceRed: 'build'`; without it the problem lands in `'other'` (`:98`).
- **The `baseIsRed` gate** (`run-attempt.ts:1993-1998`) stays `proposal._tag === 'BuildRed'` and does not take `AcceptanceRed`. `verify-action.ts:22-23` says why: *"cases are red on the base by design — `baseIsRed` answers *not a run: action in the recipe* for a `verify:`"*. Today that question is asked and answered `notRed`; afterwards it is not asked. The route that follows is the same either way. Whether the old `notRed` was written to the log only matters if a test asserts it, and the implementer will see that test go red.
- **Words a person reads:** `wait-words.ts:258` (`case 'BuildRed'`) and the `BuildRed` cases in `packages/domain/src/wait.ts` (`:415`, `:556`, `:823`, `:903`). Each gets an `AcceptanceRed` case. Where the case produces a sentence, the sentence says that the ticket's **acceptance cases** were red, not that the build was. The same flow is fine, but the words must not be copied from `BuildRed`.
- **`WHEN_ROWS`** (`judge-agent.ts:165`): give `'acceptance-red'` the shared `REFUSED_ROW`, with a comment that the line-by-line row is the next ticket's.
  - `REFUSED_ROW` is the generic *"a step refused, and said what it did"* row (`:120`) used by thirteen reasons. It is not `red`'s own words.
  - The ticket's *"words of its own, never a copy of `red`'s"* is satisfied for every table a person reads.
  - The `WhenRow` is what a judge is **asked**, and 0108 §25's four causes and per-line evidence are out of scope here (*"What a judge answers for it is the next ticket"*).
  - Until that ticket lands, the row is used only if somebody declares a judge at `acceptance-red`, and the conducting recipe declares none.
- **Comments that become false:** `verify-action.ts:10` (*"Red is `failed`, which at `build` is `BuildRed`"*) and the 0108 *Not built yet* bullet (`doc/decisions/0108-a-refusal-buys-a-round.md:782-787`, *"today a red `verify:` is `red` with a `verifyRed` flag"*).
  - Change the bullet to say that the reason is built and the judge and its causes are not.
  - This records progress on an accepted decision and does not change it. 0108 §6, §18 and §25 already say `acceptance-red` and *"where none is declared it is answered as `red` is"*, so nothing here contradicts an ADR and no superseding file is needed.

### 5. The recipe

There is nothing to write. `NamedJudgeWhen` pipes into `JudgeWhen` (`packages/recipe/src/recipe.ts:1273-1285`), and a judge's `when:` is `NamedJudgeWhen` (`:1408`). Adding the enum value is what makes `when: acceptance-red` resolve. A daemon running the old code refuses it: *code, restart, paste*, as the ticket says.

## Tests (unit, all inside `pnpm test`)

- **`packages/domain/unit/attempt-next.test.ts`**: a `build` outcome whose deciding action is `plugin: 'verify'` with a refusing `Completed` verdict proposes `AcceptanceRed`. A `run:` deciding action proposes `BuildRed`. A `verify` deciding action with `sandbox.refused` proposes `SandboxRefused`. `packages/domain/unit/environment-failed.test.ts:17` already builds a `plugin: 'verify'` outcome to copy.
- **`judgeWhenOfTag` and `BUILT_IN_FOR`:** `AcceptanceRed` → `'acceptance-red'` → `'same-worktree'`. In `packages/domain/unit/routing.test.ts`, `offerFor(acceptanceRed, …)` offers the same `fix-lines` that `BuildRed` does (copy its fixtures at `:68-69`, `:168-180`).
- **`packages/conductor/unit/last-ended-built-by-verify.test.ts`:** keep it green unchanged. That it passes without edits is the evidence that the cut-off-fixer path still agrees.
- **`packages/conductor/unit/run-attempt.test.ts`:** its #1714 cases (search `verifyRed`) must still show the cases agent running after the fixer.
  - Add one case where the stored proposal is an old `BuildRed` but the `build` outcome's deciding action is `verify`. `verifyRed` must still be set. That is the old-log case, as a unit claim.
  - Fixtures there that expect `BuildRed` from a `verify` red become `AcceptanceRed`. Change the expectation, not the predicate.
- **Recipe:** a recipe with `judge: … when: acceptance-red` at `proposed` resolves. `packages/conductor/unit/step-matrix.test.ts` or the recipe package's unit tests for `NamedJudgeWhen` are the place.

The end-to-end claim, *a real conducted pass with a red `verify:` and no judge buys the same round*, is only exercised by the integration half, which nothing can run before the merge. The unit claims above stand in for it:

- `nextOf` proposes `AcceptanceRed`.
- `offerFor` offers `fix-lines` for it.
- `BUILT_IN_FOR` answers `same-worktree`.
- `verifyRed` comes from the outcome.

On the log, the `StepEnded` for `proposed` carries the route's offer, and its `proposal._tag` should read `AcceptanceRed` for a `verify:` red after this change. The resumed `implement` visit's actions include the `acceptance` kind. Those two fields settle it after the merge.

## Edges the ticket leaves open, decided

- **Restart halfway** (a fixer released by the old daemon, resumed by the new one): covered by §2. `verifyRed` is derived from the outcome, which does not change.
- **A proposal routed by the old daemon and replayed by the new one:** the stored tag is `BuildRed`, it replays as `red`, and the offer is identical. Nothing needs migrating.
- **Two runs at once, pause, a stale page, a retry:** none applies. The change is a pure mapping inside one pass's routing and adds no state.
- **An unknown value:** a `StepOutcome` with no deciding action (`decidingAction` → `null`) is not `verify`, so it stays `BuildRed`, as today.
- **Cost to later changes:** the next ticket replaces `REFUSED_ROW` for `acceptance-red` and adds the judge's causes. Nothing in this shape has to be undone for that.
