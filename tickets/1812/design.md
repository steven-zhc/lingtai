# Design note for #1812: send a person's answer about the cases to the cases agent

## Where the target lives and how it is read

**Schema.** Do not touch `TriageQuestion` (`packages/domain/src/triage.ts:57-65`). Give the private `UndecidedQuestion` in `packages/domain/src/wait.ts:1146-1149` its own question schema. It has the same shape as `TriageQuestion`, except that each answer is `{ id, text, target?: 'cases' | 'implement' }`. Keep it structurally assignable to `TriageQuestion`, so `triageAnswersText` (`resolve-wait.ts:502`) and `askedText` read it unchanged.

That const is also the judge's cause (`wait.ts:1246`, `JUDGE_CAUSES`). Leave it shared. The judge's prompt (`judge-agent.ts:226`) does not mention the field. A target that arrives anyway is honoured the same way, because it is still a person choosing a change to the cases.

Rollback hazard: an older daemon parses this strict schema and will refuse a `target` it does not know. A restart onto older code after this lands would make such `WaitTriaged` rows unreadable. Say so in the commit body.

**One function decides who acts.** Add `answerTargetsOf(reason, triage, answers)` next to `answerStepOf` (`wait.ts:708`). It returns `{ cases: boolean, implement: boolean }`, and it mirrors the order `resolve-wait.ts:489-493` uses to pick the questions:

- **The wait has questions of its own** (`AgentQuestion`, or `InputNeeded`): `implement` only. The implementer's questions never carry a target, as the ticket's Watch out requires.
- **A missing index** takes the recommended answer, and with it that answer's target, as `wait.ts:308-311` says for picks.
- **`{ own: … }` picks** (`TriagePick`, `triage.ts:166`) have no answer and so no target. They count as `implement`. This is my decision: a free-text answer is not something triage classified.
- **No target, or an old `TriageResult`**: `implement`.

**Continuation.** `conduct.ts:1742-1765` computes the target from `approvedWait.resolution.answers` and the wait's `triage.result`. Both come from the log (`WaitResolved` and `WaitTriaged`), so a restart recomputes the same answer. Carry it on the `answered` option (`run-attempt.ts:1086`), for example `answered.cases: true` and `answered.implementToo: boolean`. Add no new event: the answer key and the picks are already on `WaitResolved.answers` (`resolve-wait.ts:529`).

## The first test: what `again` is today

Pin `again` before changing anything. I read it as `null` on an answered continuation, for three reasons:

- The `AnswerQuestions` branch sets `cutOffFor = null` (`conduct.ts:1755`). So `released.rerun.for` is null, and `options.from.redo` is never set (`conduct.ts:6779`).
- `grant` is `undefined` (`conduct.ts:1768`).
- `sentBackTo` returns `null` on an empty visit list (`run-attempt.ts:3120`).

So the round-guard at `run-attempt.ts:3307-3311` never fires. The cases agent then runs beside the implementer in first-writing mode, even when the question was asked from inside a fix round. Write the test for exactly that, and correct this note's reading if the test disagrees.

## The cases-only visit

**Filter the actions.** Where `pipelineActions` is filtered (`run-attempt.ts:3330-3334`), add the inverse rule. When `firstVisitOfFrom && options.from.answered?.cases`, keep only `action.kind === 'acceptance'`. The implementer is the default work action added by `casesBesideTheImplementer` (`conduct.ts:5530-5535`), so filtering it out means no implementer is dispatched and `decideImplementOutcome` never runs. That is the "no fixer run is recorded" test.

**The acceptance action's branch.** In `acceptance-action.ts`, add a third branch beside the `verifyRed` review (`:695`). Read it from the context, not from `again`, because review mode is keyed on `again.verifyRed`. The branch:

- **Asks `whoWrote` first.** On `a-person`, it pays no agent and returns the "not applied" result described below, with *a person wrote them, and they are the specification*. This mirrors `:552-554`.
- **Has its own prompt.** Add `casesAnsweredText(issue, current, section)` next to `casesReviewText` (`:434`). Its content:
  - A person answered a question about these cases.
  - Here is the section, quoted between its markers.
  - Change the cases to the answer.
  - Each edit's `quote` is a sentence of that answer.
  - `stand` is not an answer here.

  The prompt says nothing about a failing step, a fixer or `printed`.
- **Keeps the answer format.** Use `ANSWER_SCHEMAS.casesReview()` and `casesReviewOf` unchanged, and refuse `stand` in code. A schema without `stand` would push a model that disagrees into making up edits.
- **Quotes the answer, not the body.** Call `applyEdits(current, edits, section)`, where `section` is the `lingtai:answer <key>` section taken from `issue.body`. The ticket says the answer binds, so every changed line must cite it. A quote found elsewhere in the body is refused. This is my decision: the stricter of the two readings, and the one the Done-when's test names.
- **Retries once, as the review does.** Use the same send-back on a parse or check refusal (`:792-858`).

**Possible zero-use-case result.** #1809's answer (c) may remove every browser case. Find out what `parseAgainst` does with zero use cases before relying on it. If it refuses, that refusal surfaces through the "not applied" wait. Do not loosen the parser in this ticket.

## The commit's subject

Do **not** reuse `casesRoundSubject(issue, round)` (`case-review.ts:34`). `makeRoundChange` (`keep-port.ts:91`) finds a #1714 round by that exact subject. Reusing it would make a later `verifyRed` review in the same round treat this commit as its own.

Give the commit its own subject, `${acceptanceSubject(issue)}, answered <waitId>`, and add it to `isAcceptanceSubject` (`keep-port.ts:132-136`). If it is not accepted there, two things break:

- `makeWhoWrote` (#1811, `keep-port.ts:155-176`) would call the new blob `a-person`, and every later run would treat the cases as a person's.
- `changedFilesBesidesOurs` would stop exempting the commit.

**Restart between the commit and `StepEnded`.** Add a lookup like `roundChange` (`acceptance-action.ts:518-520`), keyed on the wait id. If it finds the commit, the action records the edits and passes without paying an agent. Without that lookup, a process that dies there reruns the agent on cases that already match the answer. The agent then answers `stand`, which is refused, and the person waits for nothing.

Keep committing through `keepEdits`'s `whoWrote` re-check (`:716-726`). On this branch an `a-person` result there gives "not applied", not `stands`.

## A refusal is a wait of its own

The review branch's `stands(...)` is `verdict: 'passed'` (`:697-703`). That is wrong here. A `failed` at `implement` buys a fix round, which is the loop back to the implementer that the ticket forbids.

Add a `WaitReason`, for example `AnswerNotApplied { run, waitId, why }`. `waitId` is the answered wait. `why` covers three cases: `stand`, an unusable reply, and cases written by a person. Map it in `attempt-next.ts`, beside the #1714 `reviewed` → `FixerDisagrees` mapping at `:207`, from a new field on the acceptance result. Its rules:

- **Offer**: `EditBodyAndStartNewAttempt`, `StartNewAttempt`, `Close`.
- **Asks**: return it in `triagedAsk`'s early `null` (`wait.ts:691`). Then it spends no `personAsks` and offers no `AnswerQuestions`.
- **Answer step**: `answerStepOf` returns `null` for it.

This bumps the ticket codec's version (`ticket-codec.ts:202` is the pattern). `pnpm typecheck` lists every exhaustive switch that has to name it: `wait-words.ts`, `report.ts`, `tableResolutions`, `stepNamedBy`, and the board's copy.

## Mixed answers: two visits, never one

Run the cases agent alone, and then the implementer alone as a second `implement` visit, in the same walk. Do it as two visits and not as two actions in one pipeline: the implementer's guard against editing the cases (`implement-outcome.ts:315-326`) measures from `answered.startedAt`, which is the asking step's start (`conduct.ts:1762-1763`). The cases commit therefore falls inside that range. It is exempt only if `proposedHeadsIn` (`events.ts:1576`, which reads `RunProposedCompletion.headSha`) already holds its head.

So the cases visit must end, and append the event that records its head, before the implementer starts. **Check that a cases-only visit appends `RunProposedCompletion`.** I did not confirm it. If it does not, the implementer is refused for a commit it did not make.

**Rules for the second visit:**

- **Implementer only.** Filter the acceptance action out explicitly. That visit has `again === null` (it was not routed from `proposed`, `run-attempt.ts:3120-3122`), so the existing round-filter would let the cases agent run again in first-writing mode.
- **Its brief carries the answered paragraph.**
- **No `stepRedos`.** Do not route it through `redoStep` (`run-attempt.ts:1860`), which emits `StepRedone` and spends a redo.

## Prompt wording on every answered continuation

`redoParagraph` (`action.ts:1876-1878`) says *"You stopped this step to ask a person"* to whoever gets it. Give it a variant for an agent that did not ask: *a person answered a question about this ticket; the answers are in …*. Use that variant at `acceptance-action.ts:871` and `:878`. The cases agent still runs beside the implementer in first-writing mode on an `implement`-only answer (`again === null`, as above), and its prompt must stop saying it asked. The cases route has its own prompt and does not use `redoParagraph`.

## Triage's prompt

Add one rule to the list at `packages/conductor/src/triage.ts:175-180`, next to the cases-file rule:

- An answer that changes `tickets/<n>/cases.md` (dropping, adding or rewording a case) carries `"target": "cases"`.
- Any other answer carries `"implement"` or leaves the field out.

Also show the field in `ANSWER_SHAPE` (`:91`).

## The ADR

This adds a route to 0132 §7 ("Red: both agents run again …") and contradicts nothing in it. Under this repository's rule (one ADR per topic from 0100, and a change is an edit to that topic's ADR), it is a bullet appended to §7, not a new file. The bullet says:

- A person's answer that changes the cases is applied by the cases agent alone.
- Its edits quote the answer.
- It is committed as `…, answered <waitId>`.
- `stand` is refused there.

## Checks

Unit tests can cover every claim. The integration half is not needed:

- **`answerTargetsOf`**: all five reading rules.
- **The `again` pin**: with `from.answered` set and an earlier fix round.
- **The cases-only `pipelineActions` list.**
- **`casesAnsweredText`**: its text.
- **`applyEdits`**: it accepts a quote from the section and refuses a quote that appears only elsewhere in the body.
- **`stand`**: it gives the new wait reason.
- **`isAcceptanceSubject`**: it accepts the new subject, and `makeWhoWrote` then answers `ours`.
- **`redoParagraph`**: the beside-variant does not say "you stopped".

The two-visit ordering for mixed answers runs through `runAttempt` and `conduct`. Test it at the `conductor/unit` level with a memory store, and assert that the order of the `StepStarted` and `RunProposedCompletion` events puts the cases head first.
