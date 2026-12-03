---
source: doc/tutorial/local-solo.md
blob: b09916eb65e3623e90f98296f9390b2911fc6f8b
---

# 本地 + Solo

*教程——这台机器上的一个检出,手动开票,票自己落到 main*

仓库只在这台机器上、也没有别人在里面工作时,选这一篇。票用 `lingtai ticket new` 来开;评审通过后,它直接落到 `main`,不需要任何人批准,票也随之关闭。没有 PR,也没有要你合并的分支。

我们用 [Chapter Garden](https://github.com/steven-zhc/chapter-garden)(一个小说网站):你把它克隆下来,请 Lingtai 给其中一个故事写新的一章,一个智能体写,另一个评审,然后它落到 `main`。

**成本。** 你自己动手的部分大约十分钟。像这样的一张票,通常花 1 到 2 美元,智能体几分钟就做完。用 Claude 或 ChatGPT 订阅的话,占用的是套餐的用量额度,没有额外花费;只有用 API key 才会真的扣钱。

## 开始之前

**Lingtai 需要:** 先按[安装](../install.md)装好 Lingtai,并登录 Claude Code 或 Codex。

**这一篇还需要:** Node.js 26.13.0,用来在网站上看这一章([安装页的附录](../install.md#附录手册里用到的工具))。不需要 GitHub 账号:下面的克隆是匿名的。

这是本地 + Solo 的那一篇。想换一种,回到[教程](index.md)重新选。

## 第 1 步——克隆并配置

```sh
git clone https://github.com/steven-zhc/chapter-garden.git chapter-garden-solo
lingtai init --local chapter-garden-solo
```

项目以目录命名,所以这个项目叫 `chapter-garden-solo`。`init` 先配置这台机器,再添加项目。有四个问题要自己回答,其余都按 Enter 用默认值:

| 问题 | 怎么答 |
|---|---|
| `the most one day may spend, in dollars …` | 输入 `10`。花到这个数,Lingtai 当天就停 |
| `Does anyone else work on this repository?` | 按 ↓ 选到 *Solo — just me: each ticket lands on main by itself*,再按 Enter |
| `the branch this project's recipe governs and merges into` | 输入 `main`。默认的 `lingtai-base` 会让每张票落到 `main` 旁边的另一个分支上 |
| `each change lands on main without anyone approving it — add this project anyway?` | 按 Enter(yes) |

`init` 问要不要设置 Claude Code 的 token 时,选是,并在浏览器里完成登录。

**成功的话,** `init` 最后一行是 `✓ ready`。

## 第 2 步——让检出离开 main

Lingtai 落地一张票,是在这个检出里更新 `main`,而 git 不允许更新一个正被检出的分支。所以在第一次落地之前先离开 `main`:

```sh
git -C chapter-garden-solo switch --detach
```

文件都不变。只有想看落地了什么时才切回去,看完再离开。

## 第 3 步——开一张票

只运行一次;再运行一次就是第二张要花钱的票。

```sh
lingtai ticket new --project chapter-garden-solo --title "Add the next chapter to The Sun's Ninth Minute" --label feature \
  --body "Find the latest chapter of this story and write one new chapter that continues it. Follow the story's existing language, chapter numbering, and Markdown layout. Keep earlier chapters unchanged. Done when the new chapter appears on the site."
```

**成功的话,** Lingtai 打印出 `created #1`。

## 第 4 步——启动

```sh
lingtai start
```

让它一直运行。另开一个终端,运行 `lingtai board`,看板会在浏览器里打开。卡片从 **Queued** 到 **Running**,几分钟后到 **Landed**,这次是在 `main` 上。运行 `lingtai start` 的终端里会写:

```text
#1  Add the next chapter to The Sun's Ninth Minute — admit ✓ … review ✓ proposed ✓ merge ✓ end ✓ · … · landed in 1eb91cf
```

看看落地了什么,并确认票已关闭:

```sh
git -C chapter-garden-solo log --oneline -3 main
lingtai ticket list --project chapter-garden-solo
```

日志最上面一行是合并 `agent/1` 的提交,列表显示 `no open tickets for chapter-garden-solo`。想在网站上读这一章,就在这个检出里运行,照第 2 步说的,仍然离开 `main`(`--detach`):

```sh
cd chapter-garden-solo
git switch --detach main
npm ci
npm run dev
```

打开 `http://localhost:4321/en/`,找到那个故事。

**完成了。**

## Solo 改变了什么

- 每张带类型标签、没有 `lingtai:hold` 的票都会被领走,不需要指派给谁。
- 每张票落到配方里的 `branch.main`(这里是 `main`),落地时关闭。
- 没有 PR:solo 项目里 `lingtai pr submit` 会被拒绝。

## 卡住了?

- **卡片停在 Waiting on you,原因是 `base-checked-out`:** `chapter-garden-solo` 里正检出着 `main`。做一遍第 2 步,再运行 `lingtai approve chapter-garden-solo --issue 1 --note "moved off main"`,落地就会继续。
- **票落到了 `lingtai-base` 上:** 分支那个问题你按了 Enter。把 `~/.lingtai/chapter-garden-solo/recipe.yml` 里的 `branch.main` 改成 `main`,下一张票就落到那里。
- **第一张票一开始就因为缺 token 失败:** 运行 `lingtai token claude`,再看[出错时](../when-it-fails.md)。

## 以后换成 Team

改配方;没有任何东西会自动把项目从一种模式换到另一种。换成 team 的 YAML 见[升级到 0.16](../upgrading-to-0.16.md#4-想切换到-team-的话),各个键见[配方](../recipe.md)。Team 不接受 `take: all` 和 `take: unassigned`;solo 不接受 `branch.personal`。

## 下一章

下一章:[概念](../concepts.md),讲一张票从开始到落地之间做了什么。[Team 模式](../team.md)讲和别人一起工作。
