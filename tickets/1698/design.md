## Design: #1698, how a `given:` line is run (model, sandboxed shell, `seeds.log`)

### Where the pieces go

- **`packages/verify/src/seed-loop.ts` (new)**: a factory that returns the `Seed` port (`ports.ts:41`). It knows nothing about Lingtai or the sandbox. Its dependencies are all ports:
  - `model`: the existing `Model` (`ports.ts:27-38`).
  - `spent`: the existing `Spent` (`ports.ts:44-50`).
  - `shell(command, { timeoutMs, onOutput }) → { exitCode, timedOut }`.
  - `log(entry)` for `seeds.log`.
  - the seeds read by `readSeeds` (`seeds.ts:93`).
  - the expansion values `{ dir, ports }` for `expand` (`placeholders.ts:58`).
  - `seedModel`, `runStamp` and `signal`.

  The loop, the three bounds and the prompt live here. `unit/seed-loop.test.ts` drives them with a fake model and a fake shell.
- **`packages/sandbox/src/policy.ts`**: a new pure function that builds the seed shell's srt settings (described below). Unit tests go in `packages/sandbox/unit`.
- **`apps/cli/src/verify-machine.ts`**: builds the seed port and passes it as `seed` to `parts.runScript` (`:330-345`). Today it passes no `seed`, so every `given:` comes out `broken('no seed declared')` (`run.ts:314`).
- **`packages/recipe/src/verify-block.ts`**: add `seedModel: z.string().optional()` in `blockOf` (`:128-133`), which serves both `VerifyBlock` and `RecordedVerifyBlock`. Add `seedModel` with the default `claude-haiku-5-5` to `verifyOf` (`settings.ts:210-219`).
- **`packages/actions/src/verify-action.ts`**: `VerifyMachineRequest` (`:94-108`) gains `seeds` and `seedModel`. The conductor fills both from `verifyOf(recipe)` where it builds the request (`conduct.ts:4856-4871`).

The ticket's line numbers for `onSpawning`/`onGroup` are out of date. In this tree they are `verify-machine.ts:183-221`.

### The main decision: the seed shell runs under its own srt process

The ticket assumes `SandboxApi.wrap` can turn `allowLocalBinding` on for one caller. It cannot.

- **`allowLocalBinding` is process-wide.** srt reads it from the configuration it was initialised with, on every wrap: `function getAllowLocalBinding() { return config?.network?.allowLocalBinding; }` (`node_modules/.pnpm/@anthropic-ai+sandbox-runtime@0.0.83/…/dist/sandbox/sandbox-manager.js:1874-1876`, used at `:2213`). The `customConfig` of a single wrap does not carry it; `policy.ts:166` says so: *"The three instance-only settings are never here: srt does not read them from it."*
- **There is one srt per process.** `apps/cli/src/sandbox.ts:8-10` says it is *"Built once per process, never per pass … srt has one instance per process"*. That instance is shared by every pass a daemon conducts (0122). Switching it on for a seed would give loopback access to every other pass's sandboxed commands at the same time.
- **The shared instance also reaches the internet.** Its allowlist is `BUILT_IN_DOMAINS` (`policy.ts:59-73`: anthropic, openai, npm, github; set at `:183-191`). A command's own list is only added on top (`sandbox-schemas.d.ts:108-121`: an unmatched host is *"allowed by a matching per-command list"*; `resolvedPolicy` unions them at `policy.ts:215`). A shell wrapped there would therefore reach those hosts too, which breaks 0132 §12's *"it reaches no host but this machine"*.

So each shell command is spawned as srt's own CLI, `node <srt>/dist/cli.js -s <settings.json> -c <command>` (`dist/cli.js:275-279`: `-s, --settings <path>` and `-c <command>`, *"run command string directly (like sh -c)"*). Each command gets a fresh srt with its own proxy, built from a settings file Lingtai writes:

- **`network.allowedDomains`**: exactly `127.0.0.1:<p>` and `localhost:<p>` for every declared port. `BUILT_IN_DOMAINS` is not included.
- **`network.allowLocalBinding`**: `true` only when some port has `tcp: true` (`environment.ts:88`).
- **`deniedDomains`, `allowUnixSockets` and `enableWeakerNetworkIsolation`**: copied from `instanceConfig` (`policy.ts:183-191`).
- **`filesystem.denyRead`**: `denyRead(host)` (`policy.ts:106-119`), which includes `stateDir`.
- **`filesystem.allowRead`**: `[worktree, {run:dir}]`. allowRead overrides denyRead (`policy.ts:144`), and the worktree sits under `~/.lingtai/worktrees`, so this entry is what keeps it readable.
- **`filesystem.allowWrite`**: `[{run:dir}]`. This is not `filesystemFor`, which always adds the worktree, the mirror, the temp roots and the cache (`policy.ts:146-153`).
- **`filesystem.denyWrite`**: `[worktree, HOME]`. srt adds HOME "convenience" write directories by itself unless something covers them (`sandbox-utils.js:548-557`), and denyWrite overrides allowWrite (`policy.ts:159`). If `{run:dir}` turns out to be under HOME, leave HOME out of denyWrite and say so in `seeds.log`.

Other consequences:

- **No shared state between passes.** Two passes never share an srt or a proxy, so "two passes at once" holds without any extra locking.
- **No `@lingtai/sandbox/live`.** This route never loads it, so the rule that only `apps/cli/src` may (`sandbox.ts:12-15`) is untouched. `@lingtai/sandbox` exports the settings function and the path to srt's `cli.js`, and `apps/cli` spawns it.
- **A host that cannot sandbox never runs the shell unsandboxed.** Before the first command, ask `hostCanSandboxHere` (`packages/sandbox/src/live.ts:82`). A failure ends the run as an environment failure with its own sentence, like `unavailable` (`verify-machine.ts:285-288`), not as a seed that did not take.
- **Write the settings file beside `seeds.log`** as `seed-sandbox.json`. That way the policy a run had can be read afterwards.

**srt adds its own variables inside the sandbox.** It prepends `SANDBOX_RUNTIME`, `HTTP(S)_PROXY`, `NO_PROXY`/`no_proxy` and `TMPDIR` to the child's environment (`sandbox-utils.js:678-725`). Setting `no_proxy` empty in the environment Lingtai hands srt therefore does nothing. The clearing has to happen inside the command, so the CLI's `-c` string is a fixed prefix, a newline, then the model's command:

```sh
export no_proxy= NO_PROXY=; unset CLAUDE_CODE_TMPDIR
<the model's command>
```

`CLAUDE_CODE_TMPDIR={run:dir}` is set on the srt CLI process so that srt's own `TMPDIR` lands in `{run:dir}` (`sandbox-utils.js:685-690`). The prefix then unsets it so the shell does not see it.

The "exactly these names" test asserts on what Lingtai hands the srt process:
- `environment.processEnv` (`environment.ts:90`), which is `CARRY` plus the environment's `env`, expanded (`:94`, `:463-468`), so it is the same set `setup` and `start` get;
- `CLAUDE_CODE_TMPDIR`;
- nothing else, so no `LINGTAI_*` name and no runtime credential.

srt's own proxy variables are srt's and are named in a comment. Do not use `Wrapped.env`: it adds `policyVariables` (`sandbox.ts:183`, `policy.ts:194-206`).

**What only a real run can show.** Whether curl in the shell actually reaches 47811 and not 47812, and whether a `/tcp` port opens every port, can only be measured with a real srt. Nothing inside a pass can do that, and `pnpm test:integration` cannot either. The unit-level claims that stand in are:
1. the settings function's output for a set of ports with and without `/tcp`;
2. the `-c` string begins with the `no_proxy` prefix;
3. the spawn environment is exactly the names above.

Linux is unmeasured, as the ticket says.

### The loop

- **Prompt.** Every model call is a fresh run with no memory (`verify.ts:90-103`). Each turn's prompt therefore carries the `SEED.md` body and the sentence, both expanded with `{ dir, ports }`, plus every earlier turn. For each earlier turn the prompt gets the command, its exit code, and **the last 16 000 characters of its output, marked as truncated when cut**. `seeds.log` still gets the whole output. Feeding whole outputs back would let one `pnpm install` spend the $0.50 bound on its own.
- **Answer schema.** A flat object, `{ done: boolean, command: string, note: string }`, all fields required. Do not use `oneOf`: it is a forced structured answer.
- **Call ids and model.** Each call's id is `verify:${runStamp}:seed:${n}:${turn}`, where `n` is a counter inside the port; `(seed, sentence)` carries no line number. Each call is made with `seedModel`.
- **Turns.** 20 turns means 20 model calls, and the `done` answer counts as one.
- **Dollars.** Sum `costUsd` over the line. A `null` cost adds nothing and is logged as *unpriced*; the turn bound still holds. Once the sum reaches $0.50 and the model has not said done, the line ends. A `done` answer on the call that crossed the bound is accepted, because that money is already spent.
- **Time.** The deadline is the line's start plus `durationMs(spec.timeout)` (`environment.ts:126`). It is checked before every model call. Each command's `timeoutMs` is the time left on the line.
  - **Do not abort a model call at the line's deadline.** `watched.ask` would classify the aborted answer through `unavailableOf` (`verify-machine.ts:88-93`, `:322-325`) and stop the whole run as an environment failure.
  - A line can therefore overrun by at most one model call, and that call is bounded by its own `wallMs: 120_000` (`verify.ts:101`).
- **Outcomes.** All of these come out `broken` via `run.ts:315-316`, as the ticket says:
  - a bound reached: *"the seed did not take: 20 turns"*, or *"…: 2m"*, or *"…: $0.50"*;
  - `done` after a final command that exited non-zero: *"…the last command exited N"*;
  - an answer of `null`: the model's `failure`.

  A non-zero exit before `done` is not a failure; it is fed back to the model.
- **Unknown or refused seed.** A name with no seed, or a seed `readSeeds` refused, gives `SeedFailed` with that reason, and no model call is made.
- **Seeds are read once per run**, after the environment is up. If the list itself fails, every `given:` line is broken with *"the seeds could not be read: …"*. The browser half of the run still runs.

### Billing, locks and unavailability: reuse `watched`

The seed port gets the same `watched` model and the same `spent` closure that `runScript` gets (`verify-machine.ts:296-339`). That gives, with no new code:
- the lock check before every call (`:303-310`);
- a bill the moment each call is answered (`:315-319`), as `RunSpent` `for: Acceptance`, against the running use case (`:259-262`);
- an unavailable model stopping the run (`:322-325`).

**The trap: the seed loop must call `spent` exactly once after every `ask`, as the runner does (`run.ts:232-245`).** `spent` drops one receipt per `unmade` (`:294`, `:333-337`). An `ask` without a matching `spent` makes a later real receipt get dropped. A `spent` with no `ask` before it bills twice. Add a unit test in the machine's tests (they use `MachineParts`, `:119-131`) that runs one `given:` and two `do:` lines and counts exactly three `request.spent` calls.

The loop also checks `signal.aborted` before every command, so a lock or an abort found by one call never starts another command.

### The shell's process

Split `runStep`'s spawn into a helper in `environment.ts` that `runStep` keeps using (`:331-430`):
- it records the group with `onSpawning`/`onGroup`/`onGroupGone`;
- it kills the group with `SIGKILL` at the timeout and on abort;
- it streams every chunk to a callback;
- it returns `{ exitCode, timedOut }` instead of failing on a non-zero exit.

The seed shell spawns the srt CLI argv through this helper, with step `seed` and `tmp` = `{run:dir}`. It uses the same `recordPending`/`recordGroup`/`forgetGroup` closures as the environment (`verify-machine.ts:198-220`). Killing the group stops srt and its child together.

### `seeds.log`

The file is `join(dir, 'seeds.log')`, beside `environment.log` (`verify-machine.ts:178`). Append to it as things happen; do not buffer and write in a finalizer the way `envLog` is (`:175-181`). In order, it holds:
- the seed and the expanded sentence;
- the `/tcp` sentence, when a port is `/tcp`;
- each command, then its output chunks as they arrive, then its exit code (or *killed at the timeout*);
- each model call's cost;
- the final note, or the bound that ended the line.

Keep only the tail of the output in memory; the log is where the whole output goes.

**The `/tcp` sentence in the case's result:** change `Seed` to return `Effect<{ note: string | null }, SeedFailed>`, and have `run.ts:315` map a note to `{ status: 'passed', message: note }`. `toAllure` already writes a step's message (`allure.ts:42`). A failed line appends the same sentence to its message.

### `seedModel` at resolve

Nothing in this tree knows which model ids exist: there is no model list in `packages/recipe` or `packages/agent`. So resolve checks only the shape (a non-empty string with no whitespace) and applies the default. A model the runtime rejects shows up on the first call as `unavailable`, and the run ends as an environment failure. This meets the ticket's *"`verify.seedModel` resolves, defaulting to `claude-haiku-5-5`"*. The ticket also asks that a model the runtime does not know be refused at resolve; nothing here can check that, and it waits for a list of model ids, which is not part of this change.

### Out of this change

- **`lingtai verify run`** keeps passing no `seed` (`verify.ts:347`). With `--base` it has no `{run:dir}` and no ports.
- **ADR 0132 on this branch still says the old thing.** `doc/decisions/0132-a-ticket-is-accepted-by-a-script-written-from-it.md:40` says `given: <name> <json>` is *"code: the environment's seed entry"*, and `:73` says *"a seed that fails"* is an environment failure. The §12 the ticket quotes, and `e2e-acceptance.md` §十二, are not in this tree. Writing that down is the documentation ticket's job, not this diff's. Per this brief, that is a superseding file rather than an edit, though the repository's CLAUDE.md says an ADR is edited in place, so that ticket has to pick one.
