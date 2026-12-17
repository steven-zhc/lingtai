# #1830 design: restore the owed flaky run on every resume path

## Where the bug is today

The `AnswerQuestions` continuation is a plain `implement` visit. A split round's visits are rebuilt only from `options.from.redo.lineRound` (`run-attempt.ts:2473`). An answered continuation has no `redo`, so `lineVisits` stays empty and `lineVisit` is `null` (`run-attempt.ts:2745`). As a result its `StepStarted` is written without `lineRound` (`run-attempt.ts:2819`: `...(lineVisit === null ? {} : { lineRound: … })`).

The two resume paths after it then read nothing:

- **Account release.** It calls `lineRoundResumedAt(cutOffFor.step, releasedEvents, …)` (`conduct.ts:1770`). That calls `lineRoundOf` → `lineRoundStartedOf`, which returns the `lineRound` of the **latest** `implement` `StepStarted`, or `null` (`packages/domain/src/attempt.ts:899`: `if (d.step === 'implement') return d.lineRound ?? null`). The latest one is the answered visit, so it returns `null`.
- **`RedoStep`.** Same read (`conduct.ts:1882`), same `null`.

With no `redo.lineRound`, `acceptanceOnceNext` is never set (`run-attempt.ts:2488`). `flakyOwed` exists only on `answered` (`conduct.ts:1829`, consumed at `run-attempt.ts:2490`). So the resumed build reaches `verify-action.ts:360` with `acceptanceOnce` unset and runs the two-environment ladder again.

`flakyOwedOf` already gives the right answer for this log. It reads past `implement` visits that have no `lineRound` and stops at a `build` (`attempt.ts:909–917`): *"A fixer that asked a question and was answered began a visit of its own, with no `lineRound`, so the answer is read past it."* No new read is needed. The problem is only that two of the call sites never ask it.

## The decision: restore at the resume sites, do not write `lineRound` on the answered visit

The ticket offers two fixes. Use the second: restore the state through the same read at every resume site. Do not write `lineRound` on the answered continuation's `StepStarted`. Three reasons:

1. **`lineRound` on a `StepStarted` means "this visit was one of the split round's line visits, owned by `role`".** `lineRoundStartedOf` reads it that way (`attempt.ts:888`: *"the cut-off visit where a stop interrupted it"*). A release would then rebuild `lineVisits` from it (`run-attempt.ts:2474–2484`). The resumed fixer would get the line brief (`reaching.context.lineRound.again`, `run-attempt.ts:3499`) instead of the brief built from the answered body (`run-attempt.ts:1096`: *"the brief is built fresh, from the body that now holds the answers"*). That changes what the agent is told.
2. Writing it would also break the reasoning in `flakyOwedOf`'s comment, which relies on answered visits carrying no `lineRound`. That comment is the fix for the "two answered questions in a row" edge.
3. A fact written on one event protects only the paths that read that event. The point of this ticket is that every resume path must ask.

## Shape

**Move `flakyOwed` from `answered` to the top of the continuation, and from `from.answered` to `from` itself.**

- **In `conduct.ts`:** each of the continuation's four `return { … }` sites sets `flakyOwed: step === 'implement' && flakyOwedOf(<that site's run events>)`. The sites are:
  - base-red at `conduct.ts:1641`
  - release at `:1723`
  - `RedoStep`/`AnswerQuestions` at `:1844`
  - the grant continuation at `:1985`

  Use the step each site resumes at: `cause.step` for the release, `step` for the person's path. Remove the field from `answered` (`conduct.ts:1829`).
- **Make it a required `boolean`, and make the mapping prove it.** The continuation type is the inferred union of those four returns, and **an inferred union does not make a field required**: a return site that leaves `flakyOwed` out types it `flakyOwed?: undefined` in the union, and a truthiness check on it compiles (a TypeScript probe over the same `Effect.gen` return pattern did, with no diagnostic). So the mapping (`conduct.ts:6972`, beside `answered`) reads `continuation.flakyOwed satisfies boolean`: `boolean | undefined` does not satisfy `boolean`, and `tsc` refuses the line when any return site, including a fifth resume path added later, leaves the field out. Checked by deleting one site's line: `TS1360: Type 'boolean | undefined' does not satisfy the expected type 'boolean'`. That is what stops this coming back.
- **In `run-attempt.ts`:** the `from` type (`run-attempt.ts:1007`) gains `flakyOwed?: true`. Line 2490 becomes `if (options.from?.flakyOwed === true) acceptanceOnceNext = true`. Remove `answered.flakyOwed` (`run-attempt.ts:1108`).
- **Keep the existing `lineRound`-derived assignment at `:2488`.** It still does real work when the cut-off visit is a split visit, where it rebuilds the visits. When both sources are present they agree.
- **Leave `lineRoundResumedAt` and `redo.lineRound` alone.** They restore which visits are owed, which this ticket does not change. Only the one-run flag is shared across paths.

No new event, no new field on the log, and no reducer change. `flakyOwed` stays derived from `StepStarted.step` and `StepStarted.lineRound`, which are already on the log. So a daemon restarted between the stop and the resume reads the same answer.

## Edges, decided

- **The release's `rerun.for` is `null`** (`conduct.ts:1771`): for example a pending prompt (`:1706`), or a cut-off call for another step (`:1703`). Today this path loses the flag even without a question. With `flakyOwed` at the top level it is carried whether or not there is a `redo`. This is a reason to put it outside `rerun`, not inside.
- **Before #1825 / no split in flight / two answered questions:** `flakyOwedOf` returns `false`, `false`, and `true` respectively (`attempt.ts:909–917`). Nothing new to decide.
- **The resumed visit's `build` has already begun:** `flakyOwedOf` returns `false` at the first `build` `StepStarted` (`attempt.ts:914`). Inside the run, `acceptanceOnceNext` is cleared on the next `build` visit (`run-attempt.ts:1801`).
- **Base-red and grant continuations:** they get the same read rather than a hard-coded `false`. Whether a person's grant can follow a split `implement` before its `build` is settled by the log (`StepStarted` order on the run stream), not by reasoning. The read is right either way.

## Tests

- **Read level** (`packages/conductor/unit/a-split-round-is-read-back-from-the-log.test.ts`): the log [`build` red, `implement` with a flaky `lineRound`, answered `implement` with none]. This is what the release and `RedoStep` sites see. Assert `flakyOwedOf` is `true` and `lineRoundResumedAt('implement', …)` is `{}`. That pins exactly what #1825's reviewer reproduced.
- **Probe** (`packages/conductor/unit/run-attempt.test.ts`, beside the two #1825 tests at `:5163` and `:5209`): build the real verify action with `makeVerifyAction(spec, deps)` (`packages/actions/src/verify-action.ts:206`), with a stub `VerifyMachine` that is always red and counts its calls. Follow the stubs in `packages/actions/unit/verify-action-flaky-rerun.test.ts`. Write one `it.each` over the two resumes, with `from` built from a log of [the refused build, the split visit with a flaky line, the visit an answer began] by the same two reads `conduct.ts` makes (`flakyOwedOf`, `lineRoundResumedAt`), plus a control that restores nothing and sees two environments:
  - release: `why: "the account's limit cut it off"`
  - `RedoStep`: `why: 'a person asked to redo it'`

  Assert the machine runs **once** (one environment, not two) and the judge's next `offering` has no `build`.
- **The gap a person must know about.** Neither unit test executes the mapping at `conduct.ts:6972` or the four return sites. The whole-conductor harness (`packages/conductor/test/one-attempt.ts`) has no verify machine to inject. The `satisfies boolean` check is the stand-in for those lines: a site that drops the field fails `pnpm typecheck`. It does not catch a site that sets it to the wrong value. Do not add a `pnpm test:integration` case for it: nothing can run that before the merge.

`pnpm typecheck` and `pnpm test` are the checks. The change adds no `async` function and no `Effect.run*`, so `effect-ratchet.baseline.json` does not move.
