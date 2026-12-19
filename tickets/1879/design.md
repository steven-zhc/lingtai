# #1879: shape of the change

The design decision is in §3. Step 5 is not one call. Read literally, the ticket's step 5 is "`run:` with the repeats param changed, then `taken-if:` answers `true`". That step cannot fail the ticket's own unit edge, *"a repeats seed whose check cannot tell rows apart fails step 5"*. Suppose a `book` check filters on `title` and ignores `imprint`:
- Step 4 changes `title` too, so it answers `false` and passes.
- Step 5 runs, and the after-check finds the first row, so it answers `true` and passes.

The only call that sees the fault is a `taken-if:` *before* step 5's `run:`. That is exactly what #1875's second `given:` line was reading when it looked for `skipped` (`apps/cli/src/seed-branch.ts:101-105`: *"`took` is a second row, `skipped` is a check that could not tell it from the first"*). So step 5 is the contract's three calls with only the repeats param changed:
1. `taken-if:` answers `false`.
2. `run:` answers `made: true`.
3. `taken-if:` answers `true`.

0132 §12 says the same: *"`run:` with that param changed makes a second row"* (`doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md:437-438`). "Makes a second row" is only known if the check said the row was absent first. This reads the ADR as written; it does not contradict it.

The proof is therefore 3 calls with no params, 4 with params, and 7 with `repeats:`. Each step stays model-free.

## 1. Where it goes

**New: `packages/verify/src/seed-proof.ts`**, exporting `proveSeed`. It is pure over a `SeedShell` (no filesystem, no Effect runtime of its own), like `makeSeedPort`.
- **Input:** the seed, its chain, the chosen params, the shell, `vars`, a deadline, `log` and `signal`.
- **Output:** either `{ proved: true }` or `{ step: 1|2|3|4|5, call: 'taken-if'|'run', params, answer, why }`, which is the first wrong answer.
- Export it from `packages/verify/src/index.ts` beside `makeSeedPort` (`index.ts:37`).

**Do not copy the call logic. Lift it out of `makeSeedPort`.**
- `seed-loop.ts:288-311` (`call`) runs one command with the params as env vars, logs it to `seeds.log` and reads the answer with `readAnswer`. Make it a module-level function that both use.
- Lift `makeOne` (`seed-loop.ts:316-337`) the same way, because the proof makes the parents with it (§4).
- Lift the params call (`paramsPrompt`/`paramsSchema`/`asParams` and the one-of retry, `seed-loop.ts:227-268`) into an exported `chooseParams`.

`seed-answer.ts:4` already expects this split: *"so the loop and the proving step read an answer the same way"*.

**`apps/cli/src/seed-port.ts:59-88`:**
- Split the lazy sandboxed shell out of `seedPortOver` as `seedShellOver(deps)`.
- `seedPortOver` keeps using it.
- The proof gets the same shell, the same `seeds.log` and the same `onShellDown`/`onLogLost`.

**`apps/cli/src/verify-seed.ts`:**
- Replace `twice?: SecondTry` (`:72`, `:80-85`, the `asked`/`sameExcept` wrapper at `:771-783`, the second step at `:788-792`, and `sameExcept` at `:146-160`) with `prove?: ProveHooks`.
- When `prove` is set, `verifySeed` does everything it does today up to the started environment: the recipe, the named seed, `prepare`, the environment's scope and the logs.
- It then calls `chooseParams` once and `proveSeed`, **instead of `launchBrowser` + `runCases`**. No browser is opened, which follows from the ticket's edge: *"`taken-when:` … not part of the proof; it is checked in a case"*.
- Exit codes:
  - 0: proved.
  - 1: a step answered wrongly.
  - 2: could not be tried. This covers the environment, the sandbox, the model being down and `seeds.log` being lost, through the same `reason()` as `:816-844`.
- The failure is handed to `prove.failed(...)` as the structured value, and also printed as one line: `not proved: step N (<call>, params …): <why>`.

**`apps/cli/src/seed-branch.ts`:**
- Delete `secondLineOf`/`SecondLine` (`:100-151`) and `TryResult.repeats`/`events` (`:94-97`).
- Add `TryResult.proof?: ProofFailure`.
- The `code === 0` branch at `:780-802` shrinks to `took = true`.
- The `code === 1` branch (`:806-811`) pushes the failure **verbatim, naming the step**, then the `seeds.log` tail as today.

**`apps/cli/src/seed-branch-live.ts:300-339`:** pass `prove` in place of `twice`.

**`apps/cli/src/verify-init.ts`:**
- `trySeedWith` (`:918`) passes `prove`.
- `InitParts.trySeed` (`:128-136`) returns the code and the failure.
- The note at `:554-555` carries the step's text instead of `'it did not take'`.
- `verify init` gets **no retry loop**: it drafts once today (`:531-538`), and adding a loop is not in this ticket. For `verify init`, "goes back to the agent" means "is the note the seed is written with".

`lingtai seed run` and `verify:` keep the port and `runCases` unchanged. Proving is for writing a seed, not for running one.

## 2. Step semantics (`proveSeed`, in one environment)

The chain's parents are made first, with the contract's `makeOne` (§4). Then, for the lowest seed `S` with params `P`:

1. `taken-if(P)` answers `{taken:false}`.
2. `run(P)` answers `{made:true}`.
3. `taken-if(P)` answers `{taken:true}`.
4. `taken-if(other(P))` answers `{taken:false}`. Skipped when `S.params` is empty.
5. Only when `S.repeats` is set, with `P5 = P` except `repeats → other₂(P[repeats])`: `taken-if(P5)` answers `false`, `run(P5)` answers `made`, then `taken-if(P5)` answers `true`.

Any other answer, `is_error` included, is that step's failure, and the proof stops there. `is_error` is never read as `false` (`seed-answer.ts:7-8`). Each `why` names what the answer means:
- step 1 `true`: the check finds data in a fresh environment.
- step 4 `true`: the check does not answer for its params.
- step 5's pre-check `true`: the check cannot tell two rows apart; make it filter on `$<repeats>`. Reuse the sentence at `seed-branch.ts:792`.

A step-4 `is_error` carries the values tried (the ticket's refusal edge).

**`other(P)`**, which ticket says is "a suffix, declared params only":
- It applies to every key in `S.params`, and only those.
- A value of `""` stays `""`. An empty optional is "not given", and filling it would switch on an optional behaviour or set a second member of a `one-of` (`seed-loop.ts:150-159`).
- It keeps the form. A fixed suffix is added to the value's first run of letters or digits, of the same class: `Dune` becomes `Dunezq`, `42` becomes `427`, and `a@b.com` becomes `azq@b.com`.
- `other₂` uses a different suffix, so step 5's value differs from step 4's.
- It is deterministic, not random, so `seeds.log` and the unit tests are stable.
- Values "no line has made" means values that differ from step 2's. The environment is fresh and the proof is the only writer. Fixture data the application ships could collide; a collision fails step 4 loudly, never silently.

Params that name a parent (for example `project` on `book`) are changed too, as the ticket says. That makes step 4 easy for such a seed, and this ticket accepts it.

## 3. What the edges become

- **No params:** steps 1–3.
- **`taken-when:`:** not called. Seed write no longer launches Chromium.
- **Environment fails to start:** exit 2 by the existing path (`verify-seed.ts:651-664`). No step is reported.
- **Model cost:** one `chooseParams` call per try. It cannot be avoided, because a param's declaration is free text (`seeds.ts:22`). Today's repeats try paid two (`verify-seed.ts:782` asks a second line). The steps themselves call no model, and the agent's retry is still the only model call that grows with the number of rounds.
- **Deadline:** the environment's `timeout` bounds params, parents and steps 1–4, as it bounds one line today (`seed-loop.ts:221-222`). Step 5 starts a fresh `timeout`, as #1875's second line did. Running out of time is a step failure, `killed at the timeout`, and goes to the agent.
- **Ctrl+C or the wall/usd bound running out mid-proof:** the same as today. `abort` gives 130, and `exhausted` ends the loop (`seed-branch.ts:769-776`). Nothing is pushed beyond what the round already pushed.
- **Retry:** each round starts a fresh environment (unchanged), so no state from an earlier step survives into the next try.

## 4. A seed with `needs`

The parents run first with the contract's `makeOne`: skip on `taken`, otherwise `run` then `taken-if`. A parent that does not take is reported as the chain's failure, named for the parent (`whose()`, `seed-loop.ts:177-181`). It is **not** reported as step 1. The proof is about `S`; its parents were proved when they were written.

## 5. Tests (unit only)

**`packages/verify/unit/seed-proof.test.ts`** uses a fake `SeedShell` backed by an in-memory set of rows keyed on the params it is handed:
- A check that ignores its params fails at step 4.
- A repeats seed whose check ignores `repeats` fails at step 5's pre-check.
- A good seed passes. Assert the call count is 3, 4 or 7.
- A step-4 `is_error` carries the tried values.
- An empty optional stays empty.
- A parent that does not take is not step 1.
- `other()` on `Dune`, `42`, `a@b.com` and `""`.

`packages/verify/unit/seed-loop.test.ts` must stay green unchanged, since the lift is a refactor.

In `apps/cli/unit/seed-branch.test.ts`, replace the `secondLineOf`/`twice` cases with: a `TryResult` carrying `proof` becomes a note that names the step and quotes the answer, and the round goes again. `apps/cli/unit/verify-init.test.ts` gets the same: the written note carries the step.

The real environment and sandbox path is integration-only and out of reach in this pass. The unit claim that stands in for it: `verifySeed` with `prove` and fake `startEnvironment`/`seedShell` parts reaches `proveSeed` and never calls `launchBrowser` or `runCases`.

## 6. Brief and restart

- **`apps/cli/assets/skills/write-seed/SKILL.md`:**
  - §5 (`:90-95`) says that `seed write` proves the seed in the five steps, and that the agent sees the first wrong step.
  - §8's repeats paragraph (`:144-158`) says that step 5 asks `taken-if:` before the second `run:`.
  - Its *"tries the seed twice"* wording goes.
- **`commands.ts:659`:** the `seed write` help says *"tries the seed with `seed run` … until it takes"*. Change it to "proves it (0132 §12)".
- **#1858 restart:** `packages/verify` is on the verification path, and `seed-loop.ts` is what `verify:` runs. After this lands, `pnpm lingtai restart "picking up #1879"`. `lingtai status` names the commit until it is done (`apps/cli/src/verification-path-hint.ts:2-7`).
