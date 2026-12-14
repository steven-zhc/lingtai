---
source: doc/acceptance.md
blob: 3c13ecefbb6a3db4cec5ebfce3016bbd59afeecc
---

# 验收

*一张票的用例如何在浏览器里被检查,以及某个用例变红时该怎么办*

验收在改动落地之前,检查它是否做到了票里说一个人会看到的事。

## 验收检查什么

`feature` 票带有一个 `## Use cases` 小节:一个人在页面上做什么、看到什么。Lingtai 恰好检查这些,在真实的浏览器里、针对运行中的应用。怎么写见[票](tickets.md)。

`bug` 类的票,或没有用例的票,是 `brief`。`brief` 票在修复轮之后仍然是红的,也会落地,PR 里会写 *acceptance not passed*。其余的票是 `spec`,红了就被拒绝。

用例不是你写的。用例智能体在 `implement` 与实现智能体并行,只根据用例描述写出 `tickets/<n>/cases.md`。它看不到代码,用例在实现智能体最后一次提交之后才提交。所以不要在票里写 `given:`、`do:`、`check:`、`look:` 行:票里写了这些,就等于作者自己写了脚本,期望值来自作者,而不是推导出来的。

## 用例长什么样

```markdown
## UC1: a closed PR sits in the last column beside the merged one, newest first
- given: pr-history —— project "demo", PR 1 merged and PR 2 closed without merging
- do: open /p/demo/pr
- check: the title of the board's last column = "Merged"
- check: the status pill on PR 2's card = "closed"
- look: PR 2's card is told apart from PR 1's at a glance by a muted "closed" pill
```

一个用例是一个标题加每步一行。`given:` 用[种子](seeds.md)造出页面需要的状态。`do:` 在页面上操作;`open /path at 390` 设定宽度并保持高度 720,默认是 1280×720。`check:` 断言一个值。`look:` 询问页面看上去是否对;它只被报告,不会让用例失败。

## 打开它

三处,都在配方里。把 `verify: web` 写在 `build:` 的最后一个动作,放在 `run:` 检查之后,这样测试红了就省下用例的花费。把 `acceptance: claude-code` 写在 `implement:` 里 `agent:` 的旁边。在 `verify.environments` 下声明一个名为 `web` 的环境:怎么准备、怎么启动、怎么判断就绪。写法见 [`verify:`](plugins/verify.md) 和 [`acceptance:`](plugins/acceptance.md)。

`lingtai verify init` 起草环境,只在你同意后才写入,并保留备份。`lingtai verify install` 提前下载 Chromium,第一次 pass 就不必等。

## 自己运行一个用例

`lingtai verify run <cases.md>` 不经过 pass 直接运行一个文件。用 `--base <url>` 指向你自己启动的应用,或用 `--env <name>` 启动配方里的环境,并在每种退出方式下停掉它。它在 `--out` 指定的目录下写 `allure-results/`,默认是新的临时目录:每个用例一个结果、每步一张截图、一个 `trace.zip`。它会打印 `npx allure serve <path>`。

手动运行时,`look:` 步骤会执行,并花一次模型调用去读它的截图:答案被记为一条观察,不会让用例失败。`check: style` 步骤被跳过,`given:` 行则是 broken,因为这里没有声明种子。所以上面那个文件手动跑不会变绿。先用 `lingtai seed run "<sentence>"` 造出状态([种子](seeds.md)),再用 `--base` 指向应用,运行不带 `given:` 的用例。

在 pass 里,证据、`environment.log` 和 `seeds.log` 在 `~/.lingtai/runs/<project>/<runId>/verify/` 下,保留三十天,任务页的尝试标签页有链接。

## 用例变红时

红会买下一个修复轮,修复者的简报会引用失败的那一步。在拒绝之前,红会在全新的环境里再运行一次,所以你可能看到两次运行。

两个智能体都会再运行。修复者认为不对的步骤会被标为 `Disputed`,交给用例智能体回答,而它修改的行必须引用票,否则被拒绝。

环境起不来,或者缺少 Chromium,不算红。它交给人,不买修复轮。运行中途遇到暂停或当天的上限,二者都不是:什么都没有被判定,票回到队列。

## 花费

每一次模型调用在被回答的那一刻就记为花费,`for: Acceptance`。用例智能体又是一次调用。手动运行会打印它的调用和花费,不追加任何事件,所以不出现在任何看板上。

`verify:` 在[沙箱](safety.md)之外运行,所以带 `sandbox.required: true` 又指定了它的配方会被拒绝。限制见[检查与花费](checks-and-spend.md)。

## 下一章

[种子](seeds.md)
