# 审查意见怎么处理的

第 7 版和第 10 版各审过一次，都由没参与设计的人做，都说“要改”，都是 2.95 分（满分 5 分）。第 7 版的意见在第 8 版里处理了。下面是第 10 版的：

| 审查意见 | 处理 |
|---|---|
| 比较的对象可能是考过但没用上的版本，会把建议弄反 | 接受。`live` 写明在用的是哪一次考的那一版，只和它比 |
| 提前停下来的，有时写“不建议”，有时写“没法判断” | 接受。加了 `ended`，分三种 |
| 每道题都差一点，会被当作“没变化” | 接受。改看总遍数，并列出所有新做错的题 |
| 题数不同，总花费不能直接比 | 接受。每道题单独记，只比共同的题 |
| `evals/` 变成包以后，格式检查和测试都要加上它 | 接受 |
| “回答原样保留”说过头了，有时已经修过 | 接受，改了说法 |
| 每次的提示词要单独存，只留一份会被覆盖 | 接受 |
| agent 可能被回答里的文字带偏，或说出留到最后的题 | 接受。不给它看回答原文和题名，并加测试 |
| 和第 2 版的比较可以删 | 接受 |
| 固定的总结模型也可能评价到自己 | **没改。** 分数由代码定，它只做权衡，影响很小 |
| 题名全部换成编号 | **部分接受。** 只有留到最后的题不给题名 |
| 代码细节：seed 的检查和重问要一起拿出来，判断失败原因的调用方式，每次页面操作也要记录，结果文件要一次写完 | 接受，写进对应的票 |


# 最终评审（第 13 版）

三位各自评审，都说“接受，要小改”：架构 3.75，可靠性 3.75，务实 3.85。原文在 `final-architect.md`、`final-reliability.md`、`final-pragmatic.md`。

| 意见 | 处理 |
|---|---|
| 大问题：第 3、4 行要只看共同的题，不然新加一道难题就会变成“不建议” | 接受 |
| 大问题：`live` 忘了改，会和旧版本比，而且看不出来 | 接受。加免费测试，不考也行，但要写 `'unmeasured'` |
| “少了一成”没写清怎么算，也太松 | 接受。写明算法，改成 5%（数字是主席定的） |
| 删掉题也能凑够八成 | 接受。两次里都要占八成 |
| 多考几次总有一次全对 | 接受。写出同一版前几次的结果 |
| 一次超时就整次作废 | 接受。重来一次 |
| 重构的测试要覆盖重问的过程，不只是文字 | 接受 |
| 每条分支都要有一份 `samples` | 接受 |
| 修之前的回答其实拿不到 | 接受，不再承诺 |
| Codex 查不到价格 | 接受，写进审代码那一步 |
| `passed` 和 `live` 重复 | 接受，只留 `live` |
| 第一步拆小；历史和一条命令考几个 eval 往后放 | 接受 |
| 命令行的题这次不做，删掉那一节 | 接受，留一句话 |
| ADR 要改的段落不全 | 接受，补全 |
| `entry.ts` 的细节、判断失败原因和 `.md` 提示词的调用方式、测试里写死的题数 | 写进对应的票 |

## Last review (reviews/v18-*.md), 2026-12-31

Settled by the owner ("都按建议"): one wrong run of three buys three more; a case changed only when two of three runs did; layout's allowed false alarm is gone.

Taken by the Chair: `--adopt <run>`, refused where the run is not what is in use; the unit test also checks a model held in code; a run is not compared when production is on a third model; a grader can return a fault of the case or the code; the false alarm in the sample; `dryAnswer` sees the prompt; the window form as a second sample; the 80% rule for advice only; 5% and at least three runs; code gives the word better, worse, mixed or unchanged; `--against` is free; held-out cases appear as counts only; the recipe's text has its own hash; the sent prompt's hash and the rules' numbers are stored; the commit is taken at the start. Three held-out cases repeat ordinary ones: the Chair compared the page text and the descriptions of all 20, and eight are the same. They are replaced in step 2.

Not taken: two timeouts stay a wrong answer, since production gives up in the same way; `--adopt none` does not show the last adopted run, which git keeps. Left to tickets: an atomic budget for graders that run at once, strict forms, moving CLI-owned prompt calls, file fixtures.

Two fresh checkers read the changed text (`packets/v19-*.md`).

`v19-rules.md` (commit with five fixes) and `v19-sync.md` (commit with six fixes): all eleven taken. None changes a rule the owner settled.
