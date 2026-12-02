---
source: doc/plugins/labels.md
blob: 83df62c8d2950c800f320f03fc4ce61bca06e931
---

# `labels:`

| | |
|---|---|
| **作用** | 在票结束时设置 issue 的标签:Lingtai 自己的标签被替换,其他人的标签保留。 |
| **写在** | `end`。 |
| **需要** | `labels`:一个标签名列表。`when` 默认为 `any`。 |
| **拒绝** | 写成裸字符串的 `labels:`、五种结局之外的 `when`、`end` 以外的任何步骤。 |
| **注意** | 默认值是 `any`,不是 `landed`——与 `close:` 不同,除非你收窄它,否则每种结局都会运行。 |

在 issue 上留下一个标签,说明它是怎样结束的,这样下一个在 GitHub 里打开队列的人不必打开看板,就能看到一张票为什么停下。

## 它做什么

和 `end` 上的所有效果一样,由 `tell.ts` 依据 `resolveEndActions`(`packages/conductor/src/end-step.ts`)执行。`when` 选择它在哪些结局上运行,所以*被阻塞时给它打上 `needs-human`* 和*落地时关闭它*是两个条目、同一份配置。

**Lingtai 自己的标签是以 `lingtai:` 开头的那些**(`labels.ts`)。它们作为一整个算出来的集合被设置——从不取并集——而每个没有该前缀的标签都是别人的,不会被动。

## 可以声明在哪里

`labelsPlugin.at` 是 `{ end }`:它是一个效果,而不是一个裁决,只有 `end` 会执行效果。

## 参数

| 字段 | 类型 | 必填 | 含义 |
|---|---|---|---|
| `name` | string | 是 | 这个效果在日志上的名字。 |
| `labels` | 字符串列表 | 是 | 要设置的标签。 |
| `when` | `landed` \| `blocked` \| `failed` \| `closed` \| `any` | 否,默认 `any` | 在哪些结局上运行。 |

## 示例

```yaml
# packages/recipe/unit/plugin.test.ts — a label on whatever the ending was
end:
  - name: label it
    labels: [lingtai:done]
```

```yaml
# say a blocked ticket needs a person, and only then
end:
  - name: flag it
    labels: [needs-human]
    when: blocked
```

```yaml
# a failed attempt is tagged for triage
end:
  - name: triage
    labels: [needs-triage]
    when: failed
```

它们的区别在于回应哪种结局:每一种、被阻塞、失败。

## 它拒绝什么

```yaml
end:
  - name: flag it
    labels: needs-human
```

> `steps.end.0.labels`: … its "labels" field is not what "labels" accepts:
> Invalid input: expected array, received string.

在 `build` 上:*`labels:` does not implement `build` — it serves `end`: it is an effect
rather than a verdict, and only the `end` step carries out effects.* 两者都发生在 recipe 解析时——在有 worktree 之前,在有 agent 之前,在花任何钱之前。

## 相关

- [`close.md`](close.md)、[`refs.md`](refs.md)——`end` 上另外两个效果。
- [`plugins/index.md`](index.md)——这十四个插件,以及各自服务哪个步骤。
- [writing-a-plugin.md](../writing-a-plugin.md)——编写一个插件,而不是声明一个。
