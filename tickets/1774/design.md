# #1774: the shape

All of this lands in `apps/cli/src/status.ts`'s `renderStatus` (`:830-962`) and its tests in `apps/cli/unit/status.test.ts`. There are three small additions elsewhere: one to `output.ts`'s `Thing`, one to `wait-command.ts`, and one field on `StatusWait`. `readStatus`'s reads, `statusJson` (`:978-`) and the exit codes stay as they are.

## Read the ADR from `main`, not from this worktree

The worktree's `doc/decisions/0121-the-cli-output-and-input-contract.md` does not have the three amendments the ticket cites. `git merge-base --is-ancestor f4d6fa947 HEAD` is false, and the same goes for `8047fba82` and `c274a4e4b`. They are on `main`. Read them with `git diff HEAD c274a4e4b -- doc/decisions/0121-the-cli-output-and-input-contract.md`. The rules this ticket needs are all in that diff:

- *"Indentation has two levels and no third … no command writes its own leading spaces or paints its own colour."*
- *"Bold is for two things only: `fail` … and the one heading line."*

Don't copy the amendments into the file here; they arrive with the merge. Every rule below is one of these amendments or 0121 as it already stands.

## `next:` uses `renderNextColon`, not `renderNextLine`

The ticket's Fix row names `renderNextLine`, but its Want row says *closes on `next:`*. The ADR decides between them.

- 0121 §1: *"every other command closes on one line"*, and the `NEXT` label is only for doctor, `init` and `add`: *"In this view, and in `init`'s and `add`'s, the closing line is the `NEXT` label and the command, in place of `next:`."*
- `output.ts:154`: `renderNextColon` is *"The closing `next:` of a command that is not `init`/`add`/`doctor`: flush left"*.
- `renderNextLine` (`output.ts:149`) draws the `NEXT` badge.

So `status` uses `renderNextColon`. This matches 0121's own example, `next: lingtai answer lingtai --issue 609 "<choice>"`.

**What goes after `next:`** is one command, not `w.command`. `w.command` is a whole line of alternatives: `waitCommand` returns `` `${first}   (or …, or the board)` ``, or `one of: …` when nothing is ranked, or `the board` (`wait-command.ts:53-56`).

- Split the entries out of `waitCommand`. For example, a `waitEntries(moves, at)` that returns `{ first: string | null, entries }`. `waitCommand` builds its line from it, and its tests in `unit/wait-command.test.ts` stay green unchanged.
- Add `first: string | null` to `StatusWait` (`status.ts:345`). It is null when `moves.first === null` or there are no entries. Like `command`, it is not in `--json`: `statusJson` lists the wait's fields by name (`status.ts:1041-1047`), so a new field does not leak into the document.
- The closing line is `renderNextColon(first)` for the first wait in print order (projects in order, then `p.known`) whose `first` is not null.
- If no wait has one, print no `next:`. Printing `next: one of: …` would name more than one command.

The test at `status.test.ts:544` (*"prints no next: line after the block"*, from `7f15eaf40`) asserts the opposite of this ticket. Replace it: there is a `next:` exactly when a ranked wait exists, and it is the last line.

## Waits and decisions as things: extend `Thing`, don't nest paint

Every `paint` key closes with a full reset (`colour.ts:71`, `` `${open}${text}${ESC}[0m` ``). So `thing()`'s `ink.accent(t.name)` (`output.ts:98`) cannot wrap a name that already holds `paint.signal('●')` and `paint.muted('#n')`. The first inner reset turns accent off for the rest of the line.

Extend #1771's `Thing` the same way its `failed` already works:

- add `waiting?: boolean`, which draws `${ink.signal('●')} ` before the name;
- add `id?: string`, which draws `${ink.muted(id)}  ` before the accent name.

That extends the renderer; it does not add a second one. `verify-seed.ts:181,423` is unaffected. If the title is empty, draw no accent span.

**Waiting on you** is one `Thing` per wait, inside `section('Waiting on you', things(...))`:

| Part | Value |
|---|---|
| `waiting` | `true` |
| `id` | `#ref` |
| `name` | the title |
| `sentence` | `${prefix}${oneLine(w.line)}`, the prefix rule at `:933` unchanged |
| facts | `[['run', w.command]]` |
| facts under `--all` | the `detail` remainders as more facts: the first keyed `detail`, the rest keyed `''` so they align as continuations |

0121 says *"A deeper structure is flattened into more facts"*. Indenting them again would be a third level.

**Decided for you** has the same shape with no `waiting`, because the comment at `:943` says *"Plain, never the amber of *waiting on you*"*. Its sentence is `t.system`, and it has no facts.

## Every line in a section, project heading first

The order inside each project block:

1. `heading(p.project)`
2. `Spend` (first block only, see below)
3. `Locks`
4. `Project`
5. `Queue`
6. `Waiting on you`
7. `Decided for you`

After the last block, a blank line and then `next:`.

- **`Spend` appears once, as the first section of the first project's block.** `report.spend` is *"Today's spend across every project"* (`status.ts:434`), and there is one ceiling. Repeating it in every block would read as each project's own figure.
  - It sits first because the Queue heading's *"nothing starts: ceiling"* (`:916`) points at it.
  - Its lines are what `:837-848` builds today, minus the colour fix below.
  - Every project and every single-project `status` shows the same facts as today.
- **`Locks`** holds the lines `:852-855` print flush left today. That is the `lockLine` results, or the *"could not read what holds …"* line. The title is 0126's word and the `--json` key's (`lockJson`).
- **Leading spaces:** `offerLine` and `offerFailedLine` (`:226`, `:231`) drop their leading `'  '`, and the `.trim()` at `:893-894` goes. Their only callers are those two lines and `status.test.ts:46-70`, and those tests change with them. The four-space pushes at `:934-953` disappear into `thing()`.

## Colour

- **Ids:** `#${r.ref}` in the table (`:905`) becomes `paint.muted(...)`; the waits and decisions are muted by `Thing.id`. `table` measures with `width()`, which strips colour (`output.ts:43`), so alignment survives.
- **Reached ceiling:** the line at `:844` becomes plain, neither `fail` nor `signal`. `fail` is a verdict and bold (`colour.ts:76`, `[1, 31]`). Amber means *"a person being waited on"* (`output.ts:60`), and the ceiling is a clock. The passed one stays `muted`.

## Tests

Every test can run at unit level, with no integration half involved.

- **`--json`:** `statusJson`'s *"pins the whole shape"* (`status.test.ts:212`) must pass unedited. That is the proof that `--json` did not move.
- **Keep every fact:** the list at `:512-538` keeps every entry. Only the strings whose layout changed are updated: the `offerLine` and `offerFailedLine` cases, and `'#1  Add the chapter'` at `:596`, which is now `#1  Add the chapter` with `●` before it.
- **Plain mode:** extend the plain-mode test at `:610`, which already clears `TERM` (per `7b1c94895`), with a fixture holding a wait, a decision, a reached ceiling and a pause. Add assertions on the plain lines:
  - no line starts with more than four spaces;
  - `Spend` and `Locks` come after the first `heading`;
  - the last line starts with `next: `.
- **Colour:** add a coloured assertion that the reached line holds no `\u001b[1;31m`.
