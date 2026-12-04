# 023 — A sandboxed agent reaches one test environment's port, and Chromium starts in the sandbox

**Set up** 2026-12-01 · **Run** 2026-12-01, three times, plus one comparison run · **Result** Under
Lingtai's sandbox as it is today, a wrapped process cannot reach loopback directly, but
**through srt's own proxy an allowlist entry `localhost:<port>` opens exactly that port**:
the test environment answered 200 and a second loopback server answered 403, 3 times out
of 3. Playwright's Chromium **crashes at launch** in the sandbox, and **starts with
`--single-process`**; routed through the proxy, it loaded the test environment and was
refused the other server, 3 out of 3. Opening `network.allowLocalBinding` instead would
open every loopback port, so it is not the way.

Part of [the research on test environments for agents](../research/test-env-for-agents/README.md). The question here is
technical only: can the *second kind* of access — the implementing agent reaching the
running test environment while it writes code — be given without opening the rest of the
machine? Whether it helps the agent is the research's question, not this one's.

## Why

The `build` step's acceptance (ADR 0132) runs outside the sandbox, by the conductor, so it
needs nothing from the sandbox. An agent that tries its own work against the environment
runs inside it. This repository's conducting recipe has `sandbox: enabled: true`, and
Lingtai's instance config never sets `allowLocalBinding`
(`packages/sandbox/src/policy.ts:183-191`), so before this run nobody knew whether an agent
could reach a local server at all, whether only one port could be opened, or whether a
browser starts in there.

## How

`doc/research/test-env-for-agents/023/probe.ts` wraps each command with Lingtai's own `Sandbox.wrap` and the real srt
0.0.83, as `packages/sandbox/integration/acceptance.test.ts` does, and runs it. Two HTTP
servers listen in the probe's own process, outside the sandbox, on random ports:

- **ENV**, the test environment, which the agent should reach;
- **OTHER**, a stand-in for everything else on loopback — the board on :17820, a database —
  which it must not.

`doc/research/test-env-for-agents/023/browser.mjs` is run inside the sandbox to launch Playwright 1.65's Chromium
(`chromium_headless_shell-1255`), open a URL and take a screenshot. A run's
`project_additions.network` is how a recipe adds a domain to the allowlist today
(`sandbox.network`, `packages/recipe/src/sandbox-block.ts:23-29`).

    PLAYWRIGHT_DIR=<dir with node_modules/playwright> \
      node doc/research/test-env-for-agents/023/probe.ts <out-dir> [--loopback]

`--loopback` initialises srt with `network.allowLocalBinding: true`, for comparison.
macOS 26 (Darwin 25.5), Apple silicon, Node 26.5. Raw results: `doc/research/test-env-for-agents/023/results/`.

## Results

The answer each command got. *via proxy* means loopback was sent through srt's proxy:
`curl --noproxy ''`, or Chromium launched with `proxy: { server, bypass: '<-loopback>' }`.

| Case | default | repeat 2 | repeat 3 | `allowLocalBinding` |
|---|---|---|---|---|
| control: ENV from outside the sandbox | 200 | 200 | 200 | 200 |
| A1 curl ENV at 127.0.0.1 | refused | refused | refused | 200 |
| A2 curl ENV at localhost, allowlist adds `localhost` | refused | refused | refused | 200 |
| A3 TCP connect ENV | EPERM | EPERM | EPERM | connected |
| A4 TCP connect OTHER | EPERM | EPERM | EPERM | **connected** |
| B1 curl ENV via proxy, nothing added | 403 | 403 | 403 | 403 |
| **B2 curl ENV via proxy, adds `localhost:ENV`** | **200** | **200** | **200** | 200 |
| **B3 curl OTHER via proxy, adds `localhost:ENV`** | **403** | **403** | **403** | 403 |
| B4 curl OTHER via proxy, adds `localhost` | 200 | 200 | 200 | 200 |
| B5 curl ENV as 127.0.0.1 via proxy, adds `localhost:ENV` | 403 | 403 | 403 | 403 |
| C1 Chromium, about:blank | crash | crash | crash | crash |
| C2 Chromium `--single-process`, about:blank | loads | loads | loads | loads |
| C3 Chromium `--single-process`, ENV direct | ERR_ACCESS_DENIED | ERR_ACCESS_DENIED | ERR_ACCESS_DENIED | 200 |
| **C4 Chromium `--single-process`, ENV via proxy, adds `localhost:ENV`** | **200** | **200** | **200** | 200 |
| **C5 Chromium `--single-process`, OTHER via proxy, adds `localhost:ENV`** | **403** | **403** | **403** | 403 |

Each command took 40–100 ms; a Chromium launch, page and screenshot took 0.8–1.3 s.

## Findings

1. **srt never proxies loopback, and Seatbelt refuses it direct.** srt sets
   `NO_PROXY=localhost,127.0.0.1,::1,…` in the wrapped command's environment, so a client
   that honours it connects straight to loopback, and the profile has no
   `network-outbound` rule for loopback unless `allowLocalBinding` is set
   (`macos-sandbox-utils.js:951-954` in srt 0.0.83). That is why adding `localhost` to the
   allowlist changes nothing on its own (A2).
2. **srt's proxy honours a port in an allowlist entry.** `domain-pattern.js` splits
   `host:port`, and `resolved-address-guard.js` lets an explicitly allowed `localhost`
   resolve to loopback. So `localhost:<port>` opens that port and no other (B2, B3), and a
   bare `localhost` opens all of them (B4) — the entry must always carry the port.
3. **The name matters.** The entry `localhost:ENV` does not admit `127.0.0.1:ENV` (B5). The
   environment's URL handed to the agent must be `http://localhost:<port>`.
4. **`allowLocalBinding` is all or nothing.** It admits `remote ip "localhost:*"`: every
   loopback port, the board and a local database included (A4). It is ruled out.
5. **The client has to opt into the proxy for loopback.** curl needs `--noproxy ''`;
   Chromium needs `--proxy-server` with the bypass rule `<-loopback>`, which removes its
   built-in "never proxy localhost" rule. A client that does not opt in is refused, never
   let through (A, C3) — the safe direction.
6. **Chromium's multi-process mode needs a Mach service registration the sandbox denies.**
   The crash is `bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer.<pid>:
   Permission denied (1100)`. srt offers `allowMachLookup` (looking a service up) and
   nothing for registering one. `--single-process` avoids the registration.

## What it changes

**Decided after this run (2026-12-01): the second kind of access is a conductor service, not
a browser in the sandbox.** The agent sends a test request over the hook socket; the
conductor runs it on the host and returns the result
([README](../research/test-env-for-agents/README.md#第二种怎么做conductor-提供测试服务2026-12-01-决定)). That needs nothing
from the sandbox, behaves the same on Linux, and runs Chromium normally. What follows is
kept as the measured fallback.

- **The second kind of access can be built without loosening the sandbox.** The conductor
  starts the test environment outside the sandbox, as `build` will, and adds one
  allowlist entry, `localhost:<port>`, for that run. The agent gets
  `http://localhost:<port>` and a browser launched with the proxy and `--single-process`.
  Everything else on loopback stays refused.
- **The entry is per run, not per recipe**: the port is chosen when the environment
  starts. Today a run's additions come from the recipe (`project_additions`) and the
  caller (`caller_additions`, `packages/sandbox/src/policy.ts:181`); the conductor would
  pass it as the caller's.
- The `verify` runner, when it runs inside a sandbox, has to launch Chromium the same way.
  Outside one (the `build` step), it does not.

## Not measured

- **Whether `--single-process` holds up on a real application.** These pages are one line
  of HTML. Chromium does not support single-process mode as a production configuration;
  the board, with its client JavaScript and SSE stream, is the next test.
- **Linux.** srt uses bubblewrap and a network namespace there; nothing here says how
  loopback or Chromium behave.
- **An agent using it.** No agent ran in this experiment; the commands were fixed.
- **WebSocket and SSE through the proxy.** The board's `/api/stream` is SSE; a long-lived
  response through srt's proxy is untested.
