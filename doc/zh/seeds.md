---
source: doc/seeds.md
blob: 722332676f8356bcebd2b650c2c9e2fbf7a89758
---

# 种子

*用一句话造出测试需要的数据*

端到端测试最难写的部分,往往不是测试本身,而是测试之前的数据。[用例](acceptance.md)里的页面要显示"一笔退了款的订单",库里就得先有书店、有书、有那笔订单,而且彼此对得上。

常见的做法都是代码:fixture、factory、一份 SQL 导出。它们和应用一起演变,却没人维护,读起来也看不出造的是什么。

Lingtai 用自然语言描述数据。

## 一种数据,一个种子

种子是一个带 `SEED.md` 的文件夹,说清三件事:它造哪一种数据,怎么造,怎么确认造成了。

```markdown
---
name: store
description: A bookstore with its name and no books yet.
needs: []
params:
  store: the store's name, for example corner
---

Run this from this directory, once, with the store's name:

    node make.ts --store corner

It creates the store through the app's admin API. A refusal exits 2 with a usage line; read it
and run again with the flag it names. Seeds are not idempotent: a store that already exists is not made twice.

taken-if: node taken.ts --store {param:store}
```

- `description` 是一句话说明。Lingtai 用它从所有种子里挑出合适的那个。
- `params` 写会变化的东西,每个配一句说明。**新的状态是一个新参数,不是一个新种子**:造书店的种子接收书店名,而不是每家书店各写一个种子。
- 正文是给模型看的做法。模型在沙箱里的 shell 中照着一条条执行。正文里写什么命令都行,所以项目已有的 factory、脚本或 API 可以直接拿来用:种子把它们组织起来,不替换它们。
- 最后一行 `taken-if:` 是一条命令,退出码为 0 就说明数据已经在了。

## 种子连起来,就是数据模型

`needs:` 写一个种子依赖哪些种子:`book` 需要 `store`,`order` 需要 `book`。所有种子连起来,就是被测应用的数据模型,而且这个模型是能执行的。

![一句 given 点名种子 order;needs 把 store、book、order 连成数据模型,每个种子从上往下只造自己那一层。](img/seeds-chain-zh.svg)

用例里写一句:

```
given: order —— a store whose book has an order that was refunded
```

Lingtai 找到最底层的种子 `order`,顺着 `needs` 往上走到最顶层,先用一次模型调用定下整条链上每个种子的参数,在任何东西运行之前把链打印出来:

```
chain: store → book → order
```

然后从上往下,每个种子各跑自己的检查:数据已经在了就跳过,没有就造。一个种子从不替它的上一层造数据。比如 `book` 发现书店还不存在,就以 2 退出并点出 `store`,书店从不在这里顺手建起来。

## 为什么检查要写出参数

**种子不是幂等的。** 对 `corner` 把 `make.ts` 跑两遍会失败,所以 Lingtai 在造之前先问一句"已经有了吗",造之后再问一句"现在有了吗"。

检查必须问的是这一个状态。设想先造书店 `corner`,再造书店 `harbor`。如果检查只问"有没有任何书店",轮到 `harbor` 时它会因为 `corner` 回答"有了",于是 `harbor` 就被跳过了。所以 `taken-if:` 要写出它的参数,像上面的 `{param:store}`。带参数的种子,如果检查一个参数都没写,就总是运行,只在运行之后检查。

被别的种子在 `needs:` 里依赖的种子,必须用 `taken-if:` 结尾,因为它的状态得不靠模型就能检查。不被依赖的种子也可以用 `taken-when:`,写页面上该看到什么,由模型看页面回答是或否。

## 写一个,试一个

动笔之前先看:`lingtai seed list` 列出所有种子和参数,`lingtai seed show <name>` 打印一个。已经有种子造这种数据,就给它加一个参数。

自己写,或者交给智能体:`lingtai seed write "<一句话>"` 在 `seed/<name>` 分支上写,每写一轮 Lingtai 就试一遍。满意了用 `lingtai seed merge <name>` 合并,不要了用 `lingtai seed drop <name>`。

`lingtai seed run "<一句话>"` 不经过流水线,启动一个全新的环境,跑完整条链,逐个种子说明是造了还是跳过,然后让应用停在那个状态,直到你按 Ctrl+C。你可以打开浏览器看,或者对它运行 `lingtai verify run`。`--name <seed>` 直接指定种子,省掉挑种子的那次模型调用。每条命令和它的完整输出都在 `seeds.log` 里。环境就是 [`verify:`](plugins/verify.md) 里的那个。

## 没造成时

在用例里,种子没造成就是红,和别的红一样换来一个修复轮。在 `lingtai seed run` 里,应用保持运行供你查看,停下之后退出码为 1。

种子在沙箱里运行,见[安全](safety.md)。命令的全部选项见[命令行指南](cli.md#lingtai-seed)。

## 下一章

[安全](safety.md)
