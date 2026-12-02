---
source: doc/plugins/close.md
blob: 65cdf223357f44a3a95d081ec19c3e9c9e5b28fc
---

# `close:`

| | |
|---|---|
| **做什么** | 关闭这次 pass 所针对的 GitHub issue,这样没有人需要手动运行 `gh issue close`。 |
| **写在哪** | `end`——唯一执行效果的步骤。 |
| **需要什么** | `close: true`。`when` 默认为 `landed`。 |
| **拒绝什么** | `close: false`、不在那五种结局之内的 `when`、`end` 以外的任何步骤。 |
| **注意什么** | `end` 在**每一种**结局上都会触发:写了 `when: any`,被阻塞或失败的票也会被关闭。 |

在一张票结束时关闭 issue,这样看板和 GitHub 对什么算完成的看法一致。它为效果而运行——`end` 是不能拒绝的那个点。

## 它做什么

`end-step.ts` 为一种结局解析出要执行的效果(`resolveEndActions`),`tell.ts` 负责执行。`when` 按结局过滤:*落地时关闭它,被阻塞时给它打标签*就是一种配置。`closed` 是第四种结局,`any` 包含它:一张由人结束的票,在 GitHub 上也会被关闭。

## 可以声明在哪里

`closePlugin.at` 是 `{ end }`。它是一个效果而不是裁决,而只有 `end` 执行效果;写在任何一个做决定的步骤,它都会成为 pass 要等、却不产生答案的东西。

## 参数

| 字段 | 类型 | 必填 | 含义 |
|---|---|---|---|
| `name` | string | 是 | 这个效果在日志上叫什么。 |
| `close` | `true` | 是 | 键本身。只能是 `true`;没有 `close: false`。 |
| `when` | `landed` \| `blocked` \| `failed` \| `closed` \| `any` | 否,`landed` | 它在哪些结局上运行。 |

## 示例

```yaml
# packages/recipe/unit/plugin.test.ts — the default: close only what landed
end:
  - name: close it
    close: true
```

```yaml
# a ticket that ended for any reason is finished with — including a person closing it
end:
  - name: close it
    close: true
    when: any
```

```yaml
# close on landing, and label what did not (see labels.md)
end:
  - name: close it
    close: true
  - name: flag it
    labels: [needs-human]
    when: blocked
```

第一个是把默认值写了出来;第二个放宽了什么算结束一个 issue;第三个把它与另一种结局上的另一种效果配成一对。

## 它拒绝什么

```yaml
end:
  - name: close it
    close: true
    when: sometimes
```

> `steps.end.0.when`: … its "when" field is not what "close" accepts: Invalid
> option: expected one of "landed"|"blocked"|"failed"|"closed"|"any".

写在 `proposed`:*`close:` does not implement `proposed` — it serves `end`: it is an effect rather than a verdict, and only the `end` step carries out effects.* 两者都发生在配方解析时——在 worktree 之前,在智能体之前,在花任何钱之前。

## 相关

- [`labels.md`](labels.md)、[`refs.md`](refs.md) — `end` 上另外两个效果。
- [`plugins/index.md`](index.md) — 这十四个插件,以及每个服务哪个步骤。
- [writing-a-plugin.md](../writing-a-plugin.md) — 编写一个插件,而不是声明一个。
