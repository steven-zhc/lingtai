Here is the design note. I didn't change anything in the worktree; the only command I ran was a throwaway script, since deleted, to print the generated schema.

---

# #1671: design note

## Where it goes

Three places. Nothing else moves.

1. **`packages/domain/src/wait.ts`, beside `TRIAGE_ANSWER_JSON_SCHEMA` (`wait.ts:1260`).** Add `JUDGE_ANSWER_JSON_SCHEMA`, built from `JudgeAnswer` (`wait.ts:1187`) the way triage's is built: `z.toJSONSchema(...)`, then `delete schema.$schema`. There is no envelope. Triage needs one because a round answers *read* or *answer* (`wait.ts:1243-1250`), but a judge answers once and `JudgeAnswer` is already an object at the root.
2. **`packages/conductor/src/conduct.ts`, in `askTheAgentBody` (`conduct.ts:3746`).** Add `outputSchema: JUDGE_ANSWER_JSON_SCHEMA` to the `dispatched.run({...})` request (it starts around `conduct.ts:3820`), and only when `on.when === 'findings' && dispatched.capabilities.acceptsOutputSchema === true`. Use a conditional spread, as the run request already does for `model`. Then change the call at `conduct.ts:3925` from `causeIn(outcome.text)` to the new two-argument form below.
3. **`packages/conductor/src/judge-agent.ts`, in `causeIn` (`judge-agent.ts:351`).**

The ticket's line numbers have drifted. `conduct.ts:3847` is now `conduct.ts:3925`, and `JudgeAnswer` is at `wait.ts:1187`, not 1185.

## The decision the ticket leaves open: when `structured` is present, it is the only candidate

`causeIn` today collects every candidate it can find: fences, suffixes, and balanced objects (`judge-agent.ts:356-359`). It then returns `null` if they hold more than one distinct cause:

> "The same answer seen through several candidates (a fence, then the text) is one answer; two different causes are an ambiguous one, and an ambiguous answer is not read." (`judge-agent.ts:386-387`)

"Structured first, text second" could mean adding `structured` to that pool. **Don't.** The rule is:

- **`structured !== undefined`:** that value is the one candidate. The text is not read at all, and a `structured` that fails returns `null` or `{ refused }`. It does not fall back to the text.
- **`structured === undefined`:** read the text exactly as today.

This copies review: "`outcome.structured` is never missing a `findings` key, only ever absent, so there is no second reading of it to fall back to on the way to `unreadable`" (`packages/actions/src/agent-action.ts:1340-1346`).

Two reasons not to use the pool:

- **Claude Code returns `structured` and `text` separately** (`claude-code.ts:750-751`). A result text that restates the answer slightly differently, or quotes a JSON example, would trip the ambiguity rule and void an answer the runtime enforced. That is #1608's failure again, from the other direction.
- **On Codex the pool is redundant.** `structured` is parsed from the same text (`codex.ts:1838`: `outputSchemaPath && receipt.text !== null ? tryParseJSON(receipt.text) : undefined`). If the text is broken, `structured` is `undefined` and the text path returns `null` as today.

**Signature:** `causeIn(text: string | null, structured?: unknown)`. The existing text-only callers in `packages/conductor/unit/judge-agent.test.ts` keep compiling. The call site passes `causeIn(outcome.text, outcome.structured)`.

**One rule set for both paths.** Move the per-candidate body of the loop (`judge-agent.ts:362-384`) into one function and call it from both paths:

1. `cutProse`
2. a non-judge `CAUSE_TAGS` tag → refused
3. `JudgeAnswer.safeParse`, where failure → `null`
4. any question with fewer than two answers → refused

The `structured` path is then that function on one candidate, with no ambiguity check, since there is nothing to compare it against. "Keeps every rule it applies today" is then true because the code is shared, not because two copies happen to agree. Don't call `JSON.parse` on `structured`: it is already a value.

## The unreadable message

The message quotes `(outcome.text ?? '').slice(0, 2_000)` (`conduct.ts:3936`). When `causeIn` read `structured`, the text is not what it read, and from Claude Code it may be empty. So when `outcome.structured !== undefined`, quote `JSON.stringify(outcome.structured).slice(0, 2_000)` instead. Otherwise a refused structured `UndecidedQuestion` would reach a person with nothing beside the refusal.

## The prompt keeps its written shape

`judgePrompt` still spells out the answer shape in prose (`judge-agent.ts:224-226`). Leave it, for every runtime. Triage does the same, per #582's "keep the prose for the rest", and ACP depends on it (`acp.ts:425`). There is no per-runtime prompt, so the `promptVersion` `judge@${length}` (`conduct.ts:3802`) does not change because of this ticket.

## Codex strict mode: the result of the check

This is what `z.toJSONSchema(JudgeAnswer)` produces today:

- **Root:** `type: "object"`, `additionalProperties: false`, `required: ["cause","summary"]`. Passes.
- **Every nested object:** `additionalProperties: false`, and every property is in `required`. `LineFix.path` and `line` are required but nullable, written as `anyOf [..., null]` and `["number","null"]`. No optional property appears anywhere. Passes.
- **`cause` is a `oneOf`** of three `_tag`-const branches, because zod emits `oneOf` for `discriminatedUnion`. **OpenAI documents `anyOf` for strict mode and does not list `oneOf`.** The schema also carries `maxLength` and `maxItems` (from `TRIAGE_TEXT_MAX` and friends), and strict mode's support for those is not settled here either.

Triage's enforced schema has the same shape. `packages/domain/unit/triage-answer-schema.test.ts:23` asserts "carries the seven causes as a `oneOf` of `_tag` consts", and it has been sent to Codex since #582. So this ticket brings in no construct that is new to a runtime. **Build it the same way as triage: no rewrite of `oneOf` to `anyOf` here.** Holding every enforced schema to one strict shape is #1673's job, and one transform belongs there, not in two places that drift.

What would settle whether Codex accepts it: a triage `RunSpent` with `runtime: "codex"`, followed by a `WaitTriaged` whose `result._tag` is `TriageAnswered`. Alternatively, a Codex triage failure whose `failure.detail` names `invalid_json_schema` or `oneOf`. If the log shows that rejection, it is a defect in triage and the judge together. Raise it on #1673; don't patch it here.

Pin what the Watch-out names in a unit test beside `triage-answer-schema.test.ts`:

- no `$schema`
- the root is `type: "object"`
- walking the schema, every object node has `additionalProperties: false` and a `required` array equal to its property keys

That test is what goes red when a later change to `JudgeAnswer` adds an `.optional()`. That is the "cost to later tickets" the ticket's Edges section names.

## Tests

All of them are unit tests. None needs `pnpm test:integration`.

- **Schema shape:** the walk above, in `packages/domain/unit/`.
- **Dispatch:** in `packages/conductor/unit/a-judge-answers-a-cause.test.ts`, the existing findings-judge test file. Give the fake runtime a `capabilities.acceptsOutputSchema` of `true` and then `false`, record the request `run` receives, and assert `outputSchema` is `JUDGE_ANSWER_JSON_SCHEMA` (`toBe`, as `agent-action.test.ts:1073` does) or absent. `apps/cli/unit/triage.test.ts:924` is the same toggle for triage. Add a third case: a judge at a non-`findings` `when` on an accepting runtime gets no schema, since the route judge is #1672's.
- **`causeIn`:** in `packages/conductor/unit/judge-agent.test.ts`, three cases:
  - (a) a valid `structured` with broken text reads the cause;
  - (b) a `structured` `UndecidedQuestion` with one answer returns `{ refused: 'a question with fewer than two answers' }`, exactly as its text form does;
  - (c) a `structured` that fails `JudgeAnswer` returns `null` even when the text holds a valid answer. This pins "no fallback".
- **Fixture:** #1608's recorded text, verbatim from the ticket, through `causeIn(text)` and through `causeIn(text, undefined)`. Both return `null`. Keep it as a fixture file under `packages/conductor/test/`, not an inline string, so a formatter cannot "fix" the missing brace.

## Not touched

`chosenIn` and the route judge (#1672), asking the judge again (#1674), the unreadable wording beyond choosing what to quote (#1675), `JudgeAnswer`, `JUDGE_CAUSES`, and ADR 0108 §6. This shape contradicts no accepted ADR.
