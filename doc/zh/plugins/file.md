---
source: doc/plugins/file.md
blob: 4c375a640abe11f44fa3c43c592bec6558eef194
---

# `file:`

| | |
|---|---|
| **做什么** | 把 `design` 步骤做出的文档保存为 worktree 里一个已提交的文件,并以路径作为定位符作答。 |
| **写在哪** | `design`——别处都不行。 |
| **需要什么** | `file`:worktree 内的一个路径;其中的 `{{issue}}` 会变成票的编号。没有可选字段。 |
| **拒绝什么** | `..`、绝对路径或 `~` 路径、`{{issue}}` 以外的任何占位符、`design` 以外的任何步骤、写在起草者之前的 `file:`。 |
| **注意什么** | 固定的路径只保留一份文档,即最新的那份:下一张票会覆盖它,第一张票的定位符就指向了错误的笔记。请用 `{{issue}}`。 |

没有它,设计就是**买来、用一次、无法保存**:它只存在于内存里,直到 pass 结束,也只存在于一条提示词里。

## 它做什么

`packages/actions/src/file-action.ts` 里的 `createFileAction` 把 `ActionContext.design.document` 写到该路径,**把它提交到分支上**,并把路径作为**定位符**返回,这是一个只有本插件会读的字符串。

- **它什么都不做出来**,所以它要放在起草者*之后*;如果不需要起草者,就没有文件,也没有定位符。
- **它只写,不做决定**:写入失败是 `did-not-finish`,这次 pass 停下来等人,不买修复轮。
- **设计仍然留在日志里**,在起草者的 `StepPassed` 中被截为 60 行 / 8,000 字节;这个键增加的是定位符和一份副本。
- **提交永远发生,没有开关**(worktree 在每一种结局时都会被移除;只有提交才能带出去):`commit:` 字段会被拒绝。

## 可以声明在哪里

`filePlugin.at` 是 `{ design }`:*the one step that makes something large … Every other step answers with a verdict — a sentence the log already holds — so there is nothing at one for a destination to keep.*

## 参数

| 字段 | 类型 | 必填 | 含义 |
|---|---|---|---|
| `name` | string | 是 | 每个裁决、豁免和读取用它来称呼这个动作。 |
| `file` | string | 是,无默认值 | 文档放在哪里,相对于 worktree:不能有 `..`,不能是绝对路径,不能在 `~` 之下,不能有空的路径段。`{{issue}}` 在 pass 运行时变成票的编号。 |

- **`{{issue}}` 是唯一的占位符**,在动作运行时展开,而不是在解析时(解析后的配方要计算哈希,而它没有票)。`{{title}}` 被有意拒绝,这样就永远不会提交一个字面上叫 `{{title}}.md` 的文件。
- **路径要被判断两次**:schema 判断你写下的内容,`createFileAction` 判断票把它变成了什么(`did-not-finish`,什么都不写)。

## 示例

```yaml
# packages/conductor/unit/step-matrix.test.ts — `ACTION.file`: drafter, then destination
design:
  - name: shape it
    agent: claude-code
    prompt: read the ticket and write down the shape
  - name: keep the design
    file: doc/design/x.md
```

```yaml
# packages/recipe/unit/plugin.test.ts — two destinations; the last locator reaches implement
design:
  - name: shape it
    agent: claude-code
    prompt: write down the shape
  - name: the note in the repository
    file: doc/design/notes.md
  - name: and one beside the ticket
    file: doc/design/{{issue}}.md
```

```yaml
# a path per ticket, so each pass's note lands at its own file
design:
  - name: shape it
    agent: claude-code
    prompt: write down the shape
  - name: keep it
    file: doc/design/{{issue}}.md
```

## 它拒绝什么

下面全部发生在配方解析时,在 worktree 或任何花费之前。
```yaml
design:
  - name: keep it
    file: ../../notes/x.md
    # absolute and ~ paths: same refusal, own clause
```

> its "file" field is not what "file" accepts: "../../notes/x.md" is not a path
> inside the worktree — it contains a ".." segment, so where it lands depends on
> where the worktree is rather than on what is written here. A `file:` writes into
> the tree this pass owns and nowhere else, so the path is relative to it, with no
> `..` in it.

```yaml
design:
  - name: keep it
    file: "doc/design/{{title}}.md"
    # `{{ref}}`, `{{ issue }}`: own clause each
```

> "doc/design/{{title}}.md" names `{{title}}`, which a `file:` path does not
> take — `{{issue}}` is the one placeholder, and it becomes the ticket's number
> when the pass runs. A `{{title}}` in a filename is a slug problem — spaces,
> slashes, length, two tickets under one title — so it is left out on purpose
> rather than forgotten.

列表里排第一的 `file:` 也会被拒绝(*it is the first action there, and a `file:` keeps what an earlier action made*):请写在起草者之后。

## 相关

- [file-brief.md](file-brief.md) — 另一端:在 `implement` 把保存的设计读回来。
- [`plugins/index.md`](index.md) — 每一个插件,以及每个服务哪个步骤。
- [writing-a-plugin.md](../writing-a-plugin.md) — 编写一个插件,而不是声明一个。
