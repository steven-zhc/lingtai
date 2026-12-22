## Design note: #1921, so that `lingtai-hook run` always prints something before it exits

### The decision the ticket leaves open: once `deny` stops returning `never`, control flow changes

Today `deny` is typed `never` and it really is never: it calls `process.exit` right away (`packages/hook/src/lingtai-hook.ts:41-44`). The top level of the client depends on that in three places:

- **`:105`.** A missing `LINGTAI_HOOK_SOCKET`/`LINGTAI_HOOK_RUN_ID` calls `deny(...)`. Nothing else stops the script, and `:114`/`:138` then use `socketPath`, which TS has narrowed to `string` only because `deny` is `never`.
- **`:108`.** `if (plan.mode === 'refuse') deny(plan.reason)` has no `else`. A refuse plan would otherwise fall through to `readStdin()` and send the request as a hook verdict.
- **`:112-121` and `:136-141`.** `answer` and `reply` count as assigned after the `catch` only because `deny` is `never`.

Once exit waits on a write callback, `deny` returns. If it is just made `async`, `await deny(…)` does not narrow: TypeScript treats only a direct call to a function annotated `never` as unreachable afterwards, not an `await` of `Promise<never>`. So the obvious edit either fails `pnpm typecheck` or, if someone silences it with `!`, lets execution carry on past a refusal.

**Decision: every path produces a value describing how the process ends, and the program calls `finish` exactly once, at the bottom.**

- In `run-plan.ts`, beside `exitLine`, add:
  - `type Ending = { readonly to: 'stdout' | 'stderr'; readonly text: string; readonly code: number }`
  - `refusal(reason): Ending`, which is `stderr`, `${reason}\n`, `2`
  - `answered(name, output, code): Ending`, which takes the newline joining from `:124`. The "a reply with no `output` is one line" edge then becomes a pure unit test of `answered`.
- In `lingtai-hook.ts`, the body from `:100` down becomes `async function main(): Promise<Ending>`. Each `deny(x)` becomes `return refusal(x)`, `:143`'s `process.exit(ALLOW)` becomes `return { to: 'stdout', text: '', code: 0 }`, and `:124-125` becomes `return answered(...)`. The last line of the file is then `await finish(main())`, or the equivalent. `deny` is deleted, so `process.exit` appears only inside `finish`. That meets the second Done-when item by construction, not by review.
- `planOf`'s `refuse` mode and the missing-env check are just early `return`s, and the fall-through at `:108` goes away.

### `finish`

Signature:

```ts
finish(stream: { write(text: string, cb: (err?: Error | null) => void): unknown }, text, code, exit: (code: number) => void, boundMs?: number)
```

- **A structural stream type, not `NodeJS.WritableStream`.** That keeps `run-plan.ts` free of node imports, as its header asks: *"decided from `argv` and the environment alone"* (`run-plan.ts:1`). It also lets the unit test pass `{ write(t, cb) { pending = cb } }`.
- **`exit` is injected.** The client passes `process.exit`, and the test passes a spy.
- **Calls `exit(code)` from the callback in both the success and the `err` case.** EPIPE exits with the same code, per the ticket.
- **Guard so it exits once.** Both the callback and the bound can fire, so the first one wins.
- **`boundMs` is the hook-mode bound only.** The caller passes what is left of `plan.timeoutMs`, measured from process start, so that the read, the ask and the flush together stay inside the 2 s that `HOOK_TIMEOUT_MS` promises (`run-plan.ts:10`: *"a hook that has not answered in this long is a hook that failed"*). Do not call `.unref()` on that timer: it is the thing that ends the process.
- **Run mode passes no bound.** The callback is the only way out there. A reader that never drains is the Bash tool's timeout to deal with, and the ticket keeps that case as it is.

Unit tests go in `packages/hook/unit/run-plan.test.ts` next to the `planOf` ones:

1. With a held callback, `exit` has not been called; release it and `exit` is called with the code.
2. Releasing it with an `Error` still exits with the same code.
3. With `boundMs` and a callback that never comes, the bound exits. Use vitest fake timers, not the wall clock, so this stays in the unit half (0060 §1).
4. Exit happens once when both fire.

### The fail-closed smoke test must still pass

`smokeTestFailClosedEffect` (`packages/agent/src/hook-config.ts:250-268`) runs the binary against a socket that does not exist and requires it to deny. The file header says the conductor *"refuses to start if the binary does not deny when the socket is gone"* (`lingtai-hook.ts:18-20`). After this change that path is `ask` rejecting, then `refusal(...)`, then `finish` to stderr with code 2: the same code, now flushed. Do not change what that test expects. It runs at daemon start, so a mistake here shows up as a daemon that refuses to start after the restart the ticket requires, not in `pnpm test`.

### The run log: refusals that never reach `onRun`

`onRun` receives `RunReply`, whose refusal branch already carries `reason` (`packages/agent/src/hook-socket.ts:140-142`). In both places (`conduct.ts:6018-6022` and `:6580-6583`), replace `'refused'` with `` `refused: ${reply.reason}` ``. It is a template literal in two spots, so either write it twice or pull out a small formatter both can call. A formatter also gives the ticket's run-log Done-when item a unit test.

The ticket does not mention one thing: **the server's own refusals never call `onRun`.** In `runDeclared` (`hook-socket.ts:326-341`), the "no handler", "bad name" and "**already running**" cases `return` before `options.onRun?.(…)` at `:352`. Only refusals from the handler itself (`askedRun`'s `ran: false`) get logged. So the "two runs at once" edge, which the ticket says *now reaches the agent*, would still leave no line in the run log. **Decision:** in those three branches, once `run` is known, call `onRun(run.runId, name ?? '', { ran: false, reason }, 0)` before returning. `unknownRun` (`:328`) has no `runId` to log under and stays as it is. If `hook-socket`'s existing tests cover the refusal replies, add an assertion there that `onRun` saw the reason.

### Telling the next occurrence apart

This is what the logging change buys. For a silent `run test`, the run log's `run  fix:N test …` line settles it:

- **No such line:** the request never reached `runDeclared`.
- **`exit <code> in <ms>ms`:** the server answered and the client lost the answer. That is the flush hypothesis, and with this change it should no longer happen.
- **`refused: <reason>`:** the reason is what the agent should have seen on stderr.

Nothing in `events` records a run request. The run log is the only witness, and it is deleted when the ticket lands (CLAUDE.md: *"a run that landed has no log"*). This note does not change that.

### Out of reach in the pass

- **`pnpm test` checks only the source.** How Bun's compiled binary flushes is not covered by any unit or integration test. The by-hand `| wc -c` check against a reply of 8 kB or more on `bin/lingtai-hook` is the only evidence for the binary, which is why the commit body has to record it.
- **The test server.** For that check, any small `node -e` server on a unix socket that answers one JSON line `{allow:true,ran:true,exitCode:0,output:"x".repeat(9000)}` is enough. Point `LINGTAI_HOOK_SOCKET` at it and set `LINGTAI_HOOK_RUN_ID` and `LINGTAI_HOOK_RUN_TIMEOUT_MS`.
- **No ADR changes.** This contradicts no accepted ADR. The exit codes (`0` allow, `2` deny) and the exit line are unchanged.
