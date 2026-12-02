---
source: doc/tutorial.md
blob: b3b4e2b95e1e871427eddfe9dc51ccdddeaeb435
---

# 教程

*教程——派生一个站点,让一张票落地,再把它提交给上游*

在 [Chapter Garden](https://github.com/steven-zhc/chapter-garden)(一个 Astro 站点)上试用 Lingtai,过一遍开源项目里常见的一天:派生(fork)它,让智能体在你的派生仓库上处理一个 issue,合并你自己的拉取请求,再把这个改动提交给上游。

## 开始之前

你需要 Git,已登录的 Claude Code 或 Codex(Copilot 可以一起用,但不能单独评审),Node.js 26.13.0 及 npm,以及已用 `repo` 和 `workflow` 权限登录的 GitHub CLI:

```sh
gh auth login --hostname github.com --scopes repo,workflow
```

见[环境要求](requirements.md)。如果你用的是 GitHub App 而不是 `gh`,请读 [GitHub](github.md);本章使用 `gh`。没有 GitHub 账号就无法跟着本章操作;[不用 GitHub 的项目](local.md)则不需要账号。

## 第 1 步——派生 Chapter Garden

```sh
gh repo fork steven-zhc/chapter-garden --clone
gh repo edit <you>/chapter-garden --enable-issues
```

派生仓库默认关闭 Issues,没有第二行,第 3 步会失败。如果你已经有这个派生仓库,`gh repo fork` 会告诉你,这时再运行一次第二行也无妨。

## 第 2 步——配置这台机器

安装 Lingtai 并注册你的派生仓库。`init` 会问你要处理哪个 GitHub 项目:选你的派生仓库。在模式问题处直接按 Enter,得到一个 **team** 项目;[`solo`](solo.md) 是另一种。

```sh
curl -fsSL https://lingtai.hczhang.com/install.sh | sh
lingtai init
```

开启沙箱时,`init` 会运行一次 `claude setup-token`,并打开浏览器。跳过它,第一张票就会失败,直到你运行 `lingtai token claude`;见[环境要求](requirements.md#tokens-for-a-sandboxed-run)。

如果找不到 `lingtai`,把 `~/.local/bin` 加进 `PATH`。

**唯一要做的选择:实现智能体和评审智能体。** `init` 只会列出这台机器上已登录的智能体,并给出建议:

| 已登录 | 实现智能体 | 评审智能体 |
|---|---|---|
| 只有 Claude Code | Claude Code | Claude Code |
| 只有 Codex | Codex | Codex |
| 两者都有 | Claude Code | Codex |
| Copilot 加另一个 | Copilot 或另一个 | 另一个 |

Copilot 只能作为实现智能体:它不能评审,所以只有 Copilot 的机器会被配置拒绝。除此之外,一个智能体就够了:它先写出改动,再以全新的眼光重读一遍。来自另一家厂商的评审智能体,能多发现一些实现智能体漏掉的问题。

## 第 3 步——开一个 issue

从[书架](https://cg.hczhang.com/en/)上挑一个故事。只运行一次;再运行一次就是再花一次钱的票。

```sh
gh issue create -R <you>/chapter-garden --label feature --assignee @me \
  --title "Add the next chapter to The Sun's Ninth Minute" \
  --body "Find the latest chapter of this story and write one new chapter that continues it. Follow the story's existing language, chapter numbering, and Markdown layout. Keep earlier chapters unchanged. Done when the new chapter appears on the site."
```

## 第 4 步——启动

启动至少要为两次运行付费:实现智能体和评审智能体,用的是上面那些账号。每一条发回给实现智能体的发现,都要花一次裁判运行、再多一次实现智能体运行和再多一次评审智能体运行,因为修复后还要重新评审。

```sh
lingtai start
```

让它一直运行;`Ctrl+C` 会在当前这次尝试结束后停止。在另一个终端里运行 `lingtai board` 来观察。

评审发现问题时,问题会发回给实现智能体,最多六次,每次由裁判(或你)来决定。只有这些轮次用完,或者裁判无法裁定时,卡片才会停在 **Waiting on you**。

评审通过后,卡片进入 **Landed**:

![Landed 中的卡片,在你的分支上,编号 1 到 3。](img/tutorial-board.png)

1. **Landed**:已合并到你的分支。
2. **on your branch**:还不在 `main` 上。
3. **1 not in a PR yet**:等待你的 PR。

想要先逐个批准每次落地,就在 `proposed:` 处声明一个 `human:`;见[配方](recipe.md)。

## 第 5 步——提交并合并你的 PR

`lingtai pr` 会显示下一个 PR 里有什么:

```text
Next PR: 1 ticket(s) landed on <you>/chapter-garden
  #1 Recommend Lingtai: add recommend/lingtai-20261201.md
```

提交它:

```sh
lingtai pr submit
```

```text
✓ chapter-garden submitted — the PR being submitted — in progress, <you>/chapter-garden-pr-22f0f60 frozen at 22f0f60
```

拉取请求会在你的派生仓库上打开,处于待评审状态。在 GitHub 上阅读它并在那里合并;issue 随之关闭。评审中你要求的改动是一个 `lingtai:pr-fix` issue,见 [Team 模式](team.md)。

## 第 6 步——提交给上游

阅读 Chapter Garden 的 [`CONTRIBUTING.md`](https://github.com/steven-zhc/chapter-garden/blob/main/CONTRIBUTING.md),然后自己打开拉取请求:

```sh
gh pr create --repo steven-zhc/chapter-garden --head <you>:main --fill
```

这是一个普通的 GitHub 拉取请求。Lingtai 不会打开它,也不会盯着它。你的 `main` 带着这个改动和两个合并提交,`Merge branch 'agent/N' into HEAD` 和 `Merge pull request #N …`,所以维护者可能会把它压缩(squash)。

## 下一章

下一章:[Team 模式](team.md)——我们推荐的工作方式。
