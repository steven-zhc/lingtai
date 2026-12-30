## Shape

Three pieces, all under `apps/cli/src/evals/`. `packages/verify` does not change.

1. **`layout.ts`**: `runCase` gains a `runStamp` parameter. Today it is hard-coded as `runStamp: \`evals-${c.name}\`` (`layout.ts:260`), which is exactly the trap the ticket names. The dry path passes what it passes today.
2. **A new pure file, `score.ts`**. It holds:
   - the grade of a case over its three runs;
   - the verdict of a set of cases;
   - the summary rendered as markdown.

   It has no IO, so most of the "Done when" list is proved here with plain values and no fake browser.
3. **`run.ts`**: the real path and its model wrappers. Its `import.meta.main` block stays the only `Effect.run*` in the folder. `HOST_EDGES` lists `apps/cli/src/evals/run.ts` with `async: 0, run: 1` (`packages/domain/unit/effect-ratchet.test.ts:108-113`). So the new code adds no `async` function and no second run. Write every write, `mkdir` and `git rev-parse` as `Effect.tryPromise`, the way `readCases` does (`layout.ts:270`).

## The real model and `--model`

Build the port the way `verify run` does: `createRuntime('claude-code', { tools: 'none' })`, then `prepare(chatId)` once per run, with the `rm(chatDir(chatId))` finalizer, then `runtimeModel(runtime, where, runnableEnv({}))` (`verify.ts:581-591`, `verify.ts:116`). Leave out the reader runtime, because no layout case has a `look:`.

Do **not** add a model field to `RunDeps` for `--model`. The runner fixes the place call's model at `STEP_MODEL` (`run.ts:420`: `call(prompt, schema, \`${line}:${tries}\`, STEP_MODEL)`). Instead, the eval's own wrapper replaces `q.model` before the call reaches `runtimeModel`, which passes `model: q.model` to the runtime (`verify.ts:134`). Production's runner stays as it is, and the override exists only in the eval.

The summary needs two values from the list:
- **`measured`**: `measured(layout, [modelRan])` (`abilities.ts:331`), where `layout` is `ABILITIES.find((a) => a.id === 'layout')`.
- **the prompt's id**: `promptIdOf(layout)` (`abilities.ts:319`).

## Wrapping order

For each run of a case, the model is wrapped in this order, outermost first:

`recording` (#1995, `layout.ts:149`) → **budget** → **model override** → `runtimeModel`

`recording` stays outermost so that a label refused at the first call aborts before the budget is asked and before any money is spent (`layout.ts:156-160`).

The budget wrapper is the run's single cost ledger. For each call it does these steps, in order:

1. **Cap check.** If `total + 0.30 > 5`, it sets `halt = 'cap'`, aborts, and returns `{ answer: null, costUsd: 0, failure: 'stopped: the $5 cap' }` without calling the inner model. This answer is not a cost and is not added to the ledger.
2. **The call.** It calls the inner model.
3. **Record before anything can abort.** It adds the cost to the ledger (`null` adds $0.10 to `total` and 1 to `unpriced`) and writes the answer file (below). This copies `verify-machine.ts:419-425`: *"The receipt is taken first, before anything here can stop the runner: an abort interrupts its race ahead of its own `spent`"*. The runner's own `spent` stays `Effect.void`, as it is in `layout.ts:255`.
4. **Single-call check.** If `costUsd > 0.30`, it sets `halt = 'one call cost $X in case <name>'` and aborts.

## Two signals

A cap stop must not be Ctrl+C. `deps.signal` is the signal handed to `Effect.runPromiseExit` (`run.ts:169`): aborting it interrupts the host fiber, the scope closes the browser and the server, and no summary is written. That is correct for Ctrl+C and wrong for the cap, whose summary must say *incomplete*.

So the run gets a second controller, `halt`, which belongs to the eval. Each run of a case gets its own controller, as today (`run.ts:96-106`), and that controller follows both `deps.signal` and `halt`.

**Trap:** a run stopped by `halt` comes back from `runCases` as `end: 'interrupted'`, and `stopOf` turns that into a harness stop (`layout.ts:224`), which means no summary. Check `halt` **before** `stopOf`:
- `halt` set: the set is *incomplete*. Any case whose three runs did not all finish is dropped from the scores, and the summary is still written.
- `halt` not set and `stopOf` non-null: this is the "broken or skipped step" edge. The run stops and writes no summary, as in #1995.

A model call that fails or times out needs no code here. `runtimeModel` turns a crash into a `failure` answer (`verify.ts:146-159`). `placeValue` then records a failed try and continues to the second (`run.ts:822-825`), and `gradeCalls` grades the run *no answer* (`layout.ts:206`).

## Identity and folders

The run id is the UTC minute, `YYYY-MM-DD-HHMM`, taken from an injected `now`. The same string names three things:
- the `LINGTAI_HOME` folder, at `stateDir()` (`packages/env/src/index.ts:1284`) `/evals/layout/<run>/`;
- the summary file, `<evalsDir>/layout/results/<run>.md`;
- the stamp prefix.

The folder is made with a non-recursive `mkdir` after its parent exists, before the browser is launched and before any call. If it already exists, the run is refused, and the refusal names the path. The ticket's two-runs-in-one-minute edge falls out of this: both runs want the same name.

Each run of a case gets `runStamp = \`evals-layout-${run}-${case}-${n}\`` with `n ∈ 1..3`. Call ids then differ by case and by run (`run.ts:400`), and so do the Claude sessions.

Files under the run's folder, none committed:
- `<case>/<n>/call-<try>.json`: the answer, `costUsd` and `unpriced`, written by the budget wrapper as each answer arrives;
- `<case>/<n>/grade.json`: written once that run is graded.

`evals/layout/prompt.snapshot.md` is written from `q.prompt` of the first call that actually reaches the inner model.

The function takes `evalsDir` and `home` as arguments, along with `now`, `commit: () => Effect<string>` and `makeModel`. The tests point all of these at fakes and a temp directory. The temp directory makes those tests integration under the suite's rule (a temporary directory is still the filesystem). So the unit tests cover the scoring and the counting through `score.ts` and a fake `write` function passed in as a dependency. Only the `mkdir` refusal needs the real filesystem. If you test it, it belongs in `integration/`. Otherwise leave it as a one-line Effect with no test.

## Proving the labels before spending

The comment at `layout.ts:147` says *"A real run should start with a full `--dry` pass, so that every label is proven before any money is spent."* Do that. The real path runs the existing dry loop over the selected cases first, in the same browser and server. If any case is not *right*, it prints the dry results and exits 1 without making a model call. The dry pass costs browser time only.

## Scoring (`score.ts`)

**A case's grade.** A case is *right* when all three runs are. If every wrong run was *false alarm*, the case is *false alarm*. Otherwise its grade is the first of `no answer, not found, miss, wrong element` (the `Grade` order, `layout.ts:183`, which `gradeCalls` applies in that order) that appears among its runs.

**The set's verdict.** The set is *incomplete* if `halt` was set. It *fails* if any case is graded other than right or false alarm, or if the number of false-alarm cases is above `layout.falseAlarms`. That limit is 1 (`abilities.ts:225`). A `null` limit, meaning undecided, allows 0. Otherwise it *passes*.

**Reported counts:**
- each grade's count of cases;
- *runs differ*: cases whose three run grades are not all equal;
- *recovered*: the share of runs that had a second call in which `recovered === true`;
- cases left out by `--held-out` or by its absence, from `CaseFile.heldOut` (`layout.ts:35`);
- cost: priced dollars, plus the unpriced count shown separately, never folded in as zero.

**Exit code.** 0 for *passes*, 1 for *fails* and *incomplete*.

**Flags.** Flag parsing extends `run.ts:56-61` to `--dry`, `--held-out` and `--model <name>`. Keep `--dry` exactly as it is. Combining `--dry` with `--model` is refused, because a dry run calls no model.
