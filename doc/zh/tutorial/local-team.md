---
source: doc/tutorial/local-team.md
blob: 7860cfbcf51ba0d4143ede72e965f7f5957a82f2
---

# 本地 + Team

*教程——这台机器上的一个检出,手动开票,最后由你自己合并分支*

仓库只在这台机器上、用 Team 模式时,选这一篇:票用 `lingtai ticket new` 来开,而不是 issue;每张票落地到一个叫 `lingtai-base` 的分支,你合并之前,什么都不会进 `main`。我们用 [Chapter Garden](https://github.com/steven-zhc/chapter-garden)(一个小说网站):你把它克隆下来,请 Lingtai 给其中一个故事写新的一章。

<!-- site: callout -->
**成本。** 你自己动手的部分大约十分钟。像这样的一张票,通常花 1 到 2 美元,智能体几分钟就做完。用 Claude 或 ChatGPT 订阅的话,占用的是套餐的用量额度;只有用 API key 才会真的扣钱。

## 开始之前

**Lingtai 需要:** 先按[安装](../install.md)装好 Lingtai,并登录 Claude Code 或 Codex。

**这一篇还需要:** Node.js 26.13.0,用来在网站上看这一章([安装页的附录](../install.md#附录手册里用到的工具))。不需要 GitHub 账号:下面的克隆是匿名的。

别的做法更适合你?回到[教程](index.md)另选一篇。

## 第 1 步——克隆并配置

```sh
git clone https://github.com/steven-zhc/chapter-garden.git chapter-garden-local
lingtai init --local chapter-garden-local
```

项目以目录命名,所以这个项目叫 `chapter-garden-local`。`init` 先配置这台机器,再添加项目。下面这些问题照表回答,其余的直接按 Enter,用默认值:

<!-- site: keytable -->
| 问题 | 怎么答 |
|---|---|
| `the most one day may spend, in dollars …` | 输入 `10`。花到这个数,Lingtai 当天就停 |
| `Does anyone else work on this repository?` | 按 Enter。保持 **Team** |
| `the branch this project's recipe governs and merges into` | 按 Enter。保持 `lingtai-base` |
| `lingtai-base does not exist in … Make it from main?` | 按 Enter(yes) |

`init` 问要不要设置 Claude Code 的 token 时,选 yes,并在浏览器里完成登录。沙箱里的智能体用的就是这个 token;跳过的话,第一张票会失败,直到你运行 `lingtai token claude`。

**成功的话,** `init` 最后一行是 `✓ ready`。每个回答以后都可以在项目的[配方](../recipe.md)里改。

## 第 2 步——开一张票

只开一次;再开一张,就是再付一张票的钱。

```sh
lingtai ticket new --project chapter-garden-local --title "Add the next chapter to The Sun's Ninth Minute" --label feature \
  --body "Find the latest chapter of this story and write one new chapter that continues it. Follow the story's existing language, chapter numbering, and Markdown layout. Keep earlier chapters unchanged. Done when the new chapter appears on the site."
```

**成功的话,** Lingtai 打印出 `created #1`。

## 第 3 步——启动

```sh
lingtai start
```

这条命令启动 conductor,由它领票、运行智能体。让它一直运行,另开一个终端打开看板:

```sh
lingtai board
```

卡片从 **Queued** 到 **Running**,几分钟后到 **Landed**:落在 `lingtai-base` 上,还不在 `main`。再开一个终端,进入你克隆时所在的目录(下面每条 `git -C` 都在那里运行),看看落地了什么:

```sh
git -C chapter-garden-local log -1 --stat lingtai-base
git -C chapter-garden-local diff main...lingtai-base
```

想在网站上读它,就单独开一个终端,因为 `npm run dev` 会一直占着它。用 `--detach` 离开分支,让 `lingtai-base` 空出来给下一次落地:

```sh
cd chapter-garden-local
git switch --detach lingtai-base
npm ci
npm run dev
```

打开 `http://localhost:4321/en/`,找到那个故事。

## 第 4 步——提交

把已经落地的票作为一个 PR 提交,`lingtai start` 要还在运行:

```sh
lingtai pr submit chapter-garden-local
```

它把 `lingtai-base` 冻结在一个提交上,把这个提交推到一个单独的分支,并运行构建。它还会多花一次付费的智能体运行,用来写 PR 的标题和摘要。反复运行 `lingtai pr chapter-garden-local`,直到 PR 离开 `in-progress`。

```text
PR 1: in-review — lingtai-base-pr-38c5b7e
```

那一行最后是分支名:从你自己的输出里复制,因为重名时会加后缀。你的检出就是远程,所以分支被推进它里面,哪里都不会开 PR。你以 diff 的形式审这个 PR:

```sh
git -C chapter-garden-local diff main...lingtai-base-pr-<sha7>
```

## 第 5 步——合并

合并 PR 的分支,而不是 `lingtai-base`:后者可能已经有属于下一个 PR 的落地。在 `main` 上合并,用合并提交:

```sh
git -C chapter-garden-local switch main
git -C chapter-garden-local merge --no-ff lingtai-base-pr-<sha7>
```

不需要 `git push`,因为你检出的 `main` 就是远程的 `main`。之后留在 `main` 上:Lingtai 随后会把 `main` 合并回 `lingtai-base`,而向你已检出的分支推送会被拒绝。不要压缩(squash):Lingtai 靠合并提交认出这个 PR 已合并。`lingtai start` 仍在运行时,反复运行 `lingtai pr chapter-garden-local`,直到它报告合并:

```text
PR 1: merged by git at 2026-11-24T10:00:00.000Z
```

然后确认票已经关闭:

```sh
lingtai ticket list --project chapter-garden-local
```

一张都没列出来,就都关了;如果还有,稍等一下再运行一次。

**完成了。** 一张票,智能体实现和评审,你来合并。

## 卡住了?

<!-- site: cards -->
- **卡片停在 Waiting on you。** Lingtai 需要你做决定。点开卡片,它会说为什么、可以怎么选。
- **第一张票一开始就失败,说缺 token。** 运行 `lingtai token claude`,再按[出错的时候](../when-it-fails.md)让这张票重来。
- **`ticket` 或 `pr` 因为没指明项目被拒绝。** 一个 home 里有两个项目时,要像上面那样加 `--project`(或者把项目作为参数)。

其他情况见[出错的时候](../when-it-fails.md)。

## 下一章

[概念](../concepts.md)讲一张票从开始到落地之间做了什么。第 4 章[Team 模式](../team.md)讲这套流程剩下的部分。那一章是按 GitHub 写的,在这里把你的分支换成 `lingtai-base` 就行。
