# #1819: an agent's own local services are reachable, services listening before it are not

## What the shape is

There are two layers, and the split between them is the decision that matters.

- **srt (the patch)** turns a list of ports into profile text. It never decides which ports go on the list.
- **Lingtai (`wrap`)** reads which ports are listening, once per wrapped command, hands that list to srt, and records what happened.

The ticket asks for three things that make reading the ports Lingtai's job, not the patch's:

- a run's log must say why loopback stayed closed;
- the unit test checks "a deny per listening port handed in";
- the read must be an Effect behind a seam that tests can fake.

Reading the ports inside srt would give us none of those.

## 1. The patch: `patches/@anthropic-ai__sandbox-runtime@0.0.83.patch`

Make it with `pnpm patch` / `pnpm patch-commit`. pnpm 11 (`package.json:50`, `"packageManager": "pnpm@11.9.0"`) should record it under `patchedDependencies` in `pnpm-workspace.yaml`. Check which file it actually wrote to, because the version test below reads that file.

**A new per-command key, `customConfig.network.loopback = { denyPorts: number[] }`.**
- `wrapWithSandbox` already reads per-command settings off `customConfig` (`sandbox-manager.js:2057-2190`). It passes them to `wrapCommandWithSandboxMacOS` at `sandbox-manager.js:2195-2222`. Add `loopbackDenyPorts` to that call.
- From there it flows through `wrapCommandWithSandboxMacOS` (`macos-sandbox-utils.js:1046`) to `generateSandboxProfile` (`:753`).
- Use a per-command key, not the instance's `allowLocalBinding`. srt reads `allowLocalBinding` once from the config it was initialised with (`getAllowLocalBinding`, `sandbox-manager.js:1874`). `policy.ts:246-248` already records this: *"`allowLocalBinding` is read from the configuration srt was initialised with and one instance serves every pass of a process"*. A list taken at instance start is exactly what the ticket's first edge forbids.

**In `generateSandboxProfile`, only when `loopbackDenyPorts` is given:**
1. Emit the three allows, the same lines as `:952-954`. Skip them if `allowLocalBinding` already emitted them.
2. After the proxy allows at `:981-992`, which are the last network rules, emit one `(deny network-outbound (remote ip "localhost:<p>"))` per port.
   - Leave out `httpProxyPort` and `socksProxyPort`. The generator already holds both, so the patch filters them itself, whatever Lingtai hands in. Lingtai never has to know srt's ports.
   - Sort and dedupe the ports.

When the key is absent, the profile is byte-for-byte today's. That is how the seed shell stays unchanged: `seed-shell-child.ts:49-50` calls `SandboxManager.wrapWithSandbox(script, …)` with no `customConfig`. So its `/tcp` path (`policy.ts:289`, `...(tcp ? { allowLocalBinding: true } : {})`) keeps its own rules, as the ticket's edge asks.

**IPv6:** one deny per port is enough. srt's own comment says `(remote ip "localhost:*")` *"matches connect() to 127.0.0.1 and ::1"* (`macos-sandbox-utils.js:946-947`). So deny by port, not by family, and a port listening only on `::1` is still denied.

**Also in the patch:**
- Add `export` to `generateSandboxProfile`, in the `.js` and the `.d.ts`, so a unit test can call it. srt's `package.json` has no `exports` field, so the deep path `@anthropic-ai/sandbox-runtime/dist/sandbox/macos-sandbox-utils.js` resolves.
- The comment beside the new block says three things:
  - a service started after the command is reachable (accepted, 2026-12-15);
  - a service bound on `0.0.0.0` is reachable from the LAN while it runs (accepted);
  - the proxy ports are left out because denying them cuts the run off the network.

## 2. Lingtai: reading the ports

**The seam.** Add one member to `SandboxFsPort` (`packages/sandbox/src/port.ts`): `listeningTcpPorts: Effect.Effect<readonly number[], unknown>`. Only `packages/sandbox/unit/sandbox.test.ts` fakes `SandboxFs`, so this costs one fake. A new service would change `SandboxLayer`'s requirements (`sandbox.ts`, the last line: `Layer.Layer<Sandbox, never, Srt | Host | SandboxFs>`) and every provider of it.

**The live reader.** Implement it in `live.ts` the same way `realPathOf` is (`Effect.tryPromise`, no `async` function, so `effect-ratchet.baseline.json` stays where it is):
- run `execFile('lsof', ['-nP', '-iTCP', '-sTCP:LISTEN', '-Fn'])` with a timeout of a few seconds;
- parse the `n…:<port>` lines (`n*:5432`, `n127.0.0.1:17820`, `n[::1]:8080`) into unique ports;
- `lsof` exits 1 when nothing matches. Treat that as an empty result, not a failure.

**Known gap: `lsof` run as an ordinary user may not list sockets owned by another user** (root's, a `_postgres` user's). Those ports would not be denied.
- I tried `netstat -an -p tcp`, which reads every socket, from this worktree's shell. It answered `netstat: sysctl: net.inet.tcp.pcblist_n: Operation not permitted`. In the same shell, `lsof -nP -iTCP -sTCP:LISTEN` printed 22 lines. So whichever command is chosen must take the failure path below.
- On Studio, compare `lsof … | wc -l` with `sudo lsof … | wc -l` and put both numbers in the PR. If they differ, name the gap in the patch comment. Do not widen this ticket to close it.

**In `wrap` (`packages/sandbox/src/sandbox.ts`):**
- Read the ports right after `registerCommandNetworkLists` and before `wrapWithSandboxArgv`. By then `init` has already started srt's proxies, so their ports are in the list and the patch drops them.
- Add the key next to the existing `withRealPaths` step: `const config = { ...custom, filesystem: withRealPaths(…) }`, which becomes `network: { loopback: { denyPorts } }`.
- Do **not** put it in `customConfigFor` (`policy.ts:200`). `fingerprintSource` hashes `customConfigFor(host, stable)` (`policy.ts:388`), and a list that changes on every command would change every run's fingerprint.
- Read only when `host.platform === 'darwin'`. On Linux, pass no key.

**When the read fails, or succeeds with an empty list:**
- pass no key, so the profile is today's;
- return `Wrapped.loopback = { open: false, why }`, with a fixed sentence, never the caught message (the same rule as `refusedConnections`: *"Fixed texts, never the caught message: it can carry a temp path"*).

An empty list is treated as a failure because srt's proxy is always listening while a run is networked. An empty read means it saw nothing, not that nothing is there. This is what "never open loopback with an empty deny list" means in code.

When the read succeeds, `Wrapped.loopback = { open: true, denied: ports }`. These are the ports Lingtai handed in. The patch's removal of the proxy ports is not reflected here.

## 3. Where "the run's log says why" goes

Put it on the boundary record, not the trace file. `withBoundary` in `packages/conductor/src/sandbox-record.ts:120-133` appends `SandboxBoundaryRecorded` before the child starts, with `boundary: { kind: 'sandboxed', srtVersion, policy }`. Add an optional `loopback` to that `sandboxed` variant in `packages/domain/src/events.ts:1113`. Make it optional, the way `recipeDomains` was added (`events.ts:1098-1099`, *"absent in a record from before it"*), so old events still parse.

Keep it out of `SandboxPolicyValue`. That value is `resolvedPolicy`'s, which `policyOf` computes without reading any ports, and `sandbox.test.ts` holds the two equal field for field.

On Studio, the field that settles "did this run get loopback" is `SandboxBoundaryRecorded.boundary.loopback` on the attempt's `pass-` stream.

## 4. The tests (all unit; none binds a port)

1. **The profile.** In `packages/sandbox/unit/`, call the exported `generateSandboxProfile` with:
   - `needsNetworkRestriction: true`
   - `httpProxyPort: 40001` and `socksProxyPort: 40002`
   - `loopbackDenyPorts: [17820, 40001, 5432]`

   Assert:
   - the three allows are present;
   - there is a deny for `17820` and `5432`, and none for `40001` or `40002`;
   - the last `(allow network-…` line comes before the first `(deny network-outbound` line.

   Also assert that without the key, the profile contains no `"*:*"` bind. If importing that module turns out to start anything, say so and test a narrower exported helper instead.
2. **`wrap`.** Using the faked `SandboxFs`:
   - ports in → `wrapWithSandboxArgv`'s config carries `network.loopback.denyPorts` and `Wrapped.loopback.open === true`;
   - a failing read or `[]` → no `network` key, and `open: false` with the sentence;
   - `platform: 'linux'` → the reader is never called;
   - `policyFingerprint` is unchanged.
3. **The version.** Next to `pins the srt version package.json pins` (`sandbox.test.ts:706`): read the file `patch-commit` wrote to. `packages/actions/unit/tamper-watch.test.ts:34` sets the precedent for reading a checked-in file in a unit test. Expect a `@anthropic-ai/sandbox-runtime@${SRT_VERSION}` entry, with a failure message that names both `SRT_VERSION` and the patch file.
4. **The record.** In `packages/conductor/unit/sandbox-record.test.ts`, the boundary carries `loopback` from `Wrapped`.

Item 1 stands in for the operator's check on Studio. Neither the operator's check nor `test:integration` can run inside the pass.

## 5. Comments that become false

- `packages/recipe/src/recipe.ts:1550-1551`: *"srt never sets `allowLocalBinding`, so a sandboxed process cannot bind or reach localhost"*. The conclusion still holds: `verify` reaches an environment that was listening before its command started, so it is denied, and `sandbox.required: true` still refuses it. Rewrite only the reason.
- `policy.ts:250` stays. It describes the seed shell, which this ticket leaves alone.

## 6. Linux

Change nothing.
- srt adds `bwrap --unshare-net` (`linux-sandbox-utils.js:2961-2964`), and its comment says it *"creates a completely isolated network namespace"* (`:1174`). Every run would then get its own loopback, so the behaviour this ticket wants is probably already there.
- That is the code's claim, not a measurement. In the PR, either quote a run on a Linux host that binds `127.0.0.1:0` and fails to connect to a port listening on that host, or say it was not measured.

## 7. Upstream

Open an issue on sandbox-runtime asking for `network.loopback.denyPorts`, or an equivalent setting, and link it from the patch comment and the PR. Only that; the upstream change itself is out of scope.
