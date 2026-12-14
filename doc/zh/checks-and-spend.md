---
source: doc/checks-and-spend.md
blob: cd48c03b9cd72b17deb2fee64dbe0ef476947cf7
---

# 检查与花费

*检查什么、谁来评审,以及一次运行和一天可以花多少*

配方决定评审之前必须通过什么、由哪个模型评审,以及一次运行、一张票和一天可以花多少。

## `build:` 里放什么

<!-- site: callout -->
一项检查每次尝试运行一次,而不是每张票一次,所以它的成本是它的运行时间乘以你的票没通过它的频率。**只保留会拒绝的检查。**

<!-- site: cards -->
- **让 worktree 可用的内容放在 `prepared`**,那是最便宜的失败位置。在那里安装依赖。
- **把你不做就不会合并的检查放在 `build`**,别的都不要放。`build` 会拒绝,而一次拒绝会为智能体买下一个修复轮。
- **AI 评审留在 `review`**。它和 `verify:` 是花模型的钱的检查。
- **`build`、`proposed` 或 `merge` 处红了的 `run:` 检查会立刻再运行一次**;智能体从不重跑。重跑后由红转绿、失败的测试不在你的 diff 里、而且以前在基线上失败过,这样的红不会让尝试停下,它会作为次要发现被记录下来。
- **只在基线是绿的时候加新检查**,否则每张票都会在它后面排队。
- **对每项检查,都故意让它失败一次**,看着尝试被拒绝。

[`verify:`](plugins/verify.md) 写在 `build` 的最后,运行这张票的验收脚本:一个模型在配方声明的环境里执行每个用例的步骤,每一次模型调用都被记为花费。绿则通过,红则买下一个修复轮,环境不能用则交给人,不给修复轮。它在沙箱之外运行,所以带 `sandbox.required: true` 又指定了它的配方会被拒绝。

要停下来等人,就在 `proposed:` 声明一个 [`human:`](plugins/human.md) 或 [`watch:`](plugins/watch.md),绝不要写在 `merge:`。写在整体重做的步骤上的 [`run:`](plugins/run.md) 必须能安全地运行两次。每个键以及它可以写在哪里,都在[插件](plugins/index.md)里。

## 谁来评审

配方为每个动作指定一个智能体和一个模型,而不是只指定一次。`agent:` 和 `model:` 写在每个步骤的动作旁边,`runtime.agent` 只是步骤自己的 `agent:` 所覆盖的默认值。

- 按角色写下你用哪个运行时和模型,以及为什么,在配方里用一行说明。我们的见 [`examples/lingtai-recipe.yml`](examples/lingtai-recipe.yml)。
- 评审用与实现智能体不同的模型家族,这样评审智能体的盲区就不会是实现智能体的盲区。
- 评审提示由你自己根据你仓库的历史来写。通用的清单已经内置。评审智能体缺的,是你的代码库总是出错的地方。
- 在第一次尝试之前,确认每个角色所指定的运行时都已安装并登录。[要求](requirements.md#accounts-you-must-sign-in-to)列出了每一处登录。

GitHub Copilot 可以在 `implement` 和 `discuss.agent` 指定;Antigravity 只能在 `implement` 指定。两者都不报告费用,所以 `runtime.limits.run.usd` 永远不会让它们的运行停下。当天的上限看不到 Copilot 运行;只有当费率表里有 Antigravity 所用模型的一行时,它才计入 Antigravity 运行。[每个智能体可以在哪里指定](reference.md#where-each-agent-may-be-named)有其余内容。

## 一次运行和一天可以花多少

把每个限制都当作有缘由的警报,在调高之前,先把触发的那个当作关于这张票的消息来读。

- `runtime.limits` 限制一次运行(`turns`、`wall`)、一次尝试(`refusalFixes`、`conflictResolutions`)和一张票(`newAttempts`),`runtime.budget.evidence` 决定你的检查所产生的取证内容的大小。[参考](reference.md#what-an-attempt-may-spend--runtimelimits-the-recipes)有每个键及其默认值。
- 把 `error_max_turns` 读作*这张票有问题*,而不是*这个数字太小*。
- 每条自动路径都有自己的界限,重启也不会重置它。尽早查看账本,并使用 `lingtai:hold`。

当天的上限是 `~/.lingtai/config.yml` 里的 `limits.day_usd`,不在配方里,它涵盖整个安装。在无人值守运行之前设置它;没有上限时,除了名额本身,没有什么能阻止接手新工作,所以花费会随 `runtime.concurrency` 增长。当天记录的花费达到上限时,指挥器会完成所有进行中的 pass,并且在本地午夜之前不再接手新工作。`lingtai resume` 不会解除它;[`lingtai ceiling`](cli.md#lingtai-ceiling) 会为当天调高它。

上限计入的是运行所报告的花费,加上对没有报告的运行(例如每一次 Codex 运行)按费率表做的估算。任何方式都无法定价的运行是未知的,不在这个数字之内。

## 在哪里看花了多少

每个读取日志的页面的页脚,以已报告和估算两个数字显示今天的花费与上限的对比,`/report` 有每张票花了多少;花费还出现在哪里,见[看板](board.md#the-bar-and-the-footer)。

## 下一章

[验收](acceptance.md)
