---
source: doc/checks-and-spend.md
blob: 3104f6f773c6e0b8acb47f9b2c9a11db2ca10750
---

# 检查与花费

*检查什么、谁来评审,以及一次运行和一天可以花多少*

配方决定评审之前必须通过什么、由哪个模型评审,以及一次运行、一张票和一天可以花多少。

## `build:` 里放什么

一项检查每次尝试运行一次,而不是每张票一次,所以它的成本是它的运行时间乘以你的票没通过它的频率。只保留会拒绝的检查。

- 让 worktree 可用的内容放在 `prepared`,那是最便宜的失败位置。在那里安装依赖。
- 把你不做就不会合并的检查放在 `build`,别的都不要放。`build` 会拒绝,而一次拒绝会为智能体买下一个修复轮。
- AI 评审留在 `review`。它是唯一花智能体的钱的检查。
- 红了的检查会运行两次。重跑后由红转绿、失败的测试不在你的 diff 里、而且以前在基线上失败过,这样的红不会让尝试停下,它会作为次要发现被记录下来。
- 只在基线是绿的时候加新检查,否则每张票都会在它后面排队。
- 对每项检查,都故意让它失败一次,看着尝试被拒绝。

要停下来等人,就在 `proposed:` 声明一个 [`human:`](plugins/human.md) 或 [`watch:`](plugins/watch.md),绝不要写在 `merge:`。写在整体重做的步骤上的 [`run:`](plugins/run.md) 必须能安全地运行两次。每个键以及它可以写在哪里,都在[插件](plugins/index.md)里。

## 谁来评审

配方为每个动作指定一个智能体和一个模型,而不是只指定一次。`agent:` 和 `model:` 写在每个步骤的动作旁边,`runtime.agent` 只是步骤自己的 `agent:` 所覆盖的默认值。

- 按角色写下你用哪个运行时和模型,以及为什么,在配方里用一行说明。我们的见 [`examples/lingtai-recipe.yml`](examples/lingtai-recipe.yml)。
- 评审用与实现智能体不同的模型家族,这样评审智能体的盲区就不会是实现智能体的盲区。
- 评审提示由你自己根据你仓库的历史来写。通用的清单已经内置。评审智能体缺的,是你的代码库总是出错的地方。
- 在第一次尝试之前,确认每个角色所指定的运行时都已安装并登录。[要求](requirements.md#accounts-you-must-sign-in-to)列出了每一处登录。

GitHub Copilot 和 Antigravity 只能在 `implement` 指定,别处都不行,而且两者都不报告费用。对花费来说,这意味着 `runtime.limits.run.usd` 永远不会在 Copilot 上让运行停下,当天的上限也看不到它。[每个智能体可以在哪里指定](reference.md#where-each-agent-may-be-named)有其余内容。

## 一次运行和一天可以花多少

把每个限制都当作有缘由的警报,在调高之前,先把触发的那个当作关于这张票的消息来读。

- `runtime.limits` 限制一次运行(`turns`、`wall`)、一次尝试(`refusalFixes`、`conflictResolutions`)和一张票(`newAttempts`),`runtime.budget.evidence` 决定你的检查所产生的取证内容的大小。[参考](reference.md#what-an-attempt-may-spend--runtimelimits-the-recipes)有每个键及其默认值。
- 把 `error_max_turns` 读作*这张票有问题*,而不是*这个数字太小*。
- 每条自动路径都有自己的界限,重启也不会重置它。尽早查看账本,并使用 `lingtai:hold`。

当天的上限是 `~/.lingtai/config.yml` 里的 `limits.day_usd`,不在配方里,它涵盖整个安装。在无人值守运行之前设置它,在把 `runtime.concurrency` 调到 1 以上之前也要设置,没有它,这个值会被忽略。当天记录的花费达到上限时,指挥器会完成所有进行中的 pass,并且在本地午夜之前不再接手新工作。`lingtai resume` 不会解除它;[`lingtai ceiling`](cli.md#lingtai-ceiling) 会为当天调高它。

上限计入的是运行所报告的花费,加上对没有报告的运行(例如每一次 Codex 运行)按费率表做的估算。任何方式都无法定价的运行是未知的,不在这个数字之内。

## 在哪里看花了多少

- 每个读取日志的页面上的**页脚**,以两个数字显示今天的花费与上限的对比,即已报告的和估算的,从不加成一个数字。
- 一旦今天的花费超过上限的 80 %,**栏**就会把它变成失败色。
- 当天的上限、某人的暂停或某个运行时的用量限制让工作停下时,栏下的**横幅**会说明。
- **`/spend`** 离页脚只有一次点击,完整显示花费和 pass 的限制。

## 下一章

[安全](safety.md)
