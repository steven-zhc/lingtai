# evals

An eval answers one question: **should this prompt, with this model, be adopted?**
It runs the prompt through production's own code on cases whose right answer a person
settled, and compares the result with the version in use
([0133](../doc/decisions/0133-a-prompt-is-measured-by-evals.md) — see
[doc/README.md](../doc/README.md) for where it lives now; the words are in
[doc/glossary.md](../doc/glossary.md), *Words in the evals*).

Nothing forces a run. Run one when you have changed a prompt, its answer form or its model, and
want to know whether that is better. It costs money, and it is outside every suite and CI.
How to write cases and graders is in [grading.md](grading.md).

**The runner speaks Chinese.** The usage text and every heading of a report are Chinese
(`apps/cli/src/evals/run.ts`, `report.ts`). These pages quote the string you will see in a code span,
with its English beside it.

## The folder

Only `layout` exists today. A new eval's ticket adds its own line here.

| File | For |
|---|---|
| `layout/entry.ts` | What is measured and how it is run, through production's own code |
| `layout/grader.ts` | How one answer is judged (see [grading.md](grading.md)) |
| `layout/cases/<scenario>/<case>/` | One case: `case.json` and the page it is asked about. Scenarios today: `align`, `space` |
| `layout/results/` | A saved full run: the report, and its JSON |
| `layout/live.json` | The run in use, written by `--adopt` (absent until one is adopted) |
| `layout/unit/` | Ordinary unit tests of the eval's own code |

## After a prompt was changed

| Step | Command | Costs |
|---|---|---|
| Check the cases themselves | `pnpm evals --dry` | Nothing: no model is called, it answers with the expected result. Without a name it checks every eval |
| Try one scenario | `pnpm evals layout/align` | Money. Scenario (`场景`) is the level under `cases/`; a case can be named too. A part run leaves held-out cases out and refuses one by name |
| Commit | `git commit` | `--full` and `--adopt` refuse uncommitted changes |
| The full run | `pnpm evals layout --full` | Money, up to the cap: `CAP_USD` in `apps/cli/src/evals/ask.ts` (currently $5). A call with no price counts $0.10 toward it. Only `layout` can be run for money |
| Read the report | — | Free |
| Adopt | `pnpm evals layout --adopt` | Nothing: no model is called. It adopts the latest full run, or name one: `--adopt <run>` |
| Push | `git push` | `--adopt` makes its own commit |

`--adopt` commits `live.json` and `results/` of that eval and nothing else, under a lock.
If the lock is left behind, it says *another --adopt is running (or died); remove … if none is*:
remove the file it names. `--adopt none` deletes `live.json`: the version in use is then unmeasured.
Adopting a run is a person's decision.

Other flags: `--model <name>` (must start `claude-`) tries another model on a paid run; production's model
has to be changed to it before that run can be adopted. `--against <run>` compares the latest result with
`<run>` (for example `2027-01-05-0930`), calls no model and writes no file: the comparison report is printed to
the terminal, and that is the only place it goes.

## What `pnpm test` says

`evals/unit/live.test.ts` fails when `live.json` and the code differ — the prompt or its answer form changed
since the adopted run, the model is different, or the run's result is missing, not full or not finished. The
message begins `evals/layout/live.json: …` and ends with the two commands that settle it:

    Run pnpm evals layout --full, then pnpm evals layout --adopt to adopt that run; or pnpm evals layout --adopt none
    to put the version in use unmeasured. Adopting a run is a person's decision

A folder with no `live.json` passes. If the test is red and you only want it green while you keep working,
`--adopt none` is free.

## Reading a report

A report opens `# <eval>：<title>`. What the title says depends on the run:

- A `--full` run: the agent's advice, `建议采用` (adopt), `不建议采用` (do not) or `没法判断` (cannot tell).
  Where there is no advice, `达到标准` (met the standard: no case wrong), `没达到标准` (did not) or `没考完`
  (not finished).
- `--against <run>`: no advice is given, and the report is of the **latest saved result other than `<run>`**,
  full or part, and that result counts part runs kept under `LINGTAI_HOME` too. If the latest is a full run, the
  heading is its own, `达到标准`, `没达到标准` or `没考完`: whether that run met the absolute standard, **not**
  whether it improved on `<run>`. If the latest is a part run (for example after `pnpm evals layout/align`), the
  heading is the part run's, compared with `<run>`, as in the next item. The comparison is in the `## 和 <run> 比`
  section either way.
- A part run: no advice is given. The title is how the run compares with the version in use: `变好` (better),
  `变差` (worse), `有好有坏` (mixed), `没变化` (no change), or `没法比` (cannot compare); `没考完` where it did
  not finish.

Below it:

- `## 考的是什么` — what was examined.
- `## 这次的结果` — the counts, and a table of cases with the columns `题`, `对`, `花费`, `用时`. `对` is a
  count, not a label: `2 / 3` is two of the first three runs right, and `2 / 3，再考 3 / 3` is a case whose first
  three runs had one wrong and that was asked three more times. That case is **right** if the three more were all
  right (`evals/adopt.ts`, `caseRight`), so it is not a failure. A case is wrong where two or three of its first three
  were wrong, or one of the three more was.
- `## 和在用的比` (or `## 和 <run> 比` under `--against`), where there is something to compare with — the
  comparison, in lists: `变好的`, `变差的`, `新做错的`, `新做对的`, `有波动的`, `两次都错的`.
- `## 做错的题` — the cases that came out wrong, with each item's reason.
- Two times: `这次一共用了` (the whole run) and `等模型的时间加起来` (time spent waiting for the model).
- `生产代码又问了一次的：N 遍，其中第二次答对了 M 遍` — how often production asked again.

Production asks at most twice, and asks again only after getting nothing back (`layout/entry.ts`). In `layout`
three cases have no such element — `align/missing-element`, `align/missing-button`, `align/hidden-element` —
so production asks twice on each. Three cases of three runs is **9 of 60** runs when all is well; more is a
finding about the prompt.

## Held-out cases

A held-out case is not looked at while the prompt is being changed and is run at the end, so it shows whether
the prompt also works on a page it was not tuned to. Only `--dry` names one. A `--full` report counts them
without naming them. One that led you to change the prompt is no longer held out: set `"heldOut": false`.

## Where things are kept

A **full run** saves its JSON to the repository's `evals/<eval>/results/`, and to the run's folder under
`LINGTAI_HOME` when that write fails; the report goes next to it (`apps/cli/src/evals/store.ts`).

A **part run** is not saved to the repository: its `result.json` and `report.md` are under
`LINGTAI_HOME/evals/<eval>/<run>/`, and the command prints the report's heading and that path. Look there, not in
`results/`, after `pnpm evals layout/align`. `--against` writes nothing.

The model calls of a run are kept under `LINGTAI_HOME` too. In saved text a path under `LINGTAI_HOME` is written
`$LINGTAI_HOME`.
