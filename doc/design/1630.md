Design note for #1630: triage runs inside the sandbox through one builder it shares with the PR summary

## Where it goes

**A new file, `apps/cli/src/run-sandbox.ts`, holds the one builder, and the builder is pure.** It is the object literal at `pr-ports.ts:201-222` turned into a function:

```ts
runSandboxOf(pass: PassSandbox, at: {
  project: string; runtime: string; codexNamed: boolean
  worktree: string; runId: string; home: string; hostHome: string
}): RunSandbox | undefined
```

- `invocationDecision(pass.decision, at.runtime)` gives `unsandboxed`. The builder returns `undefined`.
- Any other decision gives the `RunSandbox` exactly as `pr-ports.ts:204-221` builds it today:
  - `runDir: claudeConfigDirFor(home, runId)`
  - `worktree: at.worktree`
  - `read: []`
  - `wrap` closes over `pass.service`, and fails with `'no sandbox service in this process'` when there is none.

**Why it takes a `PassSandbox` rather than reading the recipe itself.** The builder does not call `decidePassSandbox`. With the block enabled, `decidePassSandbox` reads the host (`sandbox-decision.ts:41`, `readHost`) and builds srt (`:50`). That is IO, and a unit test cannot do IO under `HOME=/nonexistent pnpm test` (0060 §1). The caller makes the decision, and the builder only shapes it. That keeps the builder's test in the unit half.

**`pr-ports.ts:194-222` becomes a call to the builder.** Keep its two lines before the call: `recipeOf(project)` and `decidePassSandbox(recipe.sandbox, processSandbox)`. Pass `codexNamed: runtimesOf(recipe).includes('codex')`, `worktree: request.cwd` and `runId: request.runId`. Its behaviour does not change. No unit test covers `livePrPorts`'s dispatch today (nothing under `apps/cli/unit` imports `pr-ports`), so the builder's own test is what covers it.

`conduct.ts:1050-1085` builds a near-copy for passes. It records the boundary (`recordUnwrapped`), reads `[options.hookBinary]`, and maps wrap errors differently. **Leave it alone.** The ticket asks for one builder shared between the PR summary and triage, not for the pass engine to be folded into it.

## The port

Add `sandboxFor(project: string, runtime: DiscussAgent, cwd: string, runId: string): Effect.Effect<RunSandbox | undefined, unknown>` to `TriagePorts` (`triage.ts:790-858`).

**Make it required, not optional.** The other optional ports there use "absent means the old behaviour":
- `split?` at `:836`: "Absent, a split is advice only"
- `limits?` at `:841`
- `writeSpentOn?` at `:848`

For a sandbox, the old behaviour is the unsandboxed run the ticket forbids. A required port makes the compiler catch a missing production wiring.

The cost is one line in `apps/cli/unit/triage.test.ts`'s `deps` helper (`:177-235`): a default of `sandboxFor: () => Effect.succeed(undefined)`, which `DepsOverrides` can replace. `grep` finds `TriagePorts`/`waitTriage` only in `triage.test.ts`, `triage-trigger.test.ts` and `triage-catch-up.test.ts` among the tests, and only `triage.test.ts` calls `waitTriage(` (45 times, all through that helper).

## Production wiring

Wire it in `triage.ts`, beside `runtime: createRuntime` (`:707`), on the same pattern as `limits` (`:737-748`):
1. `readProjectEffect(project)`, then `currentRecipeEffect(state)`.
2. `decidePassSandbox(recipe.sandbox, processSandbox)`.
3. `runSandboxOf(pass, { …, home: stateDir(), hostHome: homedir() })`.

**Three things the port must never do:**
- **An unregistered project fails; it does not answer `undefined`.** `limits` answers `null` there (`:741`), and that pattern must not be copied: `undefined` here means "run unwrapped".
- **A recipe that cannot be read is a failure too.** Do not wrap it in `orElseSucceed`, the way `pr-ports.ts:266` does for its exclude. That line can afford to fall back; this one cannot.
- **Fail with an `Error`**, as `recipeOf` does (`pr-ports.ts:73`, `mapError(asError)`). The crash branch reads `(err as Error).message`.

## The call site

The call goes inside the round loop in `withCheckout`:
- after the round's run id is known (it is built at `:1446`, `${containmentId(request.waitId)}:${attempt}:${round}`);
- before `runtimeVersionOfEffect` and the `Prompted` record (`:1430-1436`), so a failing `sandboxFor` leaves no `Prompted` without a `RunSpent`;
- wrapped in `guard(...)`, like `deps.prepare` at `:1343`.

The arguments are `project` (`:1170`), `request.triage.agent`, `cwd` (from `:1343`, so the chat dir or the checkout's path), and the run id. Hoist the run id into a `const` so the port and `runtime.run` see the same string. Spread `...(sandbox === undefined ? {} : { sandbox })` into the request at `:1445`, as `pr-ports.ts:224` does.

**The decision is re-read every round, not once per triage.** The ticket allows once. Per round costs at most `MAX_READ_ROUNDS + 1 = 5` reads (`packages/conductor/src/read-step.ts:29`). It needs no new state across rounds, and the PR summary already re-decides on every dispatch (`pr-ports.ts:197`).

## Failure paths: nothing new

- **A failing `sandboxFor`** leaves `withCheckout`. `attemptWithin`'s `recoverWith` turns it into `TriageFailed` with `crashed: <message>` (`triage.ts:1606-1611`).
- **A `refused` decision or a missing token** comes back as `outcome.failure`, and is reported as `crash: <sentence>` (`:1497-1507`). The sentence starts `sandbox required and unavailable on this host: ` (`claude-sandbox.ts:161`) or is `NO_TOKEN_SENTENCE` (`:77`).

**Add no `catch` that turns either failure into `undefined`.**

## Edges the ticket leaves open, decided

- **Codex `tools: 'none'` ignores the field.** `RUNTIMES.codex` with `tools: 'none'` returns `createCodexTextRuntime` (`runtimes.ts:161`), and `codex-text.ts` never reads `sandbox`: `grep sandbox` finds nothing. So a `refused` decision handed to a codex `codex_text` triage is ignored, and the API call goes ahead. This is the out-of-scope *"Codex `codex_text` mode's own containment"*. It is not a fallback this ticket adds, and the implementer must not add a refusal for it here.
- **`lingtai doctor` may report a live triage's `runDir` as an orphan.** `findOrphanClaudeDirsEffect`'s dry run takes `runId.split(':')[0]` as the stream (`packages/daemon/src/reconcile.ts:788`). For triage that is `triage-<waitId>`, which is not a stream and has no `ticketId`, so the live directory is reported. A dry run only reports. The daemon's start-up sweep removes every one, *"because no run is live then"* (`:752-756`), and that covers the restart edge. Leave it unchanged and say so in the commit message. Whether doctor ever did this is a log question: a `lingtai doctor` finding whose `stream` begins `triage-`.
- **The `Prompted` record's version probe stays unsandboxed.** `runtimeVersionOfEffect(runtime, triageEnv, cwd)` (`:1430`) runs the CLI's `--version` outside the sandbox. That is a version probe, not a model run, the same as `pr-ports.ts:171-175`. Leave it.

## Tests

All of these run in the unit half.

**New `apps/cli/unit/run-sandbox.test.ts`**, against `runSandboxOf`:
- `pass.decision` `unsandboxed` (off by choice) gives `undefined`.
- `sandboxed` with runtime `copilot` gives `undefined`. That is the `runtime cannot` narrowing; use whichever id `isUnsandboxableRuntime` names.
- `sandboxed` gives `worktree === at.worktree` and `runDir === claudeConfigDirFor(home, runId)`.
- `refused` carries `{ kind: 'refused', why }`.
- With `service: undefined`, `wrap` fails with the sentence.

This test, together with `pr-ports.ts` calling the builder, is what checks the Done-when box *"one builder, called by both"*.

**In `apps/cli/unit/triage.test.ts`**, the three Done-when cases, through a recording fake `sandboxFor`:
- **The request carries the port's object.** The fake's arguments are `cwd === '/tmp/triage'` (the helper's `prepare`, `:221`) and `runId` ending `:${attempt}:0`. Add a read round so a second call shows `:1`.
- **`undefined` adds no key.** Assert `'sandbox' in request === false`.
- **A refused decision** reaches the fake runtime's request. The runtime answers `failure: { kind: 'crash', detail: 'sandbox required and unavailable on this host: x' }`, and the triage ends with `why === 'crash: sandbox required and unavailable on this host: x'`.

Add one more: a `sandboxFor` that fails ends the triage `crashed: …`, and `runtime.run` is never called.

**What no unit test checks.** Whether srt really keeps a triage's writes inside `~/.lingtai/chats/<id>` and reads its `--settings` file at `~/.lingtai/chats/<id>.settings.json` (`discuss.ts:134`) is a real-srt claim, and no unit test reaches it. The claims standing in for it:
- `sandboxedLaunch` puts `run.settingsPath` in `caller_additions.read` and `sandbox.runDir` in `write` (`claude-sandbox.ts:199-203`).
- The builder hands it `worktree = cwd`.

The first sandboxed triage in production settles it: its `RunSpent.outcome.failure` either is absent or names an srt denial.

## Docs and ADRs

No ADR is contradicted, and no doc changes in this ticket. 0106 §6 as it stands in this worktree says nothing about sandboxing triage (`0106-…md:84-99`), and the ticket leaves its amendment to the operator.
