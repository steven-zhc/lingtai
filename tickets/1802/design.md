# #1802: design note for clean's layout

## Where it goes

All of the change is in `apps/cli/src/clean.ts`'s `cleanEffect`. At HEAD it runs `:365-431`. The ticket's line numbers are 3 to 4 lower than HEAD. Here is where each one is now:

| ticket | HEAD | what |
|---|---|---|
| `:376` | `:380` | the `padEnd` line |
| `:370` | `:374` | the unreadable-directory line |
| `:385` | `:389` | `unchecked` |
| `:414` | `:418` | `failed` |
| `:426` | `:430` | the prose hint |

One line at the runner changes too, `cli.ts:1453`; it is covered under "Decisions" below.

Leave `listEffect` and `cleanListingEffect` (`:357-361`) alone. `doctor.ts:182` imports `cleanListingEffect` and *"reads this rather than carrying a second orphan rule"* (`clean.ts:357-358`). This ticket changes neither the verdicts nor the listing.

Do this the way #1799 and #1801 did: split the rendering from the effect. Add an exported pure function, for example `renderClean(rows, summary, { yes, columns, ink })`, that returns `string[]`. `cleanEffect` builds the rows while its loop runs and then calls `log` on each line the function returns. The loop's branches, the re-judge before each removal (`:396-403`), `removeItem`, `prune` (`:422-424`) and the exit code (`:431`) all stay as they are. The only change inside the loop is that each `line(tag, item, reason)` call pushes a row onto an array instead of logging it.

## Decisions the ticket leaves open

**Under `--yes` the table is printed after all the removals, not row by row as each one happens.** Today each `removed` line is logged as soon as that item is gone (`:411`). A `table()` can't do that, because it measures every row before drawing any of them (`output.ts:136`). So no rows are printed until the loop finishes. If the process dies partway through, it prints nothing about what it had already removed. That is acceptable, because nothing is lost: `clean` writes no event and keeps no state of its own (*"Takes no lock and appends nothing"*, `commands.ts:560`). Running `lingtai clean` again reads the disk again and lists what is left. No log event would settle this either way, since this command appends none. Don't try to rebuild the streaming with hand padding: the ticket bans `padEnd`, and `pad` is private to `output.ts:57`.

**The layout, top to bottom:**
1. `heading('clean')`, at column 0.
2. `under(table(['STATE','PATH','SIZE','WHY'], rows, { columns }))`. Only `output.ts:76` indents.
3. The total as a fact: `under(keyValues([[options.yes ? 'removed' : 'removable', '<n> item(s), <size>']]))`. Keep today's words and its singular/plural rule (`:427-429`).
4. When `!options.yes && removed.length > 0`, which is today's condition at `:430`: `renderNextColon('lingtai clean --yes')` (`output.ts:180`), flush left.

Use no blank line, or one blank line, between the sections. Either way it must be an empty string from the renderer, not a space. When there are no rows, leave the table out completely; a header row with nothing under it is not a fact. The total line then gives 0121 §1's *"a command that has nothing to say says so in one line"*.

**What goes in each cell:**
- STATE: the words used today, `remove`, `removed`, `keep`, `unchecked` and `failed`. Every `unchecked` and `failed` row gets `` `${symbol.fail()} ` `` before the word (`output.ts:67`). This includes the *changed since listed* case at `:405-406` when it re-judges to `unchecked`.
- Apart from that glyph, no cell gets a colour. 0121 §2 gives `muted` to *"ids, clocks, hashes"*, and a path or a size is none of those. `table()` already draws the header in `muted` (`output.ts:152`).
- Rows from unreadable directories (`:372-375`): STATE is `✗ unchecked`, PATH is `relative(home, dir)`, and WHY is `could not be checked: the directory could not be read`. Today this line prints the absolute `dir`; make it relative like every other row. SIZE is `?`, the same as `sizeWord(null)` (`:377-378`).
- `sizeWord` stays as it is and moves next to the renderer.

**`columns` is passed in through `CleanOptions`.** Add `readonly columns?: number | undefined` (`clean.ts:180-188`), and at `cli.ts:1453` pass `columns: process.stdout.columns`, the same way `cli.ts:845` does for `uninstall`. When `columns` is `undefined`, the output is going to a redirect and *"is never truncated"* (`output.ts:126-128`). A narrower terminal gets the key/value blocks from `output.ts:138-145`. That fallback keeps `✗` in the STATE value, so it says the same thing.

**#1771's `thing`/`things` renderer is not used here.** It has landed (`output.ts:91-123`), but the ticket asks for a table with a header row. 0121 §1 says *"facts that repeat are a table with a header row"*. `table()` is the renderer that already exists for this, so no new renderer is being written.

## Tests

Today's strings are pinned in `apps/cli/unit/clean.test.ts`, which is unit-level: a memory store and a fake `CleanPort`. `:115`, `'remove    worktrees/lingtai/pass-done'`, is the line that breaks, because it pins the `padEnd(9)` spacing. `:116` pins `'lingtai clean --yes'`, which still matches the `next:` line. The rest assert words that survive the change (`uncommitted changes`, `could not be checked`, `SEED_WORKTREE`, …), and every `calls` and `code` assertion must stay exactly as it is, because those are what prove *what `clean` would remove must not change*. Update `:115` to check for the row's cells, not exact spacing.

Add renderer tests on fixed rows. Either put them in `clean.test.ts` or next to the #1799/#1801 blocks in `apps/cli/unit/layout-625.test.ts`. That file already sets `NO_COLOR=1` (`:46-54`) and checks `not.toContain(ESC)` (`:29`). They need to cover:
- no line starts with a space except through `under`;
- `✗` appears on the `unchecked` and `failed` rows and on no others;
- with `columns: 20` the output is key/value blocks;
- a path with a wide character lines up by `width`;
- with colour off, the output has no ESC and the same lines as with colour on after `stripColour`. That is Done-when's plain-mode box.

All of this is `pnpm test`; nothing here needs the integration half.

## Edges

- **`--json`: does not apply.** `clean` is `effect: 'changes'` (`commands.ts:557`), and 0121 §5 gives `--json` only to a command that *"only reads"*.
- **stdout/stderr and the exit code:** every line still goes through `options.log ?? console.log` (`:367`), and `failed` still decides `1` (`:431`).
- **The re-judge, a locked worktree, and a removal that failed** (`:396-419`): each still produces exactly one row, with the same STATE word as today.

None of this conflicts with 0121 as accepted. No ADR file is needed.
