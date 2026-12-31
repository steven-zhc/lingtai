# Approval record

## 1. Owner decision on `solution.md` version 2: approved in part

- **Version it refers to:** `solution.md` version 2, SHA-256 `74d17876d9090fde97956f44adbfa6e8605ece72f93249d1691a010b73c0da7f`. That file stays as it was.
- **Given by:** the owner, as an answer on Orca item 2 (event e17), 2026-12-30T16:51:17.093000+00:00.

**The owner's words**

> Owner 决定合并两条路线，不是批准原 V2 全部内容： 1. 明确批准 V2（SHA-256 74d17876d9090fde97956f44adbfa6e8605ece72f93249d1691a010b73c0da7f）的 ticket sizing 指引改进（CLAUDE.md），授权独立进入 Ticket Planner + Ticket Auditor，形成一个小而可验证的改进 ticket 草案，不等离线研究。发布前把精确草案给我另行批准；现在不要创建 Issue、修改代码/文档或推送。 2. 同意保留 #938 并做离线研究，不关闭 #938，也不批准 V1 已否决的实验规则。请根据 review-04-combined.md 的阻断项重新设计更严格、可执行的离线实验（盲标、同等历史输入、无数据泄露、明确误报规则和实际可强制的预算上限），安排新的独立评审，再提供具体 protocol、成本上限和执行/人工投入建议；不要在精确方案和预算未获单独批准前启动付费实验。研究与文档 ticket 不互相阻塞。不实现 pre-claim gate。 3. 在现有会议目录记录本次 owner 的部分设计批准和变更，不覆盖旧 V2；禁止把该决定误记为批准关闭 #938 或发布 tickets。请继续推进并给我两条线的状态。

**What this allows and does not allow**

| Part of version 2 | Decision |
|---|---|
| Sizing passage in CLAUDE.md (section 4) | **Approved as a design.** Planner and Auditor may prepare one ticket draft |
| No pre-claim estimate, warning or stop | **Confirmed.** Do not build one |
| Close #938 as unmeasured | **Not approved.** #938 stays open for an offline study |
| Asking whoever clears a wait to note missed cuts on #938 | Not mentioned, so **not approved** |

**Not allowed yet, each needs its own approval**

- Creating or changing any GitHub issue, including #938.
- Changing code or documents, committing or pushing.
- Any paid run of the study. The owner must first approve the exact protocol and budget.
- The test rules of version 1, which review rejected.

The ticket and the study do not wait for each other.

## 2. Owner decision on `research/protocol-v3.md`: free stage approved, one step at a time

- **Version it refers to:** `research/protocol-v3.md`, SHA-256 `0895632a8de3d06ecddaaa8bfdbfb05ada6cdfd523868c9ea8c3544824b2e7fd`.
- **Given by:** the owner, as an answer on Orca item 4 (event e45, answering e43), 2026-12-30T18:33:15Z.

**The owner's words**

> 批准，先做记忆预检，再决定要不要继续

**What this allows:** preparing the frozen sample and the owner's memory pre-check.

**Not allowed yet, each needs its own approval**

- Labelling the full tickets. The owner decides after the pre-check.
- Any paid run.
- Any change to GitHub, code, ADRs or configuration.

This says nothing about publishing `tickets/T1.md`, which still waits on item 3.

## 3. Owner decision on `tickets/T1.md` version 2: publication approved

- **Version it refers to:** `tickets/T1.md`, SHA-256 `dce4206c3db0ad69d9ee1f6e7804cb4b2bf1b442cac8386284210d728d1575bf`, the file attached to Orca item 3.
- **Given by:** the owner, as an answer on Orca item 3 (event e49, answering e27), 2026-12-30.

**The owner's words**

> 是否批准按附件原文发布这张文档工单？ → 批准发布：带 lingtai:hold，不指派
> 大范围机械改动的影响面大，本身算不算 Watch out 里的“陷阱”？ → 算，措辞保持不变

**What this allows:** creating this one issue, with `documentation` and `lingtai:hold`, assigned to nobody.

**Not allowed:** removing the hold, assigning it, implementing it, or changing #938.

## 4. Owner decision on the free stage: go on to labelling

- **Given by:** the owner, as an answer on Orca item 4 (event e51, answering e47), 2026-12-30.
- **Question:** 预检做完后，要不要继续盲标完整工单？

**The owner's words**

> 继续盲标

**State when it was read:** the run folder held no pre-check answers yet. The Chair reads this as approval to label once the pre-check is finished. The order and the script's stop rule still apply. No paid run is approved.

## 5. Owner decision: do not do the study, close #938, leave #2007 as it is

- **Given by:** the owner, in the Chair chat (voice, with the hook's outline), 2026-12-30 local time. It answers the open question on Orca item 4 (e71).

**The owner's words**

> 啊，那我可能更倾向于，这个ticket我们先不做。你可以帮我先把它关掉吧，然后之前的那个加。修改 prompt，让开 ticket 的时候，呃，开一个大小合理的那个，那个已经有 ticket 了，对吧？我们那个 ticket 可以正常放呢。

The owner confirmed "加。修改 prompt" means "那个修改 prompt" and "正常放呢" means "正常放着", both marked uncertain in the outline.

**How the Chair read it:** "这个 ticket" is GitHub #938, and this replaces the earlier decision to keep it open. "正常放着" means #2007 stays as published, hold included.

**What was done:** #938 closed as not planned at 2026-12-31T00:35:06Z and read back as closed. It had no sub-issues and blocked nothing. No comment was added. #2007 was read back as open with `documentation` and `lingtai:hold`; it was not changed.

**Not allowed:** any labelling report, paid run, or implementation of #2007.
