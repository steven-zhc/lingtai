---
source: doc/plugins/queue.md
blob: b450c2b3f62cb2ead6f31c235a76a2153c41b292
---

# `queue:`

| | |
|---|---|
| **作用** | 决定这次 pass 针对哪个 issue:你的 kind、你的 hold、你的退避、你的 assignee 规则。 |
| **写在** | `claim`——唯一做挑选的步骤。 |
| **需要** | `kinds`、`exclude`、`backoff`、`assignee` 四项全部给出。这里没有一项有默认值。 |
| **拒绝** | 少于四项的块、没有 `login` 的 `take: mine`、`claim` 以外的任何步骤。 |
| **注意** | 顺序是先按 kind、再按 issue 编号——所以更高优先级 kind 的依赖票会排在前面。链式依赖要用 GitHub 的 *blocked by*,不要写在正文里。 |

把仓库自己的标签变成一个队列,这样你没标成工作的东西不会运行,你标成 hold 的东西也不会运行。没有 kind 标签的 issue 对它是不可见的,这是一张票从未被取走最常见的原因。

## 它做什么

`packages/actions/src/queue-action.ts` 里的 `createQueueAction` 为这次 pass 所指向的 issue 重新读取 offer,并确认认领。**在 `claim` 什么都不声明,运行的是同一个动作**,基于 recipe 的 `source:`,所以这个键是用来把这四项设置挪到拥有它们的步骤上的。

- **Kind 同时是词汇表、过滤器和优先级。** 不在 `kinds` 里的标签不是 kind;靠前的优先。
- **未关闭的 blocker 会让一个 issue 被跳过**,始终如此,没有任何 recipe 能把它关掉。`blockedBy` 数的是仍然*未关闭*的 blocker;一个对依赖只字不提的 GitHub,不会因此跳过任何东西。
- **它不能拒绝。** 一次什么都没取到的认领,不持有任何东西,所以它以 `did-not-finish` 结束,原因是 `passed-over`、`not-claimed` 或 `claim-unconfirmed`。
- **`source:` 是 v1 的写法。** `settings.ts` 读文件写的是哪一种就按哪一种。

## 可以声明在哪里

`queuePlugin.at` 是 `{ claim }`。一次 pass 针对一个工作项,`claim` 是决定是哪一个的地方,之后的每一步都针对那一个——所以再往下写的 `queue:` 会让一次 pass 在处理一张票的同时持有另一张。

## 参数

| 字段 | 类型 | 必填 | 含义 |
|---|---|---|---|
| `name` | string | 是 | 认领的结果用它来指称。 |
| `queue.kinds` | 标签列表(≥ 1) | 是 | 标记工作的标签,**最想要的排在前面**。 |
| `queue.exclude` | 标签列表 | 是 | 让 agent 远离一张票的标签。`[]` 表示没有。 |
| `queue.backoff` | 时长 | 是 | 失败的尝试让它自己的票退出多久,如 `1h`。 |
| `queue.assignee` | `{ login?, take }` | 是 | `take`:`mine` \| `unassigned` \| `both`(默认 `both`)。`mine` 需要 `login`。 |

**有意不给任何字段默认值**:一个只写了 `kinds` 的块会把 hold 列表替换成 `[]`,并去认领一张 `agent:hold` 的票。`source:` 给它们默认值(`exclude: []`、`backoff: 1h`);这个块不给。

## 示例

```yaml
# this repository's `source:` in .lingtai/config.yaml, as a step
claim:
  - name: pick
    queue:
      kinds: [ bug, tech-debt, feature ]
      exclude: [ blocked, in-progress, agent:hold, agent:blocked, epic ]
      backoff: 1h
      assignee:
        take: both
```

```yaml
# a machine that only takes what is assigned to it, on a short backoff
claim:
  - name: pick
    queue:
      kinds: [ bug, feature ]
      exclude: [ agent:hold ]
      backoff: 30m
      assignee:
        login: steven-zhc
        take: mine
```

```yaml
# a shared repository: only what nobody has picked up
claim:
  - name: pick
    queue:
      kinds: [ bug ]
      exclude: []
      backoff: 2h
      assignee:
        take: unassigned
```

第一个是本仓库自己的文件;另外两个的区别在于*谁*可以被分到一张票,以及失败多久之后回来。

## 它拒绝什么

```yaml
claim:
  - name: pick
    queue:
      kinds: [ bug ]
```

> `steps.claim.0.queue.exclude`: … Invalid input: expected array, received
> undefined. (and the same for `backoff` and `assignee`)

没有 login 的 `assignee: { take: mine }`:*take: mine needs a login — the GitHub
login this machine's issues are assigned to*。在别处:*`queue:` does not
implement `build` — it serves `claim`*。这些都发生在 recipe 解析时——在有 worktree 之前,在有 agent 之前,在花任何钱之前。

## 相关

- [`plugins/index.md`](index.md)——所有插件,以及各自服务哪个步骤。
- [writing-a-plugin.md](../writing-a-plugin.md)——编写一个插件,而不是声明一个。
- [reference.md](../reference.md)——每一个 recipe 键,包括 `source:`。
