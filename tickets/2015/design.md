## Design note for #2015: comparing two eval runs of layout

### Where it goes

- **`evals/adopt.ts`** holds the pure comparison: the reading of `live.json`, `compare`, `incomparable`, and how each shared case is sorted into a list.
- **`apps/cli/src/evals/store.ts`** holds the result's new fields and the reader for saved runs.
- **`apps/cli/src/evals/report.ts`** holds the `## 和在用的比` section, the lists, the part's heading and the prompt's changed lines.
- **`apps/cli/src/evals/run.ts`** gets two new IO dependencies and the `--against` branch.
- No seed changes.

### 1. `adopt.ts` cannot import `RunResult`; it declares the shape it reads

`store.ts:7` imports `RULES` and `caseRight` from `@lingtai/evals/adopt`, and `evals/package.json` depends only on `@lingtai/verify` and `effect`. Importing `RunResult` from `apps/cli` would make a cycle.

The trial branch avoided this because its types lived in `evals/define.ts` (`import type { CaseResult, Live, RunResult } from './define.ts'`). Here they live in `store.ts:14-79`, and `NotRun` pulls in `StoppedKind` from `ask.ts`.

So `adopt.ts` declares the minimal structure it reads, and `store.ts`'s `RunResult` already matches it:
- `run`, `ended`, `model`, `grader`, `prompt.hash`
- `cases[]`: `hash`, `heldOut`, `right`, `promptHash`, and `runs[]` with `right`, `costUsd`, `seconds`, `secondCall`

No types move.

### 2. How a shared case is sorted: the trap in Watch out

Take from the trial's `compare` only the matching by hash and the overall word. Its `changeOf` returns `'wavered'` for a difference of one, and the trial's report then "marks" a newly wrong case inside that list. That is the bug the ticket names.

For each shared case, compute four numbers:
- `wasFirst` and `nowFirst`: right runs among the first three (`runs.slice(0, RULES.runsPerCase)`).
- `wasRight` and `nowRight`: the case's stored `right`, which counts the second three (`caseRight`, `adopt.ts:20`).

Then take the first list that fits:

| Condition | List |
|---|---|
| `nowFirst - wasFirst >= 2` | 变好的 (also say when `right` changed) |
| `wasFirst - nowFirst >= 2` | 变差的 (also say when `right` changed) |
| `wasRight && !nowRight` | 新做错的 |
| `!wasRight && nowRight` | 新做对的 |
| difference of one | 有波动的 |
| both wrong | 两次都错的 |
| anything else | not listed: unchanged and right |

The `right` check comes before the difference on purpose, because it also catches a difference of **zero**. Example: 2/3 then 3/3 before, 2/3 then a failing second three now. That case is newly wrong with no wavering at all. Add it to the tests beside the 3/3 → 2/3 case the ticket asks for.

The overall word (`better`, `worse`, `mixed`, `unchanged`) still comes only from the first two rows (ADR 0133 §7: *"A run is better when a case got better and none got worse"*).

Other comparison rules:
- **Held out:** a shared case is held out if either side says so (`was.heldOut || now.heldOut`). The trial copies only `now`'s flag.
- **Cost and time** are summed over the shared cases' first three runs on both sides (§7: *"compared on the same runs"*). Any `costUsd === null` among those runs gives 花费没法比.
- **`incomparable`** returns one reason from a fixed list:
  - this run did not finish;
  - `live.json` is unreadable;
  - the named run is not there;
  - the named run did not finish;
  - grader kind or version differs;
  - no case is shared.

  A different model is not a reason: compare anyway and name both models.

### 3. What a result records: `format` goes to 2, because `promptHash` is not what was sent

`store.ts:174` sets every case's `promptHash` to the run's prompt hash, and `apps/cli/unit/evals-run.test.ts:363` pins that: `expect(r.cases[0]!.promptHash).toBe(r.prompt.hash)`. But ADR 0133 §9 says a case stores *"the hash of the prompt sent"*. Without that hash, the *snapshot's form changed* line in the ticket cannot be computed.

Changes:
- **Record the sent hash.** Inside `recorded` (`ask.ts:91`), keep the first `q.prompt` of run 1, the same way `--dry` keeps `first ??= q.prompt` (`run.ts:576`). Store its `hashOf` as the case's `promptHash`, and change the test at line 363.
- **Bump the format.** Old results are indistinguishable from new ones by that field, so `format` becomes `2`.
- **Reading formats:**
  - Read both 1 and 2.
  - In format 1, treat `promptHash` as unknown: the snapshot check is skipped for that pair.
  - Refuse any other format by name.
  - `earlierOf` (`store.ts:229`, `r.format !== 1`) has to accept both.
- **Other fields:**
  - `live` is what HEAD's `live.json` held, or `{ unreadable: <hashOf(text)> | null }`. `null` is used where git itself failed and there was no text.
  - `against` is the compared run's name, or `null`.
  - Both replace the literal `null` types at `store.ts:67-68`.

`evals/layout/results/` holds only `2026-12-31-0242.md` and `2026-12-31-0247.md`. No JSON exists there to break.

### 4. Reading `live.json` and saved runs in `run.ts`

**New `RealDeps` members** (`run.ts:126`), each an Effect built with `Effect.tryPromise` like `nodeFs`:
- **`liveAtHead(cwd, eval)`** returns `string | null`.
  - It runs `git ls-tree HEAD -- evals/<eval>/live.json`. An empty answer means `null`; otherwise it runs `git show HEAD:<path>`.
  - It never reads the working tree's file.
  - `run.ts` is in `HOST_EDGES` with `async: 0, run: 1` (`effect-ratchet.test.ts:109-113`). Both stay there: nothing here is an `async` function or an `Effect.run*`.
- **`fs.runs(home, eval)`** lists `<home>/evals/<eval>/*/result.json`. That is where a part goes (`run.ts:655`, `store.ts:206`) and where a full run falls back to (`run.ts:848`).

**Pure parts:**
- `readLive(text: string | null)`, in `store.ts` because `hashOf` is there. It parses and checks that `commit`, `model` and `run` are strings.
- `findRun(name, repoFiles, homeFiles)` combines both places by run name, preferring `results/<run>.json`.

**In a run:** read `live.json` and the result it names right after the commit and tree (`run.ts:457-476` for `--full`; next to `run.ts:713` for a part), before the first model call. Nothing about them refuses a run, whether missing or unreadable. It only reaches the report as 没法比.

**`--against <run>`** is a new `FLAGS` row with `takes: '<run>'`:
- It cannot be given with `--full`, `--dry` or `--model`, and a scenario in the name is refused.
- It branches right after the eval name is checked (`run.ts:443`), before cases are read, Chromium is checked or a model is built.
- "Latest" is the highest run ID among the results that are not the named one (IDs sort as `YYYY-MM-DD-HHMM`, `store.ts:102`).
- It does not read `live.json`. The section is titled `## 和 <run> 比` even when that run is the one in use.
- It prints `reportOf(latest, { was, against })` and writes nothing.
- Exit codes: 1 only for the two refusals in the ticket. 0 otherwise, including when it prints 没法比.

### 5. The report

- **Part heading** (`report.ts:104`, now a constant `'没法比'`):
  - 没考完 when the run did not finish;
  - 没法比 when there is no `live.json` or the runs are incomparable, with the reason on line 3;
  - otherwise the overall word.

  The full-run heading does not change.
- **Order** follows §9:
  1. the `## 和在用的比` table, whose time row is labelled 等模型的时间, taken from `cost.waitedSeconds`;
  2. the six lists, then the unshared wrong cases;
  3. the prompt's changed lines, then the existing `<details>` examples.
- **List rows** reuse `wrongOf` (`report.ts:58`) for the item and its reason. Held-out cases are counted by list and never named, as `report.ts:179-183` already does.
- **Prompt diff:** nothing in the repo diffs lines (a `git grep` for a diff helper found none). Write a small pure LCS line diff in `report.ts`, comparing sample *k* with sample *k*. A sample that exists on only one side is shown whole as added or removed.

### What only integration can check

The real `git ls-tree` / `git show` call is checked only by `apps/cli/integration/evals-flow.test.ts`, which is outside `pnpm test`. The unit test that stands in for it:
- gives the fake `fs` a `live.json` in the working tree;
- has `liveAtHead` return `null`;
- asserts that the result's `live` is `null` and the report says nothing was compared.
