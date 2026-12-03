---
source: doc/team.md
blob: 497426421b221b5bfbc6a438b98435cf370afeb3
---

# Team 模式

*Team 模式——你的派生仓库上的第二天:更多的票、CI,以及把工作发回去的评审*

第 1 章让一张票落地到你的派生仓库,并由你自己的 PR 合并。本章是同一个派生仓库、同一个 home 上的第二天:再来两张票,下一个 PR,PR 在等什么,以及评审要求改动时怎么办。

## 为什么用 team

你的票落地到你自己的分支 `<you>/<machine>`,而 `main` 只通过你选择提交的 PR 才会移动,所以一张有问题的票只是 PR 里的一次 `git revert`,而不是 `main` 上的一个窟窿。

![每张票的尝试是从你的分支 <you>/<machine> 切出的 agent/<n>,不问任何人就合并回去;lingtai pr submit 把你的分支冻结为 <you>/<machine>-pr-<sha7>;只有人合并这个 PR 才会移动 main,之后 main 会被合并回你的分支一次。](img/team-flow.svg)

[查看图的完整尺寸](img/team-flow.svg)。

## 更多的票

从书架上再挑两个故事,让两处改动涉及不同的文件,并为每个故事开一个 issue。每个只运行一次:再运行一次就是再一张票,再一次付费的尝试,即一个实现智能体和一个评审智能体。

```sh
gh issue create -R <you>/chapter-garden --label feature --assignee @me \
  --title "Add the next chapter to <first story>" \
  --body "Find the latest chapter of this story and write one new chapter that continues it. Follow the story's existing language, chapter numbering, and Markdown layout. Keep earlier chapters unchanged."
```

对第二个故事重复一遍。让 `lingtai start` 保持运行,并观察 `lingtai board`,直到两张卡片都进入 **Landed**。如果两张票确实改了同一个文件,会由智能体来解决冲突;第 6 章有详细说明。

## 下一个 PR

```sh
lingtai pr
```

```text
Next PR: 2 ticket(s) landed on <you>/<machine>
```

草稿是项目的下一个 PR,尚未提交。它包含自上一个 PR 冻结以来落地到你分支上的全部内容。像第 1 章那样用 `lingtai pr submit` 提交它;没有任何落地时提交会被拒绝,而被拒绝的提交会让 PR 回到草稿。

## CI 等待

指挥器(conductor)会推送 PR 的分支,并在 GitHub 上打开一个草稿拉取请求。如果你的派生仓库有在 `pull_request` 上运行的工作流,PR 会等待其头部提交上的每一项检查;如果没有,PR 页面会说明没有 CI 步骤。这不需要在配方里写任何东西:`pr.ci.required` 只是缩小哪些检查算数。检查通过后,PR 会补上它的摘要,并在通过的那个头部提交上标记为就绪。运行 `lingtai pr` 来跟踪。

## 再检查一次

因为改动之外的原因而失败的检查,比如不稳定的测试或超时的运行器,不需要新的票。Lingtai 从不重跑工作流,所以先在 GitHub 上重跑失败的作业。然后在看板上该 PR 的页面选择 *Check again*,或者在终端里运行同样的操作:

```sh
lingtai pr retry
```

它会在同一个头部提交上继续观察检查,不会推送任何东西。不先重跑的话,它读到的还是同样的失败结果,然后再次等待。

## 评审要求改动

像评审任何人的 PR 一样,在 GitHub 上评审这个 PR。Lingtai 不会读评审评论,所以单独一条评论不会启动任何事。要把改动发回去,在看板上打开该 PR 的页面并选择 *New pr-fix ticket*:它会打开 GitHub 的新建 issue 表单,带有 `lingtai:pr-fix` 标签(`init` 已经在你的派生仓库上创建了它),并填好标题。写下必须改什么,把 issue 指派给你自己,然后创建。这张票从该 PR 的分支切出,也落地回这个分支,所以修复是同一个 PR 上的又一个提交。PR 保持就绪,不会回到草稿,CI 会在新的头部提交上再次运行。

## 回到草稿

如果这个 PR 是错的,而不是需要修复,就把它发回去:

```sh
lingtai pr back
```

它会在 GitHub 上关闭草稿拉取请求,它的票重新加入草稿,之后与接下来落地的内容一起提交。有步骤正在运行时,它会被拒绝。

## 合并

在 GitHub 上用合并提交来合并这个 PR,绝不要压缩。GitHub 报告 PR 已合并时,Lingtai 就把它标记为 Merged,所以只允许压缩合并的仓库仍然能走完;合并提交则把你分支的历史保留在 `main` 里。随后指挥器会关闭该 PR 的票,并让你的分支追上 `main`。

## 下一章

[写一张票](tickets.md):怎样把一个任务写成智能体能落地的票。同样的一天放在一个不用 GitHub 的检出里,见[不用 GitHub](tutorial/local-team.md)。
