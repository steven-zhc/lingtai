# #1648: the `verify:` plugin at `build`

## Where it goes

| Package | What changes |
|---|---|
| `packages/recipe` | `verifyPlugin`: `at` holds `build` only, it is a `verdict` action, and it has one field, the environment's name. At resolve, refuse a `verify: <name>` that `verifyOf(recipe).environments` (`settings.ts:197-206`) does not name. A recipe with no `verify:` block names no environments, so a `verify:` entry there is refused too. `PLUGINS` goes from 14 to 15 (`recipe/unit/plugin.test.ts:743`), and `conductor/unit/step-matrix.test.ts` gets the new cell. |
| `packages/actions` | `createVerifyAction(port: AcceptancePort)`. It does no IO of its own. It asks the port for one run, decides the verdict with a pure function over the results it gets back, and decides whether to run again. |
| `packages/conductor` | `acceptance-port.ts` builds the real port. See "The composition moves out of the CLI" below. |
| `packages/verify` | Two small additions to ports this package already has, covered under spend and restart below. |
| `packages/domain` | The new outcome arm, the new `SpentFor` member, and the pure verdict function. |
| `packages/projector` | `spend.ts`. |

## The composition moves out of the CLI

Everything that turns `@lingtai/verify` into a running script lives in `apps/cli` today:

- the model port: `runtimeModel`, at `apps/cli/src/verify.ts:114`;
- the seed port: `commandSeed`, at `:65`;
- the look reader's settings: `readerSettings`, `prepare` and `chatDir`, at `apps/cli/src/discuss.ts:186-210`;
- the scope that starts the environment, launches the browser and calls `runScript`: `verifyRun`, at `verify.ts:268`.

`@lingtai/conductor` cannot import from `apps/cli`, and `@lingtai/verify` must not take any of this either. 0132 §5: *"The subsystem is `@lingtai/verify`, and it does not know Lingtai. The model and the spend record are ports handed in."*

So move that code into `packages/conductor/src/acceptance-port.ts`, and have the CLI import it back from there. The CLI already imports `@lingtai/conductor/projects` (`verify.ts:14`). Add `@lingtai/verify` to the conductor's `package.json`; today only `apps/cli/package.json:31` has it.

Keep `@lingtai/verify/playwright` behind a dynamic `import()`. The CLI's header says it is *"imported lazily by the command, and `playwright` lazily inside the adapter"*, and a daemon should not load a browser library at start.

`lingtai verify run` must keep behaving exactly as it does now. Its existing tests are what show the move changed nothing.

## The port, and where the verdict is decided

```
AcceptancePort = (run: { environment, scriptPath, resultsDir, signal, onSpent, onGroup })
  => Effect<{ _tag: 'Ran', results: AllureResult[], end: RunEnd }
          | { _tag: 'EnvironmentFailed', step, message, tail }
          | { _tag: 'NoScript' } | { _tag: 'Unparsable', refusals }>
```

The port does all the IO:

- reads the script at the path the attempt's own recipe names, the same way `acceptanceScriptCheck` does (`thePathForThisTicket(verify.scripts, ref)`, `conduct.ts:2492-2502`);
- parses it;
- starts the environment with `cwd` set to the attempt's worktree joined with `workdir`, never `git rev-parse` of the daemon's own cwd as the CLI does (`verify.ts:209`);
- runs the script;
- reads `allure-results/*-result.json` back. 0132 §10: *"Lingtai reads the same files back — for red or green, for the fixer's brief"*.

The verdict comes from a pure `acceptanceVerdictOf(results)` in `domain`:

- Every use case `passed`: green.
- Any use case `broken`: an environment failure for the whole action. The ticket says so; see the edges.
- Otherwise: red. The evidence is one block per failed use case: the failing step's line, the model's reason, and the screenshot's path.

The verdict reads the parsed files and never `RunSummary`. That is what lets the conductor tests in Done when use a fake port that returns result objects as values, with no temporary directory (0060 §1).

## The environment arm

The action returns `verdict: 'failed'` with an `environment: { step, message, tail }` field. `process-action.ts:236-257` sets precedent for this: there, `sandboxUnavailable` rides on a failed result. Carry the field onto the verdict action's `Completed` result in `StepOutcome`.

`verdictFellShort`'s `Completed` arm (`attempt-next.ts:236-237`) checks that field before calling `verdictRefusedAs`. It answers `Propose{ EnvironmentFailed{ from: 'build', step, message, tail } }`, and throws `ImpossibleOutcomeError` at any other step.

This is a new `Proposal` member with a new `JudgeWhen` value, `'environment'`, which is the reason 0108 §18 already names. It must copy `SandboxRefused` at every place `SandboxRefused` appears:

- `judgeWhenOfTag` (`proposal.ts:92`) and `fromOf` (`proposal.ts:395`);
- the empty offer at `respond.ts:724`: *"Nothing is pushed … the hold says nothing but a person was on offer"*;
- `BUILT_IN_FOR` set to `null` (`respond.ts:912`);
- `REFUSED_ROW` in `judge-agent.ts:178`;
- a refusal at resolve for `judge … when: environment`, written beside the one at `recipe.ts:3581-3589`;
- `wait.ts:437`, `:802` and `wait-words.ts:304`.

Every one of those switches is exhaustive, so `tsc` finds any copy you miss.

Do not wire `actionFor`. Its header says *"nothing calls this yet — acting on a cause is #1258's"* (`respond.ts:~990`).

Why not use `sandboxRefusedOr` (`attempt-next.ts:406`)? That function rewrites *after* `verdictRefusedAs` has built a `BuildRed`. The environment belongs to the deciding action, so it is decided in the arm. If an earlier `run:` in the same step was also refused a host, the step still reaches a person. That is acceptable, because both outcomes go to a person.

## Rerun (0108 §17)

On red, the port runs once more, in a **fresh environment** (a new `{tmp}` and `{port}`), so the second run does not inherit the data the first run seeded. Before the second run starts, move the first run's results to `verify/first-run/allure-results/`. `verify/allure-results/` (0132 §10) then always holds the last run.

**Red then green is red.** §17 lets a flaky red pass only if *"(2) no failing test's file is in this ticket's diff; (3) that test has failed on the base before"*. For a ticket's script, (2) is false because `design` committed the script, and (3) can never be true because the script never runs on the base. So the rerun never turns a red into a pass. What it buys is evidence: the fixer's brief names the use cases that passed on the second run. This is §17 as written, so no ADR changes. If the operator meant green-on-retry, that is a new ADR that supersedes §17 for scripts, not something to slip in here.

An environment failure on either run is the environment arm. It is never rerun.

Do not reuse `spec.flaky` (`process-action.ts:224-257`). Its reads (`flaky-port.ts`) are about a `run:` command's tests.

## Did not finish

A pass that is aborted mid-run, or one that reaches the day's ceiling, makes `runScript` end with `end: 'interrupted'` (`run.ts:602-604`). The action then returns **`verdict: 'never-ran'`, `runtime: 'claude-code'`**. That goes through `NeverStarted` → `Requeued{NeverStarted{scope:'conductor'}}` (`action.ts:1258-1274`, `attempt-next.ts:238-239`, `:542-544`). **A project's own lock (a pause, the day's ceiling) is marked `projectLocked` and reads `scope: 'work-item'` instead**: the item is requeued and no account is locked, since `conduct.ts` stands the account down only for an ending that is not so marked.

This is the only "judged nothing, buys nothing" ending that is legal at `build`:

- `did-not-finish` maps to `Interrupted`, which throws at `build` (`attempt-next.ts:505`).
- `failed` would buy a round.

A drain or a reached ceiling stops this project and no other, so it is not an account's wall and is not answered as one.

Whether the next pass resumes at `build` or claims fresh is settled by the log: the `StepStarted{step:'build'}` that follows on the same attempt stream, if there is one.

For the ceiling: the port checks the day's ceiling before each model call, using the same read the agent dispatch uses, and aborts `signal` when the ceiling is met.

## Spend

`Spent`'s receipt (`ports.ts:44-50`) gains `useCase: string` and `line: number`. `run.ts:220-236` already has both in scope: `uc` and the `line` passed to `ask`. The port appends one `RunSpent{ for: Acceptance{ step: 'build', name, round, useCase, line }, runtime: 'claude-code', … }` per receipt.

`{useCase, line}` is **not unique**. Retries, the INVALID re-read and the §17 rerun all repeat it. That is fine, because `spend` keeps one row per `RunSpent` (`spend.ts:2`).

The fold has to change, though. `spend.ts:268-270` fills `step`, `action` and `round` only for `_tag === 'Action'`. Fill them for `Acceptance` too, or acceptance spend disappears from every per-step read. The projector test asserts exactly that.

`apps/board/src/lib/history.ts` switches on `for._tag` and needs the new member. Then run `pnpm events:generate`.

## Restart mid-run

`startEnvironment` starts each command in a group of its own. A SIGKILL of the daemon is the one case it cannot cover (`environment.ts:10-12`: *"A `SIGKILL` of this process cannot be covered"*). The existing reaper, `killWorkerEffect` (`packages/daemon/src/reconcile.ts:597`), kills only the claim's `host:pid`. Its guard is `isOurs`: *"a node process whose command line names lingtai"* (`:581-587`). An app's `pnpm dev` would fail that guard.

So:

- `StartOptions` gains `onGroup(pid, command)`, and `EnvironmentSpec` stays as it is.
- The port records `{ host, pid, command }` per live group in `~/.lingtai/runs/<project>/<runId>/verify/groups.json` and removes each entry when that group is stopped.
- When reconcile releases a dead claim for that `runId`, it reads the file first and SIGKILLs each group. The guard is the host plus the recorded `command` matching the group leader's command line, not `isOurs`.

Only `pnpm test:integration` can check the kill itself, and nothing runs that before the merge. The unit-level stand-in is a pure `groupsToKill(record, thisHost, commandOf)` tested with an injected process table: a matching group, a group on another host, a reused pid, and an unreadable command.

## Missing script

Nothing in this worktree adds or reads `lingtai:spec` or `lingtai:brief` (no `'brief'` anywhere in `packages/*/src`). Decision:

- Add a pure `acceptanceClassOf({ labels, kind, body })` in `domain`. A person's label wins; otherwise apply 0132 §8's rule: kind `bug`, or no `## Use cases` section, is `brief`.
- `NoScript` under `brief` passes, with *no acceptance script* as the evidence.
- `NoScript` under `spec` is red: *no script was written*.
- `Unparsable` is red and quotes `path:line: reason`, as `verify.ts:309-313` prints it.

## Not on the base

No new branch is needed. `baseCheckQuestion` returns `notBuilt: 'not a run: action in the recipe'` for any entry that has no `run` (`base-check.ts:437-438`), and `conduct.ts:4528-4535` turns that into `notRed`. The test pins this: a red from the fake port buys a round, and the base-check port's `ask` is never called.

## Sandbox

The port spawns the environment directly and never goes through `spec.sandbox`. srt never sets `allowLocalBinding` (`packages/sandbox/src/policy.ts:183-191`), so a sandboxed environment could not bind or be reached on localhost. 0132 §6 agrees: *"The conductor starts and stops an environment, never an agent."*

Put `verify:` last in `build:`, after the `run:` checks. Resolve does not enforce the order; `doc/plugins/verify.md` (from `_template.md`) says why: a `run:` that refuses stops the pipeline (`action.ts`'s `skipped`), so the script, which costs money, only runs on a build that is already green.
