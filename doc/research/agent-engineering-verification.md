# Agent 工程交付中的需求验证

调研日期：2026-12-02。仅采用官方文档与工程文章；这是能力与保证边界调查，不是产品实测。默认能力、可配置门禁、研究模式分开陈述。动态文档可能改名或重定向，不能把今天页面的所有能力倒推到文章发布日期。

## 结论

“它们只是使用 skills”不成立：GitHub 有 PR 权限与分支门禁；Claude Code/SDK 有工具循环、会话与 hooks，Anthropic 另有明确的验收 harness 研究；Cursor 有 VM、实际操作软件、证据附件与 Bugbot 修复循环。下面来源证明这些机制存在，但没有证明它们默认把任意 issue 的每条要求都验证完整，或保证合并后的实际运行行为。

## GitHub Copilot coding / cloud agent

- **默认产品约束**：代理只可推送指定 PR 分支或新建的 `copilot/` 分支，受仓库保护和 required checks 约束；不能批准或合并 PR。默认执行安全检查和 Copilot code review 第二意见，尝试修复发现；相关检查可关闭。默认 Actions 需要有写权限的人批准后运行。这里的人类批准首先是执行/合并权限控制，不等于逐条功能验收。[风险与缓解](https://docs.github.com/en/copilot/concepts/security-governance-and-network-settings/risks-and-mitigations)
- **实际运行能力**：官方 2025-07 产品演示明确说默认接入 Playwright MCP，可验证 UI 并提交截图；这足以反驳“只有单测”，但工具可用不能推出每次任务都完整走过所有场景。[GitHub 官方演示](https://www.youtube.com/watch?v=vgPl6sK6rQo)
- **执行与迭代**：官方介绍描述 GitHub 内的异步任务和 PR 工作流，使用隔离环境处理任务，开发者通过 PR 审查继续协作；这是交付工作流，并不是业务验收标准生成器。[产品介绍](https://blog.github.com/ai-and-ml/github-copilot/github-copilot-coding-agent-101-getting-started-with-agentic-workflows-on-github/)
- **可配置强制**：required reviews、CODEOWNERS、撤销过期批准、最近一次 push 由别人批准、required checks 以及指定检查来源 App，可将审查和 CI 绑定到待合并代码。strict checks 要求更新到 base；loose 模式可能合并后才发现不兼容。管理员默认可能绕过保护，必须核对实际配置。[分支保护](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches)
- **证据边界（推论）**：PR、commit checks、session log 可追踪过程；其业务含义由检查内容决定。没有从上述来源找到“issue 条目 → 不可变验收证据 → merge 后环境”的默认完整契约。恢复协作也不能直接等同于外部副作用的 exactly-once 恢复。

## Anthropic Claude Code / Agent SDK

### 公开 harness 实践，不是默认产品保证

2025-11 的工程文章给出 initializer + coding agent 模式：初始化 feature JSON（步骤与 `passes: false`）、启动脚本和进度记录；每轮只做一个 feature，读 Git/进度，验证后更新状态、提交，便于下一轮继续和回退。作者明确指出只跑单测或 curl 会漏掉端到端故障，显式要求 Puppeteer 浏览器模拟用户后效果改善。feature 列表不许改标准主要靠提示约束；不是不可篡改验收库。浏览器视觉和工具仍有盲点。以上是实验/推荐模式，不能说 Claude Code 安装后默认实施这套协议。[原始工程文章](https://www.anthropic.com/research/effective-harnesses-for-long-running-agents)

2026-03 的后续文章进一步采用 planner、generator、evaluator，将评价标准具体化，分段构建并通过结构化材料交接。它表明 Anthropic 已研究独立评估与长期交付；文章仍是 Labs harness 实验，不是“所有 Claude Code 任务默认有独立 QA”的产品承诺。[后续研究](https://www.anthropic.com/research/harness-design-long-running-apps)

### 可用于实现门禁的产品原语

- **Hooks**：`PreToolUse`、`TaskCompleted`、`Stop` 等可由配置接入检查；TaskCompleted 可拒绝完成，Stop 可要求继续。但用户中断不触发 Stop，API 错误走 StopFailure；Stop 还有循环保护。因此“Stop hook 就是不可绕过交付门禁”不成立，外部合并控制仍须独立。[Hooks reference](https://code.claude.com/docs/en/hooks)
- **隔离**：Claude Code sandbox 使用文件系统和网络约束，属于运行边界；它不自动定义验收标准，也不能从“SDK 被调用”推导出部署方已建立隔离。[官方 sandbox 说明](https://www.anthropic.com/research/claude-code-sandboxing)
- **恢复**：SDK 自动保存会话历史，支持继续、恢复和分叉；文档特别区分会话与文件系统，文件回退需要 checkpointing。恢复上下文并不证明数据库、消息或远程部署等副作用已恢复一致。[SDK sessions](https://code.claude.com/docs/en/agent-sdk/sessions)
- **证据边界（推论）**：Git 提交、feature 状态、浏览器结果和会话分别提供线索；上述研究未建立默认的可信证据签发机制，把验收结果绑定到最终 head/base、环境及 merge 后版本。SDK 为集成者提供组件，不能把集成者能做到的事写成默认保证。

## Cursor

- **已发布产品能力**：2026-02-24 宣布 cloud agents 各用独立 VM 和开发环境，构建并操作软件，在 sandbox 内迭代，交付视频、截图、日志以及 PR；人可接管远程桌面验证。这是实际产品发布，文中的部分演示同时标注为早期研究 proof-of-concept，应区分。[Computer use 发布](https://cursor.com/blog/agent-computer-use)
- **审查与反馈**：Bugbot 分析 PR diff，自动随更新或人工触发审查，输出问题与建议；它是代码审查服务，不能据此推导业务需求覆盖率。本次访问 Cursor 文档自动重定向到新文档站，因此此处只依赖可直接核对的功能描述，不外推品牌迁移事实。[Bugbot 文档入口](https://cursor.com/docs/bugbot)
- **可配置修复循环**：2026-02-26 发布的 Bugbot Autofix 需启用，会启动 cloud agent，在独立 VM 中修复并测试。该发布说明将“验证自己的发现”等列为后续方向，不能把当时所有计划当成已交付；今天具体配置仍应查当前文档。[Autofix 发布](https://cursor.com/blog/bugbot-autofix)
- **证据与恢复边界（推论）**：视频可让人观察一次用户路径，比“测试通过”更可检查；但视频本身不能证明所有验收条目、负面场景、并发与重启恢复。上述资料没有证明每个 artifact 默认携带不可变 commit/environment 关联，或 head 更新后自动使旧证据失效。PR 修复循环也不等于任意中断下的事务恢复保证。

## 对 Lingtai 0.17 的判断（设计推论，非已实现声明）

值得竞争的不是“我们也有 review、浏览器或 skills”，这些已有明确先例。更具体的候选差异是：每条需求都有可检查的验收义务，验收结果随代码与环境变化失效，并且系统明确区分未执行、执行失败、证据过期和验证通过。

建议最小契约：

1. 每个验收条目记录输入条件、动作、可观察结果，以及必须采用的验证方式；不能只记 agent 的完成结论。
2. 证据记录 requirement 版本、head/base SHA、实际运行版本、配置/环境标识、命令或操作轨迹及原始结果；截图/视频只是证据的一类。
3. 验收判定与实现分开；失败或证据缺失阻止完成。防止通过修改验收标准把失败改成通过。
4. head/base 或验收规则变化时，按明确规则重新验证；merge 与部署后运行验证分别记账。
5. 中断后保留已完成工作，但重新核对代码、环境和外部副作用；不能把恢复会话视为恢复交付状态。

这些是从上述产品边界推导出的设计建议。公开资料未发现统一保证，不能据此宣称竞争者内部一定没有类似机制，也不能据此宣称 Lingtai 已经领先。
