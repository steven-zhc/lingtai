---
source: doc/seeds.md
blob: 06f3e5f95acd3efbdbeb70a754106158b215eb5f
---

# 种子

*`given:` 行如何得到它需要的数据:种子是什么,怎么写,怎么试*

用例里的 `given:` 行点名一个还不存在的状态。种子就是把它做出来的东西。

## 种子是什么

种子是一个带 `SEED.md` 的文件夹。模型读它的正文,在沙箱里的 shell 中一条一条地执行其中要求的命令,直到应用处于 `given:` 行描述的状态。`given:` 在用例里的位置见[验收](acceptance.md)一章。

**一种数据一个种子,新的状态是新的参数。** 做项目的种子接收项目名,而不是每个项目一个种子。

## 逐行读一个 SEED.md

这是 `e2e/seeds/` 下随附的 `project` 种子:

```markdown
---
name: project
description: A registered team project with no PRs.
needs: []
params:
  project: the project's name, for example demo
---

Run this from this directory, once, with the project's name:

    node make.ts --project demo

It registers the project and writes its recipe under `LINGTAI_HOME`. A refusal exits 2 with a usage line; read it
and run again with the flag it names. Seeds are not idempotent: a project that already exists is not made twice.

taken-if: node taken.ts --project {param:project}
```

前置部分有四个键。`name` 是文件夹名。`description` 是模型在多个种子之间做选择时读的。`params` 写明会变化的东西,每个配一句话说明。`needs` 列出必须先跑的种子。

正文是模型照着做的内容。最后一行说明 Lingtai 怎样知道种子做成了:`taken-if: <命令>` 以退出码 0 为成功;`taken-when: <页面上看到什么>` 由模型在浏览器里看页面,回答是或否。两行都没有时,模型说完成且最后一条命令退出码为 0,就算做成。随附的种子只用 `taken-if:`。

## 为什么 taken-if 要写出它的参数

**种子不是幂等的。** 对 `demo` 把 `make.ts` 跑两遍会失败,所以 Lingtai 先问一句。

`taken-if:` 在种子之前和之后各跑一次。之前:已满足,则跳过种子。之后:未满足,则种子没有做成。

设想两条 `given:` 行,先是项目 `demo`,再是项目 `shop`。对 `shop` 的检查回答*未满足*,于是种子运行。若检查忽略参数,比如问*有没有任何项目注册过*,就会因为 `demo` 留下的东西回答*已满足*,第二行便为一个并不存在的状态而被跳过。

所以检查要写出它的参数,如上面的 `{param:project}`。有参数的种子,如果 `taken-if:` 一个参数也没写,就总是运行,只在运行之后检查,因为不说明是哪个状态的检查,无法说明这一个是否存在。没有参数的种子和其他种子一样,先检查。

## needs 与链

`ticket` 需要 `project`,`attempt` 需要 `ticket`。`given:` 行点名最底层的种子 `attempt`,Lingtai 从最顶层开始运行整条链。先由一次模型调用选出每个种子的参数,并在任何东西运行之前把链打印出来:

```
chain: project → ticket → attempt
```

`needs` 里点名的每个种子都必须以 `taken-if:` 结尾:以 `taken-when:` 结尾或没有检查的父级,会在任何东西运行之前被拒绝,因为它的状态必须不靠模型就能检查。随后每个种子按自己的检查,被执行或被跳过。种子从不制造它父级的数据。`ticket` 的正文说,项目未注册时它以 2 退出并点出 `project`:项目从不在这里创建。

## 写一个

手写,或用 `lingtai seed write "<一句话>"`。由智能体用 `write-seed` 技能在 `seed/<name>` 分支上写,每一轮之后 Lingtai 都试一遍。然后用 `lingtai seed merge <name>` 合并分支,或用 `lingtai seed drop <name>` 删掉它。

动笔之前先看。`lingtai seed list` 列出所有种子和参数,`lingtai seed show <name>` 打印一个。如果已有种子做这种数据,就给它加一个参数。命令见[命令行指南](cli.md#lingtai-seed)。

## 试一个

`lingtai seed run "<一句话>"` 启动一个全新的环境,运行整条链,并逐个种子说明已执行还是已跳过。它让应用停在那个状态,直到你按 Ctrl+C,你可以打开看。`--name <seed>` 直接指定种子,省去选种子的那次模型调用。每条命令及其完整输出都在 `seeds.log` 里。环境就是 [`verify:`](plugins/verify.md) 里的那个。

## 种子没有做成时

在用例里它是红的,和别的红一样会换来一轮修复。在 `lingtai seed run` 里,应用保持运行供你查看,停止之后退出码为 1。

种子在沙箱里运行,见[安全](safety.md)。

## 下一章

[安全](safety.md)
