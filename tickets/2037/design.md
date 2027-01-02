Design note for #2037: evals feedback on wrong cases

## Where it goes

**`evals/feedback.ts`** holds only the pure parts: the two prompts, the two answer forms, the reader for one case's answer, the reader for the groups, and the sort. Give it a fourth export, `"./feedback": "./feedback.ts"`, in `evals/package.json`, beside `./summary`. `run.ts` already imports `@lingtai/evals/summary` this way (`apps/cli/src/evals/run.ts:36`). Its unit tests go in `evals/unit/`. Those are the tests of the group reader and the group order that *Done when* asks for.

**`apps/cli/src/evals/feedback.ts`** is new and holds the loop. `run.ts` is already 1927 lines. Export one function, `feedbackOf(input): Effect.Effect<Asked, never, Scope.Scope>`. Build it from `adviceOf` (`run.ts:1556-1604`): the same `made` / `progress.begin` / `write` / `signal.aborted` steps, with its own loop that does not go through `recorded`. The comment at `run.ts:1553-1554` gives the reason: "that one tries a failure once more, and two attempts would be four calls". Write it with `Effect.gen` only, with no `async` and no `Effect.run*`. `run.ts` is the listed host edge (`packages/domain/unit/effect-ratchet.test.ts:109`) and this new file is not.

**`run.ts`** changes in four places:

1. **In `toEnd` (`:1331`), keep the prompt of each ordinary case's first wrong run.** Set it where `runs.push` happens (`:1375-1383`), using the same `right` it computes: `r.right && !state.firstFailed`. Do not reuse `sent`, which is the first run's prompt (`:1374`), not the first wrong one's. Return it beside `done`, as `{ done, firstWrong: { prompt, n } | null }`. For a held-out case it is always `null`, set there at the source. That way a held-out prompt never leaves `toEnd`. The filter `done.filter(c => !c.heldOut)` later is a second guard, not the only one.
2. **Call `feedbackOf` after `adviceOf` and before `sealed` (`:1470`).** Call it only where `draft.ended === 'finished'` and some case has `!heldOut && !right`. Otherwise `feedback` is `null` and nothing is made: no model is built, no progress line appears, and no file is written.
3. **Merge the answers in before sealing.** Put each case's feedback onto its record in `result.cases`, and the run's feedback onto the result. Then call `sealed(…, scrub)`, which is a JSON round-trip through `scrub` (`store.ts:137-138`), so the model's text is scrubbed too. Copy `recordsLost` again after the feedback, as the summary already needs (`:1475`).
4. **`realFeedbackModel`** sits beside `realSummaryModel` (`:1658`). Add `makeFeedbackModel?` to `RealDeps` beside `makeSummaryModel?` (`:308`) and wire it at `:1922`. Let `summaryRuntime` (`:1620`) take the system prompt as an argument. Calling it with no argument keeps today's line. `SUMMARY_ENV` (`:1637`) serves both.

## The money limit per call

`runtimeModel` hard-codes `limits: { wallMs: 120_000, usd: 0.5 }` (`apps/cli/src/verify.ts:141`). Add a last optional parameter, `usd = 0.5`, after `reader`. Also add an optional `usd` to `startedModel` (`run.ts:1640`). Only `realFeedbackModel` passes `0.1`. This leaves the exam's launch (`realModel`, `:1655`) and every `verify` caller unchanged, as *Done when* requires.

Do not put the limit on `Model['ask']`'s question. That changes the port's type in `@lingtai/verify` for the sake of a single caller.

## The money aside for feedback and the cap message

Add `FEEDBACK_ASIDE_USD = 0.5` next to `CAP_USD` and `SUMMARY_ASIDE_USD` (`apps/cli/src/evals/ask.ts:10-12`). The ledger becomes:

```
CAP_USD - (full ? SUMMARY_ASIDE_USD : 0) - FEEDBACK_ASIDE_USD
```

That replaces `run.ts:1317`. Give it the aside on a part run too, even where no case ends up wrong: whether the feedback will be asked is unknown until the exam ends.

The cap message at `ask.ts:132` decides today from `ledger.capUsd < CAP_USD` and always names the summary. Change it to name what the money is kept for, summary and feedback or feedback alone, from `full`. The ledger does not know `full`, so pass it in or put the words on the ledger.

The feedback's spending lives in a local variable inside `feedbackOf`. It is never on `ledger`: `ledger.priced` and `ledger.unpriced` feed the exam's `cost`, and the ticket keeps the two apart.

## The clock for the five minutes

Read it through `real.now()` (`RealDeps.now`, `run.ts:251`). Stamp it at the first call. Before every later call, check the stamp against `now() - 300_000`. The `evalsMain` tests in `apps/cli/unit/evals-run.test.ts` can then move their fake `now` forward to test "the five minutes are over". Do not use `Clock`/`TestClock`: the rest of `realRun` reads `real.now()` already (`:1424`).

## How a call fails

Sort a failed call by its `failure` string, the way `ask.ts:76-79` does. Where it `startsWith('out-of-usd')`, do not try again, and the case's `why` is `failed`. An answer with `failure === null` that the reader rejects counts as not usable and is tried once more.

Pass `misfit: 'end'` as the summary does (`run.ts:1585`). `runtimeModel` then repairs a schema misfit inside the one call (`verify.ts:144`), and that repair is not a second try of ours.

## Ctrl+C

`onCtrlC` is taken off the signal when the exam ends (`run.ts:1407`). After that, a Ctrl+C only sets `deps.signal.aborted`. `feedbackOf` checks that flag before each call and passes `signal` into each `ask`, as `adviceOf` does (`:1577`, `:1583`, `:1597`). A Ctrl+C during the summary therefore reaches the feedback already aborted: it asks nothing, and every case it would have asked about is `stopped`. This matches the ticket's "Ctrl+C came before its feedback was there".

A call that the signal cut short comes back as a failure, not as an interrupt. `runtimeModel` re-raises only pure interrupts (`verify.ts:148`). So classify it by checking `signal.aborted` after the call: `stopped` if set, otherwise `failed`.

## What is saved, and reading older results

Put the new optional fields on `CaseRecord` and `RunResult` in `store.ts`. Keep `format: 2` (`store.ts:56`, `:174`). The reader (`store.ts:329-360`) must accept a result with both fields missing, and the report and screen read a missing field as `null`.

`--against` prints a saved result through `reportOf`, so it shows the feedback with no change of its own.

## What no unit test can reach

Whether the real Sonnet launch answers these forms shows only in a paid run, and the agent does not start one. The unit test that stands in for it is an `evalsMain` test with a fake `makeFeedbackModel`. It must check that the feedback is asked after the summary: the fake records the order of calls, and the summary's fake is asked first.

## Documents

ADR 0133 is edited in place, in both `doc/decisions/` and `doc/decisions/zh/`, at the sections the ticket names. §6's sentence on a unit test stays and stays about graders. §6 also gains the field order `reason`, then `feedback` where there is one, then the conclusion, for every answer a model gives. This adds to the accepted decision and contradicts none of it.
