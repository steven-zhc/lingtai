# #1713: a small model checks the cases before they are committed

Everything here goes in `makeAcceptanceAction` (`packages/actions/src/acceptance-action.ts:326`), plus one new key in the recipe and one new schema. No integration test is needed: the runtime is a port, and `packages/actions/unit/acceptance-action.test.ts` already fakes it (`runtimeReplying`, `:30`).

## Where the check goes

Put it between the parse and the `turn` block. That block starts at `:524` with a second read of who wrote the file: *"The agent took minutes: a person may have committed cases meanwhile."* Keep that read as the last thing before `deps.keep` (`:539`). If the check ran after it, a person's commit made during the check would be overwritten.

## The answer is one object, not `{ok} | {refused}`

The ticket asks for a union of two shapes. The shape test does not allow one: `strictShapeViolations` (`packages/domain/test/strict-shape.ts`) requires *"The root must be an object, since a forced tool call needs one"*, and requires every property to be listed in `required`. So the schema is:

`{ refused: [{ line: integer, why: string }] }`, with `additionalProperties: false` at both levels.

An empty `refused` means the cases pass.

- **Register it.** Add it to `ANSWER_SCHEMAS` (`packages/domain/src/answer-schemas.ts`), whose header says *"a schema added here with no sample and parser there fails `pnpm typecheck`"*. Add a sample and a parser to `conductor/unit/answer-schemas.test.ts`.
- **Validate it locally.** Read `outcome.structured` (`packages/agent/src/runtime.ts:216`) and check it in your own code, as `packages/verify/src/run.ts:144` does: *"The answer is validated here and not trusted to `--json-schema`"*.
- **Out of schema means skipped.** Anything that fails validation is treated as *check skipped*. That includes a `line` that is not a step line of the parsed cases: compare against the `line` of each step in `parsed.useCases`. A model that names a heading or a blank line has misread the file. The ticket says a misreading must not block.
- **The quoted text comes from the file.** When a refusal becomes a `Refusal` (`{line, text, reason}`), take `text` from that line of the cases, never from the model.

## Line numbers

Show the model the cases with each line numbered exactly as `parseCases` numbers them: 1-based over `cases.split(/\r?\n/)` (`packages/verify/src/cases.ts`, `const line = i + 1`). Use the same `cases` string that will be kept. If the numbering differs, the second prompt sends the agent to the wrong lines.

## The step table: what the runner does today, not PR #1750's table

The ticket's evidence lists the table as it will read after #1750, which includes `do: open /path at W×H`. Neither #1750 nor that step form is in this tree:

- The parser's only special case for `do:` is `/^open \/\S*$/` (`cases.ts:120`).
- So `do: open /x at 600×800` parses as a `do:` that the model runs, which is the #1740 failure again.

Window size is out of scope. So the table given to the check lists only the forms this tree runs, which are the rows of 0132 §2 as it stands here (`doc/decisions/0132-…md:49-56`).

Put the table in `@lingtai/verify` as one exported constant, beside `parseStep`. The window-size ticket can then add its row in the same file as its parser change. The `Done when` test for *the prompt includes the step table* should check that the constant appears in the request's prompt, not a copy of the text.

## One send-back, shared by the parse and the check

There is still only one send-back (the existing `again` block at `:482-500`). A parse refusal and a check refusal both use it:

| First answer | Second answer | Result |
|---|---|---|
| parses, check passes | — | kept |
| parses, check refuses | parses, check passes | kept |
| parses, check refuses | does not parse | the existing *twice wrote cases that do not parse* failure |
| parses, check refuses | parses, check refuses | fails: the runner-cannot-do lines are named |
| does not parse | parses, check refuses | fails: the runner-cannot-do lines are named; no third run |
| parses, check skipped | — | kept, with the skip said |

How the second prompt and a second refusal are written:

- **The heading of the second prompt says why.** It keeps *"Your last answer was refused"*. Below that, the existing *"It does not parse:"* becomes *"The runner cannot do these steps:"* when the check refused. List the lines with `refusalsText` (`:305`). The model's `why` goes into `reason`, and should name the form that would do it or say there is none, as the ticket's Edges ask.
- **Fail a second refusal the way two parse failures fail today.** Return `verdict: 'failed'` and `unreadable: true` (`:512-519`), with the evidence *"the acceptance agent twice wrote cases with steps the runner cannot do, so none was committed:"* followed by the lines.
- **No fix round is bought.** `step-outcome.ts:292` maps `unreadable` to `AnswerUnreadable`, and the action's header says this *"at `design` buys no round (`design` is not a `REFUSING_STEPS`)"* (`:17`).
- **Test it.** The test for two refusals should assert the result's `unreadable: true`. The step-outcome mapping is what makes it buy no round, so asserting `verdict` alone does not prove that.

## The call

- **Port.** Use `agent.runtime.run`, the same port as `runOnce` (`:400`), with `model: deps.checkModel` and `outputSchema`.
- **Run id.** Give it its own id per answer: `rerunId(`${context.runId}:design:${spec.name}:check`, context)`, and `…:check:again` for the second answer. `makeDraftAction` gives a distinct id per session for the same reason (`:16`).
- **Limits.** Use the limits that `apps/cli/src/verify.ts:102-104` uses for a schema answer, not `agent.limits`. The comment there gives the reason: *"No `turns`: a schema answer is a forced tool call, and a one-turn cap that ends every call unanswered is the failure to avoid. Bounded by time and money instead."* So: `{ wallMs: 120_000, usd: 0.5 }`.
- **An interrupt is not a failed check.** Re-raise an interrupt-only cause, as `verify.ts` does (`Cause.hasInterruptsOnly`). A shutdown must not be recorded as *check skipped*, and must not keep the cases. The plugin is `replay: 'safe'` (`packages/recipe/src/recipe.ts:1579`), so the redone action writes and checks again.
- **Every other failure is a skip.** That covers a crash, `failure !== null`, a timeout, the budget running out, and `structured` being absent or invalid.
- **A non-Claude runtime skips.** If the recipe's `acceptance:` runtime is not `claude-code`, a `haiku` model name fails at the runtime, and the check is skipped with the runtime's words as the reason. That is acceptable under *must not block*. Do not add a special case for it.
- **Spend.** Fold each check's spend into `spent` with `sumSpent` (`:315`), so the action still appends one `RunSpent`. This runs up to four runs together (two answers and two checks), so turns and durations are summed and `costUsd` is `null` if any run's cost is `null`.
- **Evidence.**
  - Passed after a skip: add `; check skipped: <why>` to the passed evidence (`:548`).
  - Passed after one refusal: say which lines were sent back, so the board shows the agent rewrote them.

## Recipe and wiring

- **Schema.** Add `checkModel` to the `verify:` block (`packages/recipe/src/verify-block.ts:151`). Use `seedModel`'s regex, and its `KNOWN_SEED_MODEL` check, with the message naming `checkModel`.
- **Default.** Apply the default in `verifyOf` (`packages/recipe/src/settings.ts:208`), which says the defaults are applied *"here and never in the schema"*. Use a new `DEFAULT_CHECK_MODEL = 'haiku'`, as the ticket says. Do not reuse `DEFAULT_SEED_MODEL`, which is the full id `claude-haiku-5-5`.
- **Deps.** Add `checkModel: string` to `AcceptancePortDeps`, `AcceptanceActionDeps` and `acceptancePortDepsFrom` (`:62-108`). Set it at `conduct.ts:5235` to `verifyOf(recipe).checkModel`, next to `seeds`.
- **No check on the other paths.** The paths that return before parsing (the person's cases at `:363`, `missing-seed` and `no-cases`) never reach the check, so nothing needs guarding there.

## Tests

- **Route the fake by request.** `runtimeReplying` replies by call index, and anything past the end gets `outcome(null)` (`:43`). With the check added, every existing test makes one or two more calls. Those would come back unstructured, every passing test would say *check skipped*, and `seen.length` assertions would shift. Make the fake answer by `request.outputSchema`: a schema request gets a check reply, defaulting to `{ refused: [] }`, and anything else takes the next reply from the queue. Existing tests then stay as they are, apart from call counts and `seen[i]` indexes, which you correct.
- **The cases agent's runs do not change.** The ticket's first test should assert that the second answer's prompt names the refused line and its reason, and that `deps.keep` received the second answer.

## ADR

0132 §7 in this tree still reads *"Lingtai parses the answer and commits it alone"* (`:126-127`). The check sentence and the §6 wording arrive with PR #1750, which is not merged here. Do not edit the ADR in this change, because that is #1750's diff. Nothing here contradicts §7 as #1750 edits it.
