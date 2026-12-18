## Design note for #1840: say which commit an acceptance red was observed on

### Where the sha comes from: the log, read the same way for both readers

Read the commit from the attempt's own stream when the brief or the judge's prompt is built. Do not carry it through `SentBack` or `Judging`.

- **`again` reaches `fixRound` by four routes, and only some of them still hold the `build` outcome.**
  - `sentBackTo` has `arrived.outcome` (`packages/conductor/src/run-attempt.ts:3488`).
  - The line-split visits rebuild `again` from `base` and strip `verifyRed` (`run-attempt.ts:3434`, `const { verifyRed: _verifyRed, ...rest } = base`).
  - The account-limit redo writes `printed: null` (`run-attempt.ts:3647`), and its own comment says *"this process has no visit list to read that off, so the continuation carried it"*.
  - A person's grant builds `again` from the wait's criterion, `printed: criterion.printed` (`packages/conductor/src/conduct.ts:2040`). That has no outcome at all.

  The `StepEnded` is on the log on every route.
- **The judge must not get a new key on `Judging`.** `attempt-steps.test.ts:1587` pins its key set to `['evidence', 'findings', 'offering', 'questions', 'when']`. `AcceptanceMaterial` is the place for this: *"Never set by the body — `conduct.ts`'s `judge` fills it, because reading … is IO — so the key set the arrival is held to stays what it was"* (`packages/conductor/src/attempt-steps.ts:369–374`).

**The pure half goes in `packages/domain/src/action.ts`, beside `stoppedByVerify` (`:494`).**
- Add a function from `StepOutcome` to `readonly string[]`.
- It returns `[]` unless `stoppedByVerify(outcome)` is true.
- Otherwise it returns the `onSha` of every `verify` action in that outcome that did not end `NotReached`, with empty values dropped and duplicates removed.
- `attempts.ts:753` already treats `onSha === ''` as unknown, and this follows it.

**The read goes in `conduct.ts`.**
- Find the latest ended visit the same way `lastEndedBuiltByVerify` does (`conduct.ts:935–942`): leave out `proposed`, then pop any trailing `implement`. That `implement` pop is what makes the code-role visit after the cases agent's still find the `build`.
- Read the stream with `store.read(runId)` wrapped in `Effect.result(Effect.tryPromise(...))`, exactly as `attemptVerifyOf` does (`conduct.ts:2681–2684`). That shape is an Effect, so the ratchet stays where it is.
- **A failed read returns `[]`, and `[]` prints no line.**
- This is the same stream `recordPrompt` resolves `onStep` against (`conduct.ts:6500–6502`, `record-prompt.ts:30–52`). So the sha and the evidence reference come from the same `StepEnded`.

`lastEndedBuiltByVerify` is **not** equivalent to "this helper returned something non-empty": a `verify`-stopped `build` whose `onSha` is `''` (unknown) is true for the predicate and `[]` for the helper, and the cut-off fixer's resume needs the predicate's answer (`verifyRed`, `conduct.ts:1798`). Leave it as it is.

The read skips a trailing `conductor:judge` / `conductor:unfixed` signoff as it skips `implement`: the signoff has no `verify` action, and the red a person's grant answers is the `build` before it.

### Fix brief

- **Add an optional `observedOn?: readonly string[]` to `fixBriefParts`' input** (`packages/conductor/src/fix.ts:474`).
- **Render it as its own string part**, right after the header part ("This is fix round N of M …", `fix.ts:578–589`) and before `redo` and the evidence. Never put it in `outputHalf` (`fix.ts:1023`), whose `onStep` part must stay byte-identical to the `StepEnded` value.
- **Omit it when the list is empty.** List each sha shortened to 7 characters. With two shas the line names both.
- **Wiring:** `fixRound` computes the list only when `refusal.on === 'output'` (`conduct.ts:6372–6381`), and only on the fresh-brief branch. The `recordedFix` branch (`conduct.ts:6446–6450`) replays the stored prompt untouched.
- **Pin one sentence in `fix.test.ts`** with a fixed sha. Also assert that no line appears for `[]`, and that the evidence part is still the only `onStep` part.

### Judge

- Add a required `observedOn: readonly string[]` to `AcceptanceMaterial` (`attempt-steps.ts:416`).
- `acceptanceMaterialOf` (`conduct.ts:4371`) fills it with the same read.
- `linesText` prints one line at the top of `## The runs` (`judge-agent.ts:323`), before `material.header`.
- Making the field required lets the compiler find every builder. Today that is two unit fixtures: `a-judge-answers-acceptance-red-by-line.test.ts` and `a-judge-rules-once-more-on-a-dispute.test.ts`.

**The ticket's `onStep` worry does not apply to this prompt.** For `acceptance-red`, `judgeText` returns `linesText(on, on.acceptance)` (`judge-agent.ts:368–374`), and that never uses the evidence argument. So `judgeText(on, EVIDENCE_SLOT).split(EVIDENCE_SLOT)` gives one piece, and `judgePromptParts` returns `[judgePrompt(on)]` (`judge-agent.ts:111–116`), a single plain string. The prompt has no `onStep` part today, and it should not gain one here.

The "reference still matches" Done-when is therefore checked by asserting two things:
- For an `acceptance-red` `Judging` with material, `judgePromptParts` is one string, it contains the sha line, and it equals `judgePrompt`.
- A `red` `Judging` still splits into three parts with the `onStep` part in the middle.

### Edges decided

- **Empty `onSha`, a failed read, or a last visit that was not a `build` stopped by `verify`:** no line in either prompt.
- **The automatic rerun:** if it is a second `verify` result inside the same `build` `StepEnded`, the helper's "every `verify` action" names both shas when they differ. If it is a new `build` visit, that visit is the latest one, and its red is what the brief is about. Which of the two happens is settled by the number of `StepEnded{step:'build'}` events, and their `outcome.actions[plugin=verify].onSha`, after the red. The helper is right either way.
- **Continuation, restart or grant:** the sha is read from the log, so every route gets it with no new carried field.
- **No new event, and no new field on an event.** `SentBack` and `Judging` are unchanged.

### Checks

All of this is reachable at unit level:
- `fix.test.ts` for the brief line.
- A `judge-agent` unit test for the judge line and the parts shape.
- A `packages/domain/unit` test for the helper: a `verify`-stopped `build`, a `run:`-stopped `build`, an empty `onSha`, and two differing shas.

For the wiring, add an assertion to `a-judge-answers-acceptance-red-by-line.test.ts` (unit) that the recorded `RunPrompted` prompt for the judge, and the one for the fix round, carry the sha. That stands in for the integration half.
