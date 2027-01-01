# council-evals-final-reliability

Source: the worker's saved chat `f52f0305-2fcd-4164-8215-f6be773c3dac` on this Mac, whole. Visible text only: no reasoning, tool calls or tool output.

---

**To the worker** · 2027-01-01T00:31:32

派给 worker 的任务（`task_988566572068`）：对 Lingtai 的 eval 设计（版本 13）做最终评审，重点查结果会不会误导人，评审用英文写，并通过 `worker_done` 交回。

1. **身份与配置**
   - 在 Orca 里作为被派发的 worker，协调者是 `orca_session_id:72fd4da3-29bb-4d82-ad0e-373f2d0717cc`。
   - 自己的会话是 `orca_session_id:8e541941-e058-4e71-b62e-abc74e44f4f2`，Dispatch ID 是 `ctx_5d40cb76bdc9`。
   - 配置为 `model=claude-opus-5-6 effort=high`，被问到时照实引用。
2. **协调与收尾**
   - 协调者看不到本聊天，提问、报告阻塞和完成都用 `orca orchestration` 命令。提问后结束本轮，不用本地提问工具。
   - `worker_done` 只发一次，正文三句话（本任务另要求把整份评审放进正文）。发完回到空闲，不轮询；用户的直接指令优先。
   - 任务没要求就不启动辅助 worker。不发确认或感谢。不运行裸的 `git stash pop`、`drop`、`clear`。
3. **评审规则**
   - 只读：不编辑、不提交、不推送、不开 issue、不安装、不启动 agent、不运行任何 eval（包括 `--dry`），不问所有者。
   - 独立评审，不找他人的评审或早期版本、草稿。
   - 在 `steven-zhc/studio` 分支的新 worktree 中对照代码核实设计的说法；设计引用 `c3b2f0d2b`，之后的提交只改文档。`doc/council/` 不在 worktree 里，以任务包代替。
   - 角色是可靠性工程师：找具体反例、测试缺口、失败时的模糊处和没有依据的信心，阻塞问题要给证据和可行的缓解办法。引用代码给出文件和行号，区分事实与推测，不编造。
4. **所有者已定、不得重开的事项**
   - eval 衡量提示词加模型是否胜任、有没有变好；改提示词或试新模型时才跑。
   - 覆盖 Lingtai 自己的所有 TypeScript 提示词，不含它处理的项目。
   - 六步：测试数据、期望结果、运行、打分、比较、agent 总结；每个 eval 一个固定名字的脚本，用同一种方式启动。
   - 结论是升级建议而非通过与否，由 agent 给出。
   - 有标准答案的由代码打分，否则由模型打分（先理由后分数）；分项打分，不算总分。
   - 埋在大函数里的提示词先重构成可测试的函数，再做 eval。
   - 结果是 JSON，展示以后做；考全部的进 git，只考一部分的进 `LINGTAI_HOME`。
   - 决定写进 ADR，英文优先，附中文版。
5. **重点检查**
   - 用具体数字走查建议表的每一行。
   - `live`（写错、过时、`'unmeasured'`、指向没考完的那次）、一成的正确遍数、八成的共同题、提前停、模型偶然失误一次、缺价格时的花费比较、总结 agent 失败或被误导、留到最后的题泄漏、重构悄悄改变提示词。
   - 能否原样交给写票的人。
   - 只改 ADR 0133 和 0134、不新开 ADR 是否正确，必须改的章节是否都列了。
6. **交付物**（Markdown，约 600 词以内，作为 `worker_done` 正文用 body 文件发送，并作为最后一条聊天消息）
   - 阻塞缺陷（会让结果出错或无法照写实现；没有就写 "None"）、非阻塞风险及修法、应删内容、被当作事实的错误说法。
   - 评分 1–5 并给理由：架构 25%、可靠性与正确性 25%、需求 20%、可维护性 10%、成本 10%、可测试性 10%。
   - 建议：accept、accept with changes 或 revise。
7. **设计要点：流程与打分**
   - 建议只有升级、不升级、没法判断。代码算事实，固定用 `claude-sonnet-5-6` 的 agent 权衡；比较对象是 `entry.ts` 里 `live` 指的在用版本。
   - `--full` 每题跑三遍，三遍全对才算对；默认 `tolerance` 一道都不能错。做对的遍数少一成以上即不建议；可比需要共同题占八成以上。
   - 花费上限 $5，查不到价格的一次按 $0.10 算。
   - 打分先理由后分数，写进 `evals/grading.md`。
8. **设计要点：实现与落地**
   - 每个 eval 一个 `evals/<名字>/entry.ts`，运行正式代码，只替换“问模型”。`evals/` 变成一个包。
   - 重构单独开票和 PR，提示词必须一字不差。
   - 顺序：先修“测量出错却判成对”（`apps/cli/src/evals/layout.ts:201-216`），再做通用部分和 layout，然后 seed 参数（#1940）、让 `fill` 能选下拉框后做 act、大页面，之后是其他（#1938、#1941 等）。
   - 方案批准后先改 ADR：ADR 0133 的 §1 到 §9；ADR 0134 的 §2、§7 中讲考试的部分和 “Order of work” 第 6 到 8 步里的“通过”。

---

**Worker** · 2027-01-01T00:31:52

I'll check the design's code claims first, then walk the table.

---

**Worker** · 2027-01-01T00:34:28

The code checks are finished and the review is drafted, with two blocking defects. I'm trimming it to about 600 words, then I'll send it to the coordinator.

---

**Worker** · 2027-01-01T00:34:52

# Final review: reliability (can a result mislead?)

I read code and ADRs and ran nothing. Examples use 20 cases (60 runs), tolerance 0.

## Blocking

**1. Row 3 ("live met the standard, new did not") compares different case sets.** The standard covers a whole run, but only 80% of cases must be shared. Ordinary workflow: a real miss becomes case 21 and the prompt is fixed.
- Live, tested on the old 20: 60/60, "met".
- New: 60/60 on those, 2/3 on case 21. Shared 20/21, so comparable.
- Result: a hard "not recommended", though live might score 0/3 on case 21.

*Fix:* compute rows 3 and 4 on shared cases, under today's `tolerance`. Wrong unshared cases go to the agent as "live was never tested on these".

**2. A stale `live` gives a wrong recommendation, and the result does not say so.** A (50/60) is `live`. B (60/60) was deployed without updating it. Candidate C scores 53/60. Against A that is +3, so the agent may say upgrade; against B, row 3 refuses. The design admits forgetting is possible, but its only guard is a `--list` warning, which also fires for every edited candidate. Agents' prompt changes land here too (`d33aa872c`, from `agent/1963`, changed `paramsPrompt`).

*Fix:* a free unit test: `live` is `null`, `'unmeasured'`, or a finished full run whose prompt hash matches the code. An unmeasured prompt change sets `'unmeasured'`; no run is forced. `--full` prints live's model beside production's.

## Non-blocking (tickets can settle these)

- **Row 1:** "nothing to compare" literally catches every first deployment. Add "when `live` is not `null`".
- **Row 4:** "a tenth" has no denominator or boundary. Use `(old − new) / old`, and say whether 60→54 counts.
- **One flake lowers the bar.** Live 60/60 refuses any wrong case; live 59/60 lets 54/60 (−8.5%) reach the agent, which may prefer it as cheaper. If neither meets the standard and new has fewer right runs, refuse.
- **Retrying until it passes.** At 99% per run, 60/60 happens 55% of the time, and at least once in three attempts 91%. Show earlier full runs of the same hash and model above the advice.
- **Service errors.** One timeout voids the run, and a model that always hangs is never "wrong". Repeat that run once; a second timeout fails `answer`.
- **Missing prices.** Codex always returns `costUsd: null` (`packages/agent/src/codex.ts:24`), so its cost never compares, and 17 cases × 3 × $0.10 = $5.10 cannot finish. Price from tokens before the first Codex eval.
- **Deleted cases.** Deleting 10 of 20 still gives 100% shared. Require 80% of both runs.
- **Refactoring.** For `seed-params` the risk is the retry loop (`seed-loop.ts:312-351`), not the text. First commit a test recording every call for good, misfit, conflict and double-conflict answers; the refactoring may not edit it.
- **Hash.** Layout's covers only the two-element form (`abilities.ts:226`), not "in the window". `samples` must reach every branch.
- **Two records.** `ABILITIES.passed`, `use` and `falseAlarms` overlap `live` and `tolerance`. Derive one from the other.
- **Held-out cases** wear out with each `--full`; the history line above shows it.

The summary agent's failure rules and restricted input are sound.

## Cut

The command-line case section: it is not being built.

## False as stated

- The 60→53 example never reaches row 4: at default tolerance, row 3 already refused it.
- Chinese file names do not all match: `doc/decisions/zh/0133-an-agent-tries-its-work-through-the-conductor.md` is an unrelated draft numbered 0133.

## Questions

**(a)** Yes, once both blocking rules are corrected.

**(b)** Editing 0133 and 0134 with no new ADR is right. The list omits 0133's title, Status and Consequences, `doc/README.md:120-121`, `doc/glossary.md:93-106`, and the zh/0133 collision.

## Scores

| Area | Score | Reason |
|---|---|---|
| Architecture | 4 | Runs production code; code counts, agent weighs |
| Reliability | 3 | Two wrong-result paths, cheap to fix |
| Requirements | 4 | Covers what was settled; Codex cost missing |
| Maintainability | 4 | One entry file; duplicate ability records |
| Cost | 4 | Capped; unpriced runtimes break it |
| Testability | 4 | Good fakes; refactoring test too narrow |

Weighted: **3.75**

**Recommendation: accept with changes** (the two blocking fixes).

