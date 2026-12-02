---
source: doc/plugins/backlog.md
blob: 3cd781b96c3f5a2eaf9f3ae2a51218b1bec882de
---

# `backlog:`

| | |
|---|---|
| **做什么** | 本该用来设定一个严重程度:评审智能体的发现达到或低于它时,会被归档,而不是买一个修复轮。 |
| **写在哪** | **哪里都不能写。** 没有任何步骤读它。 |
| **需要什么** | `backlog`:`blocker` \| `major` \| `minor`,默认 `minor`。 |
| **拒绝什么** | 在每个步骤上拒绝一切,并附一句话,说明该代码改在哪里调用。 |
| **注意什么** | 写了这个键也不会改变任何东西。这道门槛固定在代码里的两个地方,配方两处都够不到。 |

封闭集合里唯一什么都不做的一行:它有 schema 和默认值,却不服务任何步骤,因为它所指名的这道门槛,是代码里两处的字面量。写了它的配方会被告知*它为什么什么都不做*,而不是被接受后从未被读取。

## 它做什么

没有任何步骤读 `backlog:`,写它会被拒绝。它所指名的设置本该是**一个严重程度:发现达到或低于它时会被归档**,而不是拒绝。固定的值是 `minor`,默认值也这样写。

这道门槛由两个互相看不见对方的字面量固定:`verdictFor`(`packages/actions/src/agent-action.ts`)依据写死的 *blocker-or-major* 决定什么会**拒绝**,而 `backlogProjection`(`packages/projector/src/backlog.ts`)依据字面量 `minor` 决定什么会被**归档**。`decideBacklog`(`packages/conductor/src/backlog.ts`)就是把这个比较写成的函数。**要么两处都取这个值,要么都不取**:只改 reducer 里的那一个,对一个 major 仍会得到 `failed` 并买下那一轮,看起来却像是被遵守了。

对一条已归档的发现怎么处理,由人用 `lingtai backlog` 或看板(`acceptFinding` / `declineFinding`)决定。它不路由任何东西,不声明 `when:`、`kinds:` 或 `dedup:`——键由票、步骤、动作、文件和主张组成。

## 可以声明在哪里

*哪里都不行。* `backlogPlugin.at` 是 `{}`,而 `recipe.ts` 里的 `CALLED_DIRECTLY.backlog` 在拒绝所打印的那句话里说明该代码改在哪里调用。本页是写给那些发现了这个键、想知道为什么写它什么都不会发生的人。

## 参数

| 字段 | 类型 | 必填 | 含义 |
|---|---|---|---|
| `name` | string | 是 | 这个动作会被怎样称呼。 |
| `backlog` | `blocker` \| `major` \| `minor` | 否,`minor` | 达到或低于它时,发现会被归档,不买修复轮。读自 `SEVERITIES`。 |

## 示例

没有任何配方用它,所以没有真正可抄的东西。**人能写的是默认值,而它在哪里都不会被解析**——下面的拒绝就是示例。设定这道门槛的两处都在代码里:

- reducer 的字面量,`packages/projector/src/backlog.ts`
- 拒绝时写死的门槛,`packages/actions/src/agent-action.ts` 里的 `verdictFor`

两处都不是配方里的一行,只改其中一处就是上面所说的失败。

## 它拒绝什么

```yaml
end:
  - name: bar
    backlog: minor
```

> the "bar" action is a "backlog" at the "end" step, and no step reads a
> `backlog:` action from the recipe — … **the bar is in two places and
> wiring one of them changes nothing.** …

无论这个键写在哪个步骤,都是同一句话——它被最先问到,所以说出的是真相中有用的那一半,而不是 *no plugin implements `end`*。在配方解析时——在 worktree 之前,在智能体之前,在花任何钱之前。

## 相关

- [`plugins/index.md`](index.md) — 这十四个插件,以及每个服务哪个步骤。
- [writing-a-plugin.md](../writing-a-plugin.md) — 编写一个插件,而不是声明一个。
- [reference.md](../reference.md) — 术语表:事件类型、流前缀、上限。
