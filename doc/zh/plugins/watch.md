---
source: doc/plugins/watch.md
blob: 769a31d4ba969da17672ff6df436b642322b8126
---

# `watch:`

| | |
|---|---|
| **作用** | 当 diff 碰到你指名的路径时,把这次 pass hold 住,等一个人处理。 |
| **写在** | `proposed`——且只能写在那里。 |
| **需要** | `watch`:一个非空的 glob 列表。`then` 默认为 `request-approval`;另一个取值是 `fail`。 |
| **拒绝** | 空列表、任何其他 `then`、`proposed` 以外的任何步骤。 |
| **注意** | 在一个每张票都要改自己的机制的仓库里,几乎每个 diff 都会匹配,它会把一切都 hold 住。 |

当变更碰到应该让人看到的东西时,把它 hold 住,这样 agent 就不能先改掉评判它工作的那样东西,再通过那次评判。它读取 diff 的文件列表并匹配 glob——没有进程,没有模型,没有成本——它证据里的文件名,就是卡片对原因的说明。

## 它做什么

`packages/actions/src/watch-action.ts` 里的 `createWatchAction` 在动作构建时编译这些 glob(所以一个坏的模式是配置错误,而不是一个悄无声息地什么都匹配不到的 watch),并用它们去匹配 diff 的路径。

- **`then: request-approval`**——diff 本身没问题,只是不该由机器放行。pass 在 `proposed` 被 hold,卡片会点出这些文件。
- **`then: fail`**——*这不应该发生*,用于没有任何正当理由去碰的路径。

**它适合谁。** 被监视的路径很少见的仓库:在那里,一次 hold 才有意义。一个每张票都是关于自己机制的仓库,会匹配大多数 diff,hold 住大多数 pass,所以只写出人必须每次都看到的路径。recipe 在每个 worktree 之外,所以 agent 无法编辑它([tamper-watch.md](../tamper-watch.md) 列出了值得监视的路径)。

## 可以声明在哪里

`watchPlugin.at` 是 `{ proposed }`。对文件列表的 glob,是对一个已经构建好的变更提出的问题,这属于 `proposed`。不是 `merge`:`then: request-approval` 是触达一个人的方式,而只有 `proposed` 可以把一次 pass 送给一个人——写在 `merge` 上的 hold,问的是同一个列表已经做完的一次合并。

## 参数

| 字段 | 类型 | 必填 | 含义 |
|---|---|---|---|
| `name` | string | 是 | hold、卡片和豁免用它来指称这个动作。`tamper` 和 `migrations` 还会选中内置的建议。 |
| `watch` | glob 列表 | 是(≥ 1) | 与 diff 的文件列表匹配,相对于仓库根目录。 |
| `then` | `request-approval` \| `fail` | 否,默认 `request-approval` | 一次匹配意味着什么。 |

## 示例

```yaml
# doc/tamper-watch.md — the tamper guard, abridged
proposed:
  - name: tamper
    watch: [".lingtai/config.yaml", "packages/recipe/**", "package.json", "**/package.json", "pnpm-lock.yaml"]
```

```yaml
# a hold that cannot be approved: the lockfile should never move in this repository
proposed:
  - name: lockfile
    watch: ["pnpm-lock.yaml"]
    then: fail
```

```yaml
# `migrations` is a name with advice built in: apply it by hand first, then approve
proposed:
  - name: migrations
    watch: ["packages/event-store/migrations/**"]
```

每一个都能在 `resolveSource` 下解析。它们是同一个块,只是严格程度不同:问一个人、谁也不问,以及带着说明去问一个人。

## 它拒绝什么

```yaml
merge:
  - name: t
    watch: ["package.json"]
```

> `watch:` does not implement `merge` — it serves `proposed`: `merge` may not
> reach a person …

空列表由字段本身拒绝(`Too small: expected array to have >=1
items`),`then: hold` 则被 `Invalid option: expected one of
"request-approval"|"fail"` 拒绝。这一切都发生在 recipe 解析时——在有 worktree 之前,在有 agent 之前,在花任何钱之前。

## 相关

- [tamper-watch.md](../tamper-watch.md)——值得监视的路径清单,以及如何打开它。
- [`plugins/index.md`](index.md)——所有插件,以及各自服务哪个步骤。
- [writing-a-plugin.md](../writing-a-plugin.md)——编写一个插件,而不是声明一个。
- [reference.md](../reference.md)——每一个 recipe 键。
