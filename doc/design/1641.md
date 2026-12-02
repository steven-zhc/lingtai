The design note:

---

# #1641: design

## Where it goes

- **`packages/verify/src/`** holds the runner, the two ports it needs beyond the ticket's three, the Allure writer and the Playwright adapter. It stays free of `@lingtai/agent`: the model is a port, and `apps/cli` fills it. `packages/verify` is counted by the ratchet at `{ async: 0, run: 0 }` (`packages/domain/unit/effect-ratchet.baseline.json:15`, listed at `effect-ratchet.test.ts:52`). So no `async` function and no `Effect.run*` goes anywhere in it, including the Playwright adapter and the test helpers under `src/`.
- **`apps/cli/src/verify.ts`** is new. It holds the claude-code implementation of the model port, the `--seed` implementation of the seed port, the SIGINT wiring and the printing. It also has to stay at 0/0: `apps/cli` is `{ async: 0, run: 0 }`, and only `entry.ts` is a host edge (`effect-ratchet.test.ts:92`).
- **`cli.ts`** gets a `verify` parent with one `run` subcommand, built like `token`/`service` (`cli.ts:1293-1344`, `:1545-1555`). The handler does `yield* lift(() => import('./verify.ts'))`, and nothing at module top imports `@lingtai/verify`'s runner.

## The ports (`@lingtai/verify`)

```ts
interface Model { ask(q: { prompt: string; schema: JsonSchema; model: string; signal: AbortSignal }): Effect<{ answer: unknown | null; costUsd: number | null; usage?: unknown; failure: string | null }> }
interface Seed  { (name: string, args: unknown): Effect<void, SeedFailed> }        // absent ⇒ "no seed declared"
interface Spent { (receipt: { costUsd: number | null; usage?: unknown }): Effect<void> }
interface Page  { goto(url) ; ready() ; snapshot(): string ; url(): string ; textContent(ref) ; act(ref, action, value) ; screenshot(): Uint8Array }
interface Browser { useCase<A>(name, body: (page: Page) => Effect<A>): Effect<{ value: A; trace: Uint8Array | null }> }
```

- **`Page` is narrow on purpose, so the unit tests can fake it.** Readiness lives inside the Playwright adapter's `ready()`: `load`, then poll `ariaSnapshot()` every 250 ms until two reads agree, at most 10 s. The `_rsc`-then-`waitForURL` dance after a click lives inside its `act`. Both copy 022's `settle` and click branch (`git show 2ef32c588:doc/experiments/022/runner.mjs`, the `settle` and `runStep` functions). The parts the Done-when needs unit tests for stay in the runner, against the fake page:
  - provenance;
  - *ref is in the snapshot*;
  - retry-once;
  - compare;
  - which failures end a use case.
- **The model answer is validated in code.** The runner checks the answer against the act/read shape itself (`ref`, `action`, `found`, `value`) and does not trust `--json-schema`. An answer that does not parse is `answer: null`, and the step fails as *the model did not answer*.
- **A ref not in the snapshot is caught before Playwright sees it.** The runner checks that `[ref=${ref}]` is a substring of the snapshot text the model was shown. Only then does it call `getByRef`. Otherwise the step fails naming the ref. `ref: "url"` on a `check:` means `page.url()`, as in 022.
- **Retry rules:**
  - `check:`: any failure (not found, not answered, provenance, mismatch) is retried once on a fresh `snapshot()`, and the second result is final.
  - `do:`: retried once only when the model answered nothing. A named ref that is not there, or an action that throws, fails at once and ends the use case.
- **Every receipt goes to `spent`, including a failed one and a retried one.** The CLI adds them up and prints the total plus the call count. It appends no event.

## The claude-code model port (`apps/cli/src/verify.ts`)

- The runtime comes from `createRuntime('claude-code', { tools: 'none' })` (`packages/agent/src/runtimes.ts:183`).
- `prepare(chatId)` (`apps/cli/src/discuss.ts:124-143`) runs **once per run**, not once per call, with `chatId = verify-<random>`. It `rm`s and re-creates the directory each time it is called. The directory is removed in that scope's release.
- `runtime.run({ runId, cwd, settingsPath, prompt, model, env: runnableEnv({}), outputSchema, limits: { wallMs: 120_000, usd: 0.5 }, signal })`, then read `outcome.structured` (as triage does, `apps/cli/src/triage.ts:1479-1500`). Wrap the run in the same recover-to-a-`crash`-outcome that triage uses, so a thrown run is a failed step and not a defect.
- **`runId` must be unique per call, across runs.** `sessionIdFor` is a sha256 of the runId (`packages/agent/src/claude-code.ts:91-97`), and the adapter passes `--session-id` (`:263-264`). Two runs, or a retry, that reuse a runId ask Claude Code to reopen an existing session. Use `verify:<runStamp>:<useCase>:<line>:<try>`.
- **Leave `turns` unset.** `--json-schema` is answered as a forced tool call (`claude-code.ts:287-290`), and how many turns that costs on this path has not been measured. A `--max-turns 1` that silently ends every call unanswered is the failure to avoid. Bound the call by wall time and money instead.
- **There is no system prompt on this adapter.** 022 passed `--system-prompt`, but this adapter has none (`argsFor`, `claude-code.ts:227-293`). Put 022's `ACT_SYSTEM` / `EXTRACT_SYSTEM` text at the head of the prompt. The expected value never appears in a `check:` prompt; a unit test asserts that against the fake model's recorded prompts.
- **The model is a constant: `STEP_MODEL = 'haiku'`, exported from `@lingtai/verify`.** The ticket keeps recipe changes out of scope, so the recipe key arrives with #1644 and there is no `--model` flag here.
- **Record per-call latency.** Print the total and the median, so the "measure it and report it" line in Out of scope has a number.

## `--seed` (the operator's answer)

Run it as `sh -c '<command> "$@"' sh <name> <json>`, where `<json>` is `JSON.stringify(step.args)`. Do **not** interpolate it the way 022 did (`'${m[2]}'`): a seed argument holding a `'` would break the quoting or become shell. In shell terms this is the same as `<command> <name> '<json>'`.

- Run it with `node:child_process` inside `Effect.callback` / `Effect.tryPromise`, never an `async`.
- Leave stdio inherited, as 022 did.
- A non-zero exit is `broken`, with the text `seed <name> exited <code>`.
- `given:` is called with `step.args`, already parsed by #1640 (`script.ts:9`). Do not parse it again.

## The run, and its statuses

- **One Chromium per run; one browser context per use case**, with `context.tracing.start({ screenshots: true, snapshots: true })` and `stop({ path })` in that context's release. Each use case therefore gets its own `trace.zip`, and one case's cookies or state never leak into the next.
- **Launch with `handleSIGINT: false`.** Playwright's default kills the browser itself on Ctrl+C, before any trace can be saved.
- **Steps outside this ticket.** `look:` (#1643) and `style` (#1642) steps are written as Allure `skipped` steps with *not run before #1643* / *#1642*. They do not affect the result. `packages/verify/test/1547.md:10` has a `look:`, so the Done-when run passes through this.
- **After a failed `do:` or a `broken` step**, the remaining steps of that use case are written `skipped`, so the result still has one step per line.
- **A screenshot after every step that ran**, `given:` included: before the first `open` the page is blank, which is the honest picture.
- **Use-case status:**
  - `broken` if any step was broken: a seed failure, no seed declared, a crash, or the base was not reachable;
  - otherwise `failed` if any `check:` or `do:` failed;
  - otherwise `passed`.
- **Exit codes:**
  - 0 when every use case passed;
  - 1 when any use case failed or was broken;
  - 2 when the run could not start (see below);
  - 130 on interrupt.
- **What is "could not start" (exit 2):**
  - a parse refusal: print every refusal and write nothing;
  - Chromium missing;
  - `--out` already holding results;
  - **the base not reachable**: the first `open` of the run fails with a `net::ERR_*`. That use case and every one not yet run are written `broken` with *base not reachable: `<url>`*. A later `net::` failure, once the base has answered once, is an ordinary broken use case, exit 1.
- **A browser or page crash is caught per use case.** Wrap each use case's body in a catch-all, so it becomes `broken` and the loop goes on. If the browser itself is gone, relaunch it for the next use case.

## Allure

- **Write the files yourself** with `node:fs/promises` through `Effect.tryPromise`. Use `allure-js-commons` 3.15.0 for **types only** (`import type { TestResult, StepResult }`), so it has no runtime footprint.
- **File names:** `<uuid>-result.json` per use case, `<uuid>-attachment.png` per step screenshot, and `<uuid>-attachment.zip` for the trace, referenced by `source` with `type: 'image/png'` / `'application/zip'`.
- **`historyId`:** `sha256(scriptPath + useCase.name)`, so `allure` lines up repeated runs.
- **`statusDetails.message` is the failure in one line:** `got "PR 1, PR 2", want = "PR 2, PR 1"`, `provenance: …`, `ref e42 is not in the snapshot`, `seed prHistory exited 1`.
- **Write each result when its use case ends**, not at the end of the run, so an interrupt leaves what was finished.
- **`--out <dir>`:** results go in `<dir>/allure-results/`. The default `dir` is `mkdtemp(join(tmpdir(), 'lingtai-verify-'))`. If `<dir>/allure-results` already exists and is non-empty, refuse (exit 2): two runs into one directory would mix their results.
- **The CLI prints the path and `npx allure serve <path>`.**

## Ctrl+C

`entry.ts` runs the CLI with `runPromise`, deliberately not `runMain` (`apps/cli/src/entry.ts:27-29`), so SIGINT does not interrupt the fiber. Once any listener is installed, Node no longer exits on SIGINT by itself.

- `verify.ts` installs `process.on('SIGINT', …)` in an `acquireRelease`, as `restart.ts:1417` does. The listener aborts an `AbortController`.
- The runner checks the signal before each step and hands it to `runtime.run`. On abort it ends the current use case `broken` with *interrupted*, writes it, and closes the context (saving the trace) and the browser through the scope.
- It returns `interrupted`; the CLI prints *interrupted — results so far in `<path>`* and exits 130.

## Playwright stays out of the release bundle

**A lazy `import()` is not enough by itself.** `bundleCli` runs esbuild with `bundle: true` and no `external` (`apps/release/src/build.ts:178-208`), and esbuild bundles a string-literal `import('playwright')` into the output anyway.

- Add `external: ['playwright', 'playwright-core']` to that call.
- The adapter's `import('playwright')` sits inside `Effect.tryPromise`. A failure there becomes the refusal *`lingtai verify` needs Playwright, which this build does not carry*, exit 2.
- Dependencies, pinned exactly:
  - `playwright@1.65.2` in `packages/verify` `dependencies`;
  - `allure-js-commons@3.15.0` in `packages/verify` (types only, see above);
  - `playwright@1.65.2` again in the **root** `devDependencies`. pnpm puts on the root's `.bin` only the binaries of the root's own dependencies, so without it the refusal's `pnpm exec playwright install chromium` fails when run from the root. Same exact version, so both copies point at the same browser revision.
- `apps/cli` adds `@lingtai/verify: workspace:*`, and `doc/tamper-watch.md` gains `- "packages/verify/**"` (the walk is at `packages/actions/unit/tamper-watch.test.ts:111-140`).

## Chromium missing, and doctor

- The adapter checks `fs.access(chromium.executablePath())` before the first step. If it is missing, it refuses (exit 2) naming `pnpm exec playwright install chromium`. Nothing downloads Chromium.
- **`lingtai doctor` reports this check as `info`, never `fail`.** `lingtai restart` refuses on a failed doctor unless given `--despite-doctor` (`apps/cli/src/restart.ts:138`, `:177`). A machine that never runs `verify` must not have its restarts blocked by a missing Chromium.
- `CheckStatus` already has `info` (`apps/cli/src/doctor.ts:201`). It also covers *Playwright not in this build*.

## Registration

- A `COMMANDS` entry in `apps/cli/src/commands.ts`, and `verify` added to an `ADR_GROUPS` row in `apps/cli/unit/help.test.ts:11-27`. "everyday" is the nearest fit.
- Regenerate with `pnpm docs:cli`; `cli-doc.test.ts` fails on a stale copy.

## Tests

- **Unit (`packages/verify/unit/run.test.ts`)**, fake `Page` / `Model` / `Seed` / `Spent`, no Playwright import:
  - every Done-when case;
  - *ref not in snapshot fails without calling `act`*;
  - *the expected value is never in a prompt*;
  - *a `do:` failure skips the rest of its use case and the next use case still runs*;
  - *a `net::` failure at the first open breaks every use case → exit-2 outcome*;
  - *spend is reported for a failed call*.
- **Unit for the Allure writer**, against a memory writer port, so `HOME=/nonexistent pnpm test` stays clean.
- **Integration (`packages/verify/integration/static-page.test.ts`)**: real Chromium against a `file://` page in a temporary directory, with a **fake model port** that picks the ref with a regex over the snapshot. CI has no Claude credentials, and this test must not spend money. Use `describe.skipIf(!chromiumInstalled())` so a machine without Chromium shows a skip, not a red. Nothing reachable inside a pass checks this file: run only it, as the ticket says. What the unit half proves instead is the runner against the fake page; what the integration test adds is that the adapter's `ariaSnapshot({ mode: 'ai' })` / `getByRef` calls match Playwright 1.65.
- **`integration.yml`:** after `pnpm install`, a step `pnpm exec playwright install --with-deps chromium`. On the Ubuntu runner, `--with-deps` is what brings the system libraries Chromium needs, and without it the browser will not launch.

The ratchet baseline does not move. If it goes red, the new code is wrong, not the baseline.
