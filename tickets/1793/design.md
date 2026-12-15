## Shape

Everything goes through `renderServiceStatus`, which takes one `ServiceStatus` value. Today `status` builds that value at `service.ts:1542-1560`. Lift that block into a local `readServiceStatus()` Effect inside `serviceCommand`. `status` and `install` both call it, then draw the result with `renderServiceStatus`. After that `report()` (`service.ts:969-978`) and `reportBoard()` (`:1209-1231`) have no callers; their only uses are `:1670` and `:1677`. Delete them.

Both builders read the same things in the same order: conductor supervisor, beacon, board supervisor, board answer, `missing` (`:1550-1558` against `:972`, `:976`, `:1214`, `:1218`, `:1225`). So `install` changes when it prints, not what it asks. Its two exit numbers come from the value. `code` is `'unread' in status.conductor.supervisor ? 1 : 0` and `boardReport` is the same test on the board. That is exactly what `:977` and `:1230` return today, so `:1680` stays as it is. Do not use `serviceStatusCode` here: it folds both jobs into one number (`service-status.ts:35-38`), and `install` needs them apart for `START_BOARD_ONLY`.

## The block: two things, one fact list each

ADR 0121 as amended in `f4d6fa947` says *"Facts that repeat but are not one row each are a list of things … the name in `accent` on its own line; … its facts as an aligned key/value block with the keys `muted`"*. #1771's renderer is already here: `thing`/`things` at `output.ts:92-123`. `renderServiceStatus` returns `things([conductor, board])`, and the blank line between them comes from `things` (`output.ts:121-123`). Keep the file's rule, *"Two jobs, two sections, never one summary"* (`service-status.ts:7-10`): one thing per job, never one merged block.

**The 0121 amendments are not in this worktree.** `f4d6fa947`, `8047fba82` and `c274a4e4b` are on `main` but are not ancestors of `HEAD`. `doc/decisions/0121-…md` here has no rule about indent depth or lists. Read the rule with `git show f4d6fa947 -- doc`. Do not copy it into the ADR on this branch: it reaches the branch through the merge, and an edit here would collide with it.

The facts, in this order. Keep these keys, because the tests pin them:

| key | conductor | board |
|---|---|---|
| `supervisor` | first line of the supervisor's answer (`supervisorLines`, `service-status.ts:40-43`) | same |
| `''` (one per further supervisor line) | the rest of the lines, as said | same |
| `via` | `launchctl, <target>` / `systemctl --user, <target>` | same |
| `daemon` / `board` | beacon or `could not read it — …` | `answers on …` / `nothing answers` / `could not ask — …` |
| `from` | `daemon_status, the beacon — whether it is beating, which loaded does not say` | `<url> — whether a board answers there, which loaded does not say` |
| `missing` | — | `<why>, so this machine has no board job to keep`, then each `remedy` line as a `''` fact |

**Continuation lines are facts with an empty key.** `keyValues` pads `''` to the key column (`output.ts:86-89`), so the indent comes from `output.ts`, not from the command. `doctor.ts:4751` (`['', l]`) and `setup-card.ts:180` already do this. It replaces the hand-written `` `  ${l}` `` and `` `  (${via}, …)` `` at `service-status.ts:48`, `:66` and `:72`. Nothing goes deeper than the thing's two columns.

**"The beacon note as a fact" covers two lines, and both become facts.**
- The `(daemon_status, the beacon — …)` remark (`service-status.ts:66`) is the `from` row above.
- `install`'s `the beacon above may be one beat behind the start recorded before it` (`service.ts:1673-1674`) becomes a `''` fact directly under `daemon`. It reads `may be one beat behind the start just recorded — pnpm lingtai service status`; "above" no longer means anything inside the block.

Pass that second fact in as a render option, `renderServiceStatus(s, { justStarted: started })`. Do not add it as a field on `ServiceStatus`: `serviceStatusJson` (`service-status.ts:78-90`) reads that type, and a new field there is one step away from a new JSON key.

## `--json`

Replace `:1561` with `printJson('service status', serviceStatusJson(status), out)`. `jsonDocument` (`output.ts:196-198`) builds `{ version: JSON_VERSION, command, ...body }` with `JSON_VERSION = 1` (`:193`). That is the same key order and the same values as the hand-written `{ version: 1, command: 'service status', ...}`, so the bytes are identical.

The document has to keep going to `log`, not straight to `process.stdout`. The option says so: *"`status --json` (#622): the one document goes to `log`"* (`service.ts:688`), and `log` is the injected sink (`:848`). So `out` is `{ write: (t) => log(t.replace(/\n$/, '')) }`. `printJson` appends `\n` (`output.ts:207`) and `console.log` appends its own, so the adapter strips one to keep exactly one.

Leave the two error documents at `:873` and `:900` alone. They are already built by `output.ts` (`jsonErrorDocument`).

## Notes and remedies in the other verbs

- **`note` lines** (`service.ts:1610-1611`, `:1627-1628`, `:1640-1642`, `:1645`): each becomes one line, `NOTE` badge, then the sentence, with the command at the end of the same sentence. Example: `… respawns included, until: pnpm lingtai service restart`. 0121 §4 says *"A line is never wrapped by the command"*, so the six-space second line goes. Add a small `renderNote(text)` to `output.ts` beside `renderNextColon` that returns `` `${badge('muted', 'note')} ${text}` ``. The badge is `muted` with no ground, which is 0121 §2's `NOTE`: *"padded like the others, no background, `muted` — true, and nothing to do"*. It is **flush left, not `labelled()`**: `labelled` right-aligns into `doctor`'s label column (`output.ts:155-161`), and `install` has no such column. `doctor.ts:4820` builds its own note inline; leave it, because `doctor` is another command's ticket.
- **Remedy lines** (`:1004`, `:1139`): the sentence stays as it is, then `for (const l of under(missing.remedy)) log(l)`. `under` (`output.ts:75-78`) is 0121's two-column section body. 0121 as amended by `8047fba82` says *"a detail the verdict carries is the lines of a section under it, two columns in, drawn by `output.ts`"*.
- **`cli.ts` closing lines**: there are two `paint.muted(...)` sentences, `cli.ts:1577-1581` and `:1583`. Both are the same "nothing was started or confirmed" closing for a service verb, so fix both. They print plain, with no glyph and no badge. 0121 §2 gives `muted` to *"ids, clocks, hashes, and the area tag"* only. The sentence is neither ✓ nor ✗, and it is a closing line, not a note.
- Leave the `logs  …` lines at `:1594`/`:1596`: they write no leading space and the ticket does not name them.

## Tests

`apps/cli/unit/service-status.test.ts` already runs with `NO_COLOR=1` (`:7-13`) and asserts no `\u001b` (`:45`). Keep its `toContain` cases, changing only strings that moved: `:39` and `:89` assert `launchctl, gui/…` and `systemctl --user, gui/…`, which are now the `via` value. Add these, all on the fixed `read` fixture:

- **Plain-mode lines:** `toEqual` on the whole array, for launchd, for systemd, with `missing` set, and with `justStarted`. These are the lines the ticket asks a unit test to hold with colour off.
- **Colour changes nothing but escapes:** with `FORCE_COLOR=1` and `NO_COLOR` deleted, `stripColour` of each line equals the plain render.
- **Byte-for-byte JSON:** `jsonDocument('service status', serviceStatusJson(read))` equals `JSON.stringify({ version: 1, command: 'service status', ...serviceStatusJson(read) })`. This pins the construction it replaces.
- **No hand-written indent:** no rendered line starts with more than the two columns `thing` gives facts.
- **The note:** `renderNote` in plain mode is `[note] …`.

**What only the integration half can see.** That `install` actually draws through `renderServiceStatus`, and the `install`/`start`/`shutdown` lines changed above, are visible only in `apps/cli/integration/service.test.ts`. It writes files, so it is integration (0060 §1). Its `:1903-1906` pin `` `supervisor  (systemctl --user, ${SYSTEMD_UNIT})` `` and its order against the board's.

- Update it to the new `via` row. The `via` key is padded to the width of `supervisor`, so match from the value, `systemctl --user, ${SYSTEMD_UNIT}`, not from the key. Keep the conductor-before-board order assertion.
- `:1621`, `:1646` and `:1286-1287` assert substrings that survive.
- None of this can be run inside the pass: it takes 803 s. What stands in for it is the unit claim that `renderServiceStatus` draws the systemd fixture with that `via` value, conductor first, plus `pnpm typecheck` proving that `report`/`reportBoard` are gone and `install` takes its exit numbers from the `ServiceStatus` it rendered.

`apps/cli/unit/daemon-cli.test.ts:151-163` asserts substrings of the `cli.ts` closing lines, and those survive.

## Edges this decides

- **A supervisor that answers with no lines, or cannot be asked**, still says so in its own words (`service-status.ts:41-42`). The `unread` case is still exit 1 for that job alone.
- **A beacon or a board answer that cannot be read** keeps its `could not … — <why>` value in its own row, and the JSON keeps `{ unread }` in its own key, as 0121 §5 requires.
- **Width:** facts are never wrapped or truncated. Every alignment is `keyValues`/`width`, and there is no `.length` or `padEnd` anywhere in this change.
