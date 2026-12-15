# Shape for #1788

Two separate edits, both in `apps/cli/src/ticket.ts`. Nothing changes in `output.ts`.

## 1. `renderTicketList` (`ticket.ts:336`): copy `pr.ts`, and take the indent out of the width

`table()` decides between columns and key/value blocks by comparing the table's width with `columns` (`output.ts:138`: `if (options.columns !== undefined && total > options.columns)`). `section()` then adds two columns of indent (`output.ts:76-78`, *"The lines of a section's body, two columns in (0121 §1)"*). If you pass the terminal's own width into a table that is then indented, a table that exactly fits ends up two columns too wide. That is the 0121 §4 edge in the ticket.

`pr.ts` has already solved this. Do it the same way:

- `pr.ts:194`: `const columns = options.columns === undefined ? undefined : Math.max(0, options.columns - 2)`
- `pr.ts:241`: `section('Earlier PRs', table([...], earlier, { columns })).split('\n')`

So line 336 becomes `section(project, table(['ID','KIND','TITLE'], rows, { columns })).split('\n')`, with `columns` reduced by 2 as above.

- **Keep the return type.** `renderTicketList` still returns `string[]`, because `ticketList` logs it one line at a time (`ticket.ts:368`).
- **Leave the empty case alone.** It is one line (`ticket.ts:326`).
- **Leave `--json` alone.** `ticketListJson` doesn't change.
- **Imports.** Add `section` to the import at `ticket.ts:34`. Drop `heading` if nothing else in the file uses it.

## 2. Refusals: widen `refuse()`, don't add codes

`refuse()` takes a `TicketRefusal` (`ticket.ts:215`). That type has a closed `code` union (`ticket.ts:136-145`), and the comment above it says what the code is for: *"a stable `code` for `--json`"* (`ticket.ts:135`).

Only `ticket list` has `--json`: `json?: boolean` (`ticket.ts:247`) and the uses at `:363` and `:367`. `ticketClose`, `ticketNew` and `ticketEdit` (`:377`, `:763`, `:873`) never print a JSON document. Adding codes to the union for their refusals would create a JSON contract nobody reads.

**Decision:** change `refuse` so it takes `TicketRefusal | string` (or add a sibling for a bare sentence). Either way, the only thing it does is prefix `symbol.fail()`. Keep the code union as it is.

**What counts as a refusal:** a line whose branch returns `1`. Under that rule:

- **Gets the `✗`:** `:397`, `:689`, `:694`, `:700`, `:706`, `:720`, `:728`, `:736`, `:742`, `:747`, `:790`, `:811`, `:818`, `:830`, `:836`, `:842`, `:849`, `:887`, `:901`, `:908`, `:914`, `:925`, `:932`, `:941`, `:952`, `:957`, `:986`.
- **Also gets the `✗`, though it follows a `✓`:**
  - `:754`: a link failed after `✓ created` (`:751`). It still exits 1.
  - `:1009`: `updated … ; refused blocked by …`. It exits 1.

  In both cases the exit code is the verdict, and 0121 §2 gives `✗` to a failure.
- **Stays as it is, because it exits 0 and is not a refusal:**
  - `:404`: `already closed`
  - `:826` and `:937`: `no change — nothing written`
  - `:758` and `:863`: `carries no kind label`. This is a warning, and the warning style (0121's amendment, `WARNING`) is not this ticket's job.

Change only the prefix. Every sentence and every `your text is kept at …` suffix stays word for word. This is not an edge, just a reminder for the implementer: `refuse` calls `symbol.fail()`, which uses stdout's `paint` (`output.ts:63`), and every `log` here defaults to `console.log` (`:357`, `:379`, `:765`, `:875`). So the ink is already right; don't add `paintOn(process.stderr)`.

## Tests (unit only; nothing here needs `test:integration`)

- **`apps/cli/unit/layout-624.test.ts:46-66`.** This file already sets `NO_COLOR` (`:9-15`). Rows from `lines[1]` on now begin with two spaces, so update the regexes (for example `/^  ID\s+KIND\s+TITLE$/`) instead of deleting them. In the narrow-terminal test, `columns: 20` now measures against 18, and `lines[1]` becomes `/^  ID\s+#3$/`.
  - Add one case: a `columns` exactly equal to the unindented table's width falls back to key/value blocks. That is the unit test for the `- 2`.
- **`apps/cli/unit/ticket.test.ts:899-910`.** These match with `toContain`, so they stay green. Under `NO_COLOR`, add an assertion that the refusal line starts with `'✗ '`. That is the plain-mode check for refusals in *Done when*.
  - One `ticketClose` case covers `:397`.
  - One `ticketEdit` case covers the `no editor` path (`:887`).
- **`ticket.test.ts:203` and `:235`** read `ticket list` output positionally. Check them for a leading-space break.

## ADR

This doesn't contradict 0121. It applies 0121 §1 (indentation from `under`) and §2 (`✗` on a failure) as the ADR is written.
