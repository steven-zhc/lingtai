---
(no seeds)
---

Wait — no seed is touched, so there is no frontmatter. The note follows.

# #2017 — the shape of `--adopt` and the check on `live.json`

## Where each piece goes

**`evals/adopt.ts` gets the two pure functions and the reader both of them need.** `evals/unit/live.test.ts` is in the `@lingtai/evals` package, and that package cannot import `apps/cli`. `adopt.ts:36-37` already says why: *"is not imported here because `apps/cli` depends on this package"*. Two things the test needs live in `apps/cli` today:

- The prompt hash: `hashOf` and `promptHashOf`, at `apps/cli/src/evals/store.ts:105` and `:117`.
- The reader of `live.json`: `LiveRecord` and `readLive`, at `store.ts:28` and `:327`.

Move all four into `evals/adopt.ts`. Have `store.ts` import them, or re-export them, so the callers in `run.ts` stay as they are. The test must compute the prompt hash the same way the runner does. A second copy of `promptHashOf` in the test would let the two drift apart without anything going red. Hashing with `node:crypto` is still pure, so it fits the file's note at `adopt.ts:2`: *"Everything here is pure."*

**The form is already inside the prompt hash.** `promptHashOf` hashes `[samples' texts, answerForm]` (`store.ts:117-118`). So "prompt, form and model" in the ticket means two comparisons:

- `prompt.hash` against `promptHashOf(entry.prompt)`;
- the model against `entry.runtime.model`.

`entry.runtime.model` is always a string (`define.ts:90`). That makes ADR 0133 §7's *"the present model where code names it"* true for every eval.

- **`adoptRefusal(result, present, today, adoptedBefore): string | null`.**
  - `result` is the narrow shape `adopt.ts` already defines (`RunLike`, `:50`), plus `kind` and `advice`.
  - `present` is `{ promptHash, model }`, both taken from the loaded entry.
  - `today` is what `readLive` returns for **HEAD's** text.
  - The trial's version (`f7e1b0c2b:evals/adopt.ts:148`) is a usable start. It has the order, and the refusals for a part, an unfinished run, a prompt and a model. Change two things:
    - "Run beside the same `live.json`" compares the result's `live` with today's on all three fields. When today's file is **unreadable**, "the same one" means the result's `live` is `{ unreadable: h }` with the same `h`. A `null` hash never matches. `run.ts:802` stores `{unreadable: null}` when git itself failed, and nobody can say that file was the same one.
    - The refusal for an unreadable file says which of the two ways past it applies: the run was run beside that same file, or it was adopted before.
- **`liveMismatch(name, liveText, resultText, present): string | null`.** It takes texts rather than parsed values, so the test does no parsing of its own.
  - `liveText === null` → null. No file is a pass.
  - Unreadable → a failure. Not the same as none, in the test as in the command.
  - Result missing, unparsable, not `kind: 'full'`, or `ended !== 'finished'` → a failure.
  - Hash differs → a failure.
  - `live.model` or the result's `model` differs from `present.model` → a failure.
  - Every message ends the same way: `pnpm evals <name> --full` then `pnpm evals <name> --adopt`, or `pnpm evals <name> --adopt none`, and adopting a run is a person's decision. The trial's `liveMismatch` (`f7e1b0c2b:evals/adopt.ts:165`) names only `--adopt`, so it fails the ticket as written.

**`evals/unit/live.test.ts`** lists the folders under `evals/` that have an `entry.ts` and imports each `entry.ts`. For each, it reads `<eval>/live.json` and `<eval>/results/<run>.json` and asserts that `liveMismatch(...)` is `null`. Print the message itself on failure, so the red line carries the command. The trial's file (`f7e1b0c2b:evals/unit/live.test.ts`) has the right shape, but it imports `Live`, `RunResult` and `promptHashOf` from `define.ts`, and none of them exist there now. It reads files and starts no `git`. Reading the repository's own files in the unit half has a precedent: `packages/actions/unit/tamper-watch.test.ts:34` reads `doc/tamper-watch.md`. `vitest.config.ts:82` already includes `evals/{unit,*/unit}/**/*.test.ts`. Put the fixture cases for `liveMismatch` in `evals/unit/adopt.test.ts`, beside the existing rule tests.

## The command, in `apps/cli/src/evals/run.ts`

**The flag.** `--adopt [<run>|none]`. Its value is optional: the owner's step after the merge is a bare `pnpm evals layout --adopt`.

- `parseArgs` (`run.ts:238-256`) always takes the next argument as the value. `pnpm evals --adopt layout` would then read `layout` as a run name.
- Add an optional-value form to `FlagRow`: the next argument is taken only when it is `none` or matches `runIdOf`'s form, `^\d{4}-\d{2}-\d{2}-\d{4}$` (`store.ts:125`).
- `--adopt` excludes `--full`, `--dry`, `--against` and `--model`, and it refuses a scenario, as `--against` does (`run.ts:479`).
- Send it off where `--against` is sent, at `run.ts:487`: before `installed`, the browser, the cases or a model. Adopting costs nothing and needs none of them.

**The order: everything that can refuse, then the file, then the commit.**

1. `real.dirty` — the same `gitDirty` and `DIRTY_ARGS` as `--full` (`run.ts:1237-1249`, pinned by `apps/cli/unit/evals-dirty.test.ts`). It runs first, for both forms, and its refusal lists the files as `--full`'s does at `run.ts:509-512`. A read that fails refuses.
2. `real.liveAtHead` (`run.ts:1229`, *"never the working tree's"*). A failed read here is *unreadable, hash null*, as at `run.ts:802`. It is not *none*.
3. For `<run>` or no run: read `results/` with `real.fs.results`. Name the run, or take the latest finished full one, with the same name sort as `againstRun` (`run.ts:721`). When a file in `results/` will not read, refuse and name it, as `againstRun` does at `run.ts:715-717`, because it may be the latest. When no run is named and none is finished, say to run `--full`.
   - A named run that is not in the repository's `results/` but is in `real.fs.runs(home)` gets its own reason: only on this machine. A run in neither has another.
4. `adoptedBefore` is asked only when `adoptRefusal` would otherwise refuse for the "beside" reason. It is a new `RealDeps` member, `liveEverNamed(cwd, eval, run)`. Implement it as:
   - `git log --format=%H -- evals/<eval>/live.json`;
   - `git show <sha>:<path>` for each commit;
   - `readLive` on each text, looking for `run`.

   Do not reuse the trial's `git log -S '"run": "<run>"'` (`f7e1b0c2b:apps/cli/src/evals/store.ts:102`). It depends on how the file was formatted, which a person may have written by hand. A failed read refuses. The history of one small file is a few commits.
5. Print the run's advice, then write or remove `live.json`, then commit.
   - The advice is `ADVICE_WORD[recommend]` (`report.ts:9`) and the reason. Print "this run has no advice" when `advice === null`.
   - The file is `JSON.stringify({ commit, model, run }, null, 2) + '\n'`, in that key order, with all three taken from the result. `pnpm fmt:check` covers no `.json` under `evals/` (`package.json:13`), so the file cannot make that red.

**The commit is a new `RealDeps` member: `commitAdoption(cwd, eval, subject)` → `'committed' | 'nothing'`, or a failure carrying git's stderr.** The ticket's two paths hold these rules:

- `commitAdoption` takes the write (or the removal) of `live.json` as a step it runs itself, so the write, the staging and the commit are one operation under one lock: a directory in the git dir, made with `mkdir`, so a second `--adopt` is turned away instead of overwriting the file before the first commits it.
- The paths come from the working tree against HEAD (`git diff HEAD`, never status, which also reports what only the index differs in), what is untracked under the two paths, and what the index holds differently from HEAD there. Each is brought to the working tree (`git add -A` where the file exists, `git rm --cached --ignore-unmatch` where it does not, so a staged deletion from a refused commit is not staged twice). What then differs in the index from HEAD is committed; empty means `'nothing'`: print *Nothing to commit* and exit 0, which gives the ticket's *"what would be written is what HEAD has"*.
- Only the paths status listed go to `git add --` and then `git commit -m <subject> -- <paths>`. An explicit pathspec is `--only`. It commits those paths and leaves another eval's staged result staged, which the integration test checks.
  - The pathspec has to come from status. `--adopt none` when HEAD has no file, or a `live.json` that is neither tracked nor present, would make `git add`/`git commit` fail with *pathspec did not match*.
- The subject is `evals(<eval>): adopt <run>` or `evals(<eval>): adopt none`. It never pushes.
- The `git` helper at `run.ts:1218` keeps only `e.message`. Carry `stderr` as well, so a hook's own reason is what gets printed. The files stay where they are.

**Why the same command can make a commit that failed.** Rerunning reads HEAD's `live.json` again and finds it unchanged. `DIRTY_ARGS` leaves the `live.json` left behind out of the dirty check. So the rerun passes the same refusals and finds the same paths still pending. This is also the answer when a process dies after the write and before the commit, and when two `--adopt` run at once: the second is turned away by the lock, says so, and is rerun.

No new `async` and no new `Effect.run*`:

- `run.ts` is a `HOST_EDGES` row with `run: 1` (`packages/domain/unit/effect-ratchet.test.ts:109-113`).
- Both new `RealDeps` members are Effects over the existing `git` helper.
- The real ones are wired into `import.meta.main` at `run.ts:1305-1316`.

## The report

In `report.ts:253-258`, the block drawn for `advice !== null && r.ended === 'finished'` ends with the line `` `pnpm evals ${r.eval} --adopt ${r.run}` ``.

- `advice` is already null for a part and for `--against` (`report.ts:221`: *"Advice is a full run's own, and `--against` never advises"*). That one condition gives "a finished full report and no other".
- A run whose result fell back to `LINGTAI_HOME` (`store.ts:299-306`) still prints the line. `--adopt` refuses it by name.

## `packages/verify`

Remove these from `packages/verify/src/abilities.ts`:

- `Passed` (`:47`), the `falseAlarms` field (`:62`) and its value in every entry (`:132`, `:149`, … `:225`), and `passed` (`:67`, `:108-112`);
- `promptIdOf`, `Measured` and `measured` (the block after `abilityOf`, around `:331`);
- `createHash`, if nothing else uses it.

Also remove:

- the two export lines at `packages/verify/src/index.ts:51-52`;
- `measured`, `promptIdOf` and the `passed`/`falseAlarms` assertions in `packages/verify/unit/abilities.test.ts:3-107`.

`use` and `asks` stay. Nothing outside `packages/verify` reads any of them today: the `passed` hits in `packages/projector` are a card's count, a different thing.

## What cannot be checked in a pass

The hook-refused commit, the other eval's staged result, and the `--only` behaviour are real git. They go in a new `apps/cli/integration/evals-adopt.test.ts`, modelled on `apps/cli/integration/evals-flow.test.ts` with its scratch repository, and the agent does not run it.

In the unit half, `apps/cli/unit/evals-run.test.ts`-style tests stand in for it, with `RealDeps` faked:

- a failing `commitAdoption` leaves the written `live.json` in the fake filesystem and prints the failure's text;
- a rerun with the same HEAD reaches `commitAdoption` again with the same subject;
- `'nothing'` exits 0;
- `dirty` refuses before `liveAtHead`, `fs.write` or `commitAdoption` is called.

The unit claim that stands in for "two paths only" is the argument: assert that `commitAdoption` is called with this eval's name and nothing that lists paths. The pathspec itself is held only by the integration test.

## CLAUDE.md

Add one sentence near *"`pnpm test` is what the `build` gate runs"*: an agent whose change turns `evals/unit/live.test.ts` red runs `pnpm evals <eval> --adopt none`, which is free, and says so in its PR.
