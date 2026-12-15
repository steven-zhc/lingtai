# #1795 design: pause and resume print a table and a closing `✓` line

## The rule's text is not in this worktree

The ticket cites 0121 as amended in `f4d6fa947`, `8047fba82` and `c274a4e4b`. None of those commits is an ancestor of `HEAD`: `git merge-base --is-ancestor <c> HEAD` fails for all three. So `doc/decisions/0121-the-cli-output-and-input-contract.md` in this worktree has no rule for indentation or bold. Read it with `git show main:doc/decisions/0121-the-cli-output-and-input-contract.md`. It says: *"Every command builds these through [output.ts] … and no command writes its own leading spaces or paints its own colour"*. Its §2 table maps `held` to *"held by a person"* and `muted` to *"ids, clocks, hashes"*.

Nothing below contradicts an accepted ADR. `output.ts` needs no edit:
- `table()` (`apps/cli/src/output.ts:130-153`) pads with `width()`.
- It falls back to `keyValues` blocks when `columns` is narrower than the table: *"A table wider than the terminal becomes one key/value block per row (0121 §4)"* (`:126-128`).
- It draws every line at column 0.
- `symbol.pass()` (`:63`) is the `✓`.

#1771's `things()` (`:121`) is also present, but use the table. Every row here has the same few facts, which is §1's *"facts that repeat are a table with a header row"*.

## Split each command into "do" and "draw"

Today each command logs as it goes: `log(\`${project}: paused\`)` at `project-pause.ts:70`, and likewise at `:72`, `:98`, `:99` and `:129`. Change that:

- **Do.** The Effect loop stays as it is: the same calls, order, `select`, retry in `lift` (`:107-122`) and exit codes. It now pushes one row per project instead of logging.
- **Draw.** Two pure, exported functions return `string[]`:
  - `pauseLines(rows, { columns })`
  - `resumeLines(rows, lifted, { columns })`

  The Effect logs what they return through `log`. This is the same split as `refusalLines` in #1794 (`tickets/1794/design.md`, *`sayRefusal` → `refusalLines`*), and it is what lets the test use fixed input.
- **Width.** Add `columns?: number` to `ProjectPauseOptions` (`:16-22`). When it is unset, use `process.stdout.columns`, as `cli.ts:57` does. `undefined` (a redirect) means the table is never folded (`output.ts:127`).
- **Caller.** `daemon.ts:1027` passes nothing new.

A row is `{ project, state: 'paused' | 'resumed', by?, since? }`.

### pause

- **Header.** `PROJECT  STATE`, plus `BY  SINCE` only when at least one row is `already`.
  - `pauseProject`'s `appended` answer carries no time: `{ kind: 'appended' }` (`packages/project/src/commands.ts:73`). Leave a fresh row's SINCE blank. Do not invent a clock and do not add a read.
  - Set a fresh row's BY to the `by` argument.
- **Cells.**
  - STATE is `paint.held('paused')` for both kinds. Both are a person's pause. `stateInk` has no `paused` case (`packages/env/src/colour.ts:177-199`), so call `held` directly.
  - SINCE is `paint.muted(since.toISOString())`. Keep the ISO text, because the ticket asks for the colour and not a new format.
- **Last line.** `${symbol.pass()} paused — ${IN_FLIGHT_FINISHES}`. This keeps `IN_FLIGHT_FINISHES` (`:51`) on the final line, so `project-pause.test.ts:77`'s `lines.at(-1)` still holds.
- **No registered projects.** `no registered projects — nothing to pause` (`:62`) stays as the whole output.

### resume

- **Header.** `PROJECT  STATE`. Each row's STATE is `resumed`, in plain text. The green is the `✓`'s and is not repeated.
- **Setup's pause.** When `lift` returns a control, `` `lifted the setup's pause — ${reason}` `` follows the table as a plain line at column 0, with the words unchanged. It is not a project, so it is not a row. `:115` and `:170` pin its text.
- **Last line.** `${symbol.pass()} resumed`, when `did > 0`.
- **When `did === 0`, print one line and nothing else** (0121 §1: *"A command that has nothing to say says so in one line and exits 0"*):
  - **Bare:** `nothing to resume`, unchanged. `:130` and `:137` pin it with `toEqual`.
  - **Named, not paused:** today this is `${project}: not paused` (`:99`). It becomes `nothing to resume — ${project} is not paused`. A one-row table saying `not paused` followed by a `✓ resumed` would be false.

So a resume table only ever holds `resumed` rows. That follows from `:92`, where bare resume skips any project that is not paused.

## The decision the ticket leaves open: a failure halfway through

Today a store failure on the second project still leaves the first project's `lingtai: paused` on screen. Each line is logged before the next append, and the error goes to stderr at `daemon.ts:1033-1035`. Drawing once at the end would lose that line while the pause stays in the log, which is a layout change that hides an action.

- Wrap the loop with `Effect.onError` (or `tapErrorCause`) so the rows collected so far are drawn (table only, no `✓` line) before the error propagates.
- Do the same for resume when `lift` fails after projects were resumed: draw the rows and no `✓` line.
- Exit code 1 and the stderr message are unchanged.

`ProjectPaused` / `ProjectResumed` on `projectStream(name)` are what settle which pauses landed. The unit test reads them back with `w.types(...)`.

## What does not move

- **The refusal for an unknown name.** It keeps its text and stays on stdout through `log` (`:47`), with exit 2 (`:60`, `:86`). It carries no colour today, and the ticket does not name it.
- **`--json`.** Neither command has it. The usage is `lingtai pause [project] [--no-color]` (`commands.ts:425`) and `lingtai resume [project] [--no-color]` (`:436`). No document can change.
- **Events, the `lift` retry and exit codes.**

## Tests (unit, all runnable)

- **New `apps/cli/unit/project-pause-render.test.ts`, on fixed rows.** Save and restore the environment as `restart-render.test.ts` does.
  - **Plain mode:** with `NO_COLOR=1`, no line contains `\x1b[`.
  - **Colour on:** with `FORCE_COLOR=1`, `TERM=xterm`, the output after `stripColour` equals the plain output.
    - The `paused` cell carries `held`'s `\x1b[35m` (`colour.ts:78`).
    - The ISO clock carries `muted`'s `\x1b[2m` (`:80`).
  - **No leading spaces:** no line starts with a space.
  - **Closing line:** the last line starts with `✓ paused` or `✓ resumed`.
  - **Narrow terminal:** `columns: 10` gives key/value blocks, not a table.
  - **Mixed table:** a mix of fresh and `already` rows gives the four-column header.
- **Update, do not delete, in `project-pause.test.ts`:**
  - `:61`, `:66` and `:76`: match stripped lines, for example `/^lingtai\s+paused/` and a row containing `human:a`.
  - `:103`: becomes `[…table…, '✓ resumed']`, then `nothing to resume — lingtai is not paused`.
  - `:114`: a `resumed` row.
  - Under vitest stdout is not a TTY, so these already run plain (`colour.ts:56-65`).
- **Add one failure case:** the second `pauseProject` fails. The first project's row is printed, there is no `✓` line, and the error propagates.
- **Integration half:** nothing there pins these strings (`rg` over `apps` and `packages` finds none), so nothing depends on it.
