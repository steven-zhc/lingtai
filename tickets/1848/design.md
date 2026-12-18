## Where the work goes

There are four pieces. Each sits where it does because of a package boundary.

1. **`packages/agent/src/hook-socket.ts`: a new request shape and an injected handler.** `@lingtai/agent` depends only on `domain`, `env`, `event-store` and `sandbox` (`packages/agent/package.json:18-21`). It cannot import the build's runner, which lives in `@lingtai/actions`. So `HookServerOptions` gets an optional handler, `runDeclared?: (name: string) => Effect.Effect<RunReply>`. The socket finds the run, and the handler decides everything else. The request line is `{ runId, run: "<name>" }`. `decide` (`hook-socket.ts:206-212`) refuses an unknown run id before it reads anything else, so a `run` request needs no refusal of its own for that case. Leave `runDeclared` absent and every `run` request is refused. That keeps the reviewer's and the judges' wiring as it is.

2. **`packages/conductor`: a small module that builds that handler** from `recipe.steps.build`. Call it `asked-run.ts` or similar. It takes the worktree path, `envForExtension` (`conduct.ts:1453-1454`, *"The environment of one extension — every `run:` action's, and nothing else's"*) and an injectable `CommandRunner` (`process-action.ts:26`, *"a test hands one that records its options"*). It runs the command through `commandEffect` with the same options `makeProcessAction` builds (`process-action.ts:95-105`):
   - `run: action.run`
   - `timeoutMs: parseDuration(action.timeout ?? '15m')`
   - `cwd`: the worktree
   - `env: envForExtension(action.env)`
   - `ownGroup: true`

   Do not call `makeProcessAction(...).run` itself. It would bring in the flaky rerun (`:116-145`), which is the build's judgement and not the agent's. It also returns a verdict, and the agent asked for an exit code.

   The handler is passed to `host.serve` at both places that serve a socket: the first dispatch (`conduct.ts:5975`) and the fix round (`conduct.ts:6517`). The fix round *"serves its own socket — the first dispatch's scope closed when it returned"* (`conduct.ts:6406-6408`). A fix round is the agent most likely to want `npm test`.

3. **`packages/hook/src/lingtai-hook.ts`: a `run` mode, chosen from `process.argv` before `readStdin()`** (`:96`). If the mode is chosen after the read, the Bash tool's stdin either gets read for nothing or holds the client for 2 s (`:46`). The `run` mode has its own connect-and-wait with its own bound (see below). It prints the output to stdout and exits with the command's exit code. A refusal exits 2 and writes the reason to stderr.

4. **The briefs.** Add a paragraph beside the one that names the bar from `buildCommands` (`prompt.ts:336-344`), in the implement brief and in the fix brief. `buildCommands` mixes `build`, `proposed` and `merge` (`:343`), so the names the agent may ask for come from a separate function over `steps.build` alone. A project with none gets the sentence *"this project declares no command you can ask for"*.

## Decisions the ticket leaves open

**The brief puts the socket and run id in the command text, so it does not rely on the environment reaching Bash.** The ticket leaves open whether `LINGTAI_HOOK_SOCKET`/`LINGTAI_HOOK_RUN_ID` reach the agent's Bash. They are in the agent's spawn environment (`conduct.ts:5961`, `runnableEnv({ ...env.values, ...wiring.env })`). Whether Claude Code and Codex pass them on to a tool's subprocess is each runtime's own policy, and that is exactly the unknown. Since the brief is rendered after `host.wire` returns (`conduct.ts:5934` before the prompt at `~:6026`), render each name as a complete command line:

```
LINGTAI_HOOK_SOCKET=<wiring.socketPath> LINGTAI_HOOK_RUN_ID=<runId> LINGTAI_HOOK_RUN_TIMEOUT_MS=<bound> <options.hookBinary> run <name>
```

This also settles Codex the same way as Claude Code. Neither value is a secret. A redo that reuses the recorded brief (#1205, `conduct.ts:6022-6023`) stays valid: `runId` is the attempt's own (`:5935`, and `:6411` for fix rounds), and `socketPathFor` derives the path from it deterministically (`hook-config.ts:62-64`). The binary and the socket directory are already reachable from inside the sandbox: the smoke test runs this binary *"the run's own sandbox when it has one"* (`hook-config.ts:185`), and the socket lives under `tmpdir()/lingtai` (`hook-config.ts:64`), which `instanceConfig` opens (`policy.ts:220`; 0127 §18, *"On macOS only the hook-socket directory is"*). Nothing in the policy changes.

**The client's bound is the action's timeout plus a grace period. The server enforces the timeout, and the client only stops waiting.** `commandEffect` already times out the command and kills its group (`command.ts:355-378`), and it answers with `timedOut`. The client's `LINGTAI_HOOK_RUN_TIMEOUT_MS` is that action's timeout plus about 30 s. It is rendered per name, so the client never needs to ask anyone what the limit is. It is client-only and the server never reads it, so the rule *"only a name"* still holds on the wire.

**The runtime's Bash tool has a limit of its own, and the brief has to say so.** Claude Code's Bash tool defaults to a 2-minute timeout and allows at most 10 minutes. A `npm test` that runs longer is cut off when the tool kills the client, and the server's disconnect handling then stops the command (next paragraph). The brief tells the agent to set the tool's timeout to the bound for that name and never to send the command to the background. Background tasks are already forced off (`claude-code.ts:208`, `spawnEnvFor`). An action declared longer than 10 minutes cannot be asked for through Claude Code's foreground Bash. Say that in the PR rather than work around it.

**A client that disconnects interrupts its command.** Every line is already forked onto the serve scope's `FiberSet` (`hook-socket.ts:380-394`). So a long `run` request already runs off the path that answers hook verdicts, even on the same connection, and trap (2) is satisfied by the existing structure. What is missing is the link back: today nothing interrupts a forked line when its socket closes, and `socket.on('error')` ignores the error (`:396-399`). For a `run` line, keep its fiber and interrupt it in `socket.on('close')`. Interrupting `commandEffect` *"does what aborting `options.signal` does, and completes only when that path's report would have gone out"* (`command.ts:251-255`), so the process group is killed and waited for.

The run being killed (wall, Ctrl+C, drain) needs no new code. The serve scope's release calls `FiberSet.clear(set)` first (`hook-socket.ts:414`), and that scope is the dispatch's own `Effect.scoped` (`conduct.ts:5973`).

**A second request while one is running is refused, not queued.** Keep `running: string | null` on `RegisteredRun` (`hook-socket.ts:123`). The second request gets *"`<name>` is already running; ask again when it has answered"*. There is one worktree per run, so this rule is the same as *never two in one worktree*. Queueing would hold a second client that has a bound of its own, and the two bounds would interact badly.

**Nothing is appended to the event log.** The hook server keeps the stream's expected version in memory (`hook-socket.ts:187-197`). An append to `runId` from outside it makes its next append fail: *"a `RunPrompted` appended later would make the hook's next append a `ConcurrencyError`"* (`conduct.ts:6015-6020`). That next append is the `RunTouchedFile` flush at the end of the run. So do not call `recordUnwrapped`/`invocationAppends(runId)` for an asked command. The trace goes on the run log through the existing `onDecision` path (`conduct.ts:5977-5978`), one line per request: name, exit code, duration. If an event is wanted later, it goes through the server's own `append`, and that is a separate ticket.

**The output is `CommandOutcome.evidence`, unchanged.** That is *"the output the build would have kept"*. On a pass this is the one line `… exited 0 in Xs` (`command.ts:274-281`). On a failure it is the tail, clipped to `EVIDENCE_LINES`/`EVIDENCE_BYTES` (`command.ts:50-51`).

**An old compiled binary would read as a green.** `packages/hook/bin/lingtai-hook` is a compiled artefact (`packages/hook/package.json` `build`, and `run.ts:474-481` reads it). A merge does not rebuild it, and neither does a daemon restart. An old binary given `run test` reads empty stdin and sends `{runId, payload: {}}`. `decide` treats that as `PreToolUse` and allows it (`hook-socket.ts:281-291`), so it exits 0 with no output. Two guards:
- The new client always ends its stdout with a line `lingtai-hook: <name> exited <code>`, and the brief tells the agent that an answer without that line means nothing ran.
- The PR says `pnpm --filter @lingtai/hook build` is owed on the conducting machine.

## What the unit half can check

A real Unix socket is the filesystem and a process. `packages/agent/integration/hook.test.ts` is where the socket is tested today, and that is the 803-second half, so nobody runs it during a pass. Extract the server's per-line answer (parse, then `decide` or `runDeclared`, then the reply) as an exported Effect that needs no socket. The `Done when` items are then unit tests on it:

- **Hook verdict answered while a command runs.** Start a `run` request whose fake handler waits on a `Deferred` that never completes, then a `PostToolUse` request on the same server. The verdict resolves while the first fiber is still suspended.
- **Unknown run id.** A `run` request with an unknown id is refused with the same reason as a hook request (`hook-socket.ts:211`), and the handler is never called.
- **Declared name.** The conductor handler, given an injected recording `CommandRunner`, receives the action's `run`, the worktree as `cwd`, `ownGroup: true`, the action's `timeoutMs`, and an `env` equal to the six `CARRY` names plus the declared ones, with no `LINGTAI_*` name. It returns the outcome's exit code and evidence. This is the same recorder approach #1843's note used.
- **Undeclared name.** The handler refuses with the list of names that may be asked for, and the recorder is never called. Cover a `proposed:` name and a `merge:` name too.

What stays integration-only is the socket-level part: a `close` interrupting the forked fiber, and the process group actually dying. The unit claim that stands in for it: interrupting the handler's fiber interrupts the `CommandRunner` Effect. Check it with a fake runner whose `Effect.onInterrupt` flips a flag.

The client's bound can be checked at unit level only as a pure function. Parse `LINGTAI_HOOK_RUN_TIMEOUT_MS` and the mode from argv into a plan, and test that function directly. `TIMEOUT_MS` stays the 2-second hook path, and the plan shows that `run` does not use it.

No directory under `e2e/seeds` changes. Nothing here contradicts an accepted ADR: 0127 §15 already has a project's own `run:` commands run on the host, and §18 already opens the hook-socket directory.
