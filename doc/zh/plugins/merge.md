---
source: doc/plugins/merge.md
blob: 099928714fd7b79665de9eeed4a12650e78d81dd
---

# `merge:`

| | |
|---|---|
| **作用** | 把分支落地到 base 上:在一个用完即弃的 worktree 里把分支合并进 base,然后推送。 |
| **写在** | `merge`——那里的最后一个动作。 |
| **需要** | 除 `name` 外什么都不需要。`merge.strategy` 默认为 `merge-commit`,也是唯一的取值。 |
| **拒绝** | 任何其他 `strategy`、自带的 `base:`、`merge` 以外的任何步骤。 |
| **注意** | 它**只报告,不决定**:被拒绝的落地会转到 `proposed`,在那里买一轮修复。写在它后面的 hold 问的是一次已经完成的合并。 |

在其他所有步骤都通过之后,把一个变更放到 base 上恰好一次——所以落地的就是评审所看的那个东西,而失败的落地是一份带着自身原因的报告,而不是一个合并了一半的 `main`。

## 它做什么

`packages/actions/src/merge-action.ts` 里的 `createMergeAction` 驱动 `integrate`(`packages/repo/src/integrate.ts`):在 base 处切出一个用完即弃的分离 worktree,用 `git merge --no-edit` 把分支合并进去,重新验证结果,然后推送——能快进时就快进。**在 `merge` 什么都不声明,运行的是同一个动作**,基于同一个 base。

一次拒绝会把这条通道自己的 `reason`(`conflict`、`verify-failed`……)和 `detail` 带到 `proposed`。`strategy` 只有一个取值,`merge-commit`。

## 可以声明在哪里

`mergePlugin.at` 是 `{ merge }`:它是 `end` 之前的最后一个步骤,也是唯一改动 base 的步骤,所以通道在那里被读取,一次 pass 只落地一次。**它是那个列表里的最后一个动作**——写在它后面的任何东西都会被拒绝,因为在那里失败的检查,失败的是一个已经在 `main` 上的变更。在 `merge` 上放一个要问人的动作同样会被拒绝:要 hold 就放在 `proposed`,或者带 `--no-merge` 运行。

## 参数

| 字段 | 类型 | 必填 | 含义 |
|---|---|---|---|
| `name` | string | 是 | 每个裁决用它来指称这个动作。 |
| `merge.strategy` | `merge-commit` | 否,默认 `merge-commit` | 分支以什么方式并入。这个枚举由代码决定:代码增加,它才增加。 |

**没有 `base:`。** `base` 写在 `worktree:`(或 `repo.base`)上,再交给通道,所以一次 pass 切出的是什么、落地到的是什么,不会不一致。

## 示例

```yaml
# packages/recipe/unit/edit-mechanism.test.ts — the landing written out
merge:
  - name: land the branch
    merge:
      strategy: merge-commit
```

```yaml
# the default spelled out: `strategy` may be left off
merge:
  - name: land
    merge:
      {}
```

```yaml
# a repository that wants a person to approve first: the hold is at `proposed`, before the lane
proposed:
  - name: approve the merge
    human: "Land this change on main?"
merge:
  - name: land
    merge:
      {}
```

前两个除了写法,没有任何区别,这是有意的——省掉这个键是第三种写法。最后一个才真正决定了点什么。

## 它拒绝什么

```yaml
merge:
  - name: land
    merge:
      strategy: squash
```

> `steps.merge.0.merge.strategy`: … its "merge" field is not what "merge"
> accepts: Invalid input: expected "merge-commit".

写在 `proposed` 上:*`merge:` does not implement `proposed` — it serves `merge`:
`merge` is the last step before `end` and the only one that changes the base …
a lane declared earlier on the spine would put a change on `main` while the steps
after it were still deciding about it.* 这些都发生在 recipe 解析时——在有 worktree 之前,在有 agent 之前,在花任何钱之前。

## 相关

- [`human.md`](human.md)——放在 `proposed`、通道之前的那个 hold。
- [`plugins/index.md`](index.md)——这十四个插件,以及各自服务哪个步骤。
- [writing-a-plugin.md](../writing-a-plugin.md)——编写一个插件,而不是声明一个。
