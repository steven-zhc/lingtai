# #1629: shape

The ticket already describes the change. This note settles four things the ticket leaves to the implementer.

## 1. `argsFor` loses its `prompt` parameter

`argsFor(request, prompt, extraArgs, permissionMode)` (`packages/agent/src/claude-code.ts:225-230`) exists so that, in its own words, *"`run` and `invocation` call this with the only thing that differs between them"* (`:221-223`). After this change nothing differs between the two calls.

- Delete the `prompt` parameter. Do not pass `''` or `undefined` in its place.
- `invocation` (`:427-432`) and `claudeCodeRun` (`:449`) then make the same call, so the recorded argv and the spawned argv are the same list by construction, not by a substitution.
- Rewrite the docblock at `:221-223` and the one-line comment at `:426` (*"The same list `run` spawns, with the prompt standing in"*). Both describe the elision, and the elision is gone.
- `PROMPT_ELIDED`'s docblock (`:186-192`) says *"`claude -p <prompt>` carries the whole document"*. Change it to describe Codex's argv, which is the only argv that still uses the constant.

## 2. The prompt is written in `runChild`, taken from `request.prompt`

`runChild(options, request, launch)` (`:499-503`) already receives the `RunRequest` on both paths:

- unsandboxed: `:453`
- sandboxed: `onSuccess: (launch) => runChild(options, request, launch)` (`:488`)

So the write goes in `runChild`, right after `spawnChild(...)` at `:509`. Keep these unchanged:

- `SandboxedLaunch` (`packages/agent/src/claude-sandbox.ts:133-137`, `command`/`args`/`env`) gets no `stdin` or `prompt` field.
- `sandboxedLaunch`'s argv wrapping is untouched.

The sandboxed path then gets stdin with no code of its own. Keeping the prompt off `SandboxedLaunch` also keeps it out of everything the sandbox layer traces (`request.log.note('sandbox', …)`, `:478`).

The order inside `runChild`:

1. `stdio: ['pipe', 'pipe', 'pipe']` at `:515`.
2. Right after the spawn, before the stdout and stderr listeners: `child.stdin.on('error', (err) => trace.note('stdin', err.message))`. This handler records one line and does nothing else. The outcome stays with the existing `child.on('error')` (`:667-679`, which already turns `ENOENT` into a `crash`) and `child.on('close')` (`:681`). When the spawn fails with `ENOENT`, stdin errors as well. The handler must not call `finish`, because `finish` would then race with the child's `error` handler.
3. Then `child.stdin.end(request.prompt)`: a single call that writes and closes. It returns at once and Node drains the stream while the stdout `'data'` handlers run, so the pipe-buffer edge needs no further code. Do not add `once('drain')` handling, and do not use any `*Sync` call.

`kill()` (`:620`) does not touch stdin. When the process group dies, its end of the pipe closes, and a write still pending fails with `EPIPE`, which goes to the handler from step 2.

## 3. The fakes

The stand-ins below have `stdout` and `stderr` and no `stdin`. Each gets `stdin: new PassThrough()` or an equivalent recording writable:

- `packages/agent/unit/claude-code.test.ts:243`
- `packages/agent/unit/claude-sandbox.test.ts:40`
- `packages/agent/unit/interruption.test.ts:37`

`interruption.test.ts`'s `stubChild` is shared with Codex (`:31-33`: *"`pid: null` is Codex's case"*). Codex spawns with stdin `'ignore'` and never reads the field, so adding it there is harmless.

The three tests the ticket asks for go in `unit/claude-code.test.ts`, against the injected `spawn` (`ClaudeCodeOptions.spawn`, `:325`):

| Test | How |
|---|---|
| Early close | Make the fake stdin emit `error` with `code: 'EPIPE'`, then emit `close` with exit 1 on the child. Assert the outcome is the `crash` from `claudeClose`, that nothing is thrown, and that there is exactly one `stdin` trace line. |
| 200 KB | Concatenate everything written to the fake stdin and compare it with `toBe(prompt)`. |
| Sandboxed spawn options | Assert stdin is `'pipe'` in `claude-sandbox.test.ts` (the ticket's sandbox edge). |

## 4. The integration test and the probe

**`packages/agent/integration/claude-code.test.ts:284-287`** asserts `spawned[1] === 'fix the thing'` and `described.args[1] === PROMPT_ELIDED`. Replace both with `expect([...described.args]).toEqual(spawned)`. If the `fakeClaude` script is extended to `cat` its stdin into the dump, the test can also assert the prompt arrived there.

That file runs only in `pnpm test:integration` (803 s), so nothing in this pass checks it. The unit-level claims that stand in for it:
- the first test in §3 shows `invocation(req).args` equals the args the fake spawn received;
- neither list contains the prompt or `PROMPT_ELIDED`.

**`scripts/runtime-restrictions-probe.ts:212-213`.** The `.map` that swaps `PROMPT_ELIDED` back in stays, because Codex's invocation still contains it.
- For the claude-code row only: spawn with `stdio: ['pipe', 'pipe', 'pipe']`, then `child.stdin.end(prompt)` with an `error` listener attached.
- Branch on `row.runtime`, not on whether `PROMPT_ELIDED` appears in the args. An argv that contains no stand-in is not evidence that the runtime reads stdin.

## Not in this change

- `Spawned.args`'s docblock (`packages/agent/src/runtime.ts:160-163`) gets the ticket's sentence and nothing more.
- No ADR is touched. #88's reason for keeping the prompt out of the recorded argv still holds; the prompt is now absent instead of replaced by a stand-in.
- The effect ratchet is unaffected. No `async` function and no `Effect.run*` is added under `packages/`; the write lives inside the `Effect.callback` that already exists. The probe is a script, outside the ratchet's packages.
