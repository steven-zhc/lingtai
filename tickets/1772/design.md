# #1772: how to build it

## Read the ADR from `main`, not from this worktree

This worktree's HEAD has none of the three amendments the ticket cites. `git merge-base --is-ancestor` reports `f4d6fa947`, `8047fba82` and `c274a4e4b` as **not** in HEAD, so `doc/decisions/0121-…md` here still says only *"`next:` only where the refusal names a command"* (line 162). Read the amended text with `git show main:doc/decisions/0121-the-cli-output-and-input-contract.md`:

- **lines 48–54:** *"Indentation has two levels and no third … no command writes its own leading spaces or paints its own colour."*
- **lines 186–190:** *"a detail the verdict carries is the lines of a section under it, two columns in, drawn by `output.ts`; and a command the outcome names to run is the closing `next:`, flush left … a note the command adds (no conductor is running) comes after the verdict line, never before it."*

This change follows the ADR, so the ADR needs no edit and no superseding file.

## Decision 1: `next:` is its own helper, not `renderNextLine`

The ticket offers *"build it from `section` and `renderNextLine`"*. Don't use `renderNextLine` for this.

- `output.ts:124-126` draws the `NEXT` **badge**, right-aligned in `LABEL_COLUMN`. `labelled` (`output.ts:113-115`) puts `' '.repeat(LABEL_COLUMN - …)` in front of it, so the line has leading spaces and is not flush left.
- 0121 on `main` (lines 76–77) limits that badge to *"this view [doctor's], and in `init`'s and `add`'s … the closing line is the `NEXT` label and the command, in place of `next:`"*. Every other command closes on the plain word `next:`.

Add a sibling to `output.ts`, e.g. `renderNextColon(command)`, that returns `` `next: ${paint.accent(command)}` ``.

Leave the word `next:` unpainted. Today it is `paint.muted` (`verdict.ts:45`, `:51`), but 0121 §2 gives `muted` to *"ids, clocks, hashes, and the area tag on a thing to fix"*, and a label is none of those. The Done-when line *"every colour from `paint`/`symbol` with 0121 §2's meaning"* rules the muted label out.

## Decision 2: indent the detail with a helper factored out of `section`

`section` (`output.ts:73-75`) paints its title with `heading()`, which is `paint.accent`. A verdict line is not a heading: its glyph already carries `pass`/`fail`. So don't pass the verdict line through `section`.

1. Factor the line-mapping out of `section` into an exported helper, e.g. `under(lines)`. It is the `line === '' ? '' : \`  ${line}\`` that is there now.
2. `section` then calls `under`.
3. `renderVerdict` calls `under` too.

This keeps one place in the codebase that writes the two columns. Keep blank-line handling exactly as it is today: an empty line stays empty.

## Decision 3: the order of the lines and where the note goes

`renderVerdict` (`verdict.ts:33-53`) returns:

1. The verdict line, unchanged in content.
2. `under([...detailLines, ...(note ? [note] : [])])`.
3. `renderNextColon(next)` last, if `next` is set.

The note is a line of the section, after the detail. It is not a flush-left line between the section and `next:`, because that would be a top-level fact with no heading (§1).

The `form: 'sentence'` branch (`verdict.ts:42-46`) keeps its one line and gets the same tail: the note under it, then the closing `next:`.

## Decision 4: `note` never reaches the `--json` document

- Add `note?: string` to `Verdict` (`verdict.ts:14-30`).
- Leave `verdictJson` (`verdict.ts:56-65`) alone: it must **not** emit `note`. The ticket says *"`--json` documents do not change"*.
- Keep the stream split. `conductor-note.ts:8-9` says the note *"goes to `progress`, so `--json` stdout is unchanged"*, and under `--json` that progress went to stderr (`progressFor`, `cli.ts:165-167`).
- So when `args.json` is set, `answerWith` (`cli.ts:170-187`) writes `verdict.note` to stderr with `console.error` after printing the document. In text mode the note goes to stdout through `renderVerdict`.

## Moving the note at the six call sites

`noteConductor` (`conductor-note.ts:112-115`) prints immediately. At each caller, replace it with a read of the line and attach the line to the verdict:

```
const note = yield* (deps?.conductorNote ?? conductorNote)()
… { ...answered, verdict: { ...answered.verdict, ...(note === null ? {} : { note }) } }
```

The callers are:

- `close.ts:80`
- `ask.ts:66`
- `fix-refusal.ts:73`
- `redo-step.ts:78`
- `start-new-attempt.ts:122`: keep its injected `deps.conductorNote`
- `answer-questions.ts:92`: put the note into the literal verdict at `:93-100`

Keep each `answered.code === 0` guard as it is.

Keep `noteConductor` itself. `backlog.ts:300` and `end.ts:149` still call it, and they are out of scope.

The note's text (`conductor-note.ts:53`) does not change.

## The other verbs

- **`now`, `pr submit`, `pr retry`, `pr rounds`, `pr back`, `pr summary`** go through `answerWith` (`cli.ts:380-462`) and get the fix with no change of their own.
- **`shutdown`** goes through `renderVerdict` at `daemon.ts:1083` and also gets it for free.
- **`approve`** goes through `logVerdict` (`approve.ts:315`) and also gets it for free.
- **`ceiling` and `account`** do not use the renderer at all. `ceiling-raise.ts:33-56` and `account-lift.ts:26-40` print bare sentences with `log(...)`. Don't touch them here: putting them on the renderer is their per-command tickets' work. Say so in the PR body so a reviewer doesn't count them as missed.

## Usage errors

`cli.ts:1969` and `:1975` print the bare `sentence` or `refusal`. Use the pattern already beside them at `:1951` and `:1962`: `` console.error(`${symbol.fail()} ${sentence}`) ``. The `--json` branches above them stay as they are.

## Not in this ticket

`8047fba82` also says *"a person is shown the ticket as `#n`, never its stream id"*. This ticket's Want and Done when don't ask for that, so leave `subject`/`ticketId` (`verdict.ts:35`, `:40`) as they are.

## Tests: all unit, no integration

Nothing under `integration/` pins these strings (a grep for `'  next: '` and `no conductor is running` across `apps` and `packages` finds no integration file), so everything can be checked inside the pass.

Update these tests to the new layout; don't delete them:

- `unit/verdict.test.ts:40`: `'next: lingtai approve lingtai --issue 617'`
- `unit/verdict.test.ts:52`
- `unit/verdict.test.ts:109`: the `next:` line loses its indent
- `unit/answer-cli.test.ts:116`: becomes `'✗ --into-body takes text\n'`
- `unit/answer-cli.test.ts:120`: the `--if-head` usage error gets the `✗` too
- `unit/answer-cli.test.ts:132`: the detail is still two columns in, so its string probably stays the same

Then grep `apps/cli/unit` for other pinned `'  next:'` strings.

Add these tests, each on fixed input with no store:

- **Plain mode:** with colour off, `renderVerdict` with `detail`, `note` and `next` returns exactly `[verdict, '  detail', '  note', 'next: cmd']`.
- **Note in the document:** `verdictJson` of a verdict with a `note` has no `note` key.
- **Note order at one call site:** a `startNewAttemptVerdict` with an injected `conductorNote` returning a line gets that line as `verdict.note` and logs nothing before the verdict. That function already takes `deps`.

Run `pnpm typecheck` and `HOME=/nonexistent pnpm test` to finish.
