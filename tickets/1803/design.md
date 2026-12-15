# #1803: shape of the change

**Where it goes:** only in `renderProjectionLag` (`apps/cli/src/projection.ts:40-53`). Its signature stays the same and it still returns `string[]`. The caller, `cli.ts:805`, prints the lines one by one and does not change. `--json` (`projectionLagJson`, `projection.ts:56`) does not change either.

**Copy the pattern already in use.** `ticket.ts:336-338` and `env.ts:46-47` already draw a table inside a section, and this command should do it the same way:

```ts
// ticket.ts:336-338
// The table is drawn inside a section, which indents it two columns: the width it may take is the terminal's less those.
const columns = options.columns === undefined ? undefined : Math.max(0, options.columns - 2)
return section(project, table(['ID', 'KIND', 'TITLE'], rows, { columns })).split('\n')
```

Two details are easy to miss:

1. **`section()` returns one string, not lines.** `output.ts:81-83` joins with `'\n'`. Call `.split('\n')` so the function still returns lines, as `ticket.ts:338` and `env.ts:59` do. Don't build the indent yourself with `heading` + `under`. Use `section`, because the "Done when" item says every indent comes from `output.ts`.
2. **Reduce `columns` by 2 before passing it to `table`.** `under()` adds two spaces (`output.ts:76-78`: *"two columns in (0121 §1)"*). `table` compares the terminal width with its own width and nothing else (`output.ts:137-138`). If you pass the terminal width unchanged, a table that fits exactly still overflows by two columns once indented, so the line wraps when it should have become key/value blocks (0121 §4, `doc/decisions/0121-the-cli-output-and-input-contract.md:131`). When `columns` is `undefined` (a redirect), it stays `undefined`, so the table is never truncated.

**Leave alone:** the empty case, `'no projection has a checkpoint yet'` (`projection.ts:44`). It is a single sentence, not a section, so it stays at column 0. Update the doc comment on line 39 ("a heading and a table") to say "a section holding a table".

**The #1771 list renderer (`thing`/`things`, `output.ts:110-124`) does not apply here.** The projections are repeated facts, which 0121 draws as a table (`0121…md:34`: *"facts that repeat are a table with a header row"*). The narrow-terminal fallback is already inside `table`.

**Tests:** all in `apps/cli/unit/layout-625.test.ts`. Edit the existing test, don't delete it. That file already turns colour off (`NO_COLOR = '1'`, lines 46-53), so it covers the plain-mode check in "Done when".
- **Existing expectation (lines 262-271):** its three table lines each gain two leading spaces, and the `ESC` assertion stays.
- **New narrow case:** give `renderProjectionLag(lags, { columns: N })` a width `N` where the table fits when not indented but not when indented. For the fixture, the widest row is `task_view  812/812  0       2026-10-25T01:02:03.000Z`, which is 51 columns, so `N = 52` works. Assert that the output is key/value blocks, each line indented two spaces. This is the test that pins the `- 2`.

Everything this change touches is a pure function on fixed input, so `HOME=/nonexistent pnpm test` covers all of it. No integration test is involved.
