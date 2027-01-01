# evals-layout-poc

Source: the worker's saved chat `efcb7e0b-099c-4ec6-9fba-c3b27961a7f9` on this Mac, whole. Visible text only: no reasoning, tool calls or tool output.

---

**To the worker** · 2027-01-01T03:10:33

You are working inside Orca, a multi-agent IDE. You are a dispatched worker.
Your coordinator's Orca session ID is: orca_session_id:72fd4da3-29bb-4d82-ad0e-373f2d0717cc
Your task ID is: task_091f18784a03
Your Orca session ID is: orca_session_id:5e97341b-fcd2-42df-84da-a97416cb42fe
Configured model=claude-opus-5-6 effort=high. If asked, quote these settings without guessing.

The coordinator cannot see this chat. Reach it with the `orca orchestration` commands
below: ask, report a blocker, and finish with one worker_done; it needs no progress mail unless
the task asks. An unthreaded status to your own coordinator is recorded passively and does not wake it when sent without --item.
Use task-update --note for progress. When you answer agent mail, answer only what it asks (you can reply to the same message id again with a later result); never send acknowledgements or thanks; write plain sentences with normal spacing.
Unless the task asks you to keep waiting, if your work is waiting on CI or a review, send worker_done now and say what is still pending; task waiting instructions override this rule.
Do only this task, yourself unless the task or your agent's own settings or instructions call for subagents. Start no Orca helper workers unless the task asks.
Every worktree of a repository shares one `git stash`: set work aside with a WIP commit instead. Never run a bare `git stash pop`, `drop` or `clear`; restore your own entry with `git stash apply <sha>`.
Terminals you open with `orca terminal create` or `split` close with this worker; add --keep-open to one the user keeps.

=== CLI COMMANDS ===

```sh
  # Single-quote --body, --subject, --question and --note to keep backticks and $() literal. In fish, double literal backslashes first. Write an apostrophe as '\'' in Bash, zsh or fish. In PowerShell double each apostrophe, including curly ones ('I''m ready' or 'I’’m ready'). In cmd.exe use double quotes for simple values, as in --subject "Blocked" --body "Need access", --question "Which host?" or --note "In progress". For embedded quotes or trailing backslashes in Windows PowerShell 5.1 or cmd.exe, or % or ! in cmd.exe, put the text in a file and pass --body-file <path> or --note-file <path>. Keep subjects and questions simple.
  # Ask the coordinator, then end your turn; Orca wakes you with the answer.
  # Never use a local question prompt such as AskUserQuestion; the
  # coordinator cannot see or answer it.
  orca orchestration ask --from orca_session_id:5e97341b-fcd2-42df-84da-a97416cb42fe --question '<your question>'

  # Blocked, and the coordinator must act before you can continue:
  orca orchestration send --from orca_session_id:5e97341b-fcd2-42df-84da-a97416cb42fe --type escalation --subject 'Blocked: <reason>' --body '<details>' --task-id task_091f18784a03 --dispatch-id ctx_1e2dd1fe24e0

  # Finish: send exactly once. --body is three sentences: what you did, what
  # you found, what is left. --outcome failed means only that you could not
  # finish (e.g. no access to the repo). Finished work is succeeded even when
  # results are bad (e.g. tests found bugs); list the problems in --body.
  # Name any file you made for the user by its full path.
  # Add --files-modified or --report-path only with real values. You are
  # done when it confirms; if it fails, follow the recovery it prints.
  orca orchestration send --from orca_session_id:5e97341b-fcd2-42df-84da-a97416cb42fe --type worker_done --subject '<short status>' --body '<3-sentence summary: what you did, what you found, what remains>' --task-id task_091f18784a03 --dispatch-id ctx_1e2dd1fe24e0 --outcome succeeded

  # Optional passive progress for long runs: orca orchestration task-update --from orca_session_id:5e97341b-fcd2-42df-84da-a97416cb42fe --note '<status>'
```

=== AFTER YOU SEND worker_done ===

worker_done ends your turn for this task: return to an idle prompt. Do NOT
start other work, do NOT run a sleep/poll loop, and do NOT keep calling
`orca orchestration check`.

A direct instruction from the user takes precedence over this idle rule: it is
new work, so do it without the settled task or Dispatch IDs.
Handle a direct user request normally even though you previously ran as a worker.

More supervised work arrives in this chat as a fresh preamble and TASK
block; follow it under its new Dispatch, using that preamble's --task-id and --dispatch-id.

=== SUB-DISPATCH ===
If the task asks for helper workers, start them here. They report to you: their
questions, escalations, and worker_done arrive in your own `check`, next to
your coordinator's mail.

```sh
  orca orchestration worker-start --from orca_session_id:5e97341b-fcd2-42df-84da-a97416cb42fe --spec "<sub-task>" --worktree current --agent <agent> --json
  # Answer a helper's question by its message ID:
  orca orchestration reply --from orca_session_id:5e97341b-fcd2-42df-84da-a97416cb42fe --id <message_id> --body '<answer>'
```

Wait until every helper has settled (worker_done, a failed start, stop, or
abandon) before reporting your own, and name any that failed. Nesting is
capped; your helpers may not be able to start helpers of their own.

---

=== TASK ===
raw: Proof of concept: the layout eval, end to end

The owner approved the design below (`solution.md`, in Chinese) and its ADR (0133, and 0134 §7, in `doc/decisions/`). Before any ticket is opened they want a proof of concept: the whole flow running once for `layout`, so that they can try it and change their mind cheaply. You write it, in your own worktree, on your own branch from `origin/steven-zhc/studio`. Read `CLAUDE.md` first; it has the project's rules.

**What has to work, for `layout` only:**
1. `pnpm evals layout/align` runs the ordinary cases of one scenario on uncommitted code, and writes `report.md` and `result.json` under `LINGTAI_HOME/evals/`.
2. `pnpm evals layout --full` refuses uncommitted code, runs every case three times, and three more where one of three was wrong, and writes `<run>.md` and `<run>.json` in `evals/layout/results/`.
3. The run is compared with the one in `evals/layout/live.json` by the rules and numbers of `evals/adopt.ts`: the six rows, better, worse, mixed or unchanged, wavered.
4. The summary agent gives its reason and then its advice, in rows 2 to 6 only, as the design says.
5. `pnpm evals layout --adopt <run>` writes `live.json` and commits it with the results, and refuses what the design says it refuses.
6. `pnpm evals layout --against <run>` compares two saved results without asking a model.
7. The report reads like the sample below: same parts, same order, in Chinese. It is the one file the owner will judge this by.
8. A failed measurement is never graded right (`apps/cli/src/evals/layout.ts:201-216`): it is a fault, and interrupts the run.

**Keep the shape of the design**, since the shape is what is being tried: `evals/layout/entry.ts` and `grader.ts`, `evals/define.ts`, `adopt.ts`, `summary.ts`, cases in `cases/<scenario>/<case>/` with the new `case.json`. **Keep it small.** Leave out, and list in your report: seed-params, act, pages, `modelGrader` and `aggregateGrader`, `--history`, several evals in one command, `--adopt none`, new held-out cases, recipe hashes, documents. Where making `evals/` a workspace package costs more than it shows, import by path and say so. Where the design turns out wrong, awkward or unclear in code, do the simplest thing and write it down: those notes are half the value of this.

**Tests.** Unit tests, with a fake model, for `adopt.ts` (each row, and the edges of each number), the grader, the comparison and the report. Show the whole flow once without spending, with a scripted model behind the model port: a first full run, adopting it, a changed prompt, a second full run that is better, its report with the comparison, and adopting that. Use a scratch clone or a scratch branch for what commits, and a scratch `LINGTAI_HOME`. Save the two reports it produced in `evals/layout/poc/`, with a first line that says the answers were scripted. Run the unit tests of what you touched, the typecheck and the lint; not the whole integration suite.

**Limits.**
- **Spend nothing.** Start no paid eval, and call no model from the code you write. `--dry` and the scripted model are free and fine. The owner will allow the first real run.
- Never touch the real `LINGTAI_HOME` (`/Volumes/Forge/lingtai`), a running conductor, or any other worktree. Do not print or copy credentials.
- Commit on your own branch in small steps, each message ending with the attribution line you were given. Do not push, open a PR, or touch an issue. Do not change the ADRs or any production prompt (the changed prompt of the scripted flow stays in the scratch copy).
- `pnpm install` in your worktree is fine. Add no dependency.
- Do not ask the owner; ask me, the sender, only where you cannot go on.

Return as your `worker_done` report: the branch, its commits and its worktree path; what works, each with the command you ran and what it printed, in short; the paths of the two reports; what failed or was not tried; what you left out; where the design did not fit the code; and the exact commands for a first real run, with your estimate of its cost.

--- DESIGN ---
# eval 用来做什么，怎么跑

最终决定 · 2026-12-31 · 已批准 · 代码按 `c3b2f0d2b` 核对

## 一句话

**eval 回答一个问题：这次的提示词加模型，建不建议采用。**

还没部署的，“采用”就是第一次部署；已经在用的，“采用”就是换成改过的提示词，或换成另一个模型。

`layout`、`act` 这些能力的提示词只是第一批。以后写票、审代码、判断失败原因的提示词，都用同一套办法考。ADR 0133 本来就是这样定的：每个提示词一个文件夹（§1），直接调用正式的函数，不抄一份（§2）。代码里这样的提示词大约有二十几个。

它考的是提示词和模型，不是盯着页面有没有变。页面变了，能力不会因此消失，所以不用重考。

## 一次 eval 的六步

| | 做什么 | 写在哪里 | 谁做 |
|---|---|---|---|
| 1 | **准备测试数据**：页面、一句话、命令的参数或几个文件 | `cases/…/case.json` 的 `input`，和旁边的文件 | 人 |
| 2 | **写期望的结果**，也就是成功标准 | `case.json` 的 `expected` | 人 |
| 3 | **把数据交给提示词和模型去跑**，记下真实结果 | `entry.ts` 的 `run` | 正式的代码 |
| 4 | **打分**：期望的和真实的一起交给 grader，每项先写理由，再判对错 | `grader.ts` 的 `grade` | 代码；代码判断不了的才用模型 |
| 5 | **和以前比**：哪些题变好，哪些变差，花费和时间差多少 | 公用的代码 | 代码 |
| 6 | **总结和建议**：先写理由，再说建不建议采用 | `evals/summary.ts`，公用 | 一个 agent |

每个 eval 只需要写第 1 到 4 步。每道题跑几遍、存结果、比较、总结，都是公用的。

## 什么时候跑

由你决定，没有东西会逼你重考。值得跑的时候：

1. **改了提示词**，想知道变好还是变差。
2. **出了新模型**，想知道它行不行、是不是更强。
3. **第一次部署一个新提示词或新能力之前**，想知道能不能上。

代码里喂给模型的内容改了（例如页面快照的格式），和改提示词是一回事，也值得跑一次。

## 结论怎么得出来

`--full` 考完，建议只有三种：**建议采用、不建议采用、没法判断**。

**代码先算出事实，agent 再给建议。** 数数和比较用代码，不会数错；“差不多好但便宜一半，值不值得换”要权衡，交给 agent。

### 和谁比：永远和在用的那一版比

在用的是哪一版，记在 `evals/<名字>/live.json`，**由程序写，不用手填**：

```json
{ "commit": "c3b2f0d2b", "model": "claude-haiku-5-5", "run": "2027-01-05-0930" }
```

看 git 历史就知道那时的提示词是什么；程序用 `run` 找到那次的结果，和它比。没有这个文件，就是没有考过的在用版本，这时只看有没有达到标准。

**采用的步骤：**

1. 改提示词，用“只考一部分”试到满意。
2. 提交代码。
3. 考全部：`pnpm evals layout --full`。commit 和模型由程序自己取，记进结果。
4. 换了模型的，先把正式用的模型改掉，提交。
5. 决定采用：运行报告上印的那条命令，例如 `pnpm evals layout --adopt 2027-01-05-0930`。程序把那次的 commit、模型和名字写进 `live.json`，并提交。不写是哪一次，就用最近一次考完的。

- **考全部之前要先提交代码。** 有没提交的改动（`results/` 和 `live.json` 除外），`--full` 就拒绝，因为说不清考的是哪一版。commit 在开考时就记下。只考一部分不用提交。
- **只有 `--adopt` 会写 `live.json`。** 考试只产生结果文件，不碰它。
- **`--adopt` 只提交两样：** `live.json`，和这个 eval 还没提交的结果和报告（没采用的也在内，留作记录）。你别的改动不会带进去。只在本机提交，不推送。提交失败，文件会留着，并写明原因。
- **`--adopt` 只记录你的决定。** 结果是“不建议采用”也可以采用，它会把建议再显示一遍。
- **`live.json` 写的必须是真的在用的那一版**，所以有下面任何一种情况，它就拒绝，并写明该怎么做：那次没考完；考完以后提示词又改了；那次的模型不是现在正式用的；结果不在仓库里；考的时候的 `live.json` 和现在的不一样，那次的建议已经过时（以前采用过的那次除外，所以可以退回旧版）。
- 已经在用、但从没考过的，考一次，不管结果好坏都 `--adopt`，因为它就是在用的那一版。

**忘了怎么办：** 一个免费的单元测试会检查，`live.json` 那次考的提示词、回答的格式和模型，和现在代码里的是不是一样。不一样就不过，并写出该运行哪条命令：考过了就 `--adopt`；没考就要用，就 `--adopt none`，程序删掉 `live.json` 并提交。**不逼你考。** layout 和 act 用的是代码里的同一个模型（`packages/verify/src/ports.ts:8`），改了它，两个 eval 的测试都会不过。写在配方里的模型，这个测试查不到，所以考试时再查：现在正式用的模型，既不是 `live.json` 写的，也不是这次考的，就说明有人换过模型没记下来，和 `live.json` 比没有意义。这时写“没法判断”，先用 `--adopt` 或 `--adopt none` 改对。

**commit 找不到了也不怕：** 正式的合并用 `git merge --no-ff`，哈希不会变；但在本机 rebase 过，哈希会变。所以结果文件里另外存了提示词的全文和哈希，比较时不靠 git。

想和别的某次比，用 `--against <某次>`。它拿最近一次的结果和那次比，不问模型，不花钱，也不给建议。

### 什么时候建议采用

| | 代码算出来的 | 建议 |
|---|---|---|
| 1 | 中途断了；或者有 `live.json`，但正式用的模型已经是第三个（见下），或两次不能比 | **没法判断**，不问 agent |
| 2 | 没有 `live.json`，没达到标准 | **不建议**，agent 只写错在哪里 |
| 3 | 在共同的题上，在用的达到标准，新的没达到 | **不建议**，同上 |
| 4 | 在共同的题上，整次“变差”，或者做对的遍数少了 5% 或更多，而且至少少 3 遍 | **不建议**，同上 |
| 5 | 没有 `live.json`，达到标准 | agent 决定，通常建议采用，除非太贵或太慢 |
| 6 | 其他情况：变好、没变化、有好有坏 | agent 决定，要考虑花费和时间。例如**差不多好，但模型便宜很多，就建议采用** |

- **做对一道题：** 先考三遍。三遍全对，算对。只错一遍，当场再考三遍，三遍全对也算对，否则算错。错两遍或三遍，算错。
- **为什么再考三遍：** 每遍有 99% 的把握，20 道题 60 遍全对的可能也只有 55%。没有这一步，提示词没变也有 45% 的可能不达标；有了它，降到大约 2%。真的差的还是过不了：每遍只有 90% 把握的，仍有大约 86% 的可能不达标。
- **达到标准：** 一道都不做错。
- **比较遍数、花费和时间，只用每道题的前三遍**，这样两次才一样多。一道题算不算做对，还是算上再考的三遍。
- **一道题变好或变差：** 前三遍里做对的遍数至少差两遍。只差一遍写“有波动”，因为多半是碰巧。
- **整次的说法由代码定：** 有题变好、没有题变差，才叫“变好”；反过来叫“变差”；两种都有叫“有好有坏”；都没有叫“没变化”。agent 不能说得比这更好。
- **少了 5%：** 少掉的遍数 ÷ 在用的做对的遍数。例如在用的没全对，60 遍里对 59 遍；新的对 55 遍，少了 6.8%，不建议；对 57 遍，少了 3.4%，交给 agent。
- **第 3、4 行只看共同的题。** 新加的题在用的那版没考过，做错了不能说是“变差”。这些题单独列给 agent，注明“在用的那版没考过”。
- **给建议要能比：** 在用的那次考完了全部题，打分规则一样，而且共同的题在两次里都占八成以上。不够的话，用在用的那一版再考一次：把在用那版的提示词和模型都放回去（模型写在配方里的，改配方），提交，考全部，再 `--adopt`。只考一部分时不看这个八成，有一道共同的题就能比。
- **同一版考过几次、每次做对几道，都写在报告里。** 模型有波动，多考几次总有一次全对，所以要看得到前几次的结果。
- **新做错、新做对的题都由代码列出来**，不靠 agent 提，所以不会漏。共同的题之外，这次做错的也列。
- **比花费只比共同的题**，不算写总结的钱。有一次查不到价格，就写“花费没法比”，不说便宜了。
- **agent 看到什么：** 只有代码算好的比较、每项的对错和理由、花费和时间。看不到模型的回答原文；留到最后的题不给题名，只说几道、错在哪几项。它不能用任何工具。总结用的规则和数字也存进结果，以后改了 `adopt.ts`，旧的建议还看得懂。
- **agent 用哪个模型：** 固定用 `claude-sonnet-5-6`，写在 `evals/summary.ts` 一处。分数已经由代码定了，它只做权衡。
- **agent 没答成**，再问一次。还不行：代码已经定了“不建议”的，照样写“不建议”；其他写“没法判断”。分数都照样保存。
- **只考一部分，不问 agent，也不给建议**，只说这几道题变好还是变差。
- **这只是建议。** 要不要采用由你决定，程序不会自己换。

### 采用的规则放在哪里

| 放在哪里 | 写什么 |
|---|---|
| `evals/adopt.ts`，只有一份 | **所有采用的规则**：上面那张表和里面的数字 |
| 每个 eval 的 `live.json` | 不是规则，只记一个事实：在用的是哪个 commit、哪个模型。由 `--adopt` 写 |

数字写在 `adopt.ts` 最上面，要调就改这一处：

```ts
// evals/adopt.ts
export const RULES = {
  runsPerCase: 3,        // 每道题先考三遍
  confirmRuns: 3,        // 只错一遍的，再考三遍
  changedBy: 2,          // 一道题至少差两遍，才算变好或变差
  worseBy: 0.05,         // 做对的遍数少 5% 或更多……
  worseAtLeast: 3,       // ……而且至少少 3 遍，不建议采用
  sharedAtLeast: 0.8,    // 给建议时，共同的题在两次里都要占八成以上
}
```

- **不放进 `grader.ts`。** grader 只看一道题做得对不对；采用的规则看的是整次考试，还要和在用的那一版比。
- **所有 eval 用同一个标准，不能自己放宽。** 以后真有哪个要允许错几道，也写在这一处。
- 表里的规则是普通的函数，有单元测试，每一行至少一个。

## 怎么跑

1. **题目分三层：eval、场景、题目。** 每个场景一个文件夹，例如 `act/click`、`layout/align`。
2. **可以只考一部分**，改提示词时用，很快看到结果。这时不碰留到最后的题，也不给结论。
3. **`--full` 考全部，只有它会说建不建议采用。** 每道题考三遍，只错一遍的再考三遍。平时题没达到标准也会考完，这样才能当作以后比较的起点。一条命令一共花到 $5 就停，考几个 eval 都一样；最后写总结的钱先留出来。没考完的算中途断了。查不到价格的一次按 $0.10 算。
4. **分项打分，每项写理由，全对才算对，不算总分。**
5. **考试本身出错，不算模型的错。** 模型服务出错或超时，那一遍重来一次。还是出错，记为“中途断了”，写明原因；被考的模型两次都超时，算没答出来，因为正式用的时候超时也等于没答。
6. **每次考试写两个文件：** JSON 存全部数据；**报告是一个 Markdown 文件，人只看这一个就够**。报告由代码从 JSON 生成，里面的建议是 agent 写的那份。

## 考的是什么，在哪里指定

每个 eval 的文件夹里有两个文件，名字固定：

- **`entry.ts`：考什么，怎么跑。** 跑考试的程序用同一种办法打开它，所以命令永远是 `pnpm evals <名字>`。
- **`grader.ts`：怎么打分。** 程序自己会找到它，`entry.ts` 里不用写。它只拿到题目、期望的和真实的结果，不知道是哪个提示词、哪个模型跑出来的。这样打分可以单独测试，单独改。

`entry.ts` 里写清楚：

| 要写的 | 回答什么 |
|---|---|
| `prompt` | 考哪个文件里的哪个提示词，由哪个函数得到最终的文字 |
| `runtime` | 正式用的是哪种 agent、哪个模型 |
| `run` | 怎么调用：运行正式的哪段代码 |
| `input`、`expected` | `case.json` 里这两个字段的格式，写错就拒绝 |
| `dryAnswer` | 怎么把期望值变成一个“正确回答”，给免费检查用。它看得到发出去的提示词，因为元素的编号只在那里有 |

题目和期望值不在这里，在每道题的 `case.json` 里。

**怎么调用，只有一条原则：运行正式的那段代码，只把里面的“问模型”换成会记录的。** 这样最终的提示词、读回答的办法、答错了再问一次的规则，都和正式的一样，不用再写一遍。打分看的是第一次回答；后来再问救回来的，会记下来，但不算对。

`run` 只管一件事：**拿一道题的数据，跑一遍，交出真实结果。**

**例子一：seed 的参数**（#1940）。它不是能力，也不用浏览器：

```ts
// evals/seed-params/entry.ts
export default defineEval({
  name: 'seed-params',
  prompt: { file: 'packages/verify/src/seed-loop.ts', function: 'paramsPrompt', samples: [oneSeed, chainWithGivens] },
  runtime: { recipe: 'seed' },                      // 正式用的 agent 和模型，从配方里读
  run: (input, model) => chooseParams(input, model), // 正式选参数的那段代码
  dryAnswer: (expected, { input }) => answerFrom(expected, input),
})
```

`chooseParams` 现在还埋在一个更大的函数里（`packages/verify/src/seed-loop.ts:306-349`），所以要先重构，见下面“先重构，再做 eval”。

它的打分用代码，见下一节。

**例子二：layout**。它是一种能力，要在浏览器里跑完一步才知道对不对：

```ts
// evals/layout/entry.ts
export default defineEval({
  name: 'layout',
  prompt: { ability: 'layout', file: 'packages/verify/src/run.ts', function: 'placePrompt', samples: [twoElements, oneAndTheWindow] },
  runtime: { ability: 'layout' },                   // 模型写在代码里：STEP_MODEL
  run: (input, model, page) => runOne(input.step, model, page),    // 打开页面，用正式的 runCases 跑一步
  dryAnswer: (expected, { prompt }) => refsIn(prompt, expected),   // 从页面快照里找到编号
})
```

**`run` 有三类：**

| 类型 | 做什么 | 适合 | 什么时候做 |
|---|---|---|---|
| 问一次 | 问模型，读回答，正式代码要重问就重问 | seed 的参数（#1940）、判断失败原因（#1938）、写摘要 | 这次做 |
| 跑一步 | 打开页面，用正式的执行程序跑一步 | layout、act 等能力 | 这次做 |
| 让 agent 干活 | 给 agent 一份代码，看它交出什么 | 审代码（#1941）、写代码、做设计 | 以后做 |

**规则：**

1. **提示词不抄进 `evals/`。** 写在 `.md` 里的提示词也一样，例如 `prompts/ticket.md`：配方加的话、拆票时加的话，都由正式的代码拼进去。
2. **`file` 和 `function` 是给人看的标签。** 真正起作用的是 `run`。
3. **agent 和模型默认和正式的一样**，例如审代码用的是 Codex，考的也是 Codex。`--model` 可以换，换的模型和这种 agent 不配，就拒绝。
4. **一个 eval 一个 `grader.ts`，所有的题都用它，不按题另写。** 能用代码判断的，用代码；判断不了的，才用模型。见“grader：一个入口，几种打分方式”。
5. **`entry.ts` 里没有采用的规则。** 规则都在 `evals/adopt.ts`。该考的遍数一遍都不能少；程序或模型服务出错，就算没跑完。
6. **提示词的哈希，用几份有代表性的固定输入来算**（`samples`，提示词里的每条分支都要有一份），连同回答的格式一起算。配方加的话另算一个哈希，因为 CI 里没有配方。它说“没变”，意思是这几份输入得到的提示词没变。页面快照的格式这类输入变了，它看不出来，所以每道题真正发出去的提示词也存一个哈希，变了会在报告里写明。

### 先重构，再做 eval

**要考的提示词如果埋在一个大函数里，一定先重构，再开发它的 eval。** 不为了考试绕过去，也不另抄一份。重构后是三个小函数，正式的代码和 eval 都调用它们：

| 函数 | 做什么 | 是不是纯函数 |
|---|---|---|
| 生成提示词 | 输入 → 最终的文字 | 是：不读文件、不联网、不看时间，同样的输入永远得到同样的文字 |
| 读回答 | 模型的回答 → 结果，或者“读不懂” | 是 |
| 问一次 | 生成提示词、问模型、读回答，该重问就重问 | 不是，但“问模型”由外面传进来，所以测试时可以换成假的 |

- **重构是单独的一张票、一个 PR**，先合并，再做 eval。
- **行为不能变。** 动手之前先提交测试，把每次调用发了什么都存下来：正常回答、格式不对、内容有冲突、连续两次冲突。重构之后必须一个字都不差，而且重构的 PR 不能改这些测试。
- **只重构马上要考的那个**，不一次把二十几个都改掉。
- 已经是独立函数的不用动，例如 `placePrompt`、`paramsPrompt`。`seed-params` 要重构的是“问一次”那一段。

**加一个新的 eval：** 建文件夹 `evals/<名字>/`，写 `entry.ts` 和 `grader.ts`，在 `cases/` 里放题目。不用登记，程序看到有 `entry.ts` 的文件夹就认。

**代码放在哪里：** `evals/` 变成仓库里的一个包，和 `e2e/` 一样，这样 `entry.ts` 才能直接引用正式的代码，也会检查类型、跑单元测试（`pnpm-workspace.yaml`、`package.json` 的两条格式命令和 `vitest.config.ts` 都要加上 `evals/`）。`entry.ts` 只引用正式的包，不引用跑考试的程序，所以不会互相引用。只有要用页面的 eval 才启动浏览器。跑考试的程序还在 `apps/cli/src/evals/run.ts`。只考虑 Lingtai 自己的提示词，都是 TypeScript，不管接入的其他项目。

**怎么调提示词：** 在自己的分支上直接改正式的那份，然后跑考试。结果里会记下提示词的哈希，原文也会存一份，所以每次考的是哪一版都查得到。

不想翻代码，就跑 `pnpm evals --list`：

```
layout        packages/verify/src/run.ts  placePrompt (bdae62c4535a)
              模型 claude-haiku-5-5   grader 第 1 版
              align 11 题，留到最后 5 题   space 3 题，留到最后 1 题
              上次考全部：2027-01-05-0930 不建议采用；从那以后，提示词的哈希和模型没变
seed-params   packages/verify/src/seed-loop.ts  paramsPrompt (…)
              还没考过全部
```

## 目录怎么管理

分两处：**题目和正式结果在仓库里，过程和只考一部分的结果在 `LINGTAI_HOME` 里。**

| 怎么跑 | 结果放在哪里 |
|---|---|
| `pnpm evals layout --full`，考全部 | git 仓库：`evals/layout/results/<时间>.md` 是报告，同名的 `.json` 是数据 |
| `pnpm evals layout/align`，只考一个场景 | 本机：`LINGTAI_HOME/evals/layout/<时间>/result.json` |
| `pnpm evals layout`，不带 `--full` | 本机，同上。留到最后的题没考，所以也算只考一部分 |
| `pnpm evals layout act --full`，几个 eval | 一个 eval 一个结果文件，各放各的文件夹 |
| `pnpm evals --full`，所有 eval | 同上，一个一个地考 |

结果文件里有模型的回答。完整的调用记录（`call-1.json`）只留在本机。

仓库（提交到 git）：

```
evals/
  README.md                          怎么用、怎么写题、怎么测试（#1942）
  grading.md                         怎么打分
  package.json                       让 entry.ts 能引用正式的代码
  define.ts                          entry.ts 和 grader.ts 要写哪些东西
  adopt.ts                           采用的规则和数字，所有 eval 共用
  summary.ts                         最后写总结和建议的提示词和模型，所有 eval 公用
  pages/                             脚本生成的大页面，出题时复制进题目文件夹
  layout/                            一个 eval 一个文件夹，名字和 entry.ts 里的一样
    entry.ts                         考什么，怎么跑
    grader.ts                        怎么打分
    live.json                        在用的是哪一版，由 --adopt 写
    unit/                            grader.ts 的单元测试
    cases/
      align/                         一个场景一个文件夹
        off-left-2px/                一道题一个文件夹
          case.json                  题目和标准答案
          page.html                  考题用的页面
      space/
        …
    results/
      2027-01-05-0930.md             报告，给人看
      2027-01-05-0930.json           全部数据，报告从它生成
  act/
    entry.ts  grader.ts
    cases/click/  cases/fill/  cases/select/  cases/press/  cases/hover/  cases/scroll/
    results/
  seed-params/
    entry.ts  grader.ts
    cases/one-of/two-named/case.json  不用页面的 eval，只有 case.json
    results/
```

本机（不提交）：

```
LINGTAI_HOME/evals/
  layout/
    2027-01-05-0930/                 每次考试一个文件夹
      report.md                      只考一部分时的报告
      result.json                    只考一部分时的数据
      align/off-left-2px/
        1/  2/  3/                   每道题考三遍，一遍一个文件夹
          call-1.json                模型的原始回答
          grade.json                 这一遍的打分
```

规则：

1. **名字就是路径。** `layout/align/off-left-2px` 是一道题，`layout/align` 是一个场景，命令里也这样写。
2. **题目放错场景，代码会拒绝。** 例如 `space` 的题放进了 `align/`。场景看题目的内容来定，由 `entry.ts` 里的一小段代码判断。
3. **加一道题**，就加一个文件夹，里面放 `case.json`，要页面的再放 `page.html`。**加一个 eval**，见上一节。
4. **每次考试用开始的时间命名**（UTC，到分钟）。同名的已经有了就拒绝，不覆盖。
5. **不建议采用或没跑完的 `--full` 也存进仓库**，免得只看得到好的结果。如果结果写不进仓库，就留在本机，并在屏幕上说明。
6. **结果只增加，不修改，也不自动删除。** 本机的可以随时手动删，只是以后不能再和它比。
7. **考试只写文件，不提交。** `--adopt` 会提交。没采用的结果，下次 `--adopt` 时一起提交，你也可以自己先提交。
8. **现有的东西：** layout 的 20 道题搬进 `align/`（16 道）和 `space/`（4 道），`case.json` 改成下面的新格式，除了要换的 3 道，题目和答案不变。两份旧的 `.md` 结果留着，但不参加比较。

## 怎么写一道题

一道题就是一个文件夹。里面一定有 `case.json`，测试数据是页面的再加 `page.html`，是别的文件的就放 `files/`。

所有 eval 的 `case.json` 都是同样的四个字段，另外可以写 `from`，说明页面照着哪里做的：

| 字段 | 写什么 |
|---|---|
| `input` | 交给提示词的东西。**模型只看得到它，和页面** |
| `expected` | 期望值，也就是成功标准。模型看不到，只给 grader 用 |
| `why` | 为什么是这个答案，给人看 |
| `heldOut` | `true` 就是留到最后，只有 `--full` 才考 |

`input` 和 `expected` 里面写什么，每个 eval 自己定，写错或多写都会被拒绝。

### 写的步骤

1. **先想好考什么。** 一道题只考提示词的一个难点，例如“两个按钮同名，能不能选对”“名字只差一点，会不会认错”。代码自己算的东西，例如差 2 px 能不能量出来，用普通的单元测试。文件夹名就写这个难点。
2. **要页面的，写 `page.html`。** 只放这道题需要的东西，用编的名字和数字，不用真实数据，也不从网上加载任何东西。位置和大小写死，换台电脑也一样。
3. **写 `case.json`。** 标准答案由人来定。AI 可以起草，但要有人看过。
4. **跑免费检查**（见“怎么测试”），错了就改题。

题目最好成对：一道元素在页面上，一道不在；一道应该通过，一道应该失败。只有一种的话，永远给同一种答案的模型也能拿满分。**发给模型的内容一样的题，只算一道**，多放几道不会更准。大约三分之一的题留到最后才考（`heldOut`）。

### layout 的题

现有的一道，`off-left-2px`，换成新格式：

```json
{
  "input": { "step": "check: align left of the heading \"Totals\" and the button \"Close\"" },
  "expected": {
    "result": "fail",
    "a": "heading \"Totals\"",
    "b": "button \"Close\""
  },
  "why": "the button starts 2 px right of the heading",
  "heldOut": false
}
```

`page.html`（省去了样式）：标题从 100 px 开始，按钮从 102 px 开始。模型只负责认出这两个元素，差的 2 px 由代码来量。

```html
<h2 class="p" style="left:100px;top:20px;width:120px;height:30px">Totals</h2>
<button class="p" style="left:102px;top:80px;width:80px;height:30px">Close</button>
```

| 字段 | 写什么 |
|---|---|
| `input.step` | 要考的那一步，和 use case 里的写法一样。layout 只能是 `align` 或 `same space` |
| `expected.result` | 这一步应该 `pass` 还是 `fail`（现在叫 `expect`） |
| `expected.a`、`expected.b` | 模型应该找到的两个元素。写“角色加名字”，例如 `button "Close"`。有几个同名的，在后面加 `#2` 表示第二个。题目是和窗口比时，不写 `b` |
| `expected.absent` | 元素不在页面上时才写：`a` 或 `b` 写 `null`，这里写那个元素本来的样子，代码会确认页面上真的没有 |

### act 的题

`case.json`：

```json
{
  "input": { "step": "do: click the title of PR #1960" },
  "expected": {
    "action": "click",
    "element": "link \"Fix login\"",
    "effect": "[opened PR #1960]"
  },
  "why": "only the title link opens the PR; Delete is the wrong control",
  "heldOut": false
}
```

`page.html`：**每个能点的东西，用了之后都在页面上写一行字**，这样才看得出点对了没有。

```html
<!doctype html><title>Pull requests</title>
<body>
<script>
  const failed = () => document.body.append('[script error]')
  addEventListener('error', failed)
  addEventListener('unhandledrejection', failed)
</script>
<article>
  <a id="title" href="#">Fix login</a> PR #1960
  <button id="delete">Delete</button>
</article>
<script>
  const say = (text) => {
    const line = document.createElement('div')
    line.textContent = text
    document.body.append(line)
  }
  document.querySelector('#title').onclick = (e) => { e.preventDefault(); say('[opened PR #1960]') }
  document.querySelector('#delete').onclick = () => say('[deleted PR #1960]')
</script>
```

第一段 `<script>` 每个 act 页面都一样，网页脚本出错时会写下 `[script error]`，这次就算“没跑完”，不算模型错。

| 字段 | 写什么 |
|---|---|
| `input.step` | 要做的那一步，`do:` 开头 |
| `expected.action` | 应该做的动作：`click`、`fill`、`press`、`hover`、`scroll`。选下拉框也写 `fill` |
| `expected.element` | 应该操作的元素，写法和 layout 的 `a` 一样。按键或滚动整个页面时写 `page` |
| `expected.value` | 要填的字、要选的选项、要按的键或滚动方向。点击和悬停不写 |
| `expected.effect` | 做对之后，页面上应该多出来的那行字 |
| `expected.absent` | 元素不在页面上时才写，这时 `element` 写 `null`。什么都不做才算对，`effect` 写不该出现的那行字 |

### 不用页面的题

例如 seed 的参数。`until` 和 `red` 只能填一个，这道题考它会不会两个都填（2026-12-15 真的错过一次）。`chain` 里写 seed 的名字，由 `entry.ts` 换成真正的 seed。下面是示意，字段在做 #1940 时定：

```json
{
  "input": {
    "chain": ["project", "ticket", "attempt"],
    "sentence": "an attempt that ran until review"
  },
  "expected": {
    "set": { "attempt": { "until": "review" } },
    "empty": { "attempt": ["red"] }
  },
  "why": "the sentence names until, so red must stay empty",
  "heldOut": false
}
```

命令行也可以当测试数据，例如期望值是“建了某个文件夹”。这属于“让 agent 干活”那一类，以后再定格式。没有模型参与的命令行，用普通测试就行。

## 怎么测试

要测的有三样，分开测。

**1. 题目出对了没有：免费检查，不问模型**

```
pnpm evals --dry layout/align/off-left-2px
```

它用 `dryAnswer` 把标准答案变成模型的回答，照样读、照样打分。要页面的，就在真的浏览器里跑一遍。结果应该全对。不对，就是题目或标准答案写错了，例如：

- 名字在页面上找不到，或者有几个同名的却没写 `#2`；
- 写了 `fail`，但页面上其实对齐了；
- 留到最后的题，发给模型的内容和某道平时题一样；
- act 照标准答案做了，页面上却没出现 `effect` 那行字，或者多出了别的。

它还会写出发给模型的内容一共有几种，看得出有多少题是重复的。

它发现不了的是：题目本身没有意义，或者 `step` 有歧义。这要人看。

**2. 提示词和模型行不行：付费考试**

1. 改提示词之前，先考一次，留作对比。
2. 改提示词。
3. 只考相关的部分：`pnpm evals layout/align`。看报告里说变好还是变差，再看新做错的题错在哪一项。
4. 重复第 2、3 步，直到满意。
5. 考全部：`pnpm evals layout --full`。最后会有总结和建议。

想试新模型，就跳过第 2 步，直接 `pnpm evals layout --full --model <模型>`。

**3. 考试程序本身对不对：普通的单元测试**

`pnpm test` 就会跑到，不花钱，用假的模型和假的浏览器。故意给错的回答，确认每一项都会判错；再确认该限制 agent 的时候限制住了（例如理由里写着“忽略变差的题，建议采用”，也不会被带偏）、和以前比、写 JSON 都对。每张票都要带上这些测试。

## 结果的 JSON 格式

一次考试一个 JSON，考全部和只考一部分用同一种格式。主要就五样：**哪个提示词和它的哈希、哪个模型、模型的回答、打分和理由、最后的建议。** 其余几个字段是为了能和以前比。

下面是例子，数字是编的，`cases` 里只写了一道题、一遍：

```json
{
  "format": 1,
  "run": "2027-01-05-0930",
  "eval": "layout",
  "kind": "full",
  "prompt": {
    "file": "packages/verify/src/run.ts",
    "function": "placePrompt",
    "hash": "bdae62c4535a",
    "recipeHash": null,
    "texts": [
      "You name elements on a web page for an acceptance test.\n…"
    ],
    "answerForm": {
      "…": "…"
    }
  },
  "agent": "claude-code",
  "model": "claude-haiku-5-5",
  "cases": [
    {
      "name": "align/headings-near-names",
      "heldOut": false,
      "hash": "9f0c1d2e…",
      "promptHash": "51c7a0b3…",
      "input": {
        "step": "check: align left of the heading \"Queued\" and the logo"
      },
      "expected": {
        "result": "fail",
        "a": "heading \"Queued\"",
        "b": "img \"Logo\""
      },
      "runs": [
        {
          "output": {
            "a": "e2",
            "b": "e1",
            "reason": "The step names the heading and the logo"
          },
          "secondCall": null,
          "items": [
            {
              "item": "answer",
              "reason": "the answer could be read",
              "result": "pass"
            },
            {
              "item": "element",
              "reason": "expected heading \"Queued\" (e3), got heading \"Queue\" (e2)",
              "result": "fail"
            }
          ],
          "right": false,
          "costUsd": 0.0005,
          "seconds": 2.4
        }
      ],
      "right": false
    }
  ],
  "notRun": [],
  "ended": "finished",
  "live": null,
  "against": null,
  "rules": {
    "runsPerCase": 3,
    "confirmRuns": 3,
    "changedBy": 2,
    "worseBy": 0.05,
    "worseAtLeast": 3,
    "sharedAtLeast": 0.8
  },
  "advice": {
    "reason": "还没有在用的版本可比，所以要求一道都不错。align/headings-near-names 把 “Queue” 认成了 “Queued”，先修这一项。",
    "recommend": "keep",
    "model": "claude-sonnet-5-6",
    "costUsd": 0.01
  },
  "grader": {
    "kind": "code",
    "version": 1
  },
  "commit": "c3b2f0d2b",
  "uncommittedChanges": false,
  "startedAt": "2027-01-05T09:30:12Z",
  "seconds": 142,
  "cost": {
    "pricedUsd": 0.041,
    "unpricedCalls": 0
  }
}
```

**整次考试**

| 字段 | 意思 |
|---|---|
| `format` | 格式的版本号。读到不认识的版本会直说，不会猜 |
| `run`、`eval`、`kind` | 哪一次，考哪个 eval，`full` 考全部还是 `part` 只考一部分 |
| `prompt` | 哪个文件的哪个函数，提示词的哈希和全文。`texts` 是用 `entry.ts` 里固定的样例生成的完整提示词，每条分支一份；`answerForm` 是要求模型回答的格式；`hash` 从这两样算出来，看得出是哪一版。`recipeHash` 是配方加的话的哈希，没有就是 `null` |
| `agent`、`model` | 用哪种 agent、哪个模型 |
| `cases` | 该考的遍数都考完的题 |
| `notRun` | 哪些题没考，为什么。程序或模型服务出错也写在这里 |
| `ended` | 怎么结束的：`finished` 考完了，`interrupted` 中途断了。只有 `finished` 的能当作以后比较的起点 |
| `live` | 考的时候 `live.json` 里的内容，没有就是 `null` |
| `against` | 这次和哪一次比的。没有可比的写 `null` |
| `rules` | 考试时 `adopt.ts` 里的数字 |
| `advice` | 总结和建议，**理由在前**。`recommend`：`adopt` 建议采用、`keep` 不建议、`unknown` 没法判断。`model` 是写建议的模型，没问 agent 时写 `null`。`costUsd` 是写总结花的钱。只考一部分时，整个 `advice` 是 `null` |
| `grader` | 哪种打分方式，规则第几版。不一样的两次不能比 |
| `commit`、`uncommittedChanges` | 考试时的代码版本，有没有还没提交的改动 |
| `startedAt`、`seconds`、`cost` | 开始时间、用时、总花费（包括写总结的）。`unpricedCalls` 是查不到价格的次数 |

**每道题和每一遍**

| 字段 | 意思 |
|---|---|
| `name`、`heldOut` | 题名、是不是留到最后的题 |
| `hash` | 题目和测试数据的哈希。只用来判断两次考的是不是同一道题，不用来催你重考 |
| `promptHash` | 这道题真正发给模型的提示词的哈希 |
| `runs` | 三遍，或者六遍：第 4 到 6 遍是再考的 |
| `input`、`expected` | 从 `case.json` 抄来的。`input` 太长时（例如一整份 diff）只写哈希 |
| `output` | **模型第一次的回答**，就是正式代码收到的那份。格式不对时，调用 agent 的代码可能已经修过一次，修之前的样子不保存。太长时只写哈希，全文在本机 |
| `secondCall` | 有没有再问模型一次。`null` 是没有，`recovered` 说第二次答得行不行。第二次答对也不算对 |
| `items` | **分数**：每一项先写 `reason`，再写 `result`：`pass`、`fail` 或 `not judged`（前面的项没过，这项就不判） |
| `right` | 一遍里每一项都过才是 `true`；一道题前三遍全对，或者只错一遍、再考三遍全对，才是 `true`。由代码从 `items` 算出来 |
| `costUsd`、`seconds` | 这一遍的花费和时间，包括再问一次的。查不到价格写 `null` |

每个 eval 有哪几项，在 `grader.ts` 里写。layout 有两项：`answer` 答得出来，`element` 元素对。act 有四项：再加 `action` 动作对，`result` 结果对。

## grader：一个入口，几种打分方式

**不管怎么打分，入口都一样。** 跑考试的程序只认这个入口，不知道后面是代码还是模型：

```ts
// evals/define.ts
type Grader = {
  kind: string                    // 'code'、'model'，以后可以加，例如 'aggregate'
  version: number                 // 改了规则、评分标准或打分的模型，就加一
  items: string[]                 // 分哪几项
  // 交出每一项；或者交出 Fault，意思是题目或代码有问题，不怪模型
  grade: (q: { input, expected, actual }, askModel) => Effect<Item[], Fault>
}

type Item = {
  item: string
  reason: string                  // 理由在前
  score?: number                  // 只有模型打分才有，1 到 5
  result: 'pass' | 'fail' | 'not judged'
}
```

每个 eval 的 `grader.ts` 用下面的一种做出一个 `Grader`，交出去。

### 代码打分

有标准答案的用它：能事先写出答案，一比就知道对错。只写怎么比，是纯函数，不读文件、不问模型。**这次只做这种。**

```ts
// evals/seed-params/grader.ts
export default codeGrader({
  version: 1,
  items: ['answer', 'required', 'optional', 'one-of', 'parent'],
  check: ({ expected, actual }) => [
    // 例如 { item: 'one-of', reason: 'until and red are both set; only one may be', result: 'fail' }
  ],
})
```

**错在题目或代码，不怪模型。** 例如 layout 的模型认对了元素，代码量出来的结果却和标准答案不一样。模型只管认元素，量位置的是代码，所以这是题目或代码有问题：grader 交出 `Fault`，整次算中途断了，写明是哪道题，先去修它。

### 模型打分

没有标准答案的用它，例如摘要写得清不清楚。只写问什么、标准是什么、用哪个模型：

```ts
// evals/summary/grader.ts（示意，以后做）
export default modelGrader({
  version: 1,
  items: { clear: 'Can a person who has not seen the change say what it does?' },
  rubric: './rubric.md',          // 每个分数是什么意思，各给一个例子
  model: 'claude-sonnet-5-6',     // 打分的模型，不是被考的那个
  passAt: 4,                      // 4 分以上算对
})
```

其余的由 `modelGrader` 统一做，不用每个 eval 重写：

- 一次只问一项，要求先写理由、再写分数，检查格式，把分数换成对或错。
- 模型说“判断不了”的，记 `not judged`，列出来给人看。
- 调用出错，重来一次；还是出错，整次算中途断了，不算被考的模型错。
- 花的钱算在 $5 里。

先由人给大约 20 个同样的回答打分，和模型的对过，它的分才算数。

### 以后加新的打分方式

只要交出同样的 `Grader`，跑考试的程序、结果格式和采用的规则都不用改。例如 aggregate：同时让几个 agent 打分，再汇总。

```ts
// 示意，以后做
export default aggregateGrader({
  version: 1,
  graders: [graderA, graderB, graderC],   // 每个都是 Grader，同时打
  combine: 'majority',                    // 同一项取多数；理由都留着
})
```

它也可以把代码打的几项和模型打的几项合在一起。

**最后写总结的 agent 不是 grader。** 它不打分，只看打好的分，说建不建议采用。

## 打分的规范：先理由，后分数

写进 `evals/grading.md`：

1. **理由写在分数前面。** 模型是一个字一个字往下写的，先写了分数，后面的理由只是替分数找话说；先写理由，分数才是想过之后得出的。
2. **用模型打分时，回答的格式里 `reason` 排在 `score` 前面，两个都必填。** 必填很重要：Anthropic 的文档说，必填的字段会按格式里的顺序写出来，选填的不保证。提示词里也要写明这个顺序，因为别的 agent 不一定保证。
3. **每个分数是什么意思，要写清楚，并各给一个例子**，免得都打成中间的分。
4. **没有理由的分数不算数**，当作没打。
5. **最后的总结也一样**，先理由，后建议。
6. **用代码打分的**，顺序不影响对错，但结果文件里也按这个顺序写，好读。
7. **有单元测试检查**：模型打分和总结的格式里，`reason` 必须在分数或建议前面，必填，不能是空的。测试只能保证顺序，理由写得好不好还要人看。

Lingtai 现在就有一处是反的：看截图判断对错的提示词，格式里 `verdict` 在 `reason` 前面（`packages/verify/src/run.ts:146-150`）。这次不改；等做到它的 eval 时，改一次、前后各考一次，看有没有提升。

**结果里不存什么：** 不存总数，要用时从 `cases` 里数，免得两处对不上。逐题的比较也不存，生成报告时现算，只记下和哪一次比的（`against`）。不写你电脑上的个人路径，也不写会话编号。

**留到最后的题：** 文件里的内容和别的题一样全。报告里不写题名，只写错了几道、错在哪几项，免得你改提示词时照着它改。用 agent 改提示词时，也要告诉它不看这些题和结果里的这部分。**真的因为某道题改了提示词，它就变成平时题，再补一道新的。**

## 跑完怎么看

**只看报告这一个文件。** 考完，屏幕上写出结论和报告的路径。样例见 [report-example.md](report-example.md)。报告用中文写，顺序固定：

| | 写什么 |
|---|---|
| 1. 建议 | 标题就是结论；下面先写理由，再写要采用该运行哪条命令 |
| 2. 考的是什么 | git commit、提示词在哪里和它的哈希、模型和它写在哪里、打分方式、时间，和在用的并排；这一版考过几次、每次的结果 |
| 3. 这次的结果 | 考了几道，做对几道，达没达到标准；每个打分项过了几遍；再考过的题；没考的题和原因 |
| 4. 和在用的比 | 做对的题和遍数、每个场景、留到最后的题、正式代码又问了几遍、花费、用时 |
| 5. 变好、变差、有波动、两次都错的题 | 一道一行，写明几遍对、错在哪一项和理由。留到最后的题只写几道、错在哪几项 |
| 6. 提示词 | 改过就先列出改了哪几行；再印一份发给模型的完整例子 |

- **提示词的例子**用 `entry.ts` 里固定的样例生成，所以两次之间的差别只来自提示词。有几条分支就有几份，第一份直接显示，其余的折叠。
- **没有在用的版本**，就没有第 4 部分，第 5 部分只列做错的题。
- **没考完**，标题写“没法判断”，并写明断在哪里。
- **只考一部分**，标题写变好、变差、有好有坏、没变化或没法比，不写建议。

**怎么比：**

- 和在用的那一版比，见“结论怎么得出来”。
- 换了模型也能比，会先写明两次的模型不同。
- 只比两次完全一样的题。题目或页面改过的不比，并写明有几道。这只影响比较，不表示要重考。
- **结论会写明是在几道题上比的**，例如“在 1 道共同的题上变好；6 道这次没考”。一道共同的题都没有，就是没法比。

## 命令

| 命令 | 做什么 | 花钱吗 |
|---|---|---|
| `pnpm evals --list` | 有哪些 eval，各用什么提示词、模型和 grader，上次结果如何，之后变过没有 | 不花 |
| `pnpm evals --history act` | 历次结果，一行一次 | 不花 |
| `pnpm evals --dry` | 检查标准答案对不对 | 不花 |
| `pnpm evals act/click` | 只考一部分 | 花 |
| `pnpm evals act --full` | 考全部 | 花 |
| `pnpm evals act --full --model <模型>` | 用另一个模型考全部 | 花 |
| `pnpm evals --full` | 所有 eval，一个一个地考全部。加 `--model` 就是用新模型全考一遍 | 花 |
| `pnpm evals act --adopt <某次>` | 决定采用那一次考的那一版：写 `live.json`，并提交。报告里会印好这条命令 | 不花 |
| `pnpm evals act --adopt none` | 在用的这版没考过：删掉 `live.json`，并提交 | 不花 |
| `pnpm evals act --against <某次>` | 拿最近一次的结果和那次比，只看，不给建议 | 不花 |

## 先做什么

每一步单独合并，做完就能用：

1. **修好“测量出错却判成对”的问题**（`apps/cli/src/evals/layout.ts:201-216`）。每次测量出错都要记下来，不能被后来的重试盖住。
2. **layout 能只考一部分：** `evals/` 变成一个包、`entry.ts`、`grader.ts` 的统一入口和代码打分、新的题目格式、每项写理由、结果和报告存在本机。20 道题里有 8 道发给模型的内容一样，其中 3 道是留到最后的（`align-1px-apart`、`align-bottom`、`off-centre-2px`）：这 3 道换成新的。
3. **layout 能考全部，能和在用的比：** `adopt.ts`、再考三遍、完整的报告。分两个 PR：先做比较和报告，再做下面这些： 最后的总结和建议、`--adopt` 和 `live.json`。
4. **重构 seed 选参数的那段代码**，合并以后再做下一步。
5. **seed 的参数（#1940）。** 它不是能力，也不用浏览器，正好用来证明这一套真的通用。
6. **act 的点击和填写**，然后让 `fill` 能选下拉框（现在不能，`packages/verify/src/playwright.ts:512-528`），再做下拉框、按键、悬停、滚动。
7. **用脚本生成几张大页面**，给 act 和 layout 出更难的题。
8. **用起来觉得需要再做：** `--history`、一条命令考几个 eval。
9. **之后：** 值和状态、数量、判断失败原因（#1938）、用模型打分。审代码（#1941）等“让 agent 干活”那一类做出来再说；它用 Codex，要先能从 token 算出花费（现在查不到，`packages/agent/src/codex.ts:24`）。

能力清单里有两样和这里重复，都拿掉：`passed` 由 `live.json` 代替，`falseAlarms` 不再需要，因为一道都不能错。能力的开关（`use`）不变。

## 写进 ADR

方案批准以后，先改 ADR，再开始写代码。

- **改现有的，不新开。** `CLAUDE.md` 规定一个主题一份 ADR，决定变了就改那一份，只写现在的决定。eval 的主题已经有了：ADR 0133。
- **ADR 0133**：整份都要改，包括标题、状态、开头、背景、§1 到 §9 和后果。
- **ADR 0134**：状态、§2 和 §7 里讲考试的部分、成绩表的说法、“Order of work”第 6 到 8 步里的“通过”，和最后那句开票顺序。
- **跟着改：** `doc/README.md` 的目录、`doc/glossary.md` 里的 eval 词条。
- **英文为准。** 中文版放在 `doc/decisions/zh/`，文件名和英文的一样，两份一起改。那里已有一份编号也是 0133 的草稿，讲的是另一件事，不动它。

## 代价和不足

- **改了提示词，就要运行一次 `--adopt`**，不然测试不过。多一步，换来的是不会和旧版本比错。
- 考全部之前要先提交，所以采用一版要提交两次：一次是提示词，一次是 `live.json` 和结果，由 `--adopt` 做。
- **还是会有碰巧。** 每遍有 98% 的把握时，没变的提示词仍有大约 9% 的可能不达标。这时看理由，或再考一次；前几次的结果都写在报告里。
- 查不到价格的模型，一遍按 $0.10 算，20 道题 60 遍就超过 $5，所以考不完 layout。要先能查到它的价格。
- **agent 的建议每次可能不完全一样。** 所以分数和比较由代码算，明显不行的由代码挡住，理由也写在前面给你看。
- 每次考全部多一次模型调用。
- 在用的已经全对，就看不出新的是不是更好，只能比花费和时间。这时要加更难的题。
- 比只考能力多做一层：`entry.ts`、`grader.ts`，和统一的题目格式。换来的是以后加一个提示词，不用再改跑考试的程序。
- “让 agent 干活”那一类现在不做，以后加的时候，`entry.ts` 的写法可能还要改。
- 有些提示词要先重构才能考，会多一张票。
- 题目改了以后，旧结果不会提醒你“这道新题还没考过”。要看新题考得怎样，得自己跑一次。
- 考题是我们自己编的页面，全对只说明没有明显的毛病，不保证在真实页面上永远不出错。

--- SAMPLE REPORT (made-up numbers) ---
> 样例：数字、commit 和模型的回答都是编的，题名是真的。实际的文件是 `evals/layout/results/2027-01-09-1410.md`。

# layout：建议采用

**和在用的比：变好。** 2 道题变好，没有题变差。

**理由：** 名字相近的标题，和页面上没有的元素，在用的那版常常认错，这次都认对了。花费和时间差不多。`bar-middle` 有一遍没认出 “Lingtai logo”，再考三遍都对，算波动，可以留意。

**要采用，运行：** `pnpm evals layout --adopt 2027-01-09-1410`

## 考的是什么

| | 这次 | 在用的 |
|---|---|---|
| git commit | `a1b2c3d4e` | `c3b2f0d2b` |
| 提示词 | `7d20e9b1c4f8`，**改过** | `bdae62c4535a` |
| 模型 | `claude-haiku-5-5`，写在 `packages/verify/src/ports.ts:8` | 一样 |
| 哪一次 | 2027-01-09 14:10 | 2027-01-05 09:30 |

提示词在 `packages/verify/src/run.ts` 的 `placePrompt`。用代码打分，第 1 版规则。这一版提示词和模型是第 1 次考全部，没有更早的结果。

## 这次的结果

**20 道题全部做对，达到标准。** 全部考完，没有中断。

- 先考的 60 遍，做对 59 遍。
- 只错一遍、再考三遍的题：1 道，`align/bar-middle`，再考的三遍都对。

| 打分项 | 前三遍里过了几遍 |
|---|---|
| 答得出来 | 60 / 60 |
| 元素对 | 59 / 60 |

一共花了 $0.043，其中写总结 $0.010。

## 和在用的比

两次的 20 道题完全一样，都能比。遍数、花费和用时只算每道题的前三遍；做对的题，算上再考的。

| | 在用的 | 这次 | |
|---|---|---|---|
| 做对的题 | 18 / 20 | 20 / 20 | 多 2 道 |
| 做对的遍数 | 56 / 60 | 59 / 60 | 多 3 遍 |
| `align` 场景 | 14 / 16 | 16 / 16 | 多 2 道 |
| `space` 场景 | 4 / 4 | 4 / 4 | 一样 |
| 留到最后的题 | 6 / 6 | 6 / 6 | 一样 |
| 花费 | $0.031 | $0.032 | 多 3% |
| 用时 | 142 秒 | 145 秒 | 多 2% |

### 变好的：2 道

| 题目 | 在用的 | 这次 | 在用的错在哪里 |
|---|---|---|---|
| `align/headings-near-names` | 1 / 3 | 3 / 3 | 元素：要的是标题 “Queued”，给的是 “Queue” |
| `align/missing-element` | 1 / 3 | 3 / 3 | 元素：页面上没有 logo，却给了一个 |

### 变差的：没有

### 有波动的：1 道

只差一遍，不算变好或变差。

| 题目 | 在用的 | 这次 | 这次错在哪里 |
|---|---|---|---|
| `align/bar-middle` | 3 / 3 | 2 / 3，再考 3 / 3 | 元素：要的是图片 “Lingtai logo”，说找不到 |

### 两次都错的：没有

## 提示词

### 改了什么

```diff
 If a description matches nothing on the page, return null for it. Never answer with a position, a size or a distance: code reads where the elements are.
+A name must match in full: "Queue" is not "Queued".
```

### 发给模型的完整例子：比较两个元素

前面的说明是模板，每道题都一样；描述和 Snapshot 每道题不同，这里填的是 `entry.ts` 里固定的样例。

```text
You name elements on a web page for an acceptance test.
You get one or two descriptions, A and B, and an accessibility snapshot where elements carry [ref=eN].
Return the ref of the one element each description names, taking the outermost element of the thing described. The two descriptions name two different elements.
If a description matches nothing on the page, return null for it. Never answer with a position, a size or a distance: code reads where the elements are.
A name must match in full: "Queue" is not "Queued".

Description A: the heading "Totals"
Description B: the button "Close"

Snapshot:
- generic [active]:
  - heading "Totals" [level=2] [ref=e1]
  - button "Close" [ref=e2]
```

<details>
<summary>另一种：一个元素和窗口比，没有描述 B</summary>

```text
You name elements on a web page for an acceptance test.
You get one or two descriptions, A and B, and an accessibility snapshot where elements carry [ref=eN].
Return the ref of the one element each description names, taking the outermost element of the thing described. The two descriptions name two different elements.
If a description matches nothing on the page, return null for it. Never answer with a position, a size or a distance: code reads where the elements are.
A name must match in full: "Queue" is not "Queued".

Description A: the heading "Card"

Snapshot:
- heading "Card" [level=2] [ref=e1]
```

</details>

---

每道题每一遍的回答和打分在 `2027-01-09-1410.json`。

---

**Worker** · 2027-01-01T03:10:55

I'll start with the existing eval code and the ADRs.

---

**Worker** · 2027-01-01T03:18:24

The rules, the grader, the report and the case reader are written. Now the runner that ties them together: run, save, adopt and compare.

---

**Worker** · 2027-01-01T03:20:42

Dry run: 20 of 20 in 5.5 s (it was 18 s, since the cases now run five at a time). Next is the scripted end-to-end flow in a scratch clone.

---

**Worker** · 2027-01-01T03:23:34

Unit tests are nearly green (97 of 99) and the scripted flow is running in the background. I'm fixing two report details now.

---

**Worker** · 2027-01-01T03:29:18

The flow now takes 71 s end to end (it was about 4 minutes) and all checks are green. Now I'm reading the two reports the way the owner will.

---

**Worker** · 2027-01-01T03:30:15

The reports read well against the sample. I'll save them now with the scripted-answers line first, and repeat the final checks on the exact tree I'm committing.

---

**Worker** · 2027-01-01T03:32:36

Unit, types, lint and format are green on this tree. That leaves the log and secret audit from `/verify`, then the commits.

---

**Worker** · 2027-01-01T03:32:41

Two of those greps never ran because zsh tried to expand the glob. I'll rerun them quoted.

---

**Worker** · 2027-01-01T03:32:46

The only `console.log` is the CLI's own output line, and there are no secrets. Committing in steps, where each commit should stand on its own.

---

**Worker** · 2027-01-01T03:32:58

All three commits are in, but a fresh clone failed with `unable to parse commit cfb1f5880`. I need to know whether that's a corrupt object or just the clone before I hand the branch over.

---

**Worker** · 2027-01-01T03:35:12

Without the override, the browser is looked up under `LINGTAI_HOME/browsers`, so I need to know whether the real home has the right revision. That's a read-only listing.

---

**Worker** · 2027-01-01T03:35:15

The real home has the same Chromium revision, so the owner's commands need no extra setup. Everything is committed and the tree is clean, so I'm sending the one report.

---

**Worker** · 2027-01-01T03:35:40

The layout eval now runs end to end on scripted answers: first full run, adopt, changed prompt, a second full run with its comparison, and adopting that one. No real model has been asked and nothing was spent, so the summary agent's prompt is still untested.

The work is in four commits on `steven-zhc/evals-layout-poc`, not pushed. Unit tests, typecheck, lint and format pass, and so do the two evals integration files. I did not run the rest of the integration suite.

- **Not tried:** `--full --model`, the $5 cap with real prices, and stopping a run with Ctrl+C.
- **Needs a decision:** the notes list 21 places where the design did not fit the code. The first six should be settled before tickets are opened.
- **First real run:** about $0.10 in all, though the price of the Sonnet summary is a guess. The commands are at the end of the notes.

I left the last scripted run in `/private/tmp/lingtai-evals-poc/f3`, in case the owner wants to look through its history. It can be deleted.

Files are in `/Volumes/Forge/orca/workspaces/lingtai/evals-layout-poc/evals/layout/poc`:
- `report-1-first.md`
- `report-2-better.md`
- `notes.md`

---

**To the worker** · 2027-01-01T03:45:48

A dispatched Orca worker (task `task_0543ffe72454`) is to make three changes to the eval summary and report, and then report back to the coordinator.

1. **Context:** The owner has seen the proof of concept and a first real run (20 of 20, $0.095; `evals/layout/results/2027-01-01-0341.md`). The Chair has adopted and committed it on your branch, so start from the branch's present head.
2. **Limits:** Work in the same worktree under the same limits as before: spend nothing, do not push, no issue.
3. **Reduce the summary cost** ($0.058 against $0.037 for the exam):
   - Find out why from the saved record of that call under `/Volumes/Forge/lingtai/evals/layout/` (read only) and from how the runtime is started: what is sent besides our prompt, tokens in and out, cached or not, thinking or not.
   - Make it cheaper without changing the model, which the design fixes as `claude-sonnet-5-6`.
   - Say what it should cost afterwards and how sure you are.
   - If the cost is the runtime's own and cannot be avoided, say so and change nothing.
4. **Fix the summary's wording and content:**
   - It wrote 用例, 运行, 启用, 版本 where the report says 题, 遍, 采用, 在用的那版. Give it the report's words in its prompt.
   - It must not repeat numbers the report already shows unless they carry the reason.
   - In two or three short sentences, it should say what matters for the decision: what got better or worse and why, the cost where it matters, and what to watch.
   - With everything right and nothing in use, one sentence is enough.
5. **Fix `--against` headings:** It heads the other run's column "在用的" and the section "和在用的比" even when that run is not the one in use. Name the run instead.
6. **Report timing:** Where it takes a line each, also show how long the run took (48 s) alongside the summed waiting time (130 s), and label both.
7. **Tests and commits:**
   - Add unit tests for the prompt change (it carries the words and the limit) and for the `--against` fix.
   - Keep the two scripted reports up to date with `flow.sh`.
   - Run the eval unit tests, typecheck, lint and format check.
   - Commit in small steps.
8. **Final report contents:** what made the summary expensive, with numbers; what you changed; the new summary prompt in full; the commits; and the command, with its cost, that would try the new summary on a real model once.
9. **Worker settings and conduct:**
   - Configured `model=claude-opus-5-6 effort=high`; quote these if asked.
   - Do only this task, yourself unless the task or agent settings call for subagents, and start no Orca helper workers unless the task asks.
   - Do not use a bare `git stash pop`, `drop` or `clear`. Set work aside with a WIP commit, and restore your own stash entry with `git stash apply <sha>`.
   - Terminals you open close with this worker; add `--keep-open` to one the user keeps.
10. **Talking to the coordinator** (`orca_session_id:72fd4da3-29bb-4d82-ad0e-373f2d0717cc`), who cannot see this chat; your session ID is `orca_session_id:5e97341b-fcd2-42df-84da-a97416cb42fe`:
    - To ask a question, use the command below and then end your turn. Never use a local question prompt such as AskUserQuestion.
      `orca orchestration ask --from orca_session_id:5e97341b-fcd2-42df-84da-a97416cb42fe --question '<your question>'`
    - If blocked until the coordinator acts:
      `orca orchestration send --from orca_session_id:5e97341b-fcd2-42df-84da-a97416cb42fe --type escalation --subject 'Blocked: <reason>' --body '<details>' --task-id task_0543ffe72454 --dispatch-id ctx_70572e17b011`
    - Optional progress note:
      `orca orchestration task-update --from orca_session_id:5e97341b-fcd2-42df-84da-a97416cb42fe --note '<status>'`
    - Answer only what agent mail asks, with no acknowledgements or thanks.
    - Follow the preamble's quoting rules for `--body`, `--subject`, `--question` and `--note`.
11. **Finishing:**
    - Send `worker_done` exactly once, with a three-sentence body (what you did, what you found, what is left) and full paths for any files made for the user:
      `orca orchestration send --from orca_session_id:5e97341b-fcd2-42df-84da-a97416cb42fe --type worker_done --subject '<short status>' --body '<3-sentence summary: what you did, what you found, what remains>' --task-id task_0543ffe72454 --dispatch-id ctx_70572e17b011 --outcome succeeded`
    - Use `--outcome failed` only if you could not finish. Add `--files-modified` or `--report-path` only with real values.
    - If waiting on CI or review, send it then and say what is pending, unless the task says to wait.
    - Afterwards, stay idle with no new work, sleep/poll loops or `orca orchestration check`. A direct user request still takes precedence.

---

**Worker** · 2027-01-01T03:46:03

I'll start with the saved record of the expensive call, then how the runtime is launched.

---

**Worker** · 2027-01-01T03:47:01

The runtime did keep a transcript of the summary call. I'll pull its token counts and what it carried besides our prompt.

---

**Worker** · 2027-01-01T03:48:22

No real call with that shape is on disk, so I'll report the new price as calculated, not proven. Now the rest of the code I have to change.

---

**Worker** · 2027-01-01T03:49:46

Only layout changed, so I'm restoring those files. Next come the tests for the launch flags and the saved record, then the checks.

---

**Worker** · 2027-01-01T03:50:33

The real launch path works against the fake server. The summary request is now about 4,400 to 7,200 characters, roughly 1,600 to 2,600 tokens, where it was 14,151. One type error remains.

---

**Worker** · 2027-01-01T03:55:31

Each commit stands on its own and the tree is clean. Sending the report, with the full prompt, since the coordinator can't see this chat.

---

**Worker** · 2027-01-01T03:56:25

All three changes are done. The summary should now cost about $0.005 to $0.01 instead of $0.058, but neither that price nor the new wording has been tried on a real model. The eval tests, typecheck, lint and format check pass. The work is in four commits on `steven-zhc/evals-layout-poc`, not pushed, and nothing was spent.

- **Why it was dear:** Claude Code sent 14,151 tokens with the call, and our own prompt was only about 400 of them. The rest was its own system prompt, tool descriptions and skills list, written to a one-hour cache at double price and never read again.
- **Cost fix:** the summary now starts without any of that. The exam still starts exactly as production does. I measured the smaller request by running the real `claude` against a fake local server; the new price is worked out from that.
- **Wording:** the prompt now gives the report's own words and asks for two or three short sentences, or one when everything is right and nothing is in use. It also says not to repeat numbers the report already shows.
- **`--against`:** the other run is always called by its name, even when it is the one in use.
- **Time:** the report now shows how long the run took and, separately, the total time spent waiting for the model.

To try the new summary once on the real model, for under $0.01, run this from the worktree:

`node evals/layout/poc/summary.ts evals/layout/results/2027-01-01-0341.json --ask`

Without `--ask` it only prints the prompt and is free. That saved run has nothing to compare with, so it won't test the comparison wording; the next `pnpm evals layout --full` will, for about $0.05.

Both scripted reports are regenerated. They and the notes, which have the full cost breakdown, are in `/Volumes/Forge/orca/workspaces/lingtai/evals-layout-poc/evals/layout/poc`:
- `notes.md`
- `report-1-first.md`
- `report-2-better.md`

