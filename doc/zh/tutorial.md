---
source: doc/tutorial.md
blob: f73bbef74ef2ed22aae3ed142ff8ca8a4b35c11f
---

# 教程

*教程——派生一个站点,让一张票落地,再把它提交给上游*

我们用 [Chapter Garden](https://github.com/steven-zhc/chapter-garden)(一个小说网站)走一遍真实的 Lingtai 开发:派生(fork)它,开一张票,Lingtai 接手并完成,改动落地,你提交 PR 并合并,最后可以再提交给上游。走完之后,你让智能体写的新章节会出现在 [cg.hczhang.com](https://cg.hczhang.com/en/) 上。

![派生、开票、Lingtai 接手、落地、PR、合并回上游。](img/tutorial-flow-zh.svg)

**成本。** 你自己动手的部分大约十分钟。像本章这样的一张票,通常花 1 到 2 美元,智能体几分钟就做完。**如果你用的是 Claude 或 ChatGPT 的订阅,就没有额外花费**:这个数字是同样的活按 API 计价的估算,实际占用的是你订阅套餐的用量额度。只有用 API key 才会真的按这个数扣钱。不管哪种,第 2 步都会设一个每日上限,到了就停。

## 开始之前

**Lingtai 需要:** 先按[安装](install.md)装好 Lingtai,并登录 Claude Code 或 Codex。

**本章还需要:** GitHub CLI(`gh`),用下面这行登录;以及 Node.js 26.13.0,用来构建 Chapter Garden。两者的安装链接见[安装页的附录](install.md#附录手册里用到的工具)。

```sh
gh auth login --hostname github.com --scopes repo,workflow
```

本章用 GitHub。不想用 GitHub,请看第 3 章[不用 GitHub](local.md)。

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
2. 在你的派生仓库里打开 **Settings**,在 **Features** 下勾上 **Issues**。

**成功的话,** 你的派生仓库页面上写着 *forked from steven-zhc/chapter-garden*,并且有 **Issues** 标签页。

## 第 2 步——配置这台机器

```sh
lingtai init
```

`init` 会一个一个地问问题。本章只有三个要你自己回答,其余的直接按 Enter,用默认值:

| 问题 | 怎么答 |
|---|---|
| 要处理哪个项目 | 选你的派生仓库 `<你的账号>/chapter-garden` |
| 每天最多花多少钱 | 输入 `10`。花到这个数,Lingtai 当天就停 |
| 智能体 | `init` 列出这台机器上已登录的智能体,并给出推荐。两家都登录了的话,推荐一家写代码、另一家评审:不同的模型能发现对方漏掉的问题 |

如果 `init` 打开浏览器让你登录 Claude,把它做完。沙箱里的智能体要用这个 token;跳过的话,第一张票会失败,要再运行 `lingtai token claude`。

**成功的话,** `init` 会正常结束,不会打印红色的 ✗。你的回答都存在这个项目的[配方](recipe.md)里,以后可以改。

## 第 3 步——开一张票

从[书架](https://cg.hczhang.com/en/)上挑一个故事,为它开一个 issue。只开一次:开两次就是两张票,也要付两次钱。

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
2. 把终端标签页里的标题和正文粘进去。
3. 在右栏把 **Assignees** 设成你自己,**Labels** 选 `feature`,然后点 **Create**。

**成功的话,** 这个 issue 开在了**你的**派生仓库上,带着 `feature` 标签,指派给了你。

## 第 4 步——启动

```sh
lingtai start
```

让它一直运行。再开一个终端,运行 `lingtai board`,浏览器里会打开看板。

**会发生什么:** 卡片先在 **Queued**,Lingtai 接手后到 **Running**:实现智能体写这一章,评审智能体再读一遍。评审提出问题时,问题会发回去修改,卡片这时仍在 **Running**。几分钟后,卡片到 **Landed**:

![Landed 中的卡片,在你的分支上,编号 1 到 3。](img/tutorial-board.png)

1. **Landed**:改动已经合进你的分支。
2. **on your branch**:还不在 `main` 上。
3. **1 not in a PR yet**:等你提交 PR。

如果卡片停在 **Waiting on you**,说明 Lingtai 需要你做决定。点开卡片,它会说为什么、可以怎么选。

## 第 5 步——提交并合并你的 PR

`init` 时你选的是 team 模式:每张票落地在你自己的分支上,`main` 只在你合并 PR 时才变。看看下一个 PR 里有什么:

```sh
lingtai pr
```

```text
Next PR: 1 ticket(s) landed on <你的账号>/chapter-garden
  #1 Add the next chapter to The Sun's Ninth Minute
```

提交它。这一步要 `lingtai start` 还在运行:

```sh
lingtai pr submit
```

PR 会在你的派生仓库上打开。在 GitHub 上读一读,然后合并;issue 随之关闭。

**完成了。** 你用 Lingtai 做完了一张票:开票、智能体实现和评审、落地、你审过并合并。第 6 步是可选的。

## 第 6 步(可选)——提交给上游

现在改动已经在你的派生仓库的 `main` 上了。想让它出现在 [cg.hczhang.com](https://cg.hczhang.com/en/) 上,就向上游提一个 PR:

```sh
gh pr create --repo steven-zhc/chapter-garden --head "$(gh api user -q .login):main" \
  --title "Add the next chapter to The Sun's Ninth Minute" --body "Written with Lingtai."
```

这是一个普通的 GitHub PR,Lingtai 不参与。上游合并之后,你的章节就上线了。

## 卡住了?

- **`gh` 说没登录,或者权限不够:** 重新运行*开始之前*里的 `gh auth login`。
- **第一张票一开始就失败,说缺 token:** 运行 `lingtai token claude`,再按[出错的时候](when-it-fails.md)让这张票重来。
- **卡片一直在 Queued:** 检查 issue 是不是开在了你的派生仓库上,有没有 `feature` 标签,是不是指派给了你。

其他情况见[出错的时候](when-it-fails.md)。

## 下一章

本章已经用了 team 模式。下一章[Team 模式](team.md)会讲它的细节:更多的票、CI、评审要求你修改时怎么办。
