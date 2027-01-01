# Design note: #1942, the pages for `evals/`

This change adds two pages, `evals/README.md` and `evals/grading.md`. It also changes one cell in `doc/README.md` and edits rows in `doc/glossary.md`. It touches no code, and no seed under `e2e/seeds`. The points below are the ones the ticket leaves open.

## 1. The runner speaks Chinese, the pages speak English

The usage text is Chinese (`apps/cli/src/evals/run.ts:227-267`), and so is every heading and line of the report (`apps/cli/src/evals/report.ts:9`, `:82-89`, `:240-386`). Some examples:

- `## 考的是什么`
- `## 这次的结果`
- `## 做错的题`
- `- 生产代码又问了一次的：N 遍，其中第二次答对了 M 遍` (`:317`)
- `- 这次一共用了` / `- 等模型的时间加起来` (the two times, `:323-324`)

Write the pages in English, as `doc/` is. Wherever the reader will be looking at the terminal or the report, quote the Chinese string in a code span with its English beside it. That string is what the reader searches for, and a translation alone points at nothing they can see.

The report's title words are the same case: `建议采用` / `不建议采用` / `没法判断` (`report.ts:9`), and `达到标准` / `没达到标准` / `没考完` (`:224-235`). For the done-when check on commands, compare against `USAGE` (`run.ts:257-267`) and the `FLAGS` rows (`run.ts:228-254`). Those are the runner's usage text.

## 2. Write the report section from `reportOf`, not from the reports already in `results/`

`evals/layout/results/` holds only `2026-12-31-0242.md` and `2026-12-31-0247.md`. There is no `.json` beside either one.

They are also in an older format. `2026-12-31-0247.md` opens with `# layout eval 2026-12-31-0247` and counts `false alarm: 0` and `miss: 0`. The current writer has neither count: `reportOf` (`report.ts:194`) starts with `# ${eval}：${title}`.

Do not quote them as the example. Build the walk-through from `report.ts:194-386`.

That `results/` has reports and no JSON is a finding for a ticket, not something to explain in the page. `--against` and `--adopt` read the JSON: `store.ts:307` reads *"a saved result by its run's name, read from the files of `results/` and of the runs under `LINGTAI_HOME`"*. So neither of these runs can be named. Put it in the PR body as a finding. Other differences you find between ADR 0133 and the runner go there the same way (beyond `--list` and `--history`, which the ticket already names).

Facts the README states from code, not from the ADR:

- **Only `layout` can be run for money.** `run.ts:530`: `不加 --dry 的付费跑现在只有 layout`.
- **`--full` and `--adopt` both refuse uncommitted changes** (`run.ts:568`, `:804`).
- **`--adopt` makes its own commit.** It commits this eval's `live.json` and `results/` and nothing else, under a lock (`run.ts:1479-1530`). After it, the developer only pushes. Also describe the lock's refusal, *"another --adopt is running (or died); remove … if none is"* (`run.ts:1499`).
- **A part run leaves the held-out cases out and refuses one by name** (`run.ts:618`). Only `--dry` names a held-out case (`run.ts:587`, `:684-689`). `--full` counts held-out cases without naming them (`report.ts:190-192`, `:347-351`).
- **Where a run's files go.** A full run's JSON goes to the repository's `results/`, and falls back to `LINGTAI_HOME` when that write fails; the report goes next to it (`store.ts:252-300`). A part run always saves `result.json` and `report.md` under `LINGTAI_HOME/evals/<eval>/<run>/` (`run.ts:964,1230-1234`). Paths in saved text are replaced by `$LINGTAI_HOME` (`store.ts:117-122`).
- **The cost cap** is `CAP_USD` in `apps/cli/src/evals/ask.ts`. Take the figure from there, not the *$5* in ADR 0133. Unpriced calls count $0.10 each toward the cap (`report.ts:322`).
- **The "9 of 60" line.** `entry.ts:124-126` says production asks at most twice, and asks again only after getting nothing back. Name the three cases from their `case.json` files. Do not assume which three. If it is not three, or not 3 runs each, that is a finding, and the page says what the code does.
- **The `pnpm test` section.** Quote the message `liveMismatch` produces (`evals/adopt.ts`, called from `evals/unit/live.test.ts:57`). The header comment at `live.test.ts:1-5` says the message names *"the two commands that settle it"*. A folder with no `live.json` passes.

## 3. `grading.md` uses `layout`'s grader as its example

Use `evals/layout/grader.ts:87-106`. It has two items, `answer` and then `element`.

- When `answer` fails, `element` is `not judged` with the reason `没有回答，不判` (`:88`).
- The refusal of an empty reason is in `run.ts:365-366` (`${item} 没有理由`), not in `define.ts`. Cite that line.
- The version rule is `define.ts:36`: *"One more whenever what it grades, or how, changes: two versions are not compared."*

## 4. Where the link goes in `doc/README.md`

Put the link in the **second cell** of row 120 (the description), as `[evals/README.md](../evals/README.md)`. Do not put it in the first cell.

`statuses()` (`apps/site/src/lib/docs.ts:613`) reads each ADR's status with:

```
/^\|\s*\[[^\]]*\]\(([^)]+\.md)\)\s*\|([^|]*)\|([^|]*)\|/gm
```

That requires the first cell to be exactly one link, and the description cell to hold no `|`. A second link in the first cell makes the row stop matching. 0133's `accepted; partly built` would then drop off the site with no red test: `docs.test.ts:502-507` asserts only 0100 and 0103.

On the site, `resolveHref('README.md', '../evals/README.md', …)` normalises to a path starting `../`. So it returns `GITHUB_BLOB + 'evals/README.md'` (`docs.ts:551`), with `GITHUB_BLOB` pointing at `blob/main/` (`docs.ts:50`). That is the same rule `docs.test.ts:575` pins. The link 404s until the PR reaches `main`; accept that. No site code changes.

## 5. The glossary

Add *Scenario*, *Part* and *Full run* as rows of `doc/glossary.md:99-109`. Each says what it is in the runner's terms, with the Chinese the runner prints:

- **Scenario** (`场景`): the folder level under `cases/`, as in `layout/align`. `USAGE` at `run.ts:258`; grouped at `evals/adopt.ts:116`.
- **Part** (`一部分`): a paid run without `--full`, which leaves held-out cases out (`--dry` takes every case, `run.ts:618-625`). `report.ts:301`.
- **Full run** (`全部的题`): a run with `--full`, which includes every case, held-out ones too. `report.ts:301`.

**Delete the *Miss* and *False alarm* rows** (`glossary.md:108-109`). Nothing in `evals/` or `apps/cli/src/evals/` counts either word any more; the only grep hits are `missing` in unrelated places. A glossary entry for a count the report does not print sends the reader looking for it. The ticket's scope allows edits to the glossary's rows.

## 6. Checks

`pnpm fmt:check` never reads markdown: its globs are `.ts`, `.tsx` and `doc/events.json` only (`package.json:13`). So it passes trivially, and nothing formats these tables for you. Keep them by hand, in `doc/`'s style.

The check that can actually catch a mistake is `apps/site/unit/docs.test.ts` in `pnpm test`, and only if point 4 goes wrong.

The work touches no integration test, and the ticket forbids `pnpm evals`. So no claim about a real run's output is checked before the merge. Every such sentence must cite the `report.ts` or `run.ts` line that prints it.
