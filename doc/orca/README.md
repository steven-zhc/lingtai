# Lingtai Orca — Bot、Group 与工作流总览

配置与操作索引（2026-12-31）。本文描述为灵台项目创建的 10 个 Bot、2 个 Group
及其协作方式。它是导航和配置快照，不是新的 Prompt、ADR 或自动化的实现；具体职责和
权限以链接的 canonical Prompt、workflow、runtime policy 为准。当前配置状态来自已保存的
安装及测试记录，并非本次重新读取 Orca 的实时配置。

## 1. 系统关系

```mermaid
flowchart TD
    Owner[Owner / 用户]
    subgraph Operations[Orca · Lingtai Operations]
        Daily[Daily Steward<br/>每日项目检查]
        Scout[Improvement Scout<br/>每周持续改进]
    end
    subgraph Council[Orca · lingtai-council]
        Chair[Chair<br/>需求澄清 / 路由 / 决策]
        Experts[Product / Architect / Reliability<br/>Pragmatic / Contrarian]
        Planner[Ticket Planner]
        Auditor[Ticket Auditor]
        Chair -->|按需分派| Experts
        Experts -->|独立提案和盲评| Chair
        Chair -->|设计获批后| Planner
        Planner -->|待审工单方案| Auditor
        Auditor -->|审计结论| Chair
    end
    Daily -->|日报、建议| Owner
    Scout -->|周报、建议| Owner
    Owner -->|新需求、Story、Epic 或选中的建议| Chair
    Chair -->|方案报告、两个审批关口| Owner
    Chair -->|明确获准发布的已审工单| GH[GitHub Issues<br/>默认 hold]
    GH -->|经 owner 放行 / 符合调度条件| Lingtai[Lingtai 执行<br/>开发、测试、验收]
    Lingtai -.->|事件、PR、状态和成本| Operations
```

Operations 发现问题，Council 决定方案，Lingtai 执行已获准且符合调度条件的任务。
Operations 不自动召集 Council、创建 Issues 或启动开发。Owner 将值得深入讨论的建议提交给
Chair；小事项也适用 Chair 的精简路径，不要求完整议会。

## 2. Group 与使用入口

| Orca Group | 成员 | 默认回复者 | 使用方式 |
| --- | --- | --- | --- |
| `lingtai-council`（Lingtai Council） | 8 个 Council Bot | Chair | 可共享讨论；正式新需求用 Chair 的新 Side Chat，后续在同一 Chat 继续。Group 不是盲评的独立工作空间。 |
| `Lingtai Operations` | Daily Steward、Improvement Scout | Daily Steward | 查看和讨论项目状态及改进建议；通过 `@` 选择 Scout 做深入技术分析。统一群投递是目标，尚未部署。 |

无需每次重申“按复杂程度决定会议规模”“检查架构一致性、扩展性、不必要的复杂度”“给出
选择理由和报告”。这些是 Chair 的固定工作方式。状态查询和随意讨论不自动开始新会议。

## 3. 所有 Bot 的角色和已记录默认配置

Council 的 Soul = 完整 [common.md](../council/prompts/common.md) + 对应角色 Prompt。
Operations 的 Soul = 各自独立角色文件，不附加 Council 的 common Prompt。八个 Council
和两个 Operations Bot 均关联灵台项目，常驻配置不意味着 Agent 始终在运行。

| Group | Bot 名称 | Persona / 职责 | 默认 Agent / Model / Effort | Canonical Soul |
| --- | --- | --- | --- | --- |
| Council | `lingtai-council-chair` | 负责控制范围、路由、协调、综合证据、向 Owner 汇报与审批；不以投票代替论证 | Claude Code · Opus 5.6 · Medium | [chair](../council/prompts/chair.md) |
| Council | `lingtai-council-product` | 产品策略师；用户问题、价值、用例、目标与非目标 | Claude Code · Sonnet 5.6 · Default | [product](../council/prompts/product.md) |
| Council | `lingtai-council-architect` | 系统架构师；领域边界、事件/状态模型、接口、演进与一致性 | Codex · GPT-6.3-Astra · High | [architect](../council/prompts/architect.md) |
| Council | `lingtai-council-reliability` | 可靠性工程师；失败、并发、所有权、恢复、测试与验证 | Claude Code · Opus 5.6 · High | [reliability](../council/prompts/reliability.md) |
| Council | `lingtai-council-pragmatic` | 务实工程师；最小可交付方案、复用、实施成本、反过度工程 | Codex · GPT-6.2-Sol · Medium | [pragmatic](../council/prompts/pragmatic.md) |
| Council | `lingtai-council-contrarian` | 反方审查者；挑战假设、寻找反例与更简单替代方案 | Antigravity · Gemini Helium · High | [contrarian](../council/prompts/contrarian.md) |
| Council | `lingtai-council-ticket-planner` | 把获批设计拆成范围明确、可验收、依赖清晰的工单；不擅自发布 | Claude Code · Sonnet 5.6 · Default | [ticket-planner](../council/prompts/ticket-planner.md) |
| Council | `lingtai-council-ticket-auditor` | 独立检查需求覆盖、重复、依赖、可交付性、验收及 hold 规则 | Codex · GPT-6.3-Astra · High | [ticket-auditor](../council/prompts/ticket-auditor.md) |
| Operations | `lingtai-daily-steward` | 项目运营经理；检查开放票、PR、状态、阻塞、优先级，每次最多三条建议 | Claude Code · Sonnet（交互默认）；定时 Codex · GPT-6.2-Sol · Medium | [daily-steward](../operations/prompts/daily-steward.md) |
| Operations | `lingtai-improvement-scout` | 持续改进研究员；分析失败模式、成本、效率、架构与测试，提出有证据的改进 | Claude Code · Opus 5.6（交互默认）；定时 Codex · GPT-6.3-Astra · Medium（首测实际 High） | [improvement-scout](../operations/prompts/improvement-scout.md) |

以上是安装记录中的默认配置，不是每次派遣的硬编码选择。Chair 根据任务、模型可用性和
Fleet 资源调整专家的实际运行时。详见 [Council 安装记录](../council/orca-setup.md#configuration-update--2026-12-29)
及 [Operations 具体配置](../operations/README.md)。

## 4. Council：从需求到 GitHub Issues

```mermaid
flowchart TD
    Start[Owner 新需求 → Chair 新 Side Chat] --> Route{Chair 按复杂度与风险路由}
    Route -->|Direct| Direct[Chair 简洁方案与理由]
    Route -->|Mini| Mini[1 个提案 + 1 次独立冷评]
    Route -->|Focused / Full| Grill[必要的 Grilling<br/>确认实质性问题与需求]
    Grill --> Proposal[2–3 / 4–5 个独立提案]
    Proposal --> Blind[匿名盲评 / 必要修订与复评]
    Mini --> Solution[方案综合：依据、权衡、异议、风险]
    Blind --> Solution
    Direct --> Solution
    Solution --> DesignApproval{Owner 设计审批}
    DesignApproval -->|修改 / 拒绝| Revise[保留版本，重开必要阶段]
    Revise --> Solution
    DesignApproval -->|批准| Plan[Ticket Planner 拆分工单]
    Plan --> Audit[Ticket Auditor 独立审计]
    Audit -->|不通过| Plan
    Audit -->|通过| PublishApproval{Owner 批准准确的工单计划}
    PublishApproval -->|未批准| Wait[保留文件、等待决定]
    PublishApproval -->|批准| Publish[Chair / 授权发布者 创建 GitHub Issues]
    Publish --> Archive[核对发布结果、归档、仅清理合格临时 Workspace]
```

路由由 Chair 根据设计不确定性、风险、边界影响、可逆性和复杂度选择；下表不包含 Chair、
设计获批后的 Planner/Auditor，也不要求每次使用全部角色。

| 路由 | 典型需求 | 设计阶段规模 |
| --- | --- | --- |
| Direct | 已知问题、低风险、方案明确 | 无专家会议 |
| Mini | 边界明确，但需要一个独立冷评 | 1 提案、1 独立评审 |
| Focused | 有竞争方案、边界或技术权衡 | 2–3 独立提案、交叉评审 |
| Full | 大 Story/Epic、重大架构决策、交互风险 | 4–5 独立提案、交叉评审、必要修订 |

涉及事件一致性、并发/所有权、持久化模式或迁移、安全、进程边界或不可逆写入，不走
Direct。Focused/Full 默认在存在实质性未决问题时进行 Grilling；Direct/Mini 无必要可以省略。
若 Owner 明确要求 Grilling，则按请求进行。独立设计、评审、报告和工单审计仍根据
[workflow.md](../council/workflow.md) 执行；图仅展示主路径，Direct 有条件的合并审批、拒绝、
提前停止和恢复等例外以该文档为准。审批的是设计和准确的工单计划，不是每次 Bot 之间的消息。

使用 Skills 时参考 Matt 的 Grilling、to-spec、to-tickets，以及 Scout 的 Retro、架构改进与
诊断方法；前提是相应 Skill 已安装可用。不能因使用 Skill 绕过灵台的 ADR、工单规范及审批关口。

## 5. Operations：定时任务和报告

| Automation | 对应 Bot | 日程（America/Chicago） | 产出 | 当前记录状态 |
| --- | --- | --- | --- | --- |
| `Lingtai Daily Project Brief` | Daily Steward | 每天 08:00 | 昨日及项目最新状态、阻塞、最多三条建议 | 手动测试及 12-31 08:00 定时触发已通过；因安全修复暂停 |
| `Lingtai Weekly Improvement Review` | Improvement Scout | 每周一 09:00 | 完整上一周复盘、最多三条有证据的建议、按需归档的周报 | 手动测试成功；安全复测与群投递尚未完成，已暂停 |

每月第一个星期一的周报增加有针对性的架构、ADR/术语一致性检查；不另建一个定时 Bot。
日报只读，周报仅在有实质内容时可写入归档，路径为 `doc/reviews/weekly/YYYY-MM-DD.md`（被复盘周的星期日）。首份实测周报为
[2026-12-27.md](../reviews/weekly/2026-12-27.md)。日报与周报采用对应独立 Prompt；不自动
调整 Issues、发布评论、派发开发或启动 Council。默认原生 automation Chat 投递，目标是两个
Group 成员 Chat 统一投递到 Lingtai Operations。后者尚待配置和端到端验证。

```mermaid
flowchart LR
    R[灵台状态、事件、报告<br/>GitHub Issues / PR、代码与 ADR]
    R --> D[Daily Steward<br/>每天 08:00]
    R --> W[Improvement Scout<br/>每周一 09:00]
    D --> DC[日报 Automation Chat]
    W --> WC[周报 Automation Chat]
    W --> Archive[weekly/ 日期.md]
    DC -.->|待部署| Group[Lingtai Operations group]
    WC -.->|待部署| Group
    Group --> Owner[Owner 查看/讨论]
    Owner -->|主动选中的需求| Chair[Council Chair]
```

此外，Council 的安装记录中八个 Bot 的内置 Look around / memory upkeep 均已禁用；Operations
新 Bot 自带的上述内置例行任务未被此次配置修改，不能将它们当作这里定义的两个业务日程。
另有已存在的 `Daily change review` Automation 未被本次创建或修改，因而不属于此处两个定时任务。

实际配置与测试记录：[Operations README](../operations/README.md)、[日报 Prompt](../operations/automations/daily.md)、
[周报 Prompt](../operations/automations/weekly.md)。Shell 凭据事件及群投递的待完成操作见
[security-and-group-delivery.md](../operations/security-and-group-delivery.md)。不要仅因文档中
存在日程便认为它现在启用。

## 6. Fleet、消息、隔离与工作区

```mermaid
flowchart TD
    Chair[Studio · Chair / 控制室] --> Select{选择任务匹配的运行时和可用主机}
    Select --> S[Studio]
    Select --> F[Foundry]
    Select --> H[Harbor]
    S -->|独立结果 / Orca mail| Chair
    F -->|独立结果 / Orca mail| Chair
    H -->|独立结果 / Orca mail| Chair
    Chair --> Record[会议目录 / 证据 / 决策 / 归档]
```

- Studio 是默认控制室，Operations 定时任务也在 Studio，因为依赖本机事件与状态数据。
- Chair 派遣前检查项目是否可用、凭据/模型是否支持、运行队列及 CPU、内存等资源；按
  [runtime-policy.md](../council/runtime-policy.md) 排名，不为追求低 CPU 而牺牲必要能力或隔离。
- Orca 配对机器与 mail 用于跨主机任务及回传；Foundry、Harbor 的远程 Codex worker 和双向
  mail 有实测记录。不要把该记录误读为所有模型、所有注册 Bot 的跨主机组合均已验证。
- Voice Outline V3 曾验证普通 Claude 聊天仍确认，真实 worker 回调不触发人工确认；后续任意
  版本或新消息格式仍需回归。Operations Codex Shell 安全是另一个待修问题，不应混为一谈。
- 每个正式 Council 的记录保存在 `doc/council/YYYY-MM-DD-short-slug/`，按需要写入 brief、
  context、council、grilling、proposals、reviews、solution、approvals、tickets、discussion、
  workspaces、cleanup 等。对照实际会议目录，不为凑完整模板创建空文件。
- 会议结束且归档及审批状态满足要求后，Chair 才移除明确登记的、可安全清理的临时 Workspace；
  不删除真实讨论记录、持久 Chat 或其他项目 Workspace。当前完整隔离和清理仍依据运行时验证状态判断。

## 7. 配置与维护入口（唯一来源索引）

| 内容 | 文件 |
| --- | --- |
| Council 角色、部署步骤、使用方法 | [doc/council/README.md](../council/README.md) |
| 安装状态、Bot ID、模型、已运行测试 | [doc/council/orca-setup.md](../council/orca-setup.md) |
| Council 正式流程、Grilling、盲评、审批、工单及归档 | [doc/council/workflow.md](../council/workflow.md) |
| 跨机器通信、Fleet、隔离/工作区生命周期 | [doc/council/runtime-policy.md](../council/runtime-policy.md) |
| Voice Outline 修复机制、安装和测试 | [Voice Outline README](../council/runtime/voice-outline/README.md) |
| Operations 角色、定时任务、Agent overrides 和测试 | [doc/operations/README.md](../operations/README.md) |
| Operations 安全加固和群投递待部署方案 | [doc/operations/security-and-group-delivery.md](../operations/security-and-group-delivery.md) |

新增或修改角色时先更新对应 canonical Prompt，再同步 Orca Soul、模型/日程/Group 配置，
实际验证并记入安装记录；若整体组织关系改变，同步更新本文。可导航到每个角色的完整 Prompt，
无需在总览中重复复制不同版本。不要把计划中的配置标为已部署，不在文档中保存 token 或凭据。
