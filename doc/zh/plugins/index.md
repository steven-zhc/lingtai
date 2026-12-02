---
source: doc/plugins/index.md
blob: d7af9cf11f90147cdffa90cd02db9e1962d498fa
---

# 插件

一次 pass 有十个步骤,而**一个步骤的行为,就是配方(recipe)在那里声明的插件**。本页是这些插件的清单,写给要写配方的人,而不是要写插件的人:哪个键做什么,又可以写在哪些步骤。

另有三份文档谈到插件,但都不是本页。[writing-a-plugin.md](../writing-a-plugin.md) 讲如何编写一个新插件——两个部分,以及每个步骤交给你什么。[reference.md](../reference.md) 是术语表:事件类型、流前缀、`runtime.limits`。你自己机器上的配方 `~/.lingtai/<project>/recipe.yml`,每种键各有一个例子,却没有任何地方说明这些键是什么意思。运维者的问题——*我想在 `build` 加一个检查,该写什么,需要什么*——正是本页之下的十四页所回答的。

## 十四个

**这张表是从 `PLUGINS` 读出来的,不是手写维护的。** `packages/recipe/unit/plugin-pages.test.ts` 会遍历这个封闭集合,并在以下情况失败:某个插件在这里缺一行,某一行写了不在集合里的插件,或某一行的步骤不是该插件自己的 `at` 键。第十五个插件会变成一个红色的测试,而不是需要有人记得的事。

| key | 可声明于 | 用途 |
|---|---|---|
| [`run`](run.md) | `prepared` `implement` `build` `proposed` `merge` | 运行一条命令。它的退出码就是裁决,也是唯一无需声明任何东西的扩展点。 |
| [`agent`](agent.md) | `design` `implement` `review` `proposed` `merge` | 为智能体买一个回合——起草、编写、冷读 diff,或作答。 |
| [`file`](file.md) | `design` | 把该步骤做出的设计保存为 worktree 里的一个文件,并以路径作答。 |
| [`file-brief`](file-brief.md) | `implement` | 从 `file:` 保存设计的地方把它读回来,为写在它之后的动作做简报。 |
| [`watch`](watch.md) | `proposed` | 当 diff 触及你指名的路径时,拦下这次 pass。 |
| [`human`](human.md) | `proposed` | 停下来等一个人,并问他你写好的问题。 |
| [`judge`](judge.md) | `proposed` | 当某个步骤拒绝时,代替人回答*接下来怎么办*。 |
| [`worktree`](worktree.md) | `admit` | 切出这次 pass 所拥有的分支和 worktree。 |
| [`queue`](queue.md) | `claim` | 选出这次 pass 针对哪张票。 |
| [`merge`](merge.md) | `merge` | 用基准分支自己的 verify,把分支落地到基准分支上。 |
| [`close`](close.md) | `end` | 关闭这次 pass 所针对的 issue。 |
| [`labels`](labels.md) | `end` | 设置 issue 的标签,替换 Lingtai 自己的,保留其他人的。 |
| [`refs`](refs.md) | `end` | 删除已落地的票在 `origin` 上留下的历史引用。 |
| [`backlog`](backlog.md) | 无步骤 | 一道门槛:达到或低于它的发现会被归档,而不是买一个修复轮。 |

`backlog` 是值得读两遍的一行。它在封闭集合里,也有一个字段,但它的 `at` 是 `{}`——*没有任何步骤读它;这道门槛是两个 reduce 里的字面量*——所以在任何地方写它的配方都会被拒绝,拒绝的话会指出该代码改在哪里调用。给一个东西起了名字,并不等于把它接上了线。

## "may be declared at" 是什么意思

**它就是插件自己的 `at`,也是它合法与否的全部依据。** 任何地方都没有一张步骤 × 类别的表:`runPlugin.at` 带有五个键,所以写在 `review` 的 `run:` 会在配方解析时被拒绝——在 worktree 之前,在智能体之前,在花任何钱之前——拒绝的话会说明 `run:` 服务哪些步骤,以及这一对为什么毫无意义(`whyNoKindAt` 和 `whyThatPair`,`packages/recipe/src/recipe.ts`)。

运维者能感受到两个后果:

- **一次拒绝是整个 pass,而不是某一个动作。** 只要文件不合法,`conduct.ts` 就对每张票回答 `stage: "recipe"`,所以重启到一份坏配方上的 daemon 什么都不会接。`lingtai add` 和 `lingtai doctor` 都只解析而不运行任何东西,所以你在运行之前就能看到,而不是在运行之中。
- **插件的 `at` 键、默认值、主体和拒绝的话住在一起**,所以这十四行才能从代码里读出来,而不只是对代码的一个承诺。

## 本目录下每一页所遵循的形状

一份模板,所以这十四页是一份分成十四部分的文档,而不是十四份文档:[`_template.md`](_template.md),它在仓库里,不在本站点上——开头的下划线是已发布目录里的文件表明自己是一个形状而不是一页的方式。

它以一张 **TL;DR** 表开头——*做什么 · 写在哪 · 需要什么 · 拒绝什么 · 注意什么*——给读到那里就停的读者。然后是它的六个部分,按顺序:**它做什么** · **可以声明在哪里**,以及为什么是这些步骤而不是别的 · **参数**,一张表 · **示例**,至少三个,每一个都是真实的 · **它拒绝什么**,用 schema 自己的话 · **相关**,指向读者接下来会去看的页面的链接。

## 相关

- [writing-a-plugin.md](../writing-a-plugin.md) — 另一半:编写一个插件。
- [reference.md](../reference.md) — 术语表:事件类型、流前缀、`runtime.limits`。
- [tamper-watch.md](../tamper-watch.md) — `watch:` 所指向的路径。
- [events.json](../events.json) — 每个步骤写入的事件,以及代码在哪里追加它们。
