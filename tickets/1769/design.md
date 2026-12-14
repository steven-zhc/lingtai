# Design note: #1769, `--help` paints invocations, wraps prose, answers a subcommand

## Before you start: the ADR text is not on this branch

ADR 0121's amendment `68e4f75ab` is on local `main` and not in this worktree's history. Here `doc/decisions/0121-the-cli-output-and-input-contract.md:130` still says *"A line is never wrapped by the command"*, which is the opposite of what the ticket builds. The file has not changed on this branch since the merge-base `370b14496`, so make `git cherry-pick 68e4f75ab` your first commit. If it does not apply cleanly, stop and say so; don't reword the ADR yourself. This is the amended decision, not a contradiction of it, so no superseding file is needed. Read the amended §4 and §8 with `git show 68e4f75ab`.

## Where the change goes

- **`help.ts`**
  - `commandHelp(name)` (`help.ts:28`) becomes `commandHelp(name, { columns?, subcommand? })`.
  - `helpCommand` (`help.ts:67`) is the one place that reads `process.stdout.columns` and the subcommand word. It passes both in.
  - Precedent for passing the width in: `report.ts:334` (`io.columns` with `process.stdout.columns` as the fallback).
  - The renderer itself stays pure, so `help.test.ts` can render at 70, 100 and 140 columns without a TTY.
- **The wrap**
  - Width is `columns === undefined ? 80 : Math.min(columns, 100)`.
  - Lay out with `width()` (`output.ts:45`), never `.length`.
  - Wrap plain text first, then paint the invocation lines with `paint.accent`. That way the colour/no-colour test (`help.test.ts:169`) still compares the same text.
  - The `usage` section indents by two (`section`, `output.ts:73`), and that indent counts against the width.
  - A word longer than the space left goes on its own line and overflows. It never loops.
- **Reuse the layout for `doc/cli.md`**
  - Make the layout one exported function that is plain and unpainted, e.g. `usageLines(usage, columns): string[]`.
  - `renderCliPage` (`cli-doc.ts:150`, today `...c.usage`) calls it at 80. Then the page equals `--help > file`, minus the header, and stays deterministic.
  - `doc/cli.json` keeps `usage: string[]` (`cli-doc.ts:24`). It now holds unwrapped paragraphs, because a manifest is data. Regenerate both with `pnpm docs:cli`.

## The data stays `readonly string[]`, and one string is one paragraph

`commands.ts:10`–`:13` describes the current shape: *"`usage` is the invocation at the left edge with its prose and flags indented beneath it"*. Keep that type. Then `cli-doc.ts:24`, `jsonOnEveryInvocation` (`cli-doc.ts:99`) and the flag check (`cli-doc.test.ts:54`–`:64`) keep working without changes.

What changes is what one string means.

**A string starting `lingtai ` is an invocation.**
- It is painted and never wrapped.
- `ticket new`'s hand-wrapped invocation (`commands.ts:258`–`:259`, `'    [--body <t> | -]'`) is joined into one line, even though that line runs past 80.

**Any other indented string is one paragraph.** Its leading spaces are its indent, and continuation lines hang as follows:
- **Flag rows.** If the text after the indent has a run of two or more spaces, the continuation lines up after that run. This is the `--flag <x>  description` row in `add` (`commands.ts:52`–`:55`) and `run` (`:115`–`:119`). I checked: no prose line in `commands.ts` has an inner double space, so only flag rows match.
- **Everything else** hangs at its own indent. This covers description lines indented six under a flag (`:56`–`:57`).

**Join only lines that continue a sentence.**
- A line that starts a new thought keeps its own string at its own indent. Example: `run --max`'s `'                continues what you approved first…'` (`:117`). Joining it to "stop after n items" would change the prose, which is out of scope.
- `board`'s `'  pnpm --filter @lingtai/board dev'` (`:284`) stays its own string. It is a command, not prose, and `cli-doc.test.ts:57` exempts it only while it begins with `pnpm`.

**Update the header comment** at `commands.ts:10` to say the new rule: paragraphs, no hand wrap, wrapped by `help.ts` per 0121 §4.

## What counts as a block

**A block is one or more consecutive invocation lines plus the paragraphs beneath them.**
- The blank line goes between blocks, not between invocations in the same block.
- This matters for `service` (`commands.ts:463`–`:464`). Its two invocations share one paragraph that describes both. Splitting them would leave `install|start|…` with no prose, so `service start --help` would print a bare line.
- With grouping, `service start --help` and `service status --help` both print that block. The same goes for `verify run` (`:795`–`:796`).

**The one left-edge line that is not an invocation is a note for the whole command.**
- It is `ticket`'s `'--project <p> is required with more than one project registered.'` (`commands.ts:266`).
- Print it after the last block, separated by a blank line, in both whole and subcommand help.
- Don't attach it to `ticket edit`.

## Choosing a block

**The subcommand words of a block.** Take each invocation line, strip every `[...]` group, and take the third whitespace token (after `lingtai <name>`). Split it on `|` and keep the parts that match `/^[a-z][a-z-]*$/`.
- That gives `service` → install, start, shutdown, restart, uninstall. Stripping `[why]` is what joins `restart` and `uninstall` onto the `|` run, which the ticket's own example (`install|start|shutdown`) would miss.
- A third token starting `<`, `-` or `"`, or no third token, makes a **bare** block. Examples: `pr`'s `lingtai pr [<project>]` (`:150`), `backlog`'s `:204`, `report`, `answer`.

**The subcommand asked.** It is the argument right after the command word, unless it starts with `-`. For `help seed run`, it is the argument right after the word that `commandAsked` (`help.ts:60`–`:64`) picked.
- Don't use "the next non-flag", or `seed --project lingtai run --help` would read `lingtai` as the subcommand.

**Outcomes:**

| Case | Answer |
|---|---|
| The command has no subcommand words | Whole help. Keeps `shutdown deploying --help` (`help.test.ts:149`) and `now foo --help` as they are. |
| The word matches | Every block it names, e.g. both `ticket new` blocks (`:252`, `:258`) and both `env set` blocks (`:307`, `:309`). Then the note, if any, and the examples that begin `lingtai <cmd> <word>`. If none begin that way (`service start`), leave out the `examples` heading. |
| No match, but the command has a bare block (`pr`, `backlog`) | The word is the positional (`pr lingtai --help`), so print the whole help with **no** "no subcommand" line. |
| No match otherwise | One line on stdout naming it, e.g. `lingtai seed has no subcommand "nosuch"`, then the whole help, exit 0. Use stdout, not stderr as `unknownCommand` does (`help.ts:42`–`:45`): a question was answered, and §8 says help exits 0. |

**The header.** On a subcommand answer, it is `lingtai seed run` with no task line. `seed`'s task (`commands.ts:834`) is *"run, write, merge, drop, list and show seeds"*. It names `write` and the others, so the use case "none of `write`…" would fail on the header alone. Keep the reads/changes line.

The root listing (`rootHelp`, `help.ts:14`) is untouched.

## Tests: assert structure, not screens

- **Replace `help.test.ts:165`–`:167`** with these checks, over every command, at `columns` 70, 100, 140 and `undefined`:
  - Every line that is neither an invocation nor an example has width ≤ `min(columns ?? 80, 100)`.
  - Invocation lines are never split. Each `usage` string that starts with `lingtai ` appears verbatim as one output line.
  - Under `FORCE_COLOR`, each invocation line is wrapped in the accent escape.
  - A blank line comes before every block after the first.
- **Hand-wrap check, standing in for "no hand-wrapped prose remains".** Fail on two consecutive paragraph strings at the same indent where the first does not end in `.` `:` `;` `?` `)` and the second starts lower-case. If an exception is real, list it in the test by name rather than loosening the rule.
- **Subcommand selection.**
  - For each of the ten commands the ticket lists, each subcommand word's answer contains only blocks that name it.
  - `seed nosuch` → the line, the whole help, code 0.
  - `pr lingtai` → whole help with no line.
  - `help seed run` equals `seed run --help`.
- **`cli-doc.test.ts`** stays as it is and goes green after `pnpm docs:cli`.

Everything here is unit-level. Nothing depends on `pnpm test:integration`, and nothing reads the log.

---

I wrote this from the code without changing the worktree. Run `pnpm docs:cli`, `pnpm typecheck` and `HOME=/nonexistent pnpm test` before committing; none of them was run while writing this.
