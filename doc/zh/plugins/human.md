---
source: doc/plugins/human.md
blob: 127fb16992a1380fd6a6e85a9c82fe4faac98d8d
---

# `human:`

| | |
|---|---|
| **做什么** | 让这次 pass 在 `proposed` 停下,向一个人提出你的问题;在他回答之前,什么都不会合并。 |
| **写在哪** | `proposed`——别处都不行。 |
| **需要什么** | `name` 和 `human`(那个问题)。不存在其他字段。 |
| **拒绝什么** | `proposed` 以外的任何步骤,以及写在它旁边的 `timeout:`、`when:`、`then:` 或 `approvers:`。 |
| **注意什么** | `merge: []` 不是 hold——它能解析,而且仍然会合并。请把 `human:` 声明在 `proposed:`,否则没有任何东西会 hold。 |

`human:` 让这次 pass 在 `proposed` 停下,向一个人提出你写好的问题;在他回答之前,没有任何东西会到达基准分支。它所防止的失败,是一次变更在没有任何人批准的情况下被合并。一份没有声明它的配方,会无人值守地合并。

## 它做什么

[`packages/actions/src/human-action.ts`](../../packages/actions/src/human-action.ts) 里的 `createHumanAction` 返回 `needs-approval`,并以那个问题作为证据——这是第三种结果,不是失败。它每次都会问,代价只是等待,在修复轮上不会被重新询问。回答就是 `ApprovalGranted`:`lingtai approve <project> --issue <n>
[--note <text>]`,或者那张被 hold 的卡片。

- **`onSha` 把回答绑定到一个提交上**,所以强制推送会使它失效。
- **有意不设 `approvers:` 字段**——一份指名自己审批人的配方,可以批准它自己。谁回答了会被记录(`by`),但不加限制。
- **没有可声明的拒绝**;要结束一次等待,用 `lingtai requeue`。
- **`lingtai run --no-merge` 是被注入的 hold,不是被声明的 hold。** 传了这个标志的测试或运行,对写在配方里的 `human:` 什么也说明不了;要知道配方是否会 hold,请不带这个标志运行。

## 可以声明在哪里

[`packages/recipe/src/recipe.ts`](../../packages/recipe/src/recipe.ts) 里的 `humanPlugin.at` 是 `{ proposed }`,即每一次越过 `review` 的 pass 都会到达的步骤,在任何东西落地之前的一步。

- **不能是 `merge`。** 那条通道是该列表里的一个动作,所以写在它之后的 hold 问的是,是否要合并一个已经合并了的变更。只有 `proposed` 可以把一次 pass 送到人那里,而通道是 `merge:` 里的最后一个动作。
- **不能是 `prepared`。** 在那里 hold 就是一次释放:运行在任何人能回答之前就结束了,所以该条目会被重新认领,并在每次 pass 都再问一遍。

## 参数

| 字段 | 类型 | 必填 | 含义 |
|---|---|---|---|
| `name` | string | 是 | 裁决、`lingtai waive` 和看板用它来称呼这个动作;同一步骤上的两个 hold 需要两个名字。 |
| `human` | string | 是 | 那个问题。没有最小长度:`human: ""` 能解析,而卡片什么也不问。 |

## 示例

```yaml
# What `lingtai init` writes when a person answers yes to the merge question:
# hold every merge.
proposed:
  - name: approve
    human: Merge this?
```

```yaml
# `HUMAN_BEFORE_THE_LANE` in packages/conductor/test/one-pass.ts (the `steps:` of it)
# — no flag anywhere, the file alone asks, `integrate` is never called.
proposed:
  - name: approval
    human: "Merge this? It is Lingtai's own code."
```

```yaml
# packages/conductor/unit/judge.test.ts — a hold beside a glob that fails outright
proposed:
  - name: tamper
    watch: ["**/recipe.yml"]
    then: fail
  - name: approval
    human: merge this?
```

## 它拒绝什么

```yaml
merge:
  - name: approve
    human: Merge this?
```

> the "approve" action is a "human" at the "merge" step, and `human:` does not
> implement `merge` — it serves `proposed`: `merge` may not reach a person … **only
> `proposed` may send it to a person**. So … is `proposed:`, and that is the step
> to write this at.

写在 `prepared`,结果是 *a hold at `prepared` cannot be answered — the run is
released back to the queue and the question goes with it … Ask before the claim
with `lingtai ask`, or at `proposed`, where there is a diff to approve*。`timeout: 10m` 会被拒绝为 *"human" declares no "timeout" field — what it
declares is "name", "human"*。全都发生在花任何钱之前。

## 相关

- [reference.md](../reference.md) — `human:` 一行,以及 `ApprovalRequested` / `ApprovalGranted` 的形状。
- [`plugins/index.md`](index.md) — 每一个插件,以及每个服务哪个步骤。
- [writing-a-plugin.md](../writing-a-plugin.md) — 编写一个插件,而不是声明一个。
