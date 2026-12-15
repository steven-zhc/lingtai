---
source: doc/acceptance.md
blob: 800d2bd9955d9caae05daa4b1b064b02c10d14d3
---

# 验收

*写代码的智能体说它做完了。谁来说它做对了?*

一个智能体的改动可以通过所有测试,却仍然没做到票要的东西。测试是它自己写的,测的是它做出来的,而不是票要求的。这像让考生自己出题、自己判卷,分数再高也说明不了什么。

Lingtai 的验收只认一个标准:票。

## 票说了算

用例红了,有两种可能:代码错了,或者用例本身写错了。只要允许改用例,写代码的一方就总有办法把红改成绿。

实现智能体不能改用例。它认为某一步写错了,只能把这一步标为 `Disputed`,交给用例智能体回答。用例智能体可以坚持,也可以修改;但要改哪一行,就必须逐字引用票里的原话,引用对不上,这次修改就被拒绝。

规格只能从票里来。代码永远不能反过来改写规格。

## 出题的看不到答案

在 `implement` 这一步,用例智能体和实现智能体同时开工。用例智能体只读票,看不到代码,把每个用例变成可以执行的步骤,写进 `tickets/<n>/cases.md`。期望值是从票里推导出来的,所以实现写错了,用例不会跟着一起错。

![实现智能体和用例智能体都从票出发,中间隔着一堵墙;build 时在真实浏览器里拿用例对着代码跑。](img/acceptance-roles-zh.svg)

## 用例用人话写在票里

`feature` 票里有一节 `## Use cases`,写一个人在页面上做什么、看到什么,比如*"卖完的书排在书架最后,它的 sold out 标签是灰的,不是红的"*。不写选择器,不写断言,也不写 `given:`、`do:`、`check:`、`look:` 这样的行:推导这些是用例智能体的事。怎么写见[票](tickets.md)。

## 走一遍

票里写了上面那个用例。用例智能体写出:

```markdown
## UC1: a sold-out book sits last on the shelf, with a muted badge
- given: book —— store "corner", "Dune" in stock and "Emma" sold out
- do: open /shelf
- check: the title of the last book on the shelf = "Emma"
- check: the badge on Emma's card = "sold out"
- look: Emma's card is told apart from Dune's at a glance by a muted "sold out" badge
```

一个用例就是一个标题,每一步占一行:

- `given:` 用一句话说页面需要什么数据,由[种子](seeds.md)把它造出来。
- `do:` 在页面上操作:打开、点击、输入。
- `check:` 断言一个值,不对就是红。
- `look:` 让模型看截图,判断页面看上去对不对。它只作为一条观察报告出来,不会让用例失败。

![票里的一个用例,变成 cases.md 里的四种行:given、do、check、look。](img/acceptance-sentence-zh.svg)

`build` 时 Lingtai 启动应用,在真实的浏览器里逐条运行。全绿,改动继续往下走。有红,就换来一个修复轮,修复者的简报里会引用失败的那一步。判红之前,Lingtai 会在全新的环境里再跑一次。

## spec 与 brief

| | `spec` | `brief` |
|---|---|---|
| 哪些票 | 有用例的 `feature` 票 | `bug` 票,或者没有用例的票 |
| 修复轮之后还是红 | 拒绝,不能落地 | 照样落地,PR 里写 *acceptance not passed* |

你给票打的标签优先于这条规则。

环境起不来,或者缺少 Chromium,不算红:这时票交给人处理,不花修复轮。运行中途遇到暂停或者当天的花费上限,什么都没有判定,票回到队列。

## 不经过流水线运行

验收不必跟着流水线跑。`lingtai verify run <cases.md>` 直接运行一个用例文件:用 `--base <url>` 指向你自己启动的应用,或者用 `--env <name>` 启动配方里声明的环境。结果写成 Allure 格式,每一步一张截图,外加一个 `trace.zip`。

手动运行时没有声明种子,所以 `given:` 行是 broken,`check: style` 步骤会被跳过。先用 `lingtai seed run "<一句话>"` 把数据造好,再运行不带 `given:` 的用例。

## 打开它

配方里三处:

- 在 `build:` 的最后一个动作写 `verify: web`,放在 `run:` 检查之后,这样单元测试红了就省下验收的花费;
- 在 `implement:` 里 `agent:` 的旁边写 `acceptance: claude-code`;
- 在 `verify.environments` 下声明名为 `web` 的环境:怎么准备、怎么启动、怎么判断就绪。

`lingtai verify init` 会起草这个环境,你同意之后才写入,并留一份备份。`lingtai verify install` 提前下载 Chromium。写法见 [`verify:`](plugins/verify.md) 和 [`acceptance:`](plugins/acceptance.md)。

`verify:` 在[沙箱](safety.md)之外运行,所以配方写了 `sandbox.required: true` 又用到它,会被拒绝。证据和花费见[检查与花费](checks-and-spend.md)。

## 下一章

用例里那句 `given:` 怎么变成真实的数据:[种子](seeds.md)。
