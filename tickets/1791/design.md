I read `end.ts` and `output.ts`. The one real decision is that the item lines print as they happen, so they can't be gathered into a single `section(...)` call at the end. The design note is below.

# #1791 — shape

## Where it goes

All the changes are in `apps/cli/src/end.ts`, plus one new unit test file. `output.ts` already has everything this needs:

- `under(lines)` is *"The lines of a section's body, two columns in (0121 §1)"* (`output.ts:75-78`).
- `section(title, lines)` is just `[heading(title), ...under(lines)].join('\n')` (`output.ts:81-83`).
- `symbol.fail()` is `paint.fail('✗')` (`output.ts:64`).

Nothing gets added to `output.ts`.

## The decision the ticket doesn't make: stream through `under`, don't buffer into `section`

Read literally, "inside `section(...)`" means collecting every item line and printing `section(heading, lines)` once at the end. **Don't do that.** Keep the heading print at `end.ts:67-80` where it is, and print each item line as `under([line])[0]` at the moment it is logged today. The output is exactly what `section` would produce (same heading, same two-column indent from the same function), and the timing doesn't change.

There are two reasons:

1. **The loop does network IO per item**, and the item lines are its progress. `projectClientEffect` / `currentRecipeEffect` (`end.ts:104`, `:109`) and `tellGitHubAboutEffect` (`end.ts:125`) all run inside the `for` loop at `end.ts:89`. If the lines were buffered, a replay of many items would show only the heading until the very end. The ticket says *"What the command does: unchanged."*
2. **An interruption would lose lines that are already done.** `end.ts:130-132` re-fails the cause when `Cause.hasInterruptsOnly(cause)`, so a Ctrl+C partway through leaves the loop and never reaches `:145`. Today every item replayed before the Ctrl+C has already printed its `✓`. Those items wrote `EndActionsResolved` and told GitHub, so they are real effects. A buffered `section` would print none of them, and the user wouldn't know which items to re-run.

So the lines at `:92`, `:138`, `:141` and `:145` each become `log(under([…])[0]!)`, or a small local `const item = (line: string) => log(under([line])[0]!)`. That way no literal `'  '` appears in `end.ts`, which is the first box of *Done when*.

## Not a list of things

#1771's renderer is `thing`/`things` (`output.ts:91-123`): *"a name, a sentence, and facts"*. A replay line is a single outcome line with a `✓`/`✗` in front. It has no facts block, and there is no blank line between items. Do **not** draw these lines through `thing`. That would turn each item into two or three lines and put the outcome in `accent`. The ticket's *"use its renderer, do not write another"* is about not writing a second list renderer, and `under` isn't one.

## The refusal

At `end.ts:61-63`, prefix the existing sentence with `${symbol.fail()} `. Leave everything else as it is: it stays on `log` (stdout, as today), still returns `1` at `:64`, and keeps the same words. The `nothing to replay` line at `:57` is the 0121 §1 *"says so in one line and exits 0"* case and isn't touched. Neither is the `noteConductor(log)` line at `:149`; it comes from `conductor-note.ts` and belongs to another command's ticket.

## Testing: pull the line text into pure functions

Nothing in `apps/cli/unit` pins `end replay`'s output today. The only matches for it are help/usage strings (`five-commands-cli.test.ts:90`, `doctor-titles-projects.test.ts:71`). `endReplay` itself reads the live log (`endedWithoutEndActionsEffect`, `end.ts:50`), and the ticket says not to pin that.

So export the line-making from `end.ts` as pure functions that take fixed input. For example: `skippedLine(item)`, `replayedLine(item, ref)`, `notReplayedLine(item, why)`, `countLine(n)` and `noAppLine()`, each returning the already-indented string (or the flush refusal). Then test them in `apps/cli/unit/end-replay-layout.test.ts`:

- With `vi.stubEnv('NO_COLOR', '1')`: `paint` asks `coloured()` on every call (`colour.ts:57-58`, `:71`), so the stub takes effect without re-importing.
  - Each item line and the count start with exactly two spaces and contain no `\u001b`.
  - The refusal starts with `✗ no GitHub App configured`, with no leading space.
- One assertion with colour on (`FORCE_COLOR`, or a check after `stripColour`), so the `✗` is shown to come from `paint.fail` and isn't a literal.

The whole check is unit-level: `pnpm typecheck` and `HOME=/nonexistent pnpm test`. No integration test covers `end replay`'s layout, so nothing is waiting on the 803-second half.

## Not changing

- `--json`: there isn't one. `end` is `changes`, as the ticket says.
- Exit codes `0`/`1`, and stdout as the only stream.
- Which items are skipped, replayed or failed, and in what order.
- No ADR is contradicted. This is 0121 §1 (sections) and §2 (`✗` in `fail`) as written.
