---
source: doc/plugins/worktree.md
blob: 6d3c672e7e41e2deb47d92d284010f17feecb670
---

# `worktree:`

| | |
|---|---|
| **作用** | 从 `origin/<base>` 切出这次 pass 所拥有的分支和 worktree。 |
| **写在** | `admit`——唯一做切分的步骤。 |
| **需要** | `worktree.base` 和 `worktree.submodules`,两者都必填。没有默认值。 |
| **拒绝** | 没有 `submodules` 的 `worktree:`,或写在 `admit` 以外的任何步骤。 |
| **注意** | `base:` 只在这里有,别处没有——`merge:` 不声明它,所以一次 pass 切出的是什么、落地到的是什么,不会不一致。 |

给每次 pass 一个用完即弃的分支去工作,从远端的 base 切出,而不是从本地检出碰巧持有的东西切出,这样一张票从已经合并的东西开始,而不是从某个人做了一半的状态开始。

## 它做什么

`packages/actions/src/worktree-action.ts` 里的 `createWorktreeAction` 运行 `provisionWorktree`(`packages/repo/src/worktree.ts`):一个分支 `agent/<n>`,以及从 `origin/<base>` 切出的一个 git worktree。它不做别的——不安装,不认领。**在 `admit` 什么都不声明,运行的是同一个动作**,基于 recipe 的 base 和 submodules,所以这个键是用来改这些值的,不是用来打开切分的。

`repo.base` 和 `repo.submodules` 是同样两项设置的 v1 写法,recipe 可以写其中任何一种。`settings.ts` 里的 `baseOf` 和 `submodulesOf` 是唯一知道文件用了哪种写法的地方;合并通道、`lingtai doctor`、`lingtai add` 和看板问的都是它们。

## 可以声明在哪里

`worktreePlugin.at` 是 `{ admit }`。一次 pass 在任何东西被认领、被写入之前就先切好一个分支,之后的每一步都在这次切分造出的东西里工作——所以放在 spine 更靠下位置的 `worktree:` 会在一个已经写好的变更脚下挪动地面,而放在 `admit` 之前的则会在 item 还在队列里时就索要一棵树。

## 参数

| 字段 | 类型 | 必填 | 含义 |
|---|---|---|---|
| `name` | string | 是 | 这个步骤的裁决用它来指称这个动作。 |
| `worktree.base` | string | 是 | 工作从它切出、也落地到它的分支——`origin/<base>`,绝不是本地状态。 |
| `worktree.submodules` | boolean | **是,没有默认值** | 这棵树是否带上它的 submodule。`git worktree add` 会让它们留空,所以一个引入了其中之一的测试会以看起来像是 agent 的错的方式失败。有意写明。 |

## 示例

```yaml
# this repository's own settings, from .lingtai/config.yaml (`repo:` — the v1 spelling)
admit:
  - name: cut
    worktree:
      base: main
      submodules: false
```

```yaml
# a repository with a vendored submodule that its tests import
admit:
  - name: cut
    worktree:
      base: main
      submodules: true
```

```yaml
# a repository that lands on a long-lived branch rather than main
admit:
  - name: cut the branch
    worktree:
      base: develop
      submodules: false
```

第一个是 `repo: { base: main, submodules: false }` 解析之后的形状;其余的区别在于它们决定了什么——磁盘上有什么,以及 `origin/…` 指什么。

## 它拒绝什么

```yaml
admit:
  - name: cut
    worktree:
      base: main
```

> `steps.admit.0.worktree.submodules`: … its "worktree" field is not what
> "worktree" accepts: Invalid input: expected boolean, received undefined.

在任何其他步骤:*`worktree:` does not implement `implement` — it serves
`admit`: … a `worktree:` further down the spine would move the ground under a
change already written*。两者都发生在 recipe 解析时——在有 worktree 之前,在有 agent 之前,在花任何钱之前。

## 相关

- [`plugins/index.md`](index.md)——所有插件,以及各自服务哪个步骤。
- [writing-a-plugin.md](../writing-a-plugin.md)——编写一个插件,而不是声明一个。
- [reference.md](../reference.md)——每一个 recipe 键,包括 `repo:`。
