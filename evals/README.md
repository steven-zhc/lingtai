# evals

An eval answers one question: **should this prompt, with this model, be adopted?**
It runs the prompt through production's own code on cases whose right answer a person
settled, and compares the result with the version in use
([0133](../doc/decisions/0133-a-prompt-is-measured-by-evals.md) — see
[doc/README.md](../doc/README.md) for where it lives now; the words are in
[doc/glossary.md](../doc/glossary.md), *Words in the evals*).

`pnpm evals --list` is free: it prints, for each eval, its prompt, model, grader and cases, the run in
use, the last finished full run, and whether the prompt or the model is different since. It says that
something *is different*, never that a run is needed.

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

Running cases with `pnpm evals` requires Chromium, even with `--dry`.
From the repository root, run `pnpm lingtai verify install` to install it.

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

## On the screen

A paid run (`pnpm evals layout/align`, `pnpm evals layout --full`) writes to the terminal while it runs
(`apps/cli/src/evals/terminal.ts`). The example lines below are made up.

**At the start,** a title line, `全部的题` (all the cases) or `一部分的题` (a part of them), then seven lines that
begin `- `: `模型` (model), `提示词` (prompt), `评分` (grader), `提交` (commit), `题` (cases), `上限` (cap) and
`在用的` (the version in use). A full run's cap line says how much of it is kept for the summary and for the feedback
(`$1 留给总结（model），$0.5 留给反馈`). A part run's keeps `$0.5` for the feedback and says
`不做总结` (no summary), because a part run writes none and so pays for none.

**While it runs,** each wait begins with a plain line:

- `先免费检查 24 道题，不调用模型` (first a free check of 24 cases, no model called);
- `正在考：共 24 道题` (examining: 24 cases in all);
- `正在写总结（model）` (writing the summary), on a full run only;
- `正在写反馈（model）` (writing the feedback), where a wrong ordinary case is asked about.

On a terminal that shows colour, outside CI, a moving line is drawn over the plain one: `正在考：考完 3 / 24 道`
(examining: 3 of 24 done). A pipe, a terminal without colour, or CI gets the plain lines only.

Each case that finishes leaves one line: `[3/24] 对  align/a  3 / 3  6.3 秒` (right, the case, runs right of runs,
seconds waited), or `错` (wrong). **Every held-out case leaves the same line, right or wrong:**
`[4/24] 考完 留到最后的一道题` (done: a held-out case). `留到最后的` is the runner's word for held-out; it does not
describe an order, because cases are asked in the order of their names.

**At the end,** the report's heading, then these lines, then the report's path:

- the agent's reason, on a finished full run only, with any held-out case's name or any path replaced by `总结见报告。`
  (see the report);
- `题` and `遍数`: cases and runs right of all;
- `留到最后的题：考完 X 道，做错 Y 道` (held-out cases: X done, Y wrong): this is where you learn how many
  held-out cases were wrong, and not which;
- the comparison with the version in use;
- `反馈：…` (feedback): one line of counts, where the run was finished and an ordinary case was wrong:
  `n 道错题归纳成 g 个问题，见报告` (n cases put together into g problems), `n 道错题写了反馈，见报告` where one, or not
  put together, with `；另有 m 道没写成` (m could not be written) added, or `m 道错题都没写成` where none was. It has
  counts and never the model's words;
- `花费` (cost) and the two times, below;
- where the run did not finish, `没有考完` (not finished) and why;
- on a finished full run saved in the repository, `要采用` (to adopt) with the command.

A line that the write to the repository failed may follow the path.

**The cost** on a part run is the exam's price, with the feedback's where it was written (`考试 $x，反馈 $z`, in all $t). On a full run where the summary was priced it is
`一共 $t（考试 $x，总结 $y，反馈 $z）` (in all $t: exam $x, summary $y, feedback $z; a part has no summary); where the summary's or
the feedback's price is not known, there is no total: `考试 $x，总结 $y，反馈的价格不知道`. `已知的` (known) comes first when some calls had no price. The line always
ends with the count of calls with no price: each counts $0.10 toward the cap and is not in the number. The summary is
never added into the exam's cost, nor is the feedback, so that two runs compare without them.

**The times** on the screen are `考试用时` (exam time) and `等考试模型的时间加起来（都不算写总结）` (time spent waiting
for the exam model; neither counts the summary or the feedback).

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
- `## 做错的题` — the cases that came out wrong, with each item's reason. After the table, where a model was asked,
  `### 反馈归纳` (feedback put together by problem) or `### 反馈` (feedback case by case, where one case or the
  answers could not be put together): each line has the cause (`提示词`, `模型`, `题目` or `说不准`), how many cases and wrong
  runs, what to change and the cases' names. It is a guess (`这是推测，改完要重考`), asked only about ordinary cases
  (at most 10, those with the most wrong runs first) and never about a held-out one. `没写成的：n 道` counts those that
  could not be written, by `没答成` (failed), `到了上限` (limit) and `被打断` (stopped). It decides nothing.
- Two times: `这次一共用了` (the whole run) and `等模型的时间加起来` (time spent waiting for the model). Both
  measure the exam and leave the summary out.
- `花费` (cost): the exam, the summary and the feedback together where all are priced, as in *On the screen*.
- `生产代码又问了一次的：N 遍，其中第二次答对了 M 遍` — how often production asked again.

The comparison uses the first three runs of the cases both results have.

Production asks at most twice, and asks again after one of four things (`layout/entry.ts`): no answer, a null, a
ref that is not in the snapshot, or one element named twice. A call that another call followed scored a fail,
whatever the second call measured. Some cases have no such element (`expected.absent` in `case.json`), where
production asks twice by design; a confirmation run and a first answer that failed raise the count too. So the count
is not a rule. One observation: the saved full run `layout/results/2027-01-01-1634.md` recorded 12 of 72 graded runs
in which production asked again, and the second answer was right in all 12. To count the cases without the element,
search for `absent` in `evals/layout/cases/*/*/case.json`.

## Held-out cases

A held-out case is not looked at while the prompt is being changed, so it shows whether the prompt also works on a
page it was not tuned to. Held-out cases stay out of prompt tuning and are included when you run the full exam.
Normal paid-run summaries and progress leave held-out cases unnamed. `--dry` can name them for diagnosis. The saved
result JSON does hold the names. One that led you to change the prompt is no longer held out: set `"heldOut": false`.

## Where things are kept

A **full run** saves its JSON to the repository's `evals/<eval>/results/`, and to the run's folder under
`LINGTAI_HOME` when that write fails; the report goes next to it (`apps/cli/src/evals/store.ts`).

A **part run** is not saved to the repository: its `result.json` and `report.md` are under
`LINGTAI_HOME/evals/<eval>/<run>/`, and the command prints the report's heading, the lines in *On the screen*, and that path. Look there, not in
`results/`, after `pnpm evals layout/align`. `--against` writes nothing.

The model calls of a run are kept under `LINGTAI_HOME` too. In saved text a path under `LINGTAI_HOME` is written
`$LINGTAI_HOME`.
The record of each call is `call-<n>.json` (a run's questions) `summary-<n>.json` (the summary's), `feedback-<k>-<n>.json` (the feedback on the k-th case asked, its n-th try) or
`feedback-groups-<n>.json` (putting the feedback together). Each holds
`answer`, `failure`, `costUsd` and `unpriced`, and `usage` where the runtime reported it; `call-<n>.json` also holds
`callId`. Where `usage` is missing, it was not recorded, which is not zero.
