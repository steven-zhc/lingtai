# Agent-native project knowledge：Git 原生知识管理与共享记忆市场调查

2026-12-29 · 市场扫描（非 Lingtai ADR，不代表已采纳方案）

## 结论

用户描述的需求不是传统 Wiki，而是一种 **agent-native project knowledge / context management system**：为人和多个 agent 共同管理需求、设计、备选方案、评审记录、ADR、任务交接和项目经验；将经过确认的事实作为可追踪、可检索、可演进的共享上下文。

已有直接竞品，不是空白市场。最接近 Git-first 知识层的是 **ctxpipe**；最接近统一知识、技能、记忆和产物治理平台的是 **Alignbase、Agor、Recollect**；最接近软件开发文档规范的是 **OpenSpec、GitHub Spec Kit、BMad**；最接近 Git-backed agent 自主记忆的是 **Letta MemFS、Accenture agent-memory**。这些能力目前分布于多个产品类别。尚无足够证据表明一个已经成为事实标准的产品，能同时覆盖用户所需的 Git 仓库原生文档、完整工程产物生命周期、跨 agent 共享记忆、并发写入、决策权和批准门控。

## 1. 最直接的竞品：面向 agent 的知识协作平台

| 产品 | 已公开的核心功能 | 与 Lingtai 需求的匹配及不足 |
| --- | --- | --- |
| [ctxpipe](https://www.ctxpipe.ai/) | 自有 Markdown Git 仓库为每个知识 workspace 的真相源，代码仓库及 Notion、Confluence、Linear、Slack 等外部数据可索引，MCP 提供带来源的查询；本地 memory hook 可沉淀经验。MIT 核心、可自托管；托管服务 early access。 | 极接近 Git + 知识共享 + 跨 agent 读取。可通过 PR 审核知识变更。但更偏知识同步、检索，而不是预设 ADR / council 审批状态机。调研时 [GitHub 仓库](https://github.com/ctxpipe-ai/ctxpipe) 约 40 stars，尚早期。 |
| [Alignbase](https://alignbase.com/) | Knowledge、Skills Registry、Memory、版本化 Artifacts（brief、文件、交付物）、agent 消息、审计、上下文分发。Memory 的更新要求匹配最新版本，有权限和历史。 | 产品范围很接近用户描述。它明确区分活动状态记忆、已批准的长期知识和工作产物；但未确认其以用户的代码仓库作为所有产物的唯一真相源。 |
| [Agor](https://agor.live/guide/knowledge) | 多人、多 agent 协作工作区，Markdown 文档、版本历史、图关联、搜索、权限和 MCP，可记录运行手册、决策、agent memory。独立 Git 分支运行 agent。 | 很像 agent-first workspace；但其 Git-friendly format 是导入/导出，官方明确不是双向同步，不能将其等同于 repo 原生的知识管理。云端产品为 open beta（[README](https://github.com/preset-io/agor)）。 |
| [Recollect](https://recollecthub.com/) | 自托管共享 Brain；从会话和仓库捕获带证据的决策、修复和交接，按任务语义召回，跨 Codex、Claude Code、OpenCode 同步技能；工具权限及同行协调。 | 对共享 memory、溯源和并发协调值得研究；未确认其全部记忆来自用户 Git 中的可审查 Markdown。 |
| [Falconer](https://falconer.com/about) | 从代码、tickets 和沟通自动维护工程文档，索引多种现有信息系统，生成有来源的回答。 | 工程知识自动更新与检索更接近企业 Wiki；不能据此断言具备 Git 原生的 ADR / council 产物审批。 |

更具体的 ctxpipe 架构见 [Workspace 文档](https://docs.ctxpipe.ai/docs/workspaces) 和 [Getting started](https://docs.ctxpipe.ai/docs/getting-started)：Git 权限管理写入，MCP 提供只读工具，索引和知识图是从仓库衍生出来的。Alignbase 详见 [Memory](https://alignbase.com/product/remote-memory/) 和 [Artifacts](https://alignbase.com/product/artifacts/)。产品功能依据厂商自身说明，未进行部署或并发测试。

## 2. 规范、模板及多 agent 流程：Spec-Driven Development

调研时 OpenSpec 约 7.8 万 stars，BMad 约 5.8 万；与 Spec Kit 同样具有显著开源关注度。

| 产品 | 组织方式 | 与 Lingtai 的启发 |
| --- | --- | --- |
| [OpenSpec](https://github.com/Fission-AI/OpenSpec) | 当前规范 `openspec/specs/`、变更目录 `openspec/changes/<change>/`（proposal、design、tasks、delta specs）、完成后将规范变更合并再归档。支持自定义 artifact schema。 | 最贴近当前 ADR 与每次 council 目录的分离。Git 工作由用户掌控；工具本身不 commit/push。参考 [Team workflow](https://github.com/Fission-AI/OpenSpec/blob/main/docs/team-workflow.md)、[FAQ](https://github.com/Fission-AI/OpenSpec/blob/main/docs/faq.md)。 |
| [GitHub Spec Kit](https://github.com/github/spec-kit) | Constitution、spec、plan、tasks、implement、converge，多 agent 工具适配；模板、检查及扩展，另有 idea assessment 和 bug fixing。 | 值得借鉴项目级规则、artifact 依赖及不同任务复杂度的路径。调研时约 15.8 万 stars，体现 SDD 开源关注度（不是付费用户量）。 |
| [BMad Method](https://docs.bmad-method.org/) | PM、Architect、Developer 等角色，PRD、架构及交付物模板，支持 [Party Mode](https://docs.bmad-method.org/customize/run-multi-agent-discussions/) 的多角色讨论。 | 对 Orca council 有直接借鉴价值。默认 session 模式是一模型扮演多个角色；subagent 模式才分离执行，agent-team 当前为 Claude Code 模式。角色辩论不等同于独立盲评；需明确证据隔离、作者隐藏及人为最终批准。 |
| [AWS Kiro](https://kiro.dev/docs/specs/) | requirements.md、design.md、tasks.md，[steering](https://kiro.dev/docs/steering/) Markdown 项目约定，Quick Spec 与标准流程。 | 成熟厂商的 agent 产品形态可参考，但更依赖 Kiro 自己的执行生态。 |

这些项目证明，把规范、设计和任务当作 AI 开发工作流的正式文件，比只写 prompt 更容易形成可复用流程。但其主目标是从规格走向代码，而非一个对任意 agent 开放、受治理的长期记忆系统。

## 3. Memory 基础设施与执行记录

| 产品 | 记忆模型 | 边界 |
| --- | --- | --- |
| [Letta MemFS](https://docs.letta.com/concepts/memfs) | Git 跟踪的 Markdown 记忆文件系统；每次记忆编辑提交，内存子 agent 使用 worktree 并发，另有 [dreaming / memory doctor](https://docs.letta.com/configuration/memory) 提取与维护记忆。 | Git-backed memory 的高价值参考，主要服务 Letta agent 的记忆，而非任意代码仓库的工程审批制度。 |
| [Accenture agent-memory](https://accenture.github.io/mercury-go/agent-memory-whitepaper/) | 在 repo 中使用共享 `memory/` 和供应商无关的 skills、规则，提取 ADR/设计中的持久事实，纯 Markdown。 | 方向很接近低依赖的 project memory；属于方法与协议式工具，不能仅凭白皮书判断企业部署成熟度。 |
| [Entire](https://entire.com/) | 保存 agent session、checkpoint 和 Git commit 的对应关系，结合 intent、代码检索、持续 memory 与 review；[安全与隐私说明](https://docs.entire.com/security) 描述脱敏和 Git 存储。 | 适合追溯某次代码变更为何发生；历史记录不是天然的当前规范，且将 trace 写入 Git 需要敏感信息、保留期和容量约束。 |
| [Beads](https://github.com/gastownhall/beads) | 为多 agent 设计的依赖图任务 tracker；当前文档为 Dolt 版本化数据库，JSONL 仅是导出而非真相源。 | 约 3 万 stars 的强关注项目；适合研究可领取任务、依赖、并发，但不等同于 ADR/设计文档管理。Lingtai 已采用 GitHub 的任务依赖关系和自己的事件日志。 |
| [Mem0](https://docs.mem0.ai/core-concepts/how-it-works) | 从会话抽取记忆，按 user/agent/app/run 等 scope 查找，托管与开源部署方式。 | 更适合作为可插拔抽取、召回引擎；不能直接将抽取结果作为批准过的 ADR。 |
| [Zep / Graphiti](https://github.com/getzep/graphiti) | 给 agent 动态构建时间知识图，事实有 provenance 和历史演变，可以做增量更新。 | 值得借鉴过期事实、替代关系、来源及时间视图；Git 仍应承担权威出版与审批。 |
| [Supermemory](https://supermemory.ai/docs) | API 接收文档、文件、对话、URL，按 namespace 隔离项目或其他作用域，提供语义检索及记忆抽取。 | 也是 memory / retrieval 层，而不是 ADR 生命周期管理。 |
| [QMD](https://github.com/tobi/qmd) | 本地 Markdown 检索（全文、向量、重排序），提供 CLI、MCP。 | 若现有 Git 文档已经足够准确，可以先采用检索组件，不需要搬库或引入复杂的记忆数据库。 |

另外，[agentmem](https://github.com/virling/agentmem)、[DiffMem](https://github.com/Growth-Kinetics/DiffMem)、[AI_CONTEXT](https://github.com/yoliverasPozo/AI_CONTEXT) 都探索 Git / Markdown 持久共享上下文，[ProjectMem](https://arxiv.org/abs/2606.12329) 则探索本地事件溯源、MCP 和记忆守卫。这些小项目是同方向证据，不代表生产级成熟。

## 4. 为什么 Notion / Confluence 并非必然答案

- [Notion MCP](https://developers.notion.com/guides/mcp/get-started-with-mcp) 与 [Atlassian Rovo MCP](https://developer.atlassian.com/cloud/rovo-mcp/guides/getting-started/) 已支持 agent 接入内容，具备成熟的人类协作与权限体验。大型组织可能还用 Glean 一类企业搜索/agent 平台。
- [GitBook MCP](https://www.gitbook.com/features/mcp) 及 [Mintlify MCP](https://www.mintlify.com/docs/ai/mintlify-mcp) 支持 agent 修改文档和发起审核，侧重 docs-as-code、文档发布。传统 ADR 管理器 [Log4brains](https://github.com/thomvaill/log4brains) 可将 Git ADR 变成知识站点。
- 这些产品适合人类浏览和编辑已有内容，但 agent 能访问 Wiki，不意味 Wiki 理解项目提交时点、规范生效版本、方案裁决权或机械验证门控。它们可能成为人类界面或 MCP 数据源，不必取代 Git 权威文档。
- 三个共通标准可作为兼容层：[AGENTS.md](https://agents.md/) 定义项目级指导，[Agent Skills](https://agentskills.io/home) 包装模板和可移植程序性知识，[MCP](https://modelcontextprotocol.io/docs/getting-started/intro) 提供跨 agent 的查询和操作。它们不是项目决策状态、artifact schema 或审批规则的完整协议。

## 5. 新出现的知识格式标准与交互协议

[Open Knowledge Format (OKF)](https://github.com/open-knowledge-format/open-knowledge-format/blob/main/SPEC.md) 尤其值得重视。Google Cloud 于 2026 年 6 月[介绍 OKF](https://cloud.google.com/blog/products/data-analytics/how-the-open-knowledge-format-can-improve-data-sharing)，随后 [v0.2 加入信任信号](https://cloud.google.com/blog/products/data-analytics/okf-v0-2-adds-trust-signals)；调研时社区规范为 v0.3。它面向可移植、可供 agent 消费的 Markdown + YAML 知识包，推荐用 Git 管理，具有类型、来源、时效性、可信级别（unverified / machine-confirmed / human-reviewed）、生命周期（draft / stable / deprecated）、superseded_by 和扩展字段。它规定了知识的格式而不是执行审核和状态迁移的工具，正好可以作为 Lingtai artifact metadata 的参考：不必另起一个与外部生态完全不同的格式，但可以在其上增加项目工程类型、关系和审批策略。

[A2A](https://a2a-protocol.org/latest/specification/) 区分 agent 消息与任务产物（artifacts），[MCP Agent Mail](https://github.com/Dicklesworthstone/mcp_agent_mail/blob/main/SKILL.md) 探索可审计的 agent 消息（inbox/outbox）和文件租约。它们适合参考 council 的交接和协调层，不代替持久的项目知识体系。另可考察面向工程上下文检索的 [Unblocked](https://docs.getunblocked.com/what-is-unblocked)（已有 MCP 接入），与 Falconer、Augment Context Engine 一起属于检索和知识连接类别。

## 6. Lingtai 已有资产与潜在产品差异

Lingtai 不是从零开始：`CLAUDE.md` 已声明每个 topic 只有一个当前 ADR，改变时编辑这个 ADR，旧 ADR 在 `doc/decisions-archive/`；`doc/design/`、`doc/experiments/` 分别保留设计、实证；Git 收敛已批准的项目知识。当前 `doc/README.md:63` 的目录表还说 ADR 采用近似 append-only、替代时新建文件，但同页 Decisions 段落（80–81 行）及 `CLAUDE.md:24-28` 说编辑当前 topic 的 ADR。这个矛盾是非常具体的例子：即便 Git 保证了文件版本，也不能保证 agent 自动区分新旧指导及其优先级。

假设独立产品或 Lingtai 子系统（这里是建议，不是决定），可分三个层次：

1. **Git-native Artifact Registry**：接受用户已有目录，不强制迁移。先提供需求、设计、ADR、方案、评审、交接、实验和 runbook 的 schema / template / validation；每个 artifact 有稳定 ID、kind、scope、状态、引用及提交版本。支持原始 Markdown、JSON、图片等文件作为附件。
2. **Governed Project Memory**：当前 ADR 与 specification 是 canonical knowledge；候选经验和 session 摘要只是待审核记忆，不覆盖决策；过去事实按时间和 supersedes 关系保留。从 Git 构建可丢弃并重建的搜索/知识图索引；检索结果携带原始路径、commit、状态，避免把未经批准的旧方案当真。
3. **Agent Collaboration**：通过 CLI 与 MCP 查询正在执行的 work item 应掌握的知识；以 worktree/分支隔离 proposal 和 review。Chair 按任务大小选择轻量或完整 council；只有授权人确认之后，合并决策或修改当前 ADR，再交给 Lingtai 的调度与执行流水线。

可以从这样的实际工作流开始：小 ticket 只需 issue + 简洁交接；复杂 epic 才建 `doc/council/YY-MM-DD-short-info/`，包含 brief、独立 proposal、盲评、chair summary、被批准的结论。不可把归档目录中的旧方案提升为现行规范。Git 是知识的真相源；Lingtai events 仍是执行事实的真相源，二者通过 issue / artifact ID / commit 相连，不把所有 runtime 事件写成 Markdown。

关键验证问题：**一个全新 agent 能否只读必要项目上下文，就找出当前批准方案、原始理由、尚待批准的变更、相关约束，然后通过可审核流程贡献信息？** 用实际工作衡量正确引用率、错误使用过期决策率、handoff 成功率、人工纠错次数和 token 消耗，而非仅计算收录文档数。

## 7. 推荐下一步

1. 优先试用 ctxpipe（Git + MCP 知识层）及 OpenSpec（规范演进），同时对照 Alignbase 的 Knowledge/Memory/Artifacts 三分法。
2. 用 Lingtai 现有 ADR 和一个真实 council 测试 BMad 的独立 agent 讨论及 Letta MemFS 的记忆维护方式；确认 Orca 自定义 agent 的接入。
3. 在现有 Git 文档上做最小原型：参考 OKF 的 artifact metadata/index、按授权/状态过滤的查询、引用精确版本、候选记忆提交及 PR 审批。若搜索不足再接 QMD / Graphiti；若流程不足再补模板、状态机及 UI。

本调查只依据公开产品文档、项目 README 和当前 Lingtai 文件，未实际安装、测量成本、评估合规/安全、验证付费客户数或市场份额。公开 stars 是兴趣信号，并非生产成熟度。所有产品建议和差异化方向仍需实际测试及用户访谈验证。
