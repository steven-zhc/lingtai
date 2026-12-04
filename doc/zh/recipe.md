---
source: doc/recipe.md
blob: 33707e567c4a1962b68fdad5267050ffe43cd726
---

# 配方

*阅读并修改你的配方*

教程里的 `lingtai init` 写下了一个文件,即项目的 **recipe**(配方)。对这个项目来说,一次尝试要做什么,全由它说了算:哪个智能体写改动,用什么检查它,以及落地之前是否要有人批准。

## 它在哪里

`$LINGTAI_HOME/<project>/recipe.yml`,`LINGTAI_HOME` 默认是 `~/.lingtai`,所以 Chapter Garden 的配方在 `~/.lingtai/chapter-garden/recipe.yml`。

它**在你的仓库之外**,所以对它的修改从不出现在 diff 里。这不是沙箱:智能体以你的用户身份拥有文件访问权限,所以别让票去要求智能体编辑它。你可以手动编辑它。项目的日志(`prj-{project}`)记录了 Lingtai 读到的每个版本以及是谁做的;手动编辑会在下一次有东西读取该文件时被记录,所以两次读取之间保存两次只会留下第二次,而模式(schema)拒绝的文本哪里都不会记录。**没有任何东西会根据日志写回这个文件**:如果它不见了,尝试就会停下,直到你把它放回去。

## 一个选择会变成什么

一次尝试有十个固定的步骤:`claim`、`admit`、`prepared`、`design`、`implement`、`build`、`review`、`proposed`、`merge`、`end`。这些步骤是同一个块。

| 你的选择 | 写在哪里 | 在哪个步骤起作用 |
|---|---|---|
| solo 还是 team,以及用哪些分支 | `mode`、`branch.main`、`branch.personal` | `admit` 从落地分支切出,`merge` 落地到它上面 |
| 接手谁的票 | `source.assignee` 下的 `take` | `claim` |
| 哪个智能体,以及它可以花多少 | `implement` 条目上的 `agent:`;`runtime.limits` | `implement` |
| 如何让一个 worktree 准备就绪 | `steps.prepared` | `prepared` |
| 评审之前必须通过什么 | `steps.build` | `build` |
| 谁来冷读 diff | `steps.review` | `review` |
| 落地是否要有人批准 | `steps.proposed` | `proposed` |

`mode` 是 `solo` 或 `team`,没有写明 mode 的配方就是 solo;[team.md](team.md)说明了 team 改变了什么。

## 一个节选

这是 `init` 在[继续深入](tutorial-more.md)中写下的配方,只保留了这里讨论的键。它是一份完整的配方:

```yaml
version: 2

branch:
  main: main

repo:
  remote: git@github.com:you/chapter-garden.git

env:
  plantAt: .env.local

runtime:
  agent: claude-code

steps:
  implement:
    - name: write the change
      agent: claude-code
      prompt: ''
  review:
    - name: review
      agent: claude-code
      prompt: ''
  prepared:
    - name: install
      run: npm ci
  build:
    - name: check
      run: npm run check
    - name: build
      run: npm run build
  proposed:
    - name: hold every attempt
      human: Land this? The setup was answered 'hold'.

source:
  tickets: db
  kinds:
    - bug
    - feature
    - documentation
```

要切换实现者,就改 `implement` 条目上的 `agent:`。写在那里的 `agent:` 优先;`runtime.agent` 只是在 `implement` 为空时内置实现者所用的值。

`runtime.limits` 不存在,这没有问题:省略的键取默认值,`lingtai doctor` 会打印每个值,并标注 `← default` 或它来自哪个文件。具体数值见[参考](reference.md)。

## 已声明,或取默认

你没写的步骤不会被跳过。`[]` 和省略这个键是一回事,没有声明任何内容的步骤会运行它内置的默认行为:

| 步骤 | 没有声明任何内容时 |
|---|---|
| `claim` | 队列取走一张票 |
| `admit` | 从落地分支切出分支和 worktree |
| `implement` | 一个智能体,用 `runtime.agent` |
| `merge` | 把分支落地到落地分支上 |
| 其余六个 | 什么都不运行 |

- **在某个步骤写下任何内容,都会取代它的默认行为,而不是在其上追加。**在 `merge:` 下写一个本想当作额外检查的 `run:`,同时也意味着落地不再发生。
- **`merge: []` 不会阻止落地。**让一次尝试停下来等人的,是 `proposed:` 下的 `human:`,也就是落地之前的那一步。

所以这个文件回答两个问题。评审之前有没有东西检查 diff?看 `steps.build`。落地是否要有人批准?看 `steps.proposed`;那里没有 `human:`,通过评审的尝试就会无人值守地落地。

## 做一处改动:加一个 hold

假设你的配方在 `proposed:` 下没有 `human:`,而你想批准每一次落地。在那里加一个条目:

```yaml
  proposed:
    - name: approve before landing
      human: Land this?
```

然后问一问 [`lingtai doctor`](cli.md),这个文件是否仍能解析:

```sh
lingtai doctor
```

项目那一行写着 `✓ recipe: chapter-garden`,后面跟着解析后配方的一个短哈希。文件一变,哈希就变,所以看到一个不同的哈希,就说明这次编辑被读到了。doctor 证明的是文件合法,而不是落地被拦住了;再看一遍 `steps.proposed`。

可以预料到的错误,是把同样的 `human:` 放到 `merge:` 下。doctor 会在同一行拒绝它:

```text
✗     recipe: chapter-garden
      …/chapter-garden/recipe.yml is not valid: steps.merge.0: the "ask first"
      action is a "human" at the "merge" step, and `human:` does not implement
      `merge` — it serves `proposed`: `merge` may not reach a person, …
```

`human:` 只服务于 `proposed`,别的步骤都不行。运行中的 daemon 会在下一次尝试时重新读取该文件,所以编辑无需重启就会生效,而且两个方向都一样:删掉一个 hold,下一次尝试就可能无人值守地落地。

### 用你自己的仓库?

setup 会针对仓库根目录的技术栈建议安装和构建命令:Node、Python、Go、Java 或 Rust。只有 `requirements.txt` 的 Python 项目,得到的是一条让你自己输入安装命令的提示,而不是一个建议。

## 分诊

`triage:` 指定由哪个智能体来读规则回答不了的 hold,比如太大的票。新项目的配方自带这一块:实现智能体是 claude-code 时,setup 写入 `triage: { agent: claude-code }`;是 codex 时写入 `triage: { agent: codex, tools: full }`,此时分诊用 Codex CLI 自己的登录、带工具运行,不需要另配 API 密钥。无法分诊的实现智能体(copilot、antigravity)在 `claude-code` 已登录时用它,否则不写 `triage:`,并在 setup 的摘要里说明。限额不会写入,使用默认值(40 轮、5 分钟、每次 $0.50)。

删掉这一块即可关闭分诊;之后每个 hold 都等你处理。已有的配方不会被补上这一块。

## 其余所有的键

[插件](plugins/index.md)列出了每个键以及它可以写在哪里;`sandbox:` 不是插件,见[安全](safety.md)。

## 下一章

[检查与花费](checks-and-spend.md)
