## Shape

The change touches two files in `packages/agent/src` and adds one. `runtime.ts` gets the field. `claude-code.ts` gets a second consumer on the stdout line reader and a more general `kill`. A new pure module, `schema-fit.ts`, holds the trim and the fit check. Nothing outside `packages/agent` changes, because nothing asks for `onMisfit` until #2002.

### 1. The watcher is a second reader on the line reader that already exists, and it exists only when asked for

The stream is read at `claude-code.ts:573`: `const stream = lineReader((line) => { for (const [label, detail] of traceOf(line, …)) … })`. Leave `traceOf` alone. It returns trace pairs, and its contract is *"what the agent said"* (`:881`). Its parse also stops at `if (event.type !== 'assistant') return []` (`:905`), which is the reason nothing reads user lines today.

- Add a pure exported function beside it that takes a line and the map of `StructuredOutput` calls seen so far. It returns one of three things: nothing, a call it has noted (id → `input`), or a misfit (id, `is_error`, the `tool_result`'s content).
- `traceOf` is exported so unit tests can reach it without a process. This function is exported for the same reason.
- Build it only when `request.onMisfit !== undefined && request.outputSchema !== undefined`. With either one absent, no extra line is parsed and nothing changes, by construction rather than by a test.
- `onMisfit` without `outputSchema` does nothing, because the command makes no `StructuredOutput` call without `--json-schema` (`:293`).
- Keep every `StructuredOutput` `tool_use` in a `Map` by id. A `tool_result` is a misfit only when its `tool_use_id` is in the map and `is_error === true`. A `tool_result` for any other id is ignored.
- `tool_result.content` comes as either a string (as in the ticket's line) or an array of `{type:'text', text}` blocks. Accept both, and join the text into the detail. Clip it to 500 characters, as `claudeClose`'s detail is (`:418`, `.slice(0, 500)`).

### 2. `kill` takes the outcome it settles on, not a kind

This is the decision that is not obvious from the ticket. Today `kill(kind: 'timeout' | 'aborted', detail)` (`:642`) builds its own `stopped` with `failure: { kind, detail }` (`:644-652`). When the group outlives SIGKILL, its last branch replaces the failure with `` `${detail}; the process group was still alive after SIGKILL` `` (`:672-680`).

Change it to `kill(stopped: RunOutcome)`:

- The wall timer (`:686`) and `onAbort` (`:687`) build the outcome they build today and pass it in.
- The misfit builds its own outcome and passes that in.
- The survived branch appends its sentence only when `stopped.failure !== null`. A repaired answer finishes as the answer it is. Write the survival to the trace (`trace.note`) so it is still seen.

The rest stays as it is:

- The first-wins guard `if (killed !== undefined || settled) return` (`:643`) already decides a misfit against the wall clock.
- `close` already defers to `killed` (`:707`, `if (killed !== undefined) return grouped ? undefined : finish(killed)`).
- The outcome waits for the group to go, as the `#587` comment at `:615-617` asks: *"a caller that resolves on SIGTERM can restore the worktree while the agent is still writing to it."*

The outcome a misfit builds has the fields `kill` uses today: `exitCode: null`, `turns: 0`, `costUsd: null`, `text: null`, `sessionId`, `durationMs`, and no `usage`, since the ticket says not to use the stream's token counts. Then one of:

- **repaired:** `failure: null` and `structured: <the repaired object>`. `createAgentAction` reads `structured` whenever it is present (`runtime.ts:210-215`: *"present only where `RunRequest.outputSchema` was sent and an answer could be read against it"*), so `text: null` costs a caller nothing.
- **otherwise:** `failure: { kind: 'no-structured-answer', detail: <the command's sentence> }`. That kind already exists for this case (`claude-code.ts:400-404`).

Before calling `kill`, write a trace line for the misfit: the id, and either *repaired* or the sentence. The `close` handler's own receipt line (`:715-724`, *"The last line of the log is how it ended"*) never runs on a killed run, so without this the log of an ended call does not say why it ended.

### 3. `schema-fit.ts` is pure and three-valued

`@lingtai/agent` has no JSON-Schema validator (`packages/agent/package.json:16-25`). Do not add one: the ticket's subset is small, and a validator would make "a schema with a keyword the check does not know" impossible to refuse.

- Export `trimKeys(value)`. It returns the trimmed value plus two flags: whether any name changed, and whether two keys collided. It recurses through objects and through arrays (`doubts[0]` in the evidence is inside an array).
- Export `fits(value, schema)`. It returns `'fits' | 'misfit' | 'unknown-keyword'`.
- The known keywords are `type` (a string or a list; `ACT_SCHEMA`'s `ref` is `['string', 'null']`, `packages/verify/src/run.ts:58`), `enum`, `properties`, `required`, `additionalProperties`, `items` and `description`.
- Any other key in any sub-schema returns `'unknown-keyword'`, so the call is not repaired.
- An absent `additionalProperties` allows extra keys, which is JSON Schema's default. `ACT_SCHEMA` does not set it.
- `type: 'integer'` means a whole number. `'object'` excludes arrays and null.

The repair is used only when all of these hold: the input is a plain object, a name changed, no names collided, and `fits(...) === 'fits'`.

- If no name changed, the answer is a failure even if `fits` would say yes. The command is the one that decides what fits; our check only judges the repaired object.
- If the input is not a plain object, that is the ticket's *"could not be parsed as JSON"* case, and it is a failure. Examples are a string, or an absent `input`.
- The trial's two such answers would settle what that case looks like on the stream: the `type` of `message.content[].input` on their `assistant` line. The design does not depend on which it is.

### 4. `RunRequest.onMisfit`

Put the field beside `outputSchema` (`runtime.ts:144`). Word its comment in the same way as `noTools`'s (`:127-131`, *"Claude Code honours it; the other adapters are not asked for it."*):

- Claude Code reads it.
- Codex and the other adapters ignore it.
- It is meant for short model-only calls. A reviewer or design agent would lose minutes of work.

## Tests

All of them are unit tests in `packages/agent/unit/`. `pnpm test` runs no process, and none is needed.

- **The process tests** use a fake child, `spawn: (() => child) as unknown as typeof spawn, signal: …`, as `interruption.test.ts:64-65` already does.
  - Push the ticket's two JSON lines into `child.stdout`, then make the fake `signal` answer `ESRCH`, so `signalGroup` reports the group gone and `finish` runs (`:636`).
  - Assert the signals the fake recorded (the group was ended), the `failure`, `costUsd === null`, and `structured`.
  - For *without `onMisfit`*: push the same lines, then a `result` receipt line, then `close`, and assert the outcome is read from the receipt.
- **The pure cases** are tests of `trimKeys` and `fits` with no process:
  - two keys that become one;
  - a missing required key;
  - a value of the wrong type;
  - an unknown keyword such as `minLength`;
  - non-object input.
- **The `ACT_SCHEMA` test** must import the real schema, not a copy, so the test cannot drift from it. Import it by relative path: `import { ACT_SCHEMA } from '../../verify/src/run.ts'`.
  - Neither package depends on the other (`packages/verify/package.json` lists only `@lingtai/env`), and adding a workspace dependency for one test is not worth a lockfile change.
  - There is a precedent for the cross-package import in a unit test: `packages/domain/unit/review-diff.test.ts:3` imports `'../../actions/src/diff-hunks.ts'`.
  - Example: an answer with `" action"` repairs and fits. A `ref` of `null` stays valid through the `type` list.

`pnpm test:integration` has nothing to add here, because there is no real `claude` in this change. The real-stream claim stands on the ticket's two recorded lines, used as the fixture.

## Constraints

- The watcher and `schema-fit.ts` are synchronous, called from the existing `data` callback. They add no `async` and no `Effect.run*`, so `effect-ratchet.baseline.json` cannot move.
- No ADR is contradicted. 0134 §7 (`doc/decisions/0134-cases-are-built-from-a-list-of-abilities.md:319-324`) says *"A model's answer that does not fit its form ends the call at once. Code repairs a slip that has one reading, such as a space in a field's name. Otherwise the call is made once more, from the start."*
  - The second call and the $0.10 the eval runner counts for an unpriced call are the caller's job, in #2002 and the eval runner. They are not this adapter's job.
  - This adapter's part is `costUsd: null`, never a number.
