## Design: #1678, giving the first-usable test its sandbox decision

### Where it goes

Only `apps/cli/unit/discuss-answer.test.ts` changes. The product code already has the seam, so don't add one. The third parameter of `answerDiscussion` is the service:

```
sandboxService: SandboxService | undefined = processSandbox,
```

(`apps/cli/src/discuss.ts:417`). It reaches `decidePassSandbox(DISCUSSION_SANDBOX, sandboxService)` unchanged at `:461`. Leave `discuss.ts`, `sandbox-decision.ts` and `firstUsableDiscussAgent` alone; the ticket rules them out of scope.

### The trap: `undefined` means "use the host"

Every call in the test file passes `undefined` as that argument: `:94`, `:108`, `:142` and `:151`. With a default parameter, an explicit `undefined` takes the default. So each case runs `processSandbox`, which is the real host check, and does not get "no service".

`decidePassSandbox` has its own "no service" branch at `sandbox-decision.ts:47-48`, which returns `refused`. That branch can't be reached through `answerDiscussion`, and the fix should not try to reach it. Don't change the default or make `undefined` mean something else. That would change what the daemon does, and #1614's rule lives on that path.

### The stub

Add one module-level constant, named for the decision it produces (for example `sandboxedHost`). Its value is `Effect.succeed(api)`, where `api` is a `SandboxApi` whose `hostCanSandbox` is `Effect.void`.

Copy the fake at `packages/conductor/unit/sandbox-decision.test.ts:21-35`, which is the 'can' case. That gives `verdictOf` → `{ can: true }` (`packages/recipe/src/sandbox.ts:101-103`). `sandboxDecision` then returns `kind: 'sandboxed'` for the enabled built-in block (`packages/recipe/src/sandbox.ts:131-140`; `DISCUSSION_SANDBOX = SandboxBlock.parse({})` at `discuss.ts:111`).

The other members (`wrap`, `refusedConnections`, `policyOf`, `fingerprintOf`) are never called in this file:

- `wrap` is only closed over by `runSandboxOf` (`apps/cli/src/run-sandbox.ts:48-51`).
- That closure reaches the runtime's `run` (`discuss.ts:370-373`), and the mocked `createRuntime` answers `run` with `E.die(new Error('boom'))` (test `:33-37`).

Throwing stubs are fine for those members, as in the conductor fake.

**Pass it to all four calls**, not only the Codex case. The two `claudeUsable` cases and *none usable* pass on either decision today: `discussionDecision` lets `claude-code` run degraded (`discuss.ts:129`), and *none usable* has nobody signed in. Even so, they all read the host, and the Want is a file whose ports are all stubbed. For *none usable*, a `sandboxed` decision only adds Codex to the candidates. Its probe still answers `signed-out`, because `only('antigravity')` matches no runtime, so the case's assertions still hold.

### What still reads the host, and why it stays

Before it asks the service, `decidePassSandbox` runs `readHost` (`sandbox-decision.ts:41-46`). That fails only when `HOME` or `TMPDIR` is not absolute (`packages/sandbox/src/host.ts:21-26`). `HOME=/nonexistent`, CI's value from `check.yml`, is absolute, so it passes on both platforms.

I chose not to `vi.mock('@lingtai/conductor')`'s `decidePassSandbox`. Stubbing the service keeps the real path from `DISCUSSION_SANDBOX` to `sandboxed` under test. Mocking the function would replace the decision with a literal. Put one line in the test's comment saying that a relative or unset `HOME` would still be read.

### Reproducing on macOS

This step is local only and is not committed. Temporarily give the Codex case a service that fails, for example `Effect.fail({ reason: 'test: no sandbox', sentences: [] })`. It should go red with CI's own failure, `expected 0 to be greater than 0` on the `world.runtimes.length` line. Put `sandboxedHost` back and it goes green.

That swap is also the check for the first Done-when box: once the stub is in, swapping `processSandbox` for anything else cannot change the result, because the file no longer reaches it.

Do not add a separate unsandboxed test. The ticket makes one optional, and it would be a test of #1614's rule rather than of this isolation.

### Checks

Run `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `HOME=/nonexistent pnpm test`. The change is unit-only, so nothing here waits on `pnpm test:integration`. It adds no `async` and no `Effect.run*` to product code, so the effect ratchet doesn't move.
