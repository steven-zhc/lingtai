The red is in the tests, not in the code. `abbd7af7f` (*fix(cli): service status and install draw one block per job through output.ts*) changed how `service status` and `service install` print the conductor and the board. Its follow-up, `1626c7301`, updated only the systemd assertions at `apps/cli/integration/service.test.ts:1903-1906`. The three launchd assertions still pin the old layout. **Do not change `apps/cli/src/`. Update those three tests to the new layout.** Edit only `apps/cli/integration/service.test.ts`.

## What the output is now, and why the tests miss

`renderServiceStatus` (`apps/cli/src/service-status.ts`) now builds each job as a `things([...])` entry with facts. Its doc comment says: *"One thing per job (0121 §1), never one merged block; every indent is `output.ts`'s."*
- **Supervisor lines:** the first supervisor line goes on the `supervisor` key. Each later line is a fact with an empty key: `rest.map((l): Fact => ['', l])` in `supervisorFacts`.
- **Target:** the launchctl/systemctl target is now its own `via` fact. It used to be the parenthesised `  (launchctl, gui/…)` line.
- **Indent:** `thing()` adds two columns in front of `keyValues`, and `keyValues` pads every key to the widest one (`apps/cli/src/output.ts:86-88`, `:110-116`). In both service blocks the widest key is `supervisor`, so a fact line starts with 2 spaces, then the key padded to 10, then 2 more spaces.
- **Install uses the same code:** the old `report()`/`reportBoard()` closures in `service.ts` are deleted. `install` now calls `readServiceStatus()` and `renderServiceStatus(status, { justStarted: started })`.

`apps/cli/unit/service-status.test.ts` (*"the lines, plain"*) already pins the exact lines on fixed input:

```
'  supervisor  state = running',
'              pid = 4242',
'  via         launchctl, gui/501/ai.nextloom.lingtai.daemon',
'  daemon      beating, 3s ago',
```

This matches what CI received at :1702: `the conductor\n  supervisor  state = running\n              pid = 77\n  via         launchctl, gui/100…`. The received text has no escape codes, so in this harness `out` is plain text.

## The three tests

- **`:390`, install over an unloaded job:**
  - `'  state = running'` becomes `'  supervisor  state = running'`.
  - `:391`'s beacon becomes `'  daemon      last seen 3000s ago (pid 41) — not running'`.
  - This test sets `started`, so a `justStarted` line may sit under `daemon`. Don't assert where that line is. The unit test already pins it.
- **`:405`, a loaded job launchd cannot spawn:** the first assertion failed, so `:406`–`:407` never ran, and they are wrong too.
  - `LOADED_BUT_NOT_RUNNING` (`:288-292`) gives `askSupervisor` the lines `state = spawn scheduled`, `runs = 214` and `last exit code = 78: EX_CONFIG`. Whether `askSupervisor` also keeps the `gui/501/… = {` header and the closing `}` decides which line lands on the `supervisor` key.
  - Read `askSupervisor` in `service.ts` before writing the expected lines. Don't guess, because that is the one line that moves.
  - Continuation lines are 14 spaces plus the text.
  - The `launchd already had … loaded` note is now one `renderNote` line. `toContain` on the joined text still holds for it and for `pnpm lingtai service restart`.
  - Keep the `not.toMatch(/…is running…/)` guard. Nothing in the new block says "running" for this input.
- **`:1702`/`:1703`, status for two jobs:** `(launchctl, gui/${UID}/${LABEL})` becomes the `via` line, `  via         launchctl, gui/${UID}/${LABEL}`. Do the same for the board's label.

**Assert whole lines with `toContain` on `out`, not substrings of the joined text.** The old assertions were whole lines, and that is how they checked that launchd's words are printed as launchd said them, each on its own line. Don't loosen them to `said.toContain('state = running')`. That would also match a merged or reworded block, which is exactly what these tests exist to forbid.

## What can be checked before the merge

Only `pnpm test:integration` verifies this fix, and it takes 803 s, so nothing in the pass can. The unit check that stands in is `apps/cli/unit/service-status.test.ts`'s *"draws launchd as one thing per job, every indent from output.ts"*. It pins the same renderer and the same indents the edited assertions will expect. `install` and `status` both reach that renderer only through `renderServiceStatus` (see the `case 'status'` and the end of `install` in `service.ts`). Run `pnpm test` and `pnpm typecheck`, commit, and let the PR's two integration legs confirm it.

## Edges

- **Cost to later tickets:** exact-line assertions go red whenever the block's widest key changes, because the padding is computed. That is the same cost the unit test already pays, and it is better than substring checks that pass on a wrong layout. Build the expected lines from `UID` and the label constants, never a literal `501`/`1001`.
- **The other cases on the list** (a read that fails, restarts, two runs at once, retries, a stale page) don't apply: this is an assertion-only change in one test file. Unknown values are already covered by `:410-416` ("refuses to guess when launchd does not answer"), which these edits don't touch.
