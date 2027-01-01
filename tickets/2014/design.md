---
# #2014 design: `pnpm evals layout --full`

## Where it goes

Almost all of the change is in the four files #2013 left: `apps/cli/src/evals/{run,store,report,ask}.ts`. Nothing outside `apps/cli/src/evals/` and its tests needs to change. No event is appended and no projection is read, so the log settles nothing here. The `ask.ts:3` comment applies: *"There is no `async` and no `Effect.run*` here: the only IO is the `write` that is handed in"*. New git and filesystem IO goes through `RealDeps` (`run.ts:122`) as Effects. `run.ts` is a `HOST_EDGES` row with `run: 1` (`packages/domain/unit/effect-ratchet.test.ts:109`), and `apps/cli` is at `async: 0` in the baseline. A new git or fs helper is an `Effect.tryPromise` like `gitHead` (`run.ts:780`), never an `async` function.

Two lines in the ticket's *What is there* are out of date. Build from the code:
- The commit is read at `run.ts:607`. That is already before the first case (`forEach` is at `:678`), but it comes after the run folder is made (`:596`) and the model is started (`:601`). It uses `git rev-parse --short HEAD` (`:782`), which gives 7 or more digits, not 9. Failures are swallowed into `'unknown'` (`:784`).
- The working tree is already read, but only recorded: `gitUncommitted` (`:787`) runs `git status --porcelain --untracked-files=all`, which lists untracked files one by one. It never refuses, it excludes nothing, it runs in whatever directory the process happens to be in, and a failure becomes the line `'unknown'` (`:794`).

## The pieces

1. **Flag.** Add a `FLAGS` row (`run.ts:157`) `{ flag: '--full', takes: null, excludes: ['--dry'] }`. That refuses `--full --dry` through the existing clash check (`:203-206`). Add `full` to `Parsed`. In `evalsMain`, refuse `--full` when `scenario !== undefined` (*a full run is of the whole eval*). `--full` with no name already ends at `'没有写名字'` (`:389`). `--model` is checked as it is now (`:390`) and further at `makeModel`, as in #2013.

2. **Tree check and commit, before anything else.** Put both right after the eval is known and before `loads` (`:423`), so they come before the free check's browser. Replace `commit`/`uncommitted` in `RealDeps` with two Effects that **can fail** and take the repository root (`dirname(evalsDir)`) as `cwd`:
   - `head(cwd)`: `git rev-parse HEAD` cut to 9 characters. Don't use `--short=9`, which grows past 9 when the prefix is ambiguous.
   - `dirty(cwd)`: the trial branch's `uncommitted` (`git show f7e1b0c2b:apps/cli/src/evals/store.ts`, about line 90). It adds `'--', '.', ':(exclude,glob)evals/*/results/**', ':(exclude,glob)evals/*/live.json'` to the status call. That pathspec is the whole of the *results/ and live.json don't count* rule. Take it as it is, with `--untracked-files=all` kept. ADR 0133 §7 says *"outside `results/` and `live.json`"* for `--full` and for `--adopt` alike.

   Read the commit first, then the status. If either fails, the run is refused, not recorded as `'unknown'`: print git's message, exit 1, nothing spent. If `dirty` is not empty, print each file and exit 1. This is the one place a held-out case's name may appear, because the path is the person's own edit.

   Part runs switch to the same `dirty` for their `uncommittedChanges` record. They keep recording and never refuse (§8: *"A part may be run on uncommitted code"*). Carry the commit into `realRun` as a value, not as `real.commit()` called at `:607`. That is what makes *a commit made while the run goes on* true by construction.

3. **Choosing the cases.** At `:462`, `full` keeps `asked` whole, the way `dry` does. That is all there is to *all 20 cases*.

4. **The free check (`:509-547`) must not name a held-out case.** Today a wrong or faulted case prints `lineOf` (`:523`), which names it (`:344-357`). For a held-out case, print one line instead: a held-out case's expected answer is wrong; run `pnpm evals --dry layout`, which names it. Then exit 1 as now (`:526`, `:545`). Don't print the fault's message either: it describes the page.

5. **Two runs in one minute, checked in both places before spending.** `mkdirNew(runDir)` under `LINGTAI_HOME` (`:596`) already refuses a second run there. Records always go there, so it also acts as the lock between two runs that are going on together. For `--full`, also refuse when `evals/<eval>/results/<run>.json` or `.md` exists. A first run may have been committed from another machine, or its `LINGTAI_HOME` folder deleted. Do that check before `mkdirNew`. Write the repository files with an exclusive create (`flag: 'wx'`), because §9 says *"Results are never changed or deleted by the command."* Add `exists` and `writeNew` to `RealDeps['fs']` (`:133`) so the unit tests can fake them.

6. **Saving: the JSON first, then the report that knows where the JSON is.** The ticket wants the report to say *that the JSON has the name* only *where the JSON was saved*. So:
   - Replace `save` (`store.ts:194`) with this order for a full run:
     1. Write `results/<run>.json`.
     2. If that fails, write `<runDir>/result.json`.
     3. Build the report with the path where the JSON ended up, or `null`.
     4. Write the report next to the JSON, under the same fallback rule.
   - When the repository could not be written, the screen says so and gives the `LINGTAI_HOME` path.
   - When neither place could be written, the report is printed with `null`, nothing is saved, and the exit code is 1, as `:731-733` does today.
   - When the JSON was saved but its report was not, print the report, name the report file that is missing, and exit 1, as `:725-729` does.
   - When the pair landed under `LINGTAI_HOME`, the exit code is the run's own (0 if it finished). The screen line is the signal.
   - Interrupted runs are saved the same way. Nothing here depends on `ended`.

   The screen ends with the report's heading and the repository-relative path (`evals/layout/results/<run>.md`), as `:723-724` does with the absolute one.

7. **`store.ts`.**
   - `kind` is hardcoded `'part'` (`:158`); make it a parameter.
   - Add `productionModel` to `RunResult`, from `loaded.ev.runtime.model` (`run.ts:606`), so the report can say which model production uses when `--model` differs. §9 builds the report *"from the JSON"*, so it cannot come from anywhere else.
   - For `--full`, `uncommittedChanges` is `[]` by construction.
   - Add a reader of earlier full runs: `results/*.json`, parsed, keeping `kind === 'full'` with the same `prompt.hash` and `model`, sorted by name. The trial's `store(...).full` (same file, about line 73) does this and skips the `.md`-only files. `evals/layout/results/2026-12-31-0242.md` and `-0247.md` are of the earlier form and are not counted. Read it **before the first call**:
     - `ENOENT` means there are no earlier runs.
     - Any other failure to read the directory refuses the run for free.
     - A file that does not parse, or has `format !== 1`, is not counted, and the report names it.

     These earlier runs go to `reportOf` as a second argument. They are not stored in this run's JSON: they are other runs' data, and §7 says code *"shows"* them.

## The decision that isn't obvious: where a held-out name can leak

A report that hides held-out rows is not enough. Today the name also reaches text that is copied onto other cases and onto the screen, through four routes:

- `ask.ts:161`, `:162` and `:187` put `${o.caseName}` into `Halt.why`. `run.ts:690` copies `halt.why` into **every** not-run case's `why`, and the report prints those (`report.ts:81`, `:130`). A held-out case that hits the cap (`:161`) names itself with `by: 'cap'` and `caseName: null`.
- `run.ts:652` puts `r.fault.message` into `Halt.why`. That message describes the held-out page.
- `run.ts:650` prints `lineOf`, which names the case.
- `run.ts:636` puts records at `<runDir>/<scenario>/<case>/<n>`. A failed write prints that path (`:616`) and stores it in `recordsLost` (`:615`), which reaches the JSON and the report (`report.ts:110`). The Claude session stamp (`:646`) carries the name too.

The rule is to **fix it at the source, not by string replacement afterwards**. Text that is shared, copied or printed never names or describes a held-out case. Only the case's own JSON entry does.

- `RecordedOptions` (`ask.ts:67`) gets a `label` for text, separate from `caseName`. For a held-out case the label is fixed wording such as `heldOut 的一道题`. `Halt.caseName` keeps the real name (`ask.ts:188`) because `run.ts:691` matches `notRun.stopped` on it, and the JSON is an allowed place.
- For a held-out fault, `Halt.why` carries only the label and `STOPPED_KIND`. The fault's message goes only onto that case's own `NotRun.why` in the JSON. Add a field to `Halt`, for example `detail`, for that.
- The screen line at `:650` uses the label for a held-out case.
- A held-out case's records and stamp use its case hash (`hashes`, `:585`) in place of `<scenario>/<case>`, for example `<runDir>/heldOut/<hash>/<n>`. Then `recordsLost` and `could not write` show no name.
- `reportOf`, for `kind === 'full'`:
  - The cases table (`report.ts:117`), the wrong-cases table (`:140`) and the not-run list (`:130`) show ordinary cases by name.
  - Held-out cases get one line: how many there are, how many were wrong and in which items (the grader's item names, **without the reasons**, which describe the page), and how many were not run. That is ADR 0133 §8: *"The report and the agent give only how many were wrong and in which items."*
  - When a held-out case stopped the run, the line at `:81` says that a held-out case stopped it, gives `STOPPED_KIND[kind]`, and, if the JSON was saved, says that the JSON names it.
  - `STOPPED_BY` (`:32`) already covers cap and Ctrl+C.

The heading (`report.ts:76`) for a full run is `# layout：没考完` when `ended === 'interrupted'`. Otherwise it is `达到标准` when no case is wrong and `没达到标准` when one is (§7: *"The standard is that no case is wrong"*). `targetOf` is not used for a full run. Part runs keep `没法比`. *考的是什么* adds:
- `第 n 次全部考这个提示词和模型`, followed by each earlier run's name and `对 x / 共 y`;
- the model, and production's model when they differ.

The exit code stays as `run.ts:384` has it: 0 for a finished run whatever it found, so a run below the standard still exits 0.

## Edges the ticket leaves open, decided here

- **A process killed halfway:** nothing is saved. Its `LINGTAI_HOME` folder still exists, so a rerun in the same minute is refused. This is #2013's behaviour and stays unchanged.
- **The earlier-runs reader fails partway:** handled as in item 7. It never fails a run that has already spent money, because it is read before spending.
- **A file renamed from a counted path into `results/`:** `git status` reports it under its new path and pathspec matching decides. This is accepted.
- **Seeds:** none are touched.

## Tests, and what stands in for the integration one

- The unit tests go into `apps/cli/unit/evals-run.test.ts` and `evals-report.test.ts`, with the fakes #2013 already uses.
- The leak test is a table with one row per stop kind: `case` with `page`, `measurement`, `case` and `service`, plus `cap` from a held-out call's `out-of-usd`, `cap` from the ledger, and `ctrl-c`. Give the held-out case a unique name such as `align/zz-held`. Assert that the name is in the saved JSON and appears in no `deps.out` line and nowhere in the report. Also cover a held-out case that fails a record write.
- The integration test is `apps/cli/integration/evals-flow.test.ts`; the trial's version can be taken and checked against this ticket. It uses real `git init` in a temporary directory, a fake model and a fake browser, and `head` and `dirty` pointed at that directory. It shows a full run saved under `results/`, a changed tracked file refused by name, and an untracked file in a new folder named on its own line.
- It cannot run in a pass, so nothing checks the git semantics before the merge: that the `:(exclude,glob)` pathspec excludes, and that `--untracked-files=all` splits a folder. The unit-level stand-in checks two things: that `dirty` calls git with exactly those arguments and with `cwd` set to the repository root, and that a faked git failure refuses with no call made.
