# #1776: design note

## Where the change goes

- **`apps/cli/src/attach.ts`**
  - `attachHeader` (`:127-129`): put the header in a section.
  - The branch that runs when no log is found (`:61-78`): build its lines with a pure function, and test that function.
- **`apps/cli/src/output.ts`**: one optional parameter on `table`. Nothing else changes in this file.
- **Tests**: update one unit test and one integration test that check today's header strings, and add a unit test for the not-found listing.

## The decision the ticket leaves open: the listing goes to stderr, but `table` always colours for stdout

Everything in the not-found branch goes through `err` (`attach.ts:58`, `console.error`). The renderers named in the ticket all colour by default for **stdout**:

- `section(title, lines, ink: Ink = paint)` (`output.ts:81`).
- `symbol.fail()` uses `paint.fail` (`output.ts:64`).
- `table` takes no ink at all. Its header is always `paint.muted(h)` (`output.ts:140`), and its too-wide fallback calls `keyValues(...)` with the default ink (`output.ts:132`).

`paint` asks whether stdout is a terminal, so these cases go wrong:

- **`lingtai attach x 2>file` from a terminal:** escape codes end up in the file.
- **`lingtai attach x | less`:** the terminal's stderr gets no colour.

0121 §3 rules out the first case, and the ticket's `Done when` asks for exactly this ("Plain mode prints the same lines without escape codes"). `output.ts:68` already names the fix: *"`paint` for stdout, `paintOn(process.stderr)` for a line written there"*. `colour.ts:125-127` describes `paintOn` the same way: *"for a line written to stderr, whose own capability decides."* `seed show` (#1771) already does this: `verify-seed.ts:412`, `const ink = paintOn(process.stderr)`.

So:

1. **Give `table` an ink.** Add `ink?: Ink` to `table`'s options object (`output.ts:125`), defaulting to `paint`. Pass it to the header's `muted` and to the fallback's `keyValues(…, ink)`. Every existing caller keeps its output unchanged: `report.ts`, `status.ts:903`, `ticket.ts:336`, `env.ts:51`, `events.ts:29` and `projection.ts:47` pass no ink. This is not a new renderer, so it stays inside the Related line ("use its renderer, do not write another").
2. **Render the not-found block with `paintOn(process.stderr)` and `process.stderr.columns`.**
   - When stderr is redirected, `columns` is `undefined`, which `table` treats as "never collapse" (`output.ts:118-120`).
   - Line `:67`'s `${symbol.fail()}` becomes `${ink.fail('✗')}`, because `symbol` takes no ink (`output.ts:62-66`). That is the same mark in the same colour, so the meaning 0121 §2 gives it is unchanged.

`attachHeader` writes to `out` (stdout), so the default `paint` is correct there.

## The not-found block, as a pure function

Move `:67-77` into an exported function that does no IO, for example:

```ts
noRunLog(runId, logs, { ink, columns }): string[]
```

`attach` calls it with `paintOn(process.stderr)` and `process.stderr.columns` and writes each line with `err`. Its lines, in order:

1. The two sentences at `:67-68`.
2. If there are no logs: the one sentence at `:71`. If there are logs: a blank line, then the section.

The section is `section('Logs that are here, newest first', [...table(['RUN','PROJECT'], rows, { columns, ink }), ...more], ink)`:

- The title loses its trailing colon. The heading is what marks it as a title now.
- `rows` is `logs.slice(0, ATTACH_LIST_MAX)` mapped to `[runId, project]`.
- `more` is `[`… and ${n} more`]` when the list was cut, and empty otherwise. It goes **inside** the section after the table, so `under` (`output.ts:76-78`) indents it and nothing writes its own two spaces.

`section` returns a single string joined with `\n` (`output.ts:82`). Split it with `.split('\n')` before writing, so each `err` call gets one line, the same way `:81` loops. Do the same in `attachHeader`: return `[...section(`attached to ${found.project}`, keyValues([['log', found.path]])).split('\n'), '']`. `heading` keeps whatever colour it has today; the bold heading is out of scope.

Nothing after the header changes. Lines `:85-123`, the run's own lines and the endings, are the run's (`attach.ts:26-28`: *"Only the header is the layout's… Every line after it is the run's own, byte for byte"*, 0034 §8). `apps/cli/unit/attach.test.ts` should therefore pass untouched. The exit code stays `1` (`:78`), and the stderr/stdout split stays as it is.

## Tests

- **`apps/cli/unit/layout-624.test.ts:175`** becomes `['attached to lingtai', '  log  /home/x/.lingtai/runs/lingtai/2d6f1c.log', '']`. It already compares against plain strings, so it relies on vitest's stdout not being a TTY.
- **`apps/cli/integration/attach.test.ts:50`** checks the same header (`['attached to lingtai', `log  ${path}`, '']`). It needs the same two-space change. It is in the integration half (803 s), which cannot run in a pass, so this edit is checked only after the merge. The unit test above makes the same claim before the merge. Change the line anyway rather than leaving it to go red later.
- **New unit test for `noRunLog`**, on fixed input (no file, no `$HOME`). For plain mode, build an `Ink` whose six keys are all `plain` (`colour.ts:88`, `(text) => text`) and pass it in, rather than relying on the test runner's TTY. Check that:
  - The exact lines come out: the heading, then the two-space-indented `RUN  PROJECT` header and rows padded with `width`, then `… and N more` when there are 21 or more logs.
  - With an ink that does colour, `stripColour` of every line equals the plain line, so the layout is the same with and without colour (0121 §3).
  - A small `columns` gives the key/value fallback, still indented under the heading.
  - Zero logs gives the one sentence and no section.

`pnpm typecheck` and `HOME=/nonexistent pnpm test` are the checks. The only check left until after the merge is the integration line above.
