# #1790: shape of the change

## Where it goes

All of it is in `renderEnvList` (`apps/cli/src/env.ts:39-57`) and the unit test that pins it (`apps/cli/unit/layout-625.test.ts:189-202`). The only production caller is `envList` (`env.ts:135`). It passes the project and `columns` and prints each line, so it needs no change. `envListJson` (`env.ts:64-71`) is not touched, which keeps `--json` the same.

## The body

```
section(`env ${project}`, [
  ...keyValues([['file', listing.file], ['names', `${n}, values never shown`]]),
  '',
  ...table(['NAME', 'LAYER'], rows, { columns: columnsLessIndent }),
]).split('\n')
```

- **The count is a key/value fact, not a free line.** 0121 §1 says: *"Inside a section, facts that are one value each are an aligned key/value block; facts that repeat are a table with a header row. Each line is one fact."* The count joins `file` in the same `keyValues` call. That way `keyValues` (`output.ts:86-89`) pads both keys to one column and colours each key `muted`. The words *values never shown* stay in the value. They are the promise the file's header makes (`env.ts:13-15`, *"`list` prints names and their layer, never values"*), and dropping them is not part of a layout ticket. Use `names` as the key and keep the `(s)`-free form shown above, so the fact reads `names  2, values never shown`.
- **Keep the blank line between the facts and the table.** `under` keeps a blank line blank: `output.ts:76-78`, *"a blank line stays blank"*. So no trailing spaces appear on that line.
- **The table's width budget is the terminal less the two-column indent.** `section` adds two columns on the left (`output.ts:81-83` via `under`). A table that fits `columns` exactly would then overflow by 2 and wrap, which goes against 0121 §4. #1788 already handled this for `ticket list` (`ticket.ts`, commit `995e8d615`): `const columns = options.columns === undefined ? undefined : Math.max(0, options.columns - 2)`, with the comment *"The table is drawn inside a section, which indents it two columns"*. Use the same line here. `undefined` (a redirect) stays `undefined` so it is never truncated (`output.ts:125-129`). Do not move this into `output.ts`; that is the cross-command renderer work the ticket puts out of scope.
- **`section` returns a string and `renderEnvList` returns `string[]`,** so end with `.split('\n')` as #1788 did. Leave the `string[]` signature alone, because `env.ts:135` iterates it.

## The decision the ticket does not make: `project` becomes required

Today `project?` is optional. When it is missing, `renderEnvList` leaves out the heading (`env.ts:47`). `formatEnvList` (`env.ts:59-61`) is the only thing that calls it without a project, and only tests use `formatEnvList`:

- `apps/cli/unit/layout-625.test.ts:207`
- `apps/cli/integration/env.test.ts:35` and `:48`

A section has to have a title. Keeping the optional path would leave a flush-left way of drawing this output, which is exactly what the ticket removes. So:

- `project` becomes a required `string` in `renderEnvList`.
- `formatEnvList(listing, project)` takes a required project.
- Update the three test calls to pass a project. The integration file has `PROJECT` and `'nothinghere'` in scope.

`apps/cli/tsconfig.json` includes `integration`, so `pnpm typecheck` checks the integration callers even though nobody runs that half during a pass. The type error is what proves those callers were updated. Their assertions (`toContain('API_KEY')`, `not.toContain(SECRET)`, `toContain('no names')`) are all substring checks, and the new layout still satisfies them.

## What stays

- **The empty case** (`env.ts:44`, `no names — nothing in ${listing.file}`) stays one line with no section. 0121 §1: *"A command that has nothing to say says so in one line and exits 0."* The test at `layout-625.test.ts:204-206` keeps asserting it unchanged.
- **`DEFERRED`** (`env.ts:33`) is a cell value, so it is untouched.
- **No colour of its own.** `env.ts` does not need to import `paint`. The heading colour comes from `section`→`heading` (`accent`), the key and header colour from `keyValues`/`table` (`muted`), and nothing else is coloured. Once `heading` is no longer used, remove it from the import at `env.ts:31`; lint will flag it otherwise.

## Not #1771's renderer

`things()` (`output.ts:121`) is 0121's list of things: a name, a sentence, and facts per item. `env list` is one subject with two one-value facts and a repeating table, which is the other half of §1's sentence. Do not draw it with `things`.

## Tests

Rewrite the expected lines at `layout-625.test.ts:192-200` to the new layout. Every body line should be indented two spaces, the blank line should be `''`, and the keys should be padded to `names`' width:

```
'env p',
'  file   /h/.lingtai/env/p.env',
'  names  2, values never shown',
'',
'  NAME         LAYER',
'  API_KEY      project file',
'  FROM_SECRET  project file — asks for …',
```

Keep the `not.toContain(ESC)` assertion. That test already runs with colour off: it asserts there are no escape codes when the default `paint` is used. That covers the ticket's plain-mode Done-when, so no new colour-off harness is needed.

Add one case with a small `columns` (for example 20) for the narrow-terminal edge. It should assert that the table becomes `keyValues` blocks, still indented two spaces, and that no line is wider than `columns` when measured with `width` (`output.ts:45`), not `.length`.

All of this runs on fixed input, with no home directory and no log, so `HOME=/nonexistent pnpm test` covers it. The integration file's three substring assertions are the only part that runs after the merge instead of before. The new unit lines pin the same claims: names present, values absent, and the empty-case wording.
