# 测试环境对开发 agent 有没有帮助

**研究提案** · 自测协议见[早期中文草稿](../../decisions/zh/0133-an-agent-tries-its-work-through-the-conductor.md)。现行 [ADR 0133](../../decisions/0133-a-prompt-is-measured-by-evals.md) 讨论的是提示词评测。

这个目录放这一个研究主题的全部材料：问题、文献、实验设计、每次实验的记录和原始数据。以后写论文时，从这里取。

## 问题

人写代码时，会一边写一边把程序跑起来，打开页面看效果，再接着改。这里研究如何让 `implement` 阶段的开发 agent 通过 conductor 自测。

**如果让开发 agent 能访问一个跑起来的测试环境，它做出来的东西会更对吗？省钱，还是更费钱？**

下面的实验比较有无测试环境时的结果和花费。

## 两种访问，要分开

| | 第一种：验收 | 第二种：开发时自测 |
|---|---|---|
| 谁访问 | Lingtai（conductor），在 `build` 那一步 | 开发 agent，在写代码的过程中 |
| 目的 | **判断**这张票做对了没有 | 帮 agent **少走弯路** |
| 在不在沙箱里 | 在沙箱外 | agent 在沙箱里，但只发请求；环境和浏览器由 conductor 在沙箱外运行 |
| 结果算不算数 | 作为验收结果，失败时可进入修复轮 | 不算数：agent 自己跑出来的绿不作为结论 |
| 状态 | [验收](../../acceptance.md)在 `implement` 阶段并行写用例，在 `build` 阶段用 `verify:` 运行 | 实验提案 |

第一种同时是第二种的打分工具：同一份事先写好、对 agent 隐藏的验收脚本，用来给每一组实验打分。

## 第二种怎么做：conductor 提供测试服务（2026-12-01 决定）

agent 不在沙箱里开浏览器。**agent 向 conductor 发测试请求，conductor 在 host 上起环境、开浏览器、跑完，把结果交回给 agent。** 双方的通信流程和数据结构事先定好，是一份协议。

为什么这样做：

- **最安全**：沙箱一点不用放宽，agent 碰不到测试环境的端口，更碰不到本机别的服务。
- **最稳定**：不受 macOS 和 Linux 沙箱实现差异的影响；023 里 Chromium 要靠 `--single-process` 才能在沙箱里起来，这条路完全避开。
- **更快**：浏览器在 host 上正常多进程运行，不受任何拦截。
- **和第一种是同一套东西**：conductor 本来就要为 `build` 起环境、跑脚本（ADR 0132），这个服务只是让 agent 在写代码时也能调用它。

[023](../../experiments/023-a-sandboxed-agent-reaches-one-port.md) 量出来的"经代理只放行一个端口"保留为备选，不采用。

### 协议草图

**通道**：提议复用 hook socket。现有 `lingtai-hook` 通过 Unix socket 发送指定名称的运行请求或 hook 数据，读取一行 JSON 回复。沙箱禁止写入 socket 目录。macOS 仅放行该目录的 socket，Linux 还允许访问未被明确禁止的其他 Unix socket。以下自测请求和回复是实验设计。

**请求**（agent → conductor），一行 JSON：

| 字段 | 含义 |
|---|---|
| `runId` | 哪一次运行，conductor 用它找到这个 attempt 的工作树和环境 |
| `script` | **agent 自己写的**脚本，格式和验收脚本一样（`given` / `do` / `check` / `look`） |
| `fresh` | 是否先按 agent 当前的代码重启环境；默认复用已经起好的环境 |

**回答**（conductor → agent）：

| 字段 | 含义 |
|---|---|
| `status` | `passed` / `failed` / `broken`（环境起不来，或准备数据失败） |
| `steps` | 每一步的结果，失败的那步带上模型读到的值和理由 |
| `screenshots` | 每步截图的路径，放在 agent 读得到的地方（工作树外、沙箱允许读的目录） |
| `spentUsd` | 这次请求花了多少 |

### 实验规则草案

- **谁能看到验收脚本，按角色分。** 写验收脚本的 agent（`implement` 阶段，与实现并行）能看；跑验收的一方（`build` 时的 conductor 和运行器）能看；实现的 agent **看不到**，请求里只能放它自己写的脚本，conductor 不替它跑验收脚本；review 的 agent 看不看都可以。先这样跑，看测试能不能收敛；收不敛，再考虑让实现的 agent 只读。
- **环境用工作树起**，包括还没 commit 的改动。环境要多久起来因项目而异，不写死。
- **按健康检查，不按时间间隔。** 环境的健康检查通过之后才跑请求；没通过时请求等着，等的时间算在"环境起来最多等多久"里。
- **实验拟用的限额**（以下数值只用于实验设计）：

  | 项 | 默认 |
  |---|---|
  | 每个 attempt 最多试跑几次 | 10 次，超了拒绝 |
  | 每个 attempt 试跑最多花多少 | $2，超了拒绝；花费记成 `RunSpent` |
  | 同时跑几个 | 1，其余排队 |
  | 一次请求最长跑多久 | 5 分钟，超时算没通过 |
  | 环境起来最多等多久 | 3 分钟 |

## 已有的研究（2026-12-01 检索）

下面的判断来自摘要和检索摘要，**写论文前要逐篇读全文核对**。

**一般的"执行反馈"：多数说有帮助，但结论不一致**

- [AgentForge](https://arxiv.org/abs/2604.13120)：消融实验说"跑测试→看结果→再修"的循环是主要来源。只用了 SWE-bench Lite 的 100 道题，作者自报。
- [SWE-RM](https://arxiv.org/html/2512.21919)、[SWE-ZERO→SWE-HERO](https://arxiv.org/pdf/2604.01496)：不执行、只靠模型判断的反馈，效果和执行反馈差不多，后者还省约 40% 的 token。
- [SWE-agent](https://arxiv.org/pdf/2405.15793v3)：比较的是接口设计，不是单独比较反馈。

**前端的"看截图再改"：有，但大多是从零生成网页**

- [WebGen-Agent](https://arxiv.org/pdf/2509.22644)：逐层叠加的消融（只看执行结果 → 加截图 → 加 GUI agent 测试），加截图那一步提升明显。
- [Coding with Eyes](https://arxiv.org/html/2604.19750)：修 bug 时给截图，解决率只从 27.64% 涨到 28.29%。作者认为截图主要帮视觉类错误，对逻辑错误帮助不大。
- [UI2Code^N](https://arxiv.org/html/2511.08195v3)：提醒模型会钻截图评分的空子，比如用写死的绝对定位把画面凑像。这和我们"实现者不能自己出考题"是同一个担心。
- [ReLook](https://arxiv.org/abs/2510.11498)、[1D-Bench](https://arxiv.org/pdf/2602.18548)、[Rendering-in-the-Loop](https://arxiv.org/pdf/2609.02088)：都是视觉反馈循环，没逐篇读。

**已有代码库里的前端 issue：最接近，结论也最矛盾**

- [SWE-bench Multimodal](https://arxiv.org/pdf/2410.03859)：给 agent 加了浏览器和截图（SWE-agent M），最好的系统也只解决了 12.2%。
- [一篇非正式博客](https://sankalp.bearblog.dev/swe_multimodal/)：把这个基准第二版的图片去掉，分数几乎不变。只有这一个来源。
- [OpenHands-Versa](https://arxiv.org/pdf/2506.03011)：带多模态浏览，报告 agent 会频繁打开浏览器验证前端改动。
- [EvoWeb](https://arxiv.org/pdf/2610.16402)：agent 在一个持续存在的网站上不断加需求，每一版用浏览器 agent 现场测。场景最像我们，但浏览器是用来打分的，没有比较开发 agent 能不能访问环境。

**测试和评测的基准**（相关，但不是这个问题）：[WebGen-Bench](https://arxiv.org/html/2505.03733v2)、[CATTest](https://arxiv.org/html/2609.00081v1)、[WebGameBench](https://arxiv.org/pdf/2605.17637)、[WebUIProof](https://arxiv.org/pdf/2610.02617)、[ALE-Bench](https://arxiv.org/pdf/2506.09050)。

## 空白

没找到有人在这样的条件下做过对照：

- **真实的、长期维护的代码库**，真实的需求票，不是从零生成网页，也不是题库；
- 验收脚本**在实现之前写好、对开发 agent 隐藏**，结果由代码判，不由模型的观感判；
- 只改一个变量：开发 agent **能不能访问一个跑起来的测试环境**；
- 衡量工程上关心的数：一次通过验收的比例、修复轮数、花费、耗时。

Lingtai 有现成的条件：每张票的轮数和花费都在事件日志里，同一张票能从同一个 base 重跑，验收脚本事先写好。

## 实验计划

1. **技术前提**：沙箱能不能只对测试环境开放，浏览器能不能在沙箱里起来。**已完成，见 [023](../../experiments/023-a-sandboxed-agent-reaches-one-port.md)**：通过 srt 自己的代理，`localhost:<端口>` 只放行那一个端口；Chromium 用 `--single-process` 能起来。之后决定改走 conductor 测试服务，023 作为备选保留。
2. **测试服务**：定协议，做出 conductor 这一侧的服务和 agent 这一侧的命令。依赖第一种（`build` 里的验收）先做好，因为起环境、跑脚本是同一套代码。
3. **试点**：挑 10 张左右已经落地的前端票，从各自原来的 base 重跑，同一张票两组都跑（配对设计）：
   - 甲组：开发 agent 不能访问环境（现状）；
   - 乙组：能访问环境，能打开页面看；
   - 以后加丙组：把验收脚本也给 agent，看会不会"对着考题写代码"。

   用同一份隐藏的验收脚本打分，比较一次通过率、修复轮数、花费、耗时。
4. **看试点结果再决定**：差异明显或明显没有，都值得写。然后扩大样本（可能要上百张票），考虑投 arXiv。

## 要注意的

- **样本和成本**：每组每张票是一次完整的 attempt。试点 10 张 × 2 组，约 20 次 attempt 的钱。
- **票的难度差别大**：必须配对，同一张票两组都跑。
- **测试服务在 host 上跑**，和沙箱实现无关；023 的结果只在 macOS 上验证过，但它现在只是备选。
- **arXiv 首次投 cs.SE 可能需要背书（endorsement）**，投之前确认。

## 目录

| 文件 | 内容 |
|---|---|
| `README.md` | 本页：问题、文献、计划 |
| [`023-a-sandboxed-agent-reaches-one-port.md`](../../experiments/023-a-sandboxed-agent-reaches-one-port.md) | 实验 023 的记录 |
| `023/` | 023 的脚本（`probe.ts`、`browser.mjs`）和原始结果（`results/`） |
