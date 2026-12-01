# #1571: design note

## Where it goes

Everything stays in `apps/cli`, plus one read in `apps/cli/src/day-ceiling.ts`. Nothing changes in `packages/conductor`. The ticket says `daySpend` and `daySpendText` stay as they are.

### 1. The short view: one list, two labels

Keep `toFix` as it is: `fail` rows first, then `warn` rows, deduplicated by `fix` (`doctor.ts:4696-4720`). The order is already right. `nextOf` (`doctor.ts:4683-4691`) also stays as it is, so the closing `NEXT` is a problem's fix whenever there is a problem.

In `renderDoctor` (`doctor.ts:4590-4596`):

- **Label.** Use `badge(t.status, t.status === 'fail' ? 'problem' : 'warning')` and pass the same word to `labelled`.
  - `badge` already lower-cases and brackets the word in plain mode (`packages/env/src/colour.ts:134-137`).
  - `LABEL_COLUMN` stays 9, because `` ` WARNING ` `` is 9 wide (`output.ts:109-110`, *"The width of the label column in the short view: `[problem]` and ` PROBLEM `"*). Update that comment to name both words.
  - The `warn` badge key already draws the reversed, no-hue badge. Don't add a key.
- **Counts line.** Count from the drawn blocks: `problems = todo.filter(fail).length` and `warnings = todo.filter(warn).length`.
  - Write `P to fix` only when `P > 0`, painted `fail` as today.
  - Then `W warning(s)`, unpainted (no amber, 0121 §2), only when `W > 0`.
  - Then `K passed · tail`.
  - `all K passed · tail` stays for `todo.length === 0`.
  - So a report with warnings only reads `2 warnings · K passed · …`, with no `to fix` in it.

**Count the drawn blocks, not `report.warned`.** Two warns that share a `fix` are one block (`doctor.ts:4703-4707`). The count should match the number of blocks a reader sees on screen. `--json`'s `warned` (`doctor.ts:4734`) keeps counting rows, and that difference is fine.

### 2. `toFixSummary` → `{ problems, warnings }`

`doctor.ts:4677-4680` currently returns `{ count, failed }`. It should return the two counts from §1, taken from the same `toFix` call.

Update its three readers:

- **`setup-card.ts:265-268`.** `✗ not ready` when `problems > 0`. Otherwise `✓ ready · W warning(s)` when `warnings > 0`. Otherwise the all-passed line as today. Don't write a `to fix` phrase in the ready line at all: when there are problems it says *not ready*, and when there are none there is nothing to fix. The doc comment at `setup-card.ts:260` (*"ready with things to fix"*) changes to match.
- **`setup-end.ts:66-68`.** `failed = problems > 0`, and print blocks when `problems + warnings > 0`. Keep the comment, *"counts failures only, never warnings"*, which is now literally true.
- **`init.ts:960`.** `said.done.toFix.failed` becomes `said.done.toFix.problems > 0`.

`ReadyInput`'s `toFix` type follows (`setup-card.ts:105`). `tsc` will find every reader, because the field names change.

### 3. `limitsRow`: `warn` while something still bounds the run

`doctor.ts:3021-3033`:

- **When `applied.length > 0`:**
  - `status: 'warn'`.
  - Title: `` `${project}: ${ignored.join(' and ')} does not apply to ${capabilities.id}` ``.
  - The detail keeps *what still stops one is …* and the lever.
  - The current first line, *"so the recipe declares a spend nothing will stop"*, overstates it: wall still stops a run. Reword it to say the ignored limit is carried and not applied.
- **When `applied.length === 0`:** keep `fail` and the current title, *"ignores a limit its recipe sets"*.
- **Comments.**
  - The doc comment *"A `fail` is how the schema's acceptance stops being silent"* (`doctor.ts:2928-2929`) becomes *a `warn`, or a `fail` when nothing bounds the run*.
  - The inline comment *"Both are red"* (`doctor.ts:3027`) goes.

`apps/cli/unit/limits-row.test.ts` holds the status assertions to update. Exit code and restart gate: `lingtai doctor` exits on `report.failed` only (`cli.ts:133`), so this row stops failing doctor and stops gating `lingtai restart`. The ticket wants the commit body to say that a recipe whose runtime ignores a limit no longer stops a restart. Don't put `fixes`/`closes` next to `#1571` unless you mean it.

### 4. `spendToday`: leave out the ACP runtimes' unknown rows

**This is the decision that isn't obvious.** `spendToday` gets a folded `DaySpend` (`doctor.ts:2271`), and `DayRow` has no runtime (`day-ceiling.ts:19-25`). But the rows `readDaySpend` reads are `SpendRow`s, and those do have `runtime: string` (`packages/projector/src/spend.ts:355`, read at `apps/cli/src/day-ceiling.ts:197`). So the split belongs in the read, not in `daySpend`:

- **`readDaySpend`** (`apps/cli/src/day-ceiling.ts:192-199`) returns one more field: `{ day, ceilingUsd, unpricedByNature }`. That field counts today's rows that `daySpend` would call unknown — `at >= startOfLocalDay(now)`, `costUsd === null`, `estimatedUsd === null`, the same three tests as `packages/conductor/src/day-ceiling.ts:59-66` — and whose `runtime` is a key of `ACP_PROFILES` (`packages/agent/src/acp-session.ts:136`). Use `Object.hasOwn(ACP_PROFILES, row.runtime)`, since `runtime` is a plain string and may be one this build doesn't know. An unknown runtime is not in the profiles, so it is still counted, as the ticket's edge says.
  - An antigravity run that a fetched rate row priced has `estimatedUsd !== null`. It is already an estimate rather than an unknown, so it falls out by itself.
  - Nobody else reads `readDaySpend`'s return value. `daySpendLine` (`day-ceiling.ts:209`) destructures `day` and `ceilingUsd`, ignores the new field, and `lingtai status`'s sentence stays as it is. Leave this field off `DaySpend`. Putting it on `DaySpend` would change the type the board and K10's ticket own.
- **`spendToday`.** Change the `read` port's type to include `unpricedByNature`, and give it a default of 0 so the existing test fixtures that leave it out keep their meaning. Then `const unseen = day.unknown - unpricedByNature`. Branch on `unseen > 0`, and use `unseen` in the title (`doctor.ts:2307-2313`). When `unseen` is 0, the row falls through to the existing `info`/`ok` branches (`doctor.ts:2315-2322`).
- **Keep the detail's `sentence` (`daySpendText(day, …)`) as the whole day.** It is the same sentence the board and `status` print, so a reader may see a title saying *1 … reported no cost* above a sentence saying *+ 2 unpriced*. Both are true: the second run is copilot's, which the NOTE states. Don't change `daySpendText` to hide the difference.

Test: two fixtures in the existing `spendToday` unit tests.
- One copilot unknown plus one claude-code unknown, with a ceiling set: `warn`, title `1 of today's runs reported no cost`.
- One copilot unknown only: not `warn`.

These need `readDaySpend`'s `ACP_PROFILES` count lifted into a pure helper over `SpendRow[]` that a unit test can call. `readDaySpend` itself reads the store, so testing through it would be an integration test. Name the helper by what it counts, and test it directly.

## The ADR you will read in this worktree is the old one

`6860e1459` (the 0121 amendment: *"`WARNING` on a warning's"*, *"Only a failure is a thing to fix"*) is on `main` and **not an ancestor of this HEAD**. `git merge-base --is-ancestor 6860e1459 HEAD` fails. So in this worktree, `doc/decisions/0121-the-cli-output-and-input-contract.md` still says *"`PROBLEM` | reversed, no hue | a check warned"* (line 89) and *"a counts line (`N to fix · K passed · …`)"* (line 40).

The code you write will contradict the file beside it until `main` is merged into `steven-zhc/studio`. That is expected. Don't edit `doc/decisions/` to reconcile them: the ticket forbids it, and the amendment already exists. Don't write a superseding ADR either. In the commit body, cite the amendment by its commit, so a reviewer who reads 0121 here sees why the code disagrees with it.

## What checks it

Everything above is unit-level: `doctor-render.test.ts`, `setup-card.test.ts`, `limits-row.test.ts`, and the `spendToday` and `init` tests. Nothing needs `pnpm test:integration`.

Assert the label word in plain mode (`[warning]`), the counts line, and the ready line. Don't assert whole screens.

These test files grep for `to fix` and will need their expectations changed wherever a fixture contains a `warn`:
- `doctor-spellings`
- `doctor-titles`
- `doctor-titles-projects`
- `doctor-ownerless`
- `init`
- `doctor`

Change those expectations; don't reclassify the rows. The ticket's last checkbox (a person running `doctor` and `add` with one warning) is a manual check, and no test stands in for it.
