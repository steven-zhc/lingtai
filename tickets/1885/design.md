---

# #1885: design note

## Line numbers have moved since the ticket was written

Use these current lines in `packages/actions/src/acceptance-action.ts`:

- The form check `checkCases`: `:805-911`. The interrupt pass-through is at `:863-866`.
- The rewrite path: `:951-1317`. The retry send-back is at `:1230-1314`. `stand` after a send-back is at `:1279-1289`.
- First writing: `:1319-1522`. The send-back prompt is at `:1396-1412`, and the "twice wrote" failures are at `:1426-1460`.
- The success evidence is at `:1511-1518`. `changed()` is at `:1000-1012`, and `keepEdits` is at `:1014-1050`.

## Where the pieces go

**The extractor goes in domain, beside `doneWhenItems`.**

- Add `useCasesOf(body): { title: string; text: string }[] | null` in a new `packages/domain/src/use-cases.ts`, exported from the index. `packages/domain/src/done-when.ts:25` is the precedent. Its header says *"parsed in one place (0108 §21) … between the `## Done when` heading and the next `## ` heading"*.
- Match the heading with the same regex as `hasUseCases` (`packages/conductor/src/labels.ts:95-97`, *"a `###` heading or an indented example is not one"*).
- The section ends at the next `## ` heading or at a `<!-- lingtai:answer` marker, whichever comes first. A person's answer is spliced into the body between those markers (`case-review.ts:71-79`), and it is not use-case text.
- Return `null` for a missing section, and also for a section with no `###` entry. Either way there is no call.
- Read it from `issue.body` (the ticket as it is now), never from `deps.brief`.
- Leave `hasUseCases` where it is. Moving it is not this ticket.

**The schema goes in domain.**

- Add `ANSWER_SCHEMAS.coverage` in `packages/domain/src/answer-schemas.ts`, next to `casesCheck` at `:130`.
- Shape: `{ useCases: [{ title, claims: [{ claim, lines: int[] }] }] }`, with every field required and `additionalProperties: false`, as the other schemas have.

**The prompt goes in actions.**

- Put `coveragePrompt(useCases, numberedCases)` in `acceptance-action.ts`. It does not belong in `@lingtai/verify`: `casesCheckPrompt` lives there only because `lingtai verify run` asks the same question (`:445-449`), and coverage never runs there.
- The prompt must say three things:
  - a `look:` counts as checking a claim;
  - a `given:` sets up state and checks nothing;
  - each claim is copied word for word from its use case's text.

**The call is `coverCases`, a sibling of `checkCases`, defined just after it.**

- Copy the call's structure from `:842-866`:
  - same `model: deps.checkModel`;
  - same sandbox;
  - `outputSchema: ANSWER_SCHEMAS.coverage()`;
  - `limits: { wallMs: 120_000, usd: 0.5 }`;
  - the same `catchCause`, so an interrupt fails through and anything else becomes `noRun`.
- It returns either `{ ok: true, uncovered: Refusal[], spent }` or `{ ok: false, why, spent }`.
- The caller adds `spent` with `addSpent` (`:948`), the same way it does for the form check.

**Reading the answer is the code's job, not the model's.**

- A claim counts only if `quoteInBody(thatUseCase.text, claim)` (`case-review.ts:84`) finds it in its own use case. Otherwise it is dropped.
- A listed line counts only if it is the line of a step in the parsed cases whose kind is not `given`. Step kinds are in `packages/verify/src/cases.ts:20-26`.
- So the *given-only* edge is enforced in code, not left to the prompt.
- A claim with no counting line becomes a `Refusal`: `{ line: null, text: claim, reason: <the ticket's reason> }`.
- `refusalsText` (`:424-431`) already prints `line: null` as *"the cases"*.
- If the answer cannot be read at all, the result is `ok: false`.

**One function builds the note: `coverageNote(useCases, result): string | null`.**

- When claims are uncovered, it gives one line per claim, in the form `use case "<title>": "<claim>" has no step`.
- When the call failed, it gives one line: `the coverage check could not run: <why>`.
- When nothing is uncovered, it gives nothing.
- Add it to the evidence of every result that commits, through `boundedEvidence` (`packages/actions/src/command.ts:239`). Concretely:
  - the first-writing success at `:1511`;
  - `changed()` at `:1006`. `keepEdits` gets a `note` parameter and passes it on, because every commit on the review and answer paths goes through it.
- Do not reuse the `sentBack` clause at `:1514-1516` for coverage. It prints `r.line`, and coverage refusals carry `null`. Coverage gets its own clause, *"coverage sent back N claim(s)"*.

## The non-obvious decision: a coverage send-back can never make the outcome worse than the first answer

The first answer passed. The ticket states this rule for the rewrite path (*"anything but a passing change commits the first edits"*). This design applies the same rule to first writing, because the ticket names only the form-refusal case there.

The one exception is an interrupt, which still fails through: nothing is committed.

**First writing**

- Today, any second answer other than a pass returns early: did not finish (`:1415`), missing seed (`:1417`), decline (`:1418`), twice unparseable (`:1426`), check failed (`:1446`), or twice refused (`:1448`).
- After a **coverage-only** send-back, every one of those exits instead commits the snapshot of the first answer, with the note. That snapshot is `{ cases, entries, useCaseCount }`, taken after `:1393`.
- This includes a brief ticket that declines on the second try, and a spec ticket that answers `missing-seed`. Without this rule, either would turn cases that had passed into *no cases* or a stop for a person.
- Add a third `problem.kind: 'coverage'`. It gets its own sentence in the prompt at `:1404` (not *"The runner cannot do these steps"*). The prompt asks for the whole file again with the claims checked.
- If the form check already used the send-back, coverage runs only on the second answer that passed. It reports, and there is no third answer.

**Rewrite after a red**

- `refusedNow` (`:1213`) becomes either a form send-back or a coverage send-back. Coverage runs only when the form check passed, which is where `:1314` would otherwise `keepEdits(applied.text, review.edits, …, entriesNow)`.
- When the send-back was for coverage, every exit at `:1277-1305` other than "parsed, passed the form check, and the keep succeeded" becomes `keepEdits(applied.text, review.edits, spentHere, entriesNow, note)`:
  - `again === null` (which includes an agent that did not finish);
  - `retranslate`;
  - `stand`;
  - `!appliedAgain.ok`;
  - `leavesAsIs`;
  - `!parsedAgain.ok`;
  - `!checkedAgain.ok`;
  - `checkedAgain.refused`.
- The recorded `reviewed.answer` is therefore a `change` of the first edits, never a `stand`, and never `disputed` (#1827, `:991-997`). That is correct: the cases did change.
- The retry prompt (`:1232-1240`) needs a coverage form. The edits passed; these claims are unchecked; *answer with edits that also check them, or `stand` to keep the edits as given*. "Answer again, with the edits fixed" would be false here.

**A person's answer (`answeredCases`)**

- Call `coverCases` only at the final `keepEdits` (`:1314`), or after a form send-back at `:1306`, and only to report.
- The send-back branch is never entered for coverage on this path.

## Where coverage does not run

It does not run on any path that does not change the cases' sentences:

- `stand` (`:1188`) and `retranslate` (`:1072-1133`);
- the recovered-commit replays (`:627-690`), which record a commit an earlier visit already made;
- `keptAsItIs` (`:692`), a person's own cases;
- `lingtai verify run`.

It also does not run after `keepAfterOthers` returns false (`:1464`), because nothing is committed there. Coverage runs **before** that wait, beside the form check.

## Tests: the fake runtime's routing is a trap

- `runtimeReplying` (`packages/actions/unit/acceptance-action.test.ts:56-81`) sends *every* `outputSchema` request into `checks`. It answers positionally from `checkReplies`, with `translateAll` as the default, and the cases review also goes through it.
- A coverage call would land in that queue and shift every later index.
- Existing tests are safe only because `ISSUE.body` (`:24`) and `ISSUE_BODY` (`:786`) have no `## Use cases`, so no call is made. Keep it that way.
- In the new tests, route by schema identity (`request.outputSchema === ANSWER_SCHEMAS.coverage()`) to a separate `coverReplies` queue. Do not add to `checkReplies`.
- The Express #1 replay should:
  - use the use case's text as a `## Use cases` body;
  - use `e1edcc6`'s cases as the review's `change`;
  - give a coverage answer whose `listed after the copies on loan` has `lines: []`;
  - assert that the retry prompt contains the claim;
  - with a `stand` as the second answer, assert that `kept[0].document` is the first edits, and that the evidence contains the note.

Everything here is pure or runs through the fake runtime, so `pnpm test` is the whole check. Write the new IO as `Effect.gen`. Nothing should add an `async` or an `Effect.run*`.
