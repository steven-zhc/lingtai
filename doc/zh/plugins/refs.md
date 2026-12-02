---
source: doc/plugins/refs.md
blob: 11d8adcb67e52e75930f9198a0850f0a1a4570e1
---

# `refs:`

| | |
|---|---|
| **作用** | 删除一张已落地的票在 `origin` 上留下的 `agent/<n>-attempt-<k>` 历史 ref。 |
| **写在** | `end`。 |
| **需要** | `refs: true`。`branch` 默认为 `false`;`when` 是 `landed`,也是唯一的取值。 |
| **拒绝** | `when: any`、`refs: false`、`end` 以外的任何步骤。 |
| **注意** | 只用于**已落地**的票:对没有落地的票,这些 ref 是对所尝试内容的唯一记录。不写它,就保留每一个分支。 |

避免远端收集一个仓库试过的每一种做法各一个 ref。没有别的东西会删分支,所以数量只增不减,而每一次克隆和 fetch 都要为所有这些付出代价。

## 它做什么

它是 `end` 上的一个效果,和 `close:`、`labels:` 一样,所以它不能拒绝。它删除认领一张票时推送的每次尝试对应的同级 ref。**`agent/<n>` 本身保留**,除非 `branch: true`:合并之后它的提交可以从 `main` 到达,但它是人从合并提交出发会去跟的那个 ref,所以默认保留可能有人要读的东西。

**不写它就保留每一个分支。** 为了审计而保留所有分支的团队,不要声明它。

## 可以声明在哪里

`refsPlugin.at` 是 `{ end }`:它是一个效果,只有 `end` 会执行效果。

## 参数

| 字段 | 类型 | 必填 | 含义 |
|---|---|---|---|
| `name` | string | 是 | 这个效果在日志上的名字。 |
| `refs` | `true` | 是 | 键本身。删什么由 `branch` 决定,而不是由这个值。 |
| `branch` | boolean | 否,默认 `false` | 在各个 arm 之外,也删除 `agent/<n>`。 |
| `when` | `landed` | 否,默认 `landed` | 只能是 `landed`,写出来是为了让文件说明是哪种结局。 |

**`when` 只接受 `landed` 这一个值。** 每次尝试的 ref 之所以存在,是为了让之后的尝试能取到之前的尝试做了什么,在任何其他结局上清理都会毁掉它。

## 示例

```yaml
# the default: clean the arms of what landed, keep the branch
end:
  - name: tidy
    refs: true
```

```yaml
# delete the branch too, for a team that reads history from main and nowhere else
end:
  - name: tidy
    refs: true
    branch: true
```

```yaml
# beside close: — the ticket is closed and its refs go in the same ending
end:
  - name: close it
    close: true
  - name: tidy
    refs: true
```

每一个都能在 `resolveSource` 下解析。它们的区别在于毁掉什么:各个 arm、各个 arm 加分支,以及同一个结局里还发生了什么别的事。

## 它拒绝什么

```yaml
end:
  - name: tidy
    refs: true
    when: any
```

> `steps.end.0.when`: … its "when" field is not what "refs" accepts: Invalid
> input: expected "landed".

在任何其他步骤:*`refs:` does not implement …  — it serves `end`: it is an effect
rather than a verdict.* 两者都发生在 recipe 解析时——在有 worktree 之前,在有 agent 之前,在花任何钱之前。

## 相关

- [`close.md`](close.md)、[`labels.md`](labels.md)——`end` 上另外两个效果。
- [`plugins/index.md`](index.md)——这十四个插件,以及各自服务哪个步骤。
- [writing-a-plugin.md](../writing-a-plugin.md)——编写一个插件,而不是声明一个。
