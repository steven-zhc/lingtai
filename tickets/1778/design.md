## Design: #1778, doctor draws its continuation lines, `--verbose` checks and provenance through `output.ts`

### Before you start: the ADR text you are building to is not in this worktree

The ticket cites 0121 "as amended in `f4d6fa947`, `8047fba82`, `c274a4e4b`". None of those commits is an ancestor of `HEAD` here. They are on `main` only (`git branch -a --contains c274a4e4b` → `main`). The `doc/decisions/0121-the-cli-output-and-input-contract.md` you will open has no "list of things" and no "two levels" rule. Read the rule with `git show c274a4e4b:doc/decisions/0121-the-cli-output-and-input-contract.md`. The parts that decide this ticket are:

> a thing's facts in a list are indented two more, four in all. A deeper structure is flattened into more facts or more things, never indented again. Every command builds these through `apps/cli/src/output.ts` … and no command writes its own leading spaces or paints its own colour.

> A thing that was refused or failed is the same block with `✗` before its name and the reason as its first fact.

Do not copy that amendment into this branch. It arrives with `main`, and an edit here would conflict with it. The renderer the ticket calls #1771's is already here: `thing`/`things` at `apps/cli/src/output.ts:92-121`.

### 1. Default view: one helper, and nothing else may move

- Add `continuation(text)` to `output.ts` next to `labelled` (`output.ts:157`). It returns exactly `' '.repeat(LABEL_COLUMN + 1) + text`, so the output stays pixel for pixel.
- Replace the two hand-built continuation columns with it:
  - `doctor.ts:4778`, the detail line;
  - `doctor.ts:4786`, the fix lines after the first.
- Leave everything else in the `!verbose` branch (`doctor.ts:4759-4797`) alone.

**How you know the view didn't move:** the tests that pin the default view must pass **unedited**:

- `doctor-render.test.ts:289`, `:371`, `:373`, `:381`;
- `doctor-titles.test.ts:369`.

If you have to edit one of them, the view moved.

**`init` and `add`:** they reach `renderDoctor` only through `formatReport` (`doctor.ts:4941-4946`), which is always the default view (`{ next: false }`). So the ticket's warning that "their report changes with it" comes to nothing here, and their tests are a second check that the view is unchanged.

### 2. `--verbose`: each check is a `Thing` inside its area's `section`

Keep the grouping and ordering (`doctor.ts:4799-4815`) and the summary line (`:4823-4833`) as they are. Only the per-row block (`:4816-4820`) changes. Build `things(ordered.map(toThing))` and hand it to `section(area, …)` as today. The section adds the first two columns and `thing` adds the second two, which gives 0121's four.

**Status marker.** `Thing` draws `✗` (`failed`) and `●` (`waiting`) and nothing else, but doctor also needs `✓`, `!`, `note` and `skip`.

- Add one optional field, `mark?: string`, to `Thing`: an already-drawn prefix followed by one space. Extend it the same way `be8c8ba59` added `id` and `waiting` to `output.ts`. Do not write a second renderer.
- For `fail`, set `failed: true`. Do not use `mark` for it.
- For the other statuses, take the glyph from today's `marker` (`doctor.ts:4712-4728`). `!` and `note` stay uncoloured, because amber is only for a person being waited on (comment at `:4719`). `skip` stays `paint.muted`.
- Delete `marker` and its `' '.repeat` padding. Names now sit right after the marker; they are no longer aligned in a column of four.

**Facts, in this order:**

1. `found` for the first line of `detail`, so a failure's reason is its first fact, as 0121 requires.
2. Each further line of `detail` as `['', line]`. `keyValues` pads an empty key to the key column (`output.ts:86-89`), and that blank key is the continuation. Doctor writes no spaces of its own for it.
3. `fix` for the first line of `fix`, then `['', line]` for each further line.
4. The row's `facts` (see §3).
5. `took` for `seconds(r.ms)`, with the value in `paint.muted` (a clock, 0121 §2), when `ms` is set. It can't stay on the name line, because `thing` draws the whole name in `accent`.

Delete `fixLines` (`doctor.ts:4838-4840`); nothing else calls it. With `things`, a blank line now separates each check. That is the ADR's layout, so accept it.

**Tests to update to the new shape, not delete:**

- `doctor-render.test.ts:200-206` pins `'Daemon\n  !     daemon: currency\n        running …'`.
- `:205` uses `indexOf('✗     environment')`.

### 3. Provenance becomes pairs: the row carries them, and `--json` gains a field

Today the provenance block is appended to the row's `detail` string:

- `doctor.ts:2909`, the wrong-agent row;
- `doctor.ts:2923`, the ok row;
- `doctor.ts:2929`, `"         an attempt: …"`.

`detail` goes verbatim into `--json` (`doctorJson`, `doctor.ts:4968`). So turning these into pairs means deciding what `--json` says. The decision:

- Add `facts?: readonly (readonly [string, string])[]` to `CheckResult` (`doctor.ts:214-257`).
- `provenanceLines` (`:2600`) becomes `provenancePairs(provenance): [key, from][]`.
- The ok row's `facts` is `[...provenancePairs(f.provenance), ['an attempt', attemptCeiling(f.limits)]]`. The wrong-agent row's is `provenancePairs(f.provenance)`.
- `detail` keeps only the sentences. Strip the trailing `\n` that `:2908` leaves behind once provenance stops following it, or `--json`'s `detail` will end in a newline.
- `doctorJson` emits `facts` when present, the way `title`, `fix` and `ms` are spread in at `:4971-4973`, as an array of `[key, value]`.

**Why this reading of the `--json` edge:** no field is removed or retyped. `detail` is still a string, and its value is a human sentence, which the edge allows to change. A script that wanted the provenance now gets it structured instead of padded to 24 columns. Nothing in the repo parses doctor's JSON `detail`:

- `git grep "doctor', '--json"` finds only `doctor-render.test.ts:430-456`, `doctor-progress.test.ts:230` and `migrated.test.ts:23`;
- the board reads provenance from the resolve itself (`apps/board/src/lib/recipe.ts:917`).

Add a unit test on `recipeRow`-built rows that `doctorJson(...).checks[i]` has `facts` with the `runtime.agent` pair and a `detail` with no `←` in it. `doctor-titles-projects.test.ts:82` already builds a filter with `provenance: {}` that you can extend.

Update the comment at `apps/board/src/lib/recipe.ts:914`, which says "This is `provenanceLines`' block". Change only the name; the board's code doesn't change.

### 4. `renderSpellingFixes` (`doctor.ts:2770-2788`)

Draw each `written`, `failed` or `skipped` project as a `Thing`:

| Outcome | How it is drawn |
|---|---|
| `written` | name is the project; sentence `rewrote the recipe`; facts `new hash` (12 characters, `paint.muted`), then each changed line as `changed` / `''` |
| `failed` | `failed: true`; first fact is `reason` |
| `skipped` | first fact is `skipped` |

Pass them through `things()`.

Decide "nothing to fix" from the `fixes` array: show it when no project was written or failed. Today it is decided from the rendered strings (`:2782`, `!l.startsWith('  ') && !l.includes('skipped')`), and that check breaks as soon as the layout changes. The closing `by: file` line stays flush left, as a sentence.

`doctor-spellings.test.ts:201` pins `'a: not fixed'`. Update it to the new shape.

### 5. Plain mode

Add a unit test with colour off (`NO_COLOR=1`, as `doctor-render.test.ts:186` does) and one with `FORCE_COLOR=1` and `TERM` deleted (as `:239-241` do):

- For the `--verbose` view and for `renderSpellingFixes`, `stripColour(coloured)` equals the plain lines, line for line.
- That equality **does not hold for the default view**, by design: a badge is ` PROBLEM ` in colour and `[problem]` in plain (0121 §2). For the default view, assert only that it has no `\u001b` and that both versions have the same number of lines.

### Checks

Everything here is a rendering function tested on fixed `CheckResult` rows, so `pnpm test` covers it. The one integration assertion that touches this, `apps/cli/integration/doctor.test.ts:447` (`toContain('0 failed')`), reads the summary line, which does not change. No part of this design rests only on `pnpm test:integration`.
