---
source: doc/tickets.md
blob: 4d16bf9429daf97a6b8f1932a18f953387f36037
---

# 写一张票

*怎样把一个任务写成智能体能落地的票*

除了一个 kind 标签,下面这些都不是 Lingtai 的要求。票的正文就是智能体的提示词,也是评审的尺子;这样写,是为了让 AI 照着你的想法做出来。

<!-- site: callout -->
只问一件事:**一个没参加过讨论的人,只看这张票,能不能把活干完,并判断干完了没有?**

## 原则:一张票,一件事

把大任务拆成小任务,每一张票都要:

<!-- site: cards -->
- **单一。** 只做一件事:一个功能、一次修复、一处改动,不夹带别的。

  *自问:* 我能说出关闭它的那个 diff 长什么样吗?

- **可落地。** 一次尝试就能做完并落地,结果你坐下来一次就能看完。

  *自问:* 老实的回答是不是"要看智能体发现了什么"?是的话,它是调研,不是票。

- **可校验。** 完成标准的每一条,人或测试都能检查。

  *自问:* 评审拿什么来判断它做完了?

大任务可以开一张 Epic,把各张票作为子 issue 挂在它下面:Lingtai 只做这些票,不做 Epic 本身。一次运行仍然做不完的票可以拆一次,最多拆成 8 张:配方声明了 `triage:` 就由分流来拆,否则由你来拆。等它们关闭后,再对照它自己的 *Done when* 检查一次。

## 正文写什么

<!-- site: keytable -->
| | | 怎么写 |
|---|---|---|
| **问题** | **必写** | 你看到的失败,而不是它所在的区域 |
| **完成标准** | **必写** | 一组复选框,每一条人或测试都能检查 |
| **陷阱** | 建议 | 什么会花钱、会悄悄失败、以前搞错过;放在最前面 |
| **证据** | 建议 | 确切的输出;关于代码的说法写明哪个文件哪一行 |
| **边界情况** | 建议 | 每种一行,带规则:读取失败、重启、值为空 |
| **不在范围内** | 建议 | 评审不该拿来苛求这张票的东西 |

票越小,要写的越少:改一个错别字,一个标题加一行 *Done when* 就够了。`feature` 票可以再加一节 `## Use cases`,每个用例一两句,供 Lingtai 的验收步骤检查。

## 例子

<!-- site: compare -->
- **只有一句话**

  ```text
  Title: Fix pagination
  Body:  The orders list is broken.
  ```

  *会怎样:* 智能体要猜是哪个列表、坏在哪里;评审没有尺子可量。

- **能照着做的**

  ```text
  Title: /api/orders repeats an order on page 2
  Body:
  Problem: when two orders share a created_at,
  the last order of page 1 is also first on page 2.

  Watch out: the mobile app caches pages by number;
  keep the page size and the URL as they are.

  Evidence: src/orders/list.ts:42 sorts by
  created_at only, so ties come back in any order.

  Done when:
  - [ ] the list sorts by created_at, then by id
  - [ ] a test with two orders in the same second
        sees each exactly once across two pages
  - [ ] the existing tests pass

  Out of scope: cursor-based paging.
  ```

  *会怎样:* 没有要猜的地方,陷阱在动代码前就读到了,评审逐条对照。

## 开票前自查

<!-- site: todo -->
- 只做一件事,我说得出它的 diff 长什么样
- *Done when* 的每一条都能被检查
- 陷阱写在最前面,不在第三段
- 关于代码的每个说法都写明了出处
- 写了不在范围内的东西
- 文档是单独的一张票
- 改同样文件的票,用 *blocked by* 排了先后
- 带了 kind 标签;还没准备好就加 `lingtai:hold`

*blocked by* 在 GitHub 里设置,或者用 `lingtai ticket new --blocked-by`。`lingtai:hold` 是内置的:无论配方怎么写,它都会让智能体在每个项目上避开这张票;`source.exclude` 用来在此之上加上你自己的标签。

## 最佳实践

<!-- site: cards -->
- **票的大小是最大的杠杆。** 同一套配置下,一张 27 轮的票花了 $0.92,一张 239 轮的花了 $17.24。把模型从 Opus 换成 Sonnet,每一轮的花费只降到约 1/2.19。

- **沿接缝拆。** 做四个决定的票就是四张票。拿不准的事实本身也是一张票:先开一张去查清它。

- **要先决定的,用 `lingtai ask`。** 它把票搁置;`lingtai answer` 交还票,并把答案记录在案。

## 让 Claude Code 帮你写

把 [write-ticket skill](skills/write-ticket/SKILL.md) 放进你项目的 `.claude/skills/write-ticket/`。让 Claude Code 把一件事写成票:它会按本章的原则拆分任务,问清还没定下的地方,用上面的自查表检查每一张草稿,再交给你去开。

## 下一章

[出错时](when-it-fails.md)
