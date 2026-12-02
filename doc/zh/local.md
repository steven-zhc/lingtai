---
source: doc/local.md
blob: f5ab827a3280413ffc6000b4071f3013e01a3ca7
---

# 不用 GitHub

*第 3 章——你机器上的一个检出,没有 GitHub 账号,没有远程仓库*

第 1 章和第 2 章在派生仓库上运行。Lingtai 也能在一个普通的 git 检出上工作,完全不用 GitHub:票用 `lingtai ticket new` 而不是 issue 来创建,工作落地到名为 `lingtai-base` 的分支,检出本身就是它自己的远程,所以哪里都不会打开拉取请求。在你合并之前,没有任何东西会到达 `main`。

## 有什么不同

与派生仓库相比有四处不同。票是 Lingtai 自己日志里由 `lingtai ticket new` 写入的一行,而不是 GitHub issue,所以它从不被指派,也不会创建标签。你的个人分支是 `lingtai-base`,因为没有登录名可以用来命名。提交会把 `lingtai-base` 冻结成它自己的一个分支 `lingtai-base-pr-<sha7>`,并且不打开任何东西。而且 GitHub 上没有拉取请求,所以没有 CI 检查在等它,也没有评审评论能把工作发回去。其余的一切,看板、智能体、评审和花费,都和之前一样。首次查看一个你无法推送的仓库,或者在你另作决定之前要把工作留在一台机器上时,选这种方式。

## 配置

把 Chapter Garden 克隆到它自己的目录,并用 `--local` 注册这个克隆。`init` 会问和第 1 章相同的问题,你的回答也一样。

```sh
git clone https://github.com/steven-zhc/chapter-garden.git chapter-garden-local
lingtai init --local chapter-garden-local
```

项目以它的目录命名,所以新名字能把它和你在第 1、2 章注册的派生仓库区分开:同一个 home 里有两个项目时,`ticket` 和 `pr` 命令会被拒绝,直到你指明其中一个。下面的项目是 `chapter-garden-local`。

## 手动创建一张票

从[书架](https://cg.hczhang.com/en/)上挑一个故事。只运行一次;再运行一次就是再花一次钱的票。

```sh
lingtai ticket new --project chapter-garden-local --title "Add the next chapter to The Sun's Ninth Minute" --label feature \
  --body "Find the latest chapter of this story and write one new chapter that continues it. Follow the story's existing language, chapter numbering, and Markdown layout. Keep earlier chapters unchanged. Done when the new chapter appears on the site."
```

Lingtai 打印出 `created #N` 后再继续。然后运行 `lingtai start`,并在另一个终端里运行 `lingtai board`,和第 1 章一样。评审通过后,卡片在 `lingtai-base` 上进入 **Landed**,还不在 `main` 上。看看落地了什么:

```sh
git -C chapter-garden-local log -1 --stat lingtai-base
git -C chapter-garden-local diff main...lingtai-base
```

要在站点上阅读它,从第二个克隆启动站点,因为 Lingtai 一直在往第一个克隆里落地:

```sh
git clone -b lingtai-base chapter-garden-local garden-preview
(cd garden-preview && npm ci && npm run dev)
```

打开 `http://localhost:4321/en/` 和你挑的那个故事。

## 提交

流程就是第 2 章画的那个,只是你的分支换成 `lingtai-base`。

```sh
lingtai pr submit chapter-garden-local
```

这需要一个正在运行的指挥器,所以让 `lingtai start` 一直开着。它把 `lingtai-base` 冻结在一个提交上,把这个提交推送到它自己的分支,并运行构建。它还会再买一次付费的智能体运行,用来写 PR 的标题和摘要。运行 `lingtai pr chapter-garden-local`,直到 PR 离开 `in-progress`。

```text
PR 1: in-review — lingtai-base-pr-38c5b7e
```

分支名在那一行的末尾:从 `lingtai pr chapter-garden-local` 里复制它,因为重名会加上后缀。你的检出就是远程,所以分支被推送到它里面,哪里都不会打开拉取请求。你把 PR 当作一份 diff 来评审:

```sh
git -C chapter-garden-local diff main...lingtai-base-pr-<sha7>
```

## 合并它

合并 PR 的分支,而不是 `lingtai-base`,后者可能已经带着属于下一个草稿的落地。在 `main` 上用合并提交来做:

```sh
git -C chapter-garden-local switch main
git -C chapter-garden-local merge --no-ff lingtai-base-pr-<sha7>
```

没有 `git push`,因为你检出的 `main` 就是远程的 `main`。之后留在 `main` 上:Lingtai 随后会把 `main` 合并回 `lingtai-base`,而向你已检出的分支推送会被拒绝。绝不要压缩,原因见第 2 章。让 `lingtai start` 保持运行:指挥器会在之后的一次扫描中注意到这次合并,所以运行 `lingtai pr chapter-garden-local`,直到它报告出来。

```text
PR 1: merged by git at 2026-11-24T10:00:00.000Z
```

那一行的意思是 PR 已 Merged,还不是它的票已经关闭。去查这些票本身:

```sh
lingtai ticket list --project chapter-garden-local
```

列表里一张都不剩时,它们就关闭了;如果还有,过一会儿再运行一次。

## 下一章

下一章:[一次尝试如何进行](concepts.md)——一张票从启动到落地之间做了什么。
