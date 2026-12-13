# `ticket:`

| | |
|---|---|
| **Does** | Names the ticket's folder, keeps the document a `design` step made at `<folder>/design.md` as a committed file, and answers with the path as the locator. The acceptance cases go in the same folder, as `<folder>/cases.md`, written at `implement` by the acceptance agent beside the implementer. |
| **Write it at** | `design` — and nowhere else. |
| **Needs** | Nothing: `ticket:` with no value, or `ticket: {}`, is the default folder `tickets/{{issue}}`. Or `ticket`: a folder inside the worktree with `{{issue}}` in it, which becomes the ticket's number. |
| **Refuses** | `..`, an absolute or `~` path, any placeholder but `{{issue}}`, a folder with no `{{issue}}`, any step but `design`, a second `ticket:`, `ticket:` written before the drafter. `file:` and `verify.cases` are refused by name. |
| **Watch out** | A recipe with no `ticket:` still has the default folder for the cases, but keeps no design note. A recipe edited mid-attempt does not move the cases: they are read from the folder the attempt began under. |

Without it a design is **bought, used once and cannot be kept**: it lives in
memory until the pass ends, and in one prompt.

## What it does

`createFileAction` in `packages/actions/src/file-action.ts` writes
`ActionContext.design.document` to `<folder>/design.md`, **commits it to the
branch**, and returns the path as the **locator**, a string only `file-brief:`
reads.

- **It makes nothing**, so it goes *after* the drafter; if none was needed there
  is no file and no locator.
- **It writes and does not decide**: a failed write is `did-not-finish`, the pass
  stops for a person, no fix round.
- **The commit is always, with no flag**: a `commit:` field is refused.
- **The folder is the one home of the cases too**: the acceptance action writes
  `<folder>/cases.md`, and the `verify:` action, the implement check and the
  review exclusion read it from there.

## Where it may be declared

`ticketPlugin.at` is `{ design }`: *the one step that makes something large … Every
other step answers with a verdict — a sentence the log already holds — so there
is nothing at one for a destination to keep.*

## Parameters

| field | type | required | what it means |
|---|---|---|---|
| `name` | string | yes | How every verdict, waiver and reading addresses this action. |
| `ticket` | string, `{}` or empty | no, default `tickets/{{issue}}` | The ticket's folder, relative to the worktree: no `..`, not absolute, not under `~`, no empty segment, and `{{issue}}` in it, which becomes the ticket's number when the pass runs. |

## Examples

```yaml
design:
  - name: shape it
    agent: claude-code
    prompt: read the ticket and write down the shape
  - name: keep the note
    ticket: tickets/{{issue}}
```

```yaml
# the default folder, written out as no value
design:
  - name: shape it
    agent: claude-code
    prompt: write down the shape
  - name: keep the note
    ticket:
```

## What it refuses

All when the recipe resolves, before a worktree or any money.

```yaml
design:
  - name: keep it
    ticket: tickets/all
```

> "tickets/all" has no `{{issue}}`, so every ticket would share one folder — and
> one cases file.

```yaml
design:
  - name: keep it
    file: doc/design/{{issue}}.md
```

> `file:` is retired — write `ticket: tickets/{{issue}}` (or `ticket:` with no
> value, which is that default).

## Related

- [file-brief.md](file-brief.md) — the other end: reads the kept design back at `implement`.
- [`plugins/index.md`](index.md) — every plugin, and which step each serves.
- [writing-a-plugin.md](../writing-a-plugin.md) — authoring one, rather than
  declaring one.
