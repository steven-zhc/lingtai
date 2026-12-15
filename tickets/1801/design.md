# #1801: design note for uninstall's layout

## Where it goes

All the work is in `apps/cli/src/install.ts`'s `uninstall` (`:601-765` at HEAD). Each ticket line number is 6 higher here, because #1799 added `shimStillRuns`/`upgradedClose` above it: `:622`→`:628`, `:623`→`:629`, `:654`→`:660`, `:704`→`:710`, `:719`→`:725`, `:744-748`→`:750-754`.

Follow the pattern #1799 set at `install.ts:468-476`: exported pure functions that return `string[]`, which the command logs line by line. That commit's comment reads *"The close of a successful upgrade: what is kept, then the one command to run (0121 §5)"*. Write three of them next to those two, and have `uninstall` call them:

- **The running-process refusal** (`:626-630`): takes the `{pid, command}[]`, the home, and `columns`.
- **The lock-holder refusal** (`:654-661`).
- **What is left after removal** (`:706-762`): takes `app`, `keyKept`, `where` and `paths.home`, all of which are already computed before `rmSync`. Return the block's lines; do not log them from inside the function.

**Why extract them: every test that checks uninstall's wording today is an integration test.** `apps/cli/integration/install.test.ts:322` (`holds the conductor lock`), `:436` (`pid 4242`), `:478` (`The GitHub App lingtai-steven still exists…`) and `:572` (`The SQLite log at ${db} went with it…`) drive the real `rmSync` on a temporary directory, so by the 0060 §1 rule they are integration. That half takes 803 seconds and cannot run during a pass. Update those assertions to the new wording anyway, since they pin today's strings and the ticket says to update rather than delete them. But nothing can check them before the merge. What stands in for them is unit tests of the three renderers on fixed input, in `apps/cli/unit/layout-625.test.ts` next to the `#1799` block at `:403-419`. That file already sets `NO_COLOR=1` (`:35-37`) and checks `not.toContain(ESC)` (`:18`), so those tests also cover the plain-mode box in Done when. The two unit tests that already run `uninstall` (`:305-319` and `:393-399`) end before any of the changed lines and should stay green as they are.

## Decisions the ticket leaves open

**`columns` comes in through the options, not `World`.** `table()` only falls back to key/value blocks when it is given `columns` (`output.ts:130-146`: *"`undefined` is a redirected stream, which is never truncated"*). `World` (`install.ts:114`) is shared with `upgrade` and `rollback`, so don't add the field there. Instead:
- Give `uninstall`'s options an optional `columns?: number`.
- At the runner, `cli.ts:841-845`, pass `{ ...request, columns: process.stdout.columns }`. That is how every other table command gets its width (`cli.ts:57`, `:76`, `:789`, `:805`).
- Leave `UninstallRequest` (`cli.ts:636`) and the command at `cli.ts:1234` alone. The recorded-request checks at `layout-625.test.ts:153-173` read that shape.

**The refusals draw only the `✗` in red, the same way `refuse()` does** (`install.ts:463-466`: `` `${symbol.fail()} ${line}` ``). Today `:627` and `:656` also put the sentence in `paint.fail`. After the change:
- The sentence is plain.
- The process list is `under(table(['PID', 'COMMAND'], rows, { columns }))`. The PID cell is `muted`, because 0121 §2 lists `muted` for *"ids, clocks, hashes"*. Rows get no `✗` and no `·`.
- The closing line is `renderNextColon('lingtai shutdown')` (`output.ts:179-182`).
- Today's sentence at `:629`/`:660` becomes one `muted` line just above that `next:`. Rewrite it so it no longer names the command, for example *"it stops a daemon after its attempt; run lingtai uninstall again after it"*. 0121 §1 says *"every other command closes on one line"*, so the second command stays in the prose and the `next:` names only the first.

**On success there is no `next:`.** 0121 §1 uses `next:` *"when something can be done next — … naming the command to run"*. Removing the App is done at a URL, not by running a command. So the URL becomes a value in the key/value block, not a `next:`.

**The leftovers block** goes after `✓ Removed …` (`:710`), as `section('left behind', keyValues(pairs))` (`output.ts:81`, `:86`). Keys are lower case and drawn `muted` by `keyValues`. Values are plain; nothing in this block is `signal` or `fail`. Use one row per fact that today's sentences carry, and keep their words, because 0121 §3 makes the words, not the colour, carry the meaning:

| key | value |
|---|---|
| `app` | `<slug> — installed on N repositories (M installations)`, or `none configured here`, or `could not be asked (<reason>) — it may still exist` |
| `remove at` | the settings URL from `:732-736`, or `https://github.com/settings/apps` when the App could not be read |
| `key` | the four `keyKept` branches from `:716-723`, unchanged in meaning (*cannot be recovered — create a new App*, *still at …*, …) |
| `log` | `elsewhere`: `<named> — untouched, its tables are yours to drop`. `file`: `<path> — removed, cannot be recovered` |
| `database` | only when `where.alsoElsewhere`: the line from `:760` |

`keyKept` and everything before `rmSync` stay exactly where they are. They are read *"before the removal, while the path it compares with still exists"* (`:697`), and this ticket must not change what is removed.

**The warning before the question (`:681-690`) also loses `paint.fail`, but it does not move.** The ticket doesn't cite it, but Done when's first box covers it: 0121 §2 reserves red (`fail`) for *"failed"*, and nothing has failed at that point. Make it plain text. It must stay before `world.ask`. Its comment explains why it is there: *"Before the question, and before `--yes` can answer it"* (`:671`, #214). This is the only line in the change where a reviewer could argue that losing the red costs safety. The answer is that the sentence still says *"destroys every event … cannot be recovered"* in its own words.

**#1771's renderer is not used here, by design.** `thing`/`things` have already landed (`output.ts:91-123`). The ticket asks for a key/value block and a table, though, and `table()` already gives the narrow-terminal fallback that 0121 §4 requires. Don't write a new list renderer, and don't pad anything by hand: `pad`/`width` stay inside `output.ts`.

## Edges the ticket doesn't settle

- **`--json`: does not apply.** `uninstall` is `effect: 'changes'` (`commands.ts:532`) and returns no verdict, so 0121 §5 gives it no `--json`.
- **A failed read** (the App could not be asked, `:668-669`): it becomes the `app`/`remove at` rows above. It is still a `{ unread }` handled as its own case, never shown as `none`.
- **Lock unreadable, and `--nothing-conducts`** (`:637-652`): both already go through `refuse()`, so they are unchanged.

None of this conflicts with 0121 as accepted, so no ADR file is needed.
