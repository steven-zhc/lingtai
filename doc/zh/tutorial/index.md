---
source: doc/tutorial/index.md
blob: 8f185e19213fc950c3f99bc0a75310ecb22e1a0a
---

# 教程

*教程——选好你的用法,跟着对应的那一篇,做完第一张票*

Lingtai 怎么用,取决于两个问题。回答完,只看对应的那一篇就够了。

## 两个问题

**1. 代码放在哪?**

<!-- site: pair -->
- **GitHub。** 仓库在 GitHub 上,票就是它的 issue。
- **本地。** 仓库只在这台机器上,不需要 GitHub 账号。票存在 Lingtai 自己的记录里,用 `lingtai ticket` 开。

**2. 还有别人在这个仓库里工作吗?**

两种方式下,每张票都由一个智能体实现、另一个评审,通过才落地。区别只在落到哪个分支。

![Team:票落在你自己的分支上,你合并时 main 才变。Solo:每张票直接落到 main。](../img/tutorial-modes-zh.svg)

<!-- site: pair -->
- **Team。** 每张票先落在你自己的分支上。攒了几张,你一起提交,合并进 `main`:在 GitHub 上那是一个 PR;在本地,是一个由你自己合并的分支。

  *有别人在,或者拿不准,就选它;`lingtai init` 建议的就是它。*

- **Solo。** 每张票通过评审后,直接落到 `main`。

  *只有你自己,就选它。*

以后想换,可以在项目的[配方](../recipe.md)里改。

## 选你的那一篇

| | Team | Solo |
|---|---|---|
| **GitHub** | [GitHub + Team](github-team.md) *推荐* 派生(fork)Chapter Garden,开一个 issue,提交并合并你的第一个 PR。 | [GitHub + Solo](github-solo.md) 同样派生、开 issue;票直接落到 `main`,没有 PR 这一步。 |
| **本地** | [本地 + Team](local-team.md) 克隆到这台机器,用 `lingtai ticket` 开票,最后自己把分支合并进 `main`。 | [本地 + Solo](local-solo.md) 克隆到这台机器,用 `lingtai ticket` 开票,票自己落地。 |

四篇用同一个例子:给 [Chapter Garden](https://github.com/steven-zhc/chapter-garden) 里的一个故事添加新的一章,每篇大约花你十分钟。开始之前,先按[安装](../install.md)装好 Lingtai,并登录 Claude Code 或 Codex。
