---
source: doc/tutorial/github-solo.md
blob: d485619c8d3edb530ebb4ebb101729d8ef1f7e83
---

# GitHub + Solo

*教程——派生一个站点,开一个 issue,它自己落到 main*

仓库在 GitHub 上、也没有别人在里面工作时,选这一篇:每张票自己落到 `main`。我们用 [Chapter Garden](https://github.com/steven-zhc/chapter-garden)(一个小说网站):你派生它,请 Lingtai 给其中一个故事写新的一章。

<!-- site: callout -->
**成本。** 你自己动手的部分大约十分钟。像这样的一张票,通常花 1 到 2 美元,智能体几分钟就做完。用 Claude 或 ChatGPT 订阅的话,占用的是套餐的用量额度;只有用 API key 才会真的扣钱。

## Solo 改变了什么

<!-- site: panel -->
- 每个带类型标签、没有 `lingtai:hold` 的 issue 都会被领走,不需要指派给谁。
- 每张票评审通过后落到配方里的 `branch.main`(你的派生仓库的默认分支),不需要任何人批准;落地时关闭 issue。
- 没有 PR 这一步:solo 项目里 `lingtai pr submit` 会被拒绝。

以后想换成 Team,就改配方:没有任何东西会自动换模式。YAML 见[升级到 0.16](../upgrading-to-0.16.md#4-想切换到-team-的话),各个键见[配方](../recipe.md)。Team 不接受 `take: all` 和 `take: unassigned`;solo 不接受 `branch.personal`。

## 开始之前

**Lingtai 需要:** 先按[安装](../install.md)装好 Lingtai,并登录 Claude Code 或 Codex。

**这一篇还需要:** GitHub CLI(`gh`),用下面这行登录;以及 Node.js 26.13.0,用来构建 Chapter Garden。两者的安装链接见[安装页的附录](../install.md#附录手册里用到的工具)。即使 GitHub 上的步骤你在网页上做,也需要 `gh`:Lingtai 通过它的登录访问 GitHub。

```sh
gh auth login --hostname github.com --scopes repo,workflow
```

别的做法更适合你?回到[教程](index.md)另选一篇。

## 第 1 步——派生 Chapter Garden

**终端**

```sh
# 把 Chapter Garden 派生到你的 GitHub 账号下,不用克隆到本地
gh repo fork steven-zhc/chapter-garden --clone=false

# 派生仓库默认关闭 Issues,把它打开。Lingtai 要从这里领票
gh repo edit "$(gh api user -q .login)/chapter-garden" --enable-issues
```

**成功的话,** `gh repo view "$(gh api user -q .login)/chapter-garden"` 显示的是你自己账号下的仓库。

**GitHub 网页**

1. 打开 [steven-zhc/chapter-garden](https://github.com/steven-zhc/chapter-garden),点 **Fork**,再点 **Create fork**。

   ![steven-zhc/chapter-garden 页面上的 Fork 按钮。](../img/tutorial-web-fork.png "screenshot")

   ![Create a new fork 页,所有者是你的账号,再点 Create fork。](../img/tutorial-web-create-fork.png "screenshot")

2. 在你的派生仓库里打开 **Settings**,在 **Features** 下勾上 **Issues**。

   ![派生仓库设置的 Features 下,勾上了 Issues。](../img/tutorial-web-enable-issues.png "screenshot")

**成功的话,** 你的派生仓库页面上写着 *forked from steven-zhc/chapter-garden*,并且有 **Issues** 标签页。

## 第 2 步——配置这台机器

```sh
lingtai init --github "$(gh api user -q .login)/chapter-garden"
```

`init` 先配置这台机器,再把你的派生仓库加成一个项目,并建好 Lingtai 要读的标签。下面这些问题照表回答,其余的直接按 Enter,用默认值:

<!-- site: keytable -->
| 问题 | 怎么答 |
|---|---|
| `the most one day may spend, in dollars …` | 输入 `10`。花到这个数,Lingtai 当天就停 |
| `Does anyone else work on this repository?` | 按 ↓ 选到 *Solo — just me: each ticket lands on main by itself*,再按 Enter |
| `each change lands on main without anyone approving it — add this project anyway?` | 按 Enter(yes) |

`init` 问要不要设置 Claude Code 的 token 时,选 yes,并在浏览器里完成登录。沙箱里的智能体用的就是这个 token;跳过的话,第一张票会失败,直到你运行 `lingtai token claude`。

**成功的话,** `init` 最后一行是 `✓ ready`。每个回答以后都可以在项目的[配方](../recipe.md)里改。

## 第 3 步——开一张票

这个 issue 要求写新的一章,带 `init` 在你的派生仓库上建好的 `feature` 标签。solo 项目会领走每个带类型标签的 issue,所以不用指派给谁。只开一次;再开一个,就是再付一张票的钱。

**终端**

```sh
gh issue create -R "$(gh api user -q .login)/chapter-garden" --label feature \
  --title "Add the next chapter to The Sun's Ninth Minute" \
  --body "Find the latest chapter of this story and write one new chapter that continues it. Follow the story's existing language, chapter numbering, and Markdown layout. Keep earlier chapters unchanged. Done when the new chapter appears on the site."
```

**成功的话,** `gh` 会打印出一个指向**你的**派生仓库的 issue 链接。

**GitHub 网页**

1. 在你的派生仓库里打开 **Issues → New issue**。

   ![派生仓库 Issues 页上的 New issue。](../img/tutorial-web-new-issue.png "screenshot")

2. 填上标题和描述:

   标题:

   ```text
   Add the next chapter to The Sun's Ninth Minute
   ```

   描述:

   ```text
   Find the latest chapter of this story and write one new chapter that
   continues it. Follow the story's existing language, chapter numbering,
   and Markdown layout. Keep earlier chapters unchanged. Done when the new
   chapter appears on the site.
   ```

3. 在右栏把 **Labels** 选成 `feature`,然后点 **Create**。

**成功的话,** 这个 issue 开在了**你的**派生仓库上,带着 `feature` 标签。

## 第 4 步——启动

```sh
lingtai start
```

这条命令启动 conductor,由它领票、运行智能体。让它一直运行,另开一个终端打开看板:

```sh
lingtai board
```

卡片从 **Queued** 到 **Running**:一个智能体写这一章,另一个评审;评审提出的问题会发回去修改,卡片这时仍在 **Running**。几分钟后它到 **Landed**:Lingtai 已把改动合并进你的派生仓库的 `main` 并推送上去。

**成功的话,** 你的派生仓库 `main` 上最新的提交是合并 `agent/1` 的提交,issue 已关闭。

## 第 5 步(可选)——提交给上游

想让这一章出现在 [cg.hczhang.com](https://cg.hczhang.com/en/) 上,就向上游提一个 PR:

```sh
gh pr create --repo steven-zhc/chapter-garden --head "$(gh api user -q .login):main" \
  --title "Add the next chapter to The Sun's Ninth Minute" --body "Written with Lingtai."
```

这是一个普通的 GitHub PR,Lingtai 不参与。上游合并之后,你的章节就上线了。

**完成了。** 一张票,智能体实现和评审,自己落到 `main`。

## 卡住了?

<!-- site: cards -->
- **卡片停在 Waiting on you。** Lingtai 需要你做决定。点开卡片,它会说为什么、可以怎么选。
- **第一张票一开始就失败,说缺 token。** 运行 `lingtai token claude`,再按[出错的时候](../when-it-fails.md)让这张票重来。
- **`gh` 说没登录,或者权限不够。** 重新运行*开始之前*里的 `gh auth login`。
- **卡片一直在 Queued。** 检查 issue 是不是开在了你的派生仓库上,有没有 `feature` 标签。

其他情况见[出错的时候](../when-it-fails.md)。

## 下一章

[概念](../concepts.md)讲一张票从开始到落地之间做了什么。[Team 模式](../team.md)讲和别人一起工作。
