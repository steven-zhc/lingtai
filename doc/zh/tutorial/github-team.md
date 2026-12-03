---
source: doc/tutorial/github-team.md
blob: 74dbb843c2a4dfbb5df595ea6e4c18a4bafbd077
---

# GitHub + Team

*教程——派生一个站点,让一张票落地,再把它提交给上游*

我们用 [Chapter Garden](https://github.com/steven-zhc/chapter-garden)(一个小说网站):派生(fork)它并开一张票,Lingtai 完成它,你合并 PR,还可以再提交给上游。走完之后,你让智能体写的新章节会出现在 [cg.hczhang.com](https://cg.hczhang.com/en/) 上。

![派生、开票、Lingtai 接手、落地、PR、合并回上游。](../img/tutorial-flow-zh.svg)

**成本。** 你自己动手的部分大约十分钟。像本章这样的一张票,通常花 1 到 2 美元,智能体几分钟就做完。用 Claude 或 ChatGPT 订阅的话,占用的是套餐的用量额度;只有用 API key 才会真的扣钱。

## 开始之前

**Lingtai 需要:** 先按[安装](../install.md)装好 Lingtai,并登录 Claude Code 或 Codex。

**本章还需要:** GitHub CLI(`gh`),用下面这行登录;以及 Node.js 26.13.0,用来构建 Chapter Garden。两者的安装链接见[安装页的附录](../install.md#附录手册里用到的工具)。即使 GitHub 上的步骤你在网页上做,也需要 `gh`:Lingtai 通过它的登录访问 GitHub。

```sh
gh auth login --hostname github.com --scopes repo,workflow
```

这一篇是 GitHub + Team 的做法。想用别的,回到[教程](index.md)另选一篇。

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

![派生仓库的页面:forked from steven-zhc/chapter-garden,有 Issues 标签页。](../img/tutorial-web-forked.png "screenshot")

## 第 2 步——配置这台机器

```sh
lingtai init --github "$(gh api user -q .login)/chapter-garden"
```

`init` 先配置这台机器,再把你的派生仓库加成一个项目,并建好 Lingtai 要读的标签。它的问题里有三个要你看一下,其余的直接按 Enter,用默认值:

| 问题 | 怎么答 |
|---|---|
| `the most one day may spend, in dollars …` | 输入 `10`。花到这个数,Lingtai 当天就停 |
| `use this setup?` | 按 Enter。它用这台机器上已登录的智能体;有两个时,一个实现、另一个评审 |
| `<login>/<machine> does not exist. Make it from origin/main and push it?` | 按 Enter(yes)。这是你自己的分支,票落在这里 |

**成功的话,** `init` 最后一行是 `✓ ready`。你的回答都存在这个项目的[配方](../recipe.md)里,以后可以改。

![init 结束后的终端:chapter-garden added、它找到的智能体,然后是 ready。](../img/tutorial-init-done.png "screenshot")

`init` 问要不要设置 Claude Code 的 token 时,选 yes,并在浏览器里完成登录。沙箱里的智能体要用这个 token;跳过的话,第一张票会失败,要再运行 `lingtai token claude`。

![浏览器里 Claude 请你授权登录的页面。](../img/tutorial-init-claude-login.png "screenshot")

## 第 3 步——开一张票

我们开一张票,要求给一个故事添加新的一章。它带的 `feature` 标签是第 2 步在你的派生仓库上建的。只建一次;再建一个 issue,就是再付一张票的钱。

**终端**

```sh
gh issue create -R "$(gh api user -q .login)/chapter-garden" \
  --label feature --assignee @me \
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

3. 在右栏把 **Assignees** 设成你自己,**Labels** 选 `feature`,然后点 **Create**。

   ![填好的表单,指派给你,带 feature 标签。](../img/tutorial-web-issue-form.png "screenshot")

**成功的话,** 这个 issue 开在了**你的**派生仓库上,带着 `feature` 标签,指派给了你。

![开在派生仓库上的 issue,指派给你,带 feature 标签。](../img/tutorial-web-issue-created.png "screenshot")

## 第 4 步——启动

```sh
lingtai start
```

这条命令启动 conductor,由它领票、运行智能体。让它一直运行。另开一个终端,打开看板:

```sh
lingtai board
```

**会发生什么:** 卡片先在 **Queued**,Lingtai 接手后到 **Running**:实现智能体写这一章,评审智能体再读一遍。评审提出问题时,问题会发回去修改,卡片这时仍在 **Running**。几分钟后,卡片到 **Landed**:

![Landed 中的卡片,在你的分支上,编号 1 到 3。](../img/tutorial-board.png)

1. **Landed**:改动已经合进你的分支。
2. **on your branch**:还不在 `main` 上。
3. **1 not in a PR yet**:等你提交 PR。

如果卡片停在 **Waiting on you**,说明 Lingtai 需要你做决定。点开卡片,它会说为什么、可以怎么选。

## 第 5 步——提交并合并你的 PR

这个项目是 team 模式,也就是 `init` 建议的那种:每张票落地在你自己的分支上,`main` 只在你合并 PR 时才变。看看下一个 PR 里有什么:

```sh
lingtai pr
```

```text
Next PR: 1 ticket(s) landed on <你的账号>/<机器名>
  #1 Add the next chapter to The Sun's Ninth Minute
```

提交它。这一步要 `lingtai start` 还在运行:

```sh
lingtai pr submit
```

这一步还会多花一次付费的智能体运行,由它写 PR 的标题和摘要。PR 会在你的派生仓库上打开。在 GitHub 上读一读,然后合并;issue 随之关闭。

**完成了。** 一张票,智能体实现和评审,你来合并。第 6 步是可选的。

## 第 6 步(可选)——提交给上游

现在改动已经在你的派生仓库的 `main` 上了。想让它出现在 [cg.hczhang.com](https://cg.hczhang.com/en/) 上,就向上游提一个 PR:

```sh
gh pr create --repo steven-zhc/chapter-garden --head "$(gh api user -q .login):main" \
  --title "Add the next chapter to The Sun's Ninth Minute" --body "Written with Lingtai."
```

这是一个普通的 GitHub PR,Lingtai 不参与。上游合并之后,你的章节就上线了。

## 卡住了?

- **`gh` 说没登录,或者权限不够:** 重新运行*开始之前*里的 `gh auth login`。
- **第一张票一开始就失败,说缺 token:** 运行 `lingtai token claude`,再按[出错的时候](../when-it-fails.md)让这张票重来。
- **卡片一直在 Queued:** 检查 issue 是不是开在了你的派生仓库上,有没有 `feature` 标签,是不是指派给了你。

其他情况见[出错的时候](../when-it-fails.md)。

## 下一章

下一章:[概念](../concepts.md),讲一张票从开始到落地之间做了什么。第 4 章[Team 模式](../team.md)讲这套流程剩下的部分:更多的票、CI、评审要求你修改时怎么办。
