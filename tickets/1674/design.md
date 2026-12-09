# Design: #1674 — ask an unreadable judge answer once more

## Where it goes

Two files hold the change. Neither the domain nor the events change.

- `packages/conductor/src/judge-agent.ts` gains three things: readers that give a reason when they cannot read an answer, the re-ask section of the prompt, and the prompt sentences reworded.
- `packages/conductor/src/conduct.ts`, inside `askTheAgentBody` (now `conduct.ts:3748`, not the ticket's 3668), dispatches the judge a second time.

### 1. Readers that give a reason

Replace the `null` returned by `causeIn` (`judge-agent.ts:382`) and `chosenIn` (`judge-agent.ts:306`) with `{ unreadable: Unread }`, where

```ts
type Unread =
  | { kind: 'not-json'; detail: string }     // parser message, position in the judge's own text
  | { kind: 'not-one-answer' }
  | { kind: 'shape'; path: string }          // first zod issue's path, joined with '.'
```

Export a one-line `unreadSentence(u)` next to it. The re-ask prompt and the held reason both use it, so the two always say the same thing.

Classification rules. Each one is a decision, so the tests should pin it:

- **No text and no `structured`**: `not-json`, detail *the answer was empty*.
- **`structured` present** (`judge-agent.ts:387-391`, `:317-320`): if `readCandidate` fails `JudgeAnswer`, the result is `shape` with that zod issue's path. If the value has no `cause` object (today's `skip`), it is `shape` with path `cause`. For the route judge, a `readRoute` skip is `shape` with the first `judgeRouteFor(offering)` issue path.
  - To do this, `readCandidate` (`judge-agent.ts:431`, *"null where it fails `JudgeAnswer`, which ends the reading"*) returns `{ kind: 'invalid', path }` instead of `null`, and `readRoute` (`judge-agent.ts:336`) does the same instead of the bare `'skip'` when it parsed an object.
- **Text where no candidate parses at all** (every `JSON.parse` in the loops at `judge-agent.ts:404-410` / `:327-333` threw): `not-json`.
  - The detail is the `SyntaxError` message from parsing `text.slice(text.indexOf('{'))`. That is the brace candidate `jsonCandidates` already builds (`read-step.ts:78-79`). Rewrite the position V8 reports so it counts from the start of the judge's text, not from the brace. That is the number the judge can find in its own answer.
  - If the text has no `{` at all, the detail is *no `{` in the answer*.
  - #1608's single missing `}` lands here: `balancedObjects` finds nothing balanced (`judge-agent.ts:451-489`), so the text yields no candidate that parses.
- **More than one distinct cause** (`judge-agent.ts:419`, *"two different causes are an ambiguous one, and an ambiguous answer is not read"*): `not-one-answer`.
- **Some candidates parsed but none read**: `shape`. The path is from the first `invalid` candidate, or `cause` if every candidate was a skip. Today the first `invalid` candidate ends the reading with `null` (`judge-agent.ts:409`). Keep it ending the reading; just return its reason.
- **`chosenIn` gets no ambiguity rule.** Today it takes the first readable candidate, last-first (`judge-agent.ts:298-301` doc, `:322-335`), and adding a rule would change which answers read. So `not-one-answer` is a value only `causeIn` returns. The ticket asks for distinct values, not for both readers to produce all three.

Refusals stay exactly as they are. `{ refused }` from `readCandidate` (`judge-agent.ts:438-446`) and from `readRoute` (`judge-agent.ts:357`) are readable answers and are never `unreadable`.

### 2. The re-ask section

Add `reaskSection(previous: string | null, why: string): string` in `judge-agent.ts`, next to `judgePrompt`, because the judge's words live in this file. It says:

> *Your previous answer could not be read: `<why>`. Here it is: … Answer again with one object in the shape above.*

- `previous` is `JSON.stringify(outcome.structured)` if there is one, else `outcome.text`.
- Cut it at 8,000 characters, the same cut as evidence (`judge-agent.ts:91`).
- If `previous` is null (the usual case for `no-structured-answer`), the section says there was no text and gives the runtime's `failure.detail` as the reason. That detail comes from `claude-code.ts:396-399`: *"the runtime could not make its answer fit the schema after retrying"*.

The re-asked prompt is `judgePrompt(on) + '\n\n' + reaskSection(...)`. For `recordPrompt` it is `[...judgePromptParts(on), '\n\n' + reaskSection(...)]`: a plain string part appended after the parts, which `RecordPart` allows (`record-prompt.ts:26`).

### 3. The dispatch, twice, written out

Today lines 3800–3896 of `askTheAgentBody` are one block: record the prompt, `dispatched.run`, catch a defect, `RunSpent`.

1. Lift that block into a local `dispatchOnce(promptText, parts, judgeRunId)`. It returns `{ outcome, spent }` and has already appended its own `RunPrompted` and, unless it threw, its own `RunSpent` (the `threw` rule at `conduct.ts:3894`). Call it twice, written out in sequence, not in a `for`, so the code shows there is at most one re-ask.
2. Do these once per judgement and reuse them for the re-ask: `decideSandbox`, `unhookedSettings`, `runtimeVersionOfEffect`, `judgeEnv`, and the `outputSchema` choice (`conduct.ts:3848-3854`).
3. Do **not** increment `judgements` for the re-ask. `judgements` counts judgements bought (`conduct.ts:2327-2351`, *"the number of times this pass has paid for a judgement"*); the re-ask's distinct session id comes from the suffix instead, `runId: \`${judgeRunId}:reask\``.
4. The sandbox and cwd use the re-ask's own runId (`claudeConfigDirFor(home, …)` and `sandboxOf`, `conduct.ts:3838-3841`), so the second session's directory is its own.

The decision order, after the first run:

| First run | Then |
|---|---|
| `never-started` | today's `neverStarted` (`conduct.ts:3907-3917`), no re-ask |
| any other `failure` **except** `no-structured-answer` | today's `held` / wall path (`conduct.ts:3918-3934`), no re-ask |
| `no-structured-answer` | re-ask |
| read gives `{ cause }`, `{ next }` or `{ refused }` | today's return, no re-ask |
| read gives `{ unreadable }` | re-ask |

After a re-ask, the second outcome goes through the same table with every re-ask row replaced by the final one:

- `no-structured-answer` on the second run goes to today's `held` path.
- `{ unreadable }` on the second run goes to today's `unreadable` return (`conduct.ts:3941-3951`, `:3954-3967`), with a `raw` that names both reasons and shows the second answer. The exact wording belongs to #1675; here it only needs both reasons in it.
- A readable second answer, including a refused one, is the judgement.

**Spend in the sentence.** `why`/`raw` carry both spends: `${spent1}; asked again: ${spent2}`. `PassRouted.why` is where the model and the price are read afterwards (`conduct.ts:3880-3884`, *"this string is still the whole record of the decision"*). A second run that is missing from it is spend nobody can see.

**`markFailed()`** is called only on the final outcome, never on a first run that was re-asked. The re-ask stays inside the one `action judge` span (`conduct.ts:3744-3747`).

### 4. Words that would otherwise lie

- Prompt sentence at `judge-agent.ts:230`. Replace *"An answer that is not one cause is not read, and you will not be asked again"* with: an unreadable answer is asked for once more, with the reason, and a second unreadable answer goes to a person.
- Route prompt at `judge-agent.ts:271-275`. It is about a **refused** destination, which is still final. Keep that meaning but drop the phrase, so the *Done when* item (*no longer says "you will not be asked again"*) holds for both prompts. For example: *"is refused and the pass is held for a person; a refusal is final, so…"*.
- Doc comments that now contradict the code:
  - `chosenIn`'s doc, `judge-agent.ts:290-293`: *"What it must not do is retry: an agent that cannot answer the question twice costs twice and terminates no sooner."*
  - `causeIn`'s doc, `judge-agent.ts:380`: *"nothing is asked again"*.
  - `attempt-steps.ts:471`, which describes `chosenIn`'s `null`.
- `doc/decisions/0108-a-refusal-buys-a-round.md` §6. Add one sentence to the judge bullet (`:96-101`): an answer the system cannot read is asked for once more, with that answer and why it was not read, before a person is; a refused answer is not.
  - This is an edit to the topic ADR, not a superseding file. Nothing in 0108 says a judge is not re-asked; §6 already gives triage its `triageRetries` (`:142`, `:187`), and this gives the judge its equivalent.

## Tests this changes, and the new ones

These existing tests pin today's single run and must change as part of this ticket:

- `conduct-a-whole-attempt.test.ts:2195`, *appends `RunSpent` once when the judge answers something unreadable*. Its fake answers unreadable text on every call, so it becomes two judge runs and two `Judge` `RunSpent`s. Rename it. Together with the next test it covers the *two unreadable answers* item of *Done when*.
- `what-an-attempt-writes-today.test.ts:1398`, *13. a judge answer is unreadable*. The run stream's type list gains a second `RunPrompted`/`RunSpent` pair.
- `judge-agent.test.ts` (42 references to `causeIn`/`chosenIn`). Every `toBeNull()` becomes a specific `{ unreadable: { kind } }`. Grep the file for the old prompt sentence too.
- `answer-schemas.test.ts:51-61` uses the readable results only and should be unaffected.

For the new conduct-level tests, use the existing fake-runtime pattern: branch on `request.runId.includes(':judge:')` and `.endsWith(':reask')`, as `conduct-a-whole-attempt.test.ts:2200-2211` does, and collect `request.runId` into a `ran` array. That array is how *"the second with a `:reask` runId"* is asserted.

`RunSpent` is built by `runSpentFrom(outcome, judgeFor, runtime)` (`conduct.ts:3895`) and probably carries no run id. If so, the `:reask` id is visible on the request and in the run log, and the event-level assertion is two `RunSpent{for:{_tag:'Judge'}}`. Read `RunSpent`'s fields in `events.ts` before writing the assertion. Do not add a field: the operator ruled out new event shapes in #1622.

**#1608's recorded text.** Seq 76437–76440 may not exist in this checkout's log. The text that was held was put into the wait's reason through `unreadable.raw` (`conduct.ts:3943-3950`), cut at 2,000 characters.

- If you can read it there whole, use it.
- If not, write a valid `UndecidedQuestion` answer with one closing `}` removed, and say in the test that it stands in for #1608.

The `not-json` unit test asserts that the reported position falls inside the judge's text, not that it equals a particular V8 message.

The *one-answer question* refusal test uses `readCandidate`'s *"a question with fewer than two answers"* (`judge-agent.ts:444-446`). Assert exactly one `:judge:` run.

## Checks

Everything here is unit-level: a fake runtime, the memory store, and pure readers. `pnpm typecheck` and `HOME=/nonexistent pnpm test` cover all of it, and nothing waits on `pnpm test:integration`.

Keep the new IO inside the existing `Effect.gen`. `dispatchOnce` is a local Effect, not an `async` function, so `effect-ratchet.baseline.json` does not move.
