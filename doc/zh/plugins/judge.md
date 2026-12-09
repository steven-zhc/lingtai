---
source: doc/plugins/judge.md
blob: 6f8101fefdfa3e6ddc505bd3d3e81e72ea92e0cb
---

# `judge:`

| | |
|---|---|
| **做什么** | 当某个步骤拒绝时,代替这次 pass 原本要停下来等的那个人,回答*接下来怎么办*。 |
| **写在哪** | `proposed`——别处都不行。 |
| **需要什么** | `judge`(`same-worktree` \| `claude-code` \| `codex`)和 `when`(无默认值)。`model` 和 `limits` 默认取运行时自己的。 |
| **拒绝什么** | `proposed` 以外的任何步骤、缺省或未知的 `when`、`ask-or-assume`,以及它上面任何位置的 `rounds:` 或 `restarts:`。 |
| **注意什么** | 每当那个方向到达,`claude-code` 都会买一个智能体;`same-worktree` 不花任何东西。一行决定一次拒绝的代价。 |

`judge:` 避免一次 pass 在修复轮还没用完、却没有人去用的情况下停在那里:`review` 上的一次拒绝,如果还剩下 `rounds`,就会一直等人去读那些发现,除非有 judge 来回答它。

## 它做什么

一次被拒绝的 pass 带着原因到达 `proposed`,`judgeDeclaredAt`(`packages/conductor/src/judge.ts`)取出 `when:` 与之匹配的那一条;运行时由 `askTheAgent`(`conduct.ts`)派出。**judge 回答的是*这几个里的哪一个*,绝不是*可以花多少*:** `stepsOnOffer` 数出 `rounds` 和 `restarts`,把这个集合交给它;集合之外的回答会让这次 pass 留给一个人,而只有一个元素的集合永远不会被询问。`claude-code`(或 `codex`)每次到达花费一次派出。

**十二个方向,其中十个没有内置答案。** 什么都不声明时,`BUILT_IN_FOR` 把 `red` 和 `verify-failed` 交给 `same-worktree`,所以写在那里的 `judge:` 只是改了卡片的措辞;`conflict` 和 `needs-input` 交给一个人。**`findings` 是目前唯一值得用智能体的**:*改那几行*和*改做法*是不同的工作。其余七个——`setup-refused`、`check-refused`、`answer-unreadable`、`nothing-produced`、`fixer-disagrees`、`merge-refused` 和 `budget-exhausted`(`#471`)——在 `BUILT_IN_FOR` 里同样是 `null`,所以为其中一个声明的 judge,花费智能体的方式和 `findings` 一样:`#472` 把 `nextOf` 接上,使它提出全部这七个,所以一次拒绝到达这些 `when:` 值之一的方式,与 `findings` 到达的方式完全相同,而指名其中一个的 `judge:` 条目每次都会被询问。什么都不声明,下一个就是人,免费,和 `#471` 之前一样。每一个是什么、由什么来路由,见 [`tickets/471/design.md`](../../tickets/471/design.md)。

## 可以声明在哪里

只能是 `proposed`(`packages/recipe/src/recipe.ts` 里的 `judgePlugin.at`)。在 `build`、`review` 或 `merge` 的一次拒绝会*转到* `proposed`,所以写在拒绝所在步骤的 `judge:` 就成了第二个路由器。`proposed: []` 什么都不声明,内置的答案生效。

## 参数

| 字段 | 类型 | 必填 | 含义 |
|---|---|---|---|
| `name` | string | 是 | 每个裁决和豁免用它来称呼这个动作;路由的那句话会点出它,所以请把它写成它所做的那个决定。 |
| `judge` | `same-worktree` \| `claude-code` \| `codex` | 是 | 谁来决定。`ask-or-assume` 不在枚举里:没有任何东西实现它。 |
| `when` | `red` \| `verify-failed` \| `conflict` \| `needs-input` \| `findings` \| `setup-refused` \| `check-refused` \| `answer-unreadable` \| `nothing-produced` \| `fixer-disagrees` \| `merge-refused` \| `budget-exhausted` | 是,**无默认值** | 这个条目回答哪个方向。同一个方向有两个条目时:第一个生效,两个都显示在看板上。`findings` 之后的七个(`#471`)在它们的方向每次到达时都会被询问,因为 `#472` 把 `nextOf` 接上,使它提出全部这些。 |
| `model` | string | 否,取运行时自己的默认值 | 由哪个模型来买这个判断;未经校验地交给运行时。 |
| `limits` | `{ turns?, wall? }` | 否,取 `runtime.limits` | 这次调用可以花多少;只能收紧上限。 |

`model` 和 `limits` 来自 [`agent:`](agent.md) 的派出组。**内置的两者都不接受**,而 `rounds` 和 `restarts` 在这里哪里都不声明。

## 示例

```yaml
# ~/.lingtai/lingtai/recipe.yml — a mechanical direction written out (`verify-failed` is the twin)
proposed:
  - name: a red build is the agent's to fix, in the worktree it is already in
    judge: same-worktree
    when: red
```

```yaml
# ~/.lingtai/lingtai/recipe.yml — the paid judge for `findings` (model/limits optional)
proposed:
  - name: the lines or the approach
    judge: claude-code
    model: haiku
    limits:
      turns: 5
    when: findings
```

```yaml
# packages/conductor/test/one-pass.ts — `JUDGED`: free, but cannot tell lines from approach
proposed:
  - name: the lines, until the rounds are spent
    judge: same-worktree
    when: findings
```

## 它拒绝什么

```yaml
build:
  - name: the lines or the approach
    judge: claude-code
    when: findings
```

> the "the lines or the approach" action is a "judge" at the "build" step, and
> `judge:` does not implement `build` — it serves `proposed`: `proposed` is the
> only step that routes … — refused when the recipe resolves, before any money.

缺省或拼错的 `when:` 会得到 `its "when" field is not what "judge"
accepts: Invalid option: expected one of "red"|"verify-failed"|"conflict"|"needs-input"|"findings"|"setup-refused"|"check-refused"|"answer-unreadable"|"nothing-produced"|"fixer-disagrees"|"merge-refused"|"budget-exhausted"`;
`judge: ask-or-assume` 得到同样的话,只是列表换成 `"same-worktree"|"claude-code"|"codex"`。
`rounds: 5` 得到 `"judge" declares no "rounds" field`。

**不是 schema 的拒绝:** 一个这台机器没有登录的运行时,会在认领之前被 `agentRefusal`(`conduct.ts`)拒绝。

## 相关

- [`plugins/index.md`](index.md) — 这十四个插件,以及每个服务哪个步骤。
- [`agent.md`](agent.md) — `model` 和 `limits` 的作用与那里相同;也是 `findings` judge 所读的那个付费评审者。
- [`human.md`](human.md) — 在 `proposed` 留给一个人。
- [`reference.md`](../reference.md) — 配方的字段和 `runtime.limits`。
- [writing-a-plugin.md](../writing-a-plugin.md) — 编写一个插件,而不是声明一个。
