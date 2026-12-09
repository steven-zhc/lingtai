---
source: doc/plugins/file-brief.md
blob: f0cc330dd214e92488f820c6e167693fc8713d71
---

# `file-brief:`

| | |
|---|---|
| **做什么** | 从 `file:` 保存设计的路径把设计读回来,这样智能体拿到的简报就是分支上现有的内容。 |
| **写在哪** | `implement`——别处都不行,而且要写在它所做简报的 `agent:` 之前。 |
| **需要什么** | `file-brief: true`,以及一个 `name`。没有路径字段,也没有其他选项。 |
| **拒绝什么** | `implement` 以外的任何步骤;在它所在的步骤里写在最后;`file:` 字段。 |
| **注意什么** | 它读不了的定位符(不是 worktree 路径)不会在解析时被拒绝:该步骤以 `did-not-finish` 结束,这次 pass 停下来等人。 |

从 `file:` 保存设计的路径把设计读回来,交给写在它之后的动作。没有它,智能体拿到的简报来自这次 pass 在内存里的那份副本,而定位符就成了 `implement` 里没有任何东西使用的一个事实。

## 它做什么

`packages/actions/src/file-brief-action.ts` 里的 `createFileBriefAction` 读取 `ActionContext.design.locator` 在 worktree 内所指的文件,并以其文本作答,这样排在它之后的 `agent:` 被派出时,拿到的就是分支上现有的内容。

- **只能是 worktree 里的路径**,别无其他(与 `file:` 对你所写内容强制执行的规则相同)。任何其他定位符都会使该步骤以 `did-not-finish` 结束。
- **它只读,不做决定。** `implement` 不得拒绝,所以每一次失败都是 `did-not-finish`:不买修复轮,这次 pass 停下来等人。
- **分歧由它裁定**:当这次 pass 的那份副本和保存的那份不一致时,它采用自己读到的。

## 可以声明在哪里

只能是 `implement`(`packages/recipe/src/recipe.ts` 里的 `fileBriefPlugin.at`)。在其余九个步骤上的拒绝:

> `file-brief:` reads the design back from wherever a `file:` kept it, and
> `implement` is the step a design is *for* … at `design` there is no locator
> yet, and at every later step the change has already been written.

它必须写在它所做简报的智能体**之前**。在 `implement` 声明任何东西都会取代默认值,所以请把智能体声明在它旁边。

## 参数

| 字段 | 类型 | 必填 | 含义 |
|---|---|---|---|
| `name` | string | 是 | 每个裁决、豁免和读取用它来称呼这个动作。 |
| `file-brief` | `true` | 是 | 只能是 `true`。**有意不设路径:** 这里的路径会成为定位符之外的第二个答案,两者不一致时,哪一个赢都是悄无声息的。 |

## 示例

```yaml
# packages/actions/unit/file-brief-action.test.ts — the pair, end to end
design:
  - name: shape it
    agent: claude-code
    prompt: write down the shape
  - name: keep the design
    file: doc/design/x.md
implement:
  - name: read the design back
    file-brief: true
  - name: write the change
    agent: claude-code
    prompt: ""
```

```yaml
# packages/conductor/unit/step-matrix.test.ts — no `design:` block: legal and inert
implement:
  - name: read the design back
    file-brief: true
  - name: write the change
    agent: claude-code
    prompt: ""
```

```yaml
# packages/actions/unit/file-brief-action.test.ts — two keeps; the last locator is read
design:
  - name: shape it
    agent: claude-code
    prompt: write down the shape
  - name: the note in the repository
    file: doc/design/notes.md
  - name: and one beside the ticket
    file: tickets/301/design.md
implement:
  - name: read the design back
    file-brief: true
  - name: write the change
    agent: claude-code
    prompt: ""
```

## 它拒绝什么

```yaml
implement:
  - name: write the change
    agent: claude-code
    prompt: ""
  - name: read the design back
    file-brief: true
```

> it is the last action there, and a `file-brief:` reads the design back *for*
> the actions written after it rather than doing anything itself — so written
> last it has nothing to brief, and would pass having read a file no agent was
> dispatched with. Write it before the action that writes the change. Refused
> when the recipe resolves, before a worktree, before an agent, before any money.

旁边有 `file:`:*"file-brief" declares no "file" field*。它读不了的定位符**不会**在解析时被拒绝;该步骤以 `did-not-finish` 结束,并说 *`https://…` is not somewhere a `file-brief:` can read … a design kept anywhere else is read by that destination's own plugin*。

## 相关

- [file.md](file.md) — 另一端:保存文档,并以路径作答。
- [`plugins/index.md`](index.md) — 每一个插件,以及每个服务哪个步骤。
- [writing-a-plugin.md](../writing-a-plugin.md) — 编写一个插件,而不是声明一个。
