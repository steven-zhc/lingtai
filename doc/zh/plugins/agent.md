---
source: doc/plugins/agent.md
blob: a3876c123ddce3c7aa1d103168ef00042380656e
---

# `agent:`

| | |
|---|---|
| **做什么** | 在 worktree 里为模型买一个回合:在 `design` 起草,在 `implement` 编写,在 `review`、`proposed`、`merge` 冷读 diff。 |
| **写在哪** | `design`、`implement`、`review`、`proposed`、`merge`。 |
| **需要什么** | `agent`(`claude-code` 或 `codex`)和 `prompt`。`model` 默认取运行时的;`limits` 默认取 `runtime.limits`。 |
| **拒绝什么** | 任何其他步骤(人们最常想写的是 `build`)、`timeout:`、超过 `runtime.limits` 的 `limits:`、写在 `limits` 里的 `rounds`。 |
| **注意什么** | 它花钱,而且**由步骤决定一次拒绝的代价**:在 `review`,发现会转到 `proposed`;在 `proposed` 或 `merge`,它会让这次 pass 停下来等人,不买修复轮。 |

`agent:` 是两个会花钱的键之一(另一个是指名某个运行时的 `judge:`),它的存在是为了让评审的智能体不是实现者:一个已经在某种做法里走了八十九个回合的智能体,给不出对这种做法的第二意见。

## 它做什么

**一个键,三种动作;由步骤来选**(`actionsFromRecipe`,`packages/actions/src/from-recipe.ts`):`design` 构建 `createDraftAction`(留下一份文档、什么都不留,或一个问题),`implement` 构建 `createWorkAction`(留下**一个提交**,即收据),而 `review`、`proposed` 和 `merge` 构建 `createAgentAction`(留下发现,而不是裁决)。

- **冷读:** 评审智能体拿到 issue、diff 和 worktree,绝不拿到实现者的会话。`prompt` 是**追加**在固定的评分标准和检查清单之后的,绝不会取代它们。
- **在 `review`,`failed` 是发现,不是裁决**,路由到 `proposed`。
- **在 `design`,它对树的写入不是那份文档。** 只有提示词要求它不要编辑或提交,而设计提交会保留下来,并随变更一起落地。请在 `proposed` 用 `watch:` 把关。
- **无法解析的回答是 `unreadable`**,不买修复轮。

## 可以声明在哪里

`packages/recipe/src/recipe.ts` 里的 `agentPlugin.at`。一个被拒绝的 `agent:` 的代价:

| at | 这次 pass 会 |
|---|---|
| `design` | `did-not-finish`,不买修复轮。一个*问题*以 `asked` 结束,并作为 `needs-input` 到达 `proposed`。 |
| `implement` | 提交、以 `asked` 结束,或没有留下收据而作罢。 |
| `review` | 以 `passed` 结束;发现变成一个 `findings` 方向。**这就是把它声明在这里的意义。** |
| `proposed` | 为自己而拒绝,无处申诉:会问一个人,不买修复轮。 |
| `merge` | `action-refused`,没有任何 `judge:` 会回答它:留给一个人,不买修复轮。 |

不能是 `build`(*"an agent asked to would be paid to read, and a cold read of the diff is `review`"*),也不能是 `prepared`(*"a cold reviewer would be given no diff to read"*)。

## 参数

| 字段 | 类型 | 必填 | 含义 |
|---|---|---|---|
| `name` | string | 是 | 每个裁决、豁免和读取用它来称呼这个动作。 |
| `agent` | `claude-code` \| `codex` | 是 | 运行时(一个枚举:写成散文会在解析时失败,而不是在启动时)。 |
| `model` | string | 否,取运行时的默认值 | 原样传递;**不做校验**。 |
| `prompt` | string | 是 | 追加在固定的简报之后。**原样插值**:`{{issue}}` 不会被展开([`reference.md`](../reference.md#prompt-placeholder--6))。 |
| `limits` | `{ turns?, wall? }` | 否,取 `runtime.limits` | 这次调用的花费,逐字段设定;**只能收紧**。 |

一个这台机器没有登录的运行时是合法的名字,会在认领之前被拒绝(*"nothing on this machine is signed in to codex"*)。

## 示例

```yaml
# packages/conductor/test/one-pass.ts — `DRAFTED`: unconfigured, design runs nothing
design:
  - name: draft
    agent: claude-code
    prompt: say what shape this takes
```

```yaml
# packages/conductor/test/one-pass.ts — `JUDGED_BY_AN_AGENT`: findings judged at proposed
review:
  - name: review agent
    agent: claude-code
    prompt: look for races
proposed:
  - name: the lines or the approach
    judge: claude-code
    when: findings
```

```yaml
# packages/conductor/test/one-pass.ts — `REVIEWED`: the same review agent at proposed, no round on refusal
proposed:
  - name: review
    agent: claude-code
    prompt: look for races
```

`implement` 不需要任何配置:未配置时它运行 `createWorkAction`。

## 它拒绝什么

```yaml
build:
  - name: review
    agent: claude-code
    prompt: look for races
```

> the "review" action is a "agent" at the "build" step, and `agent:` does not
> implement `build` — it serves `design`, `implement`, `review`, `proposed`, `merge` …

在解析时就被拒绝,在花任何钱之前;下面这些也会按名字被拒绝:`timeout: 20m`(*"agent" declares no "timeout" field*);`agent:
gpt-5`(*expected one of "claude-code"|"codex"*);在上限为 150 时写 `limits: { turns: 300 }`(*a step may only narrow it*);`limits: { rounds: 2 }`(*`rounds` bounds the pass and not one call … Write it at `runtime.limits`*)。

## 相关

- [`plugins/index.md`](index.md) — 这十四个插件,以及每个服务哪个步骤。
- [`judge.md`](judge.md) — 在 `proposed` 用一个智能体回答 `findings` 的拒绝。
- [`human.md`](human.md) — 改为在 `proposed` 留给一个人。
- [`reference.md`](../reference.md) — 配方的字段、`runtime.limits` 和提示词占位符。
- [writing-a-plugin.md](../writing-a-plugin.md) — 编写一个插件,而不是声明一个。
