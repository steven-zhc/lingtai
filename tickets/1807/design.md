# #1807 design: the output.ts scan, plus the four seed-branch lines it would catch

## Start from attempt 1, with one thing changed

An earlier attempt is on branch `agent/1807-attempt-1`, and it is not in this `HEAD`. It has two pieces:

- `5b2c2fcdf`, a design at `tickets/1807/design.md`.
- `83999685c`, which adds `apps/cli/unit/output-only.test.ts` (275 lines) and removes the 0121 bullet.

Take that design's decisions as they stand:

- Parse with the TypeScript AST, not a regex.
- The sinks are bare `log`/`err`/`error`, plus `.log`/`.err`/`.error` on any receiver except `Effect`, `Console` and `Logger`. `.write` is left out, so the clack prompt frame at `prompt.ts:174` is not flagged.
- Regexes and `new RegExp(…)` are never checked. That keeps `claude-token.ts:43` and `prompt.ts:86-87` quiet.
- Arrays are followed only within the same file.
- The allow-list starts empty (`output-only.test.ts:42`: `const ALLOWED … = []`). Entries are keyed on the literal's text, and a `stale` check fails any entry whose literal is gone.
- Each failure line names the clause and the fix.
- A fixed-source `describe` tests the detector itself.

Bring the test file over with `git show 83999685c:apps/cli/unit/output-only.test.ts`, then read it against that design rather than trusting it.

**What changes from attempt 1** is its *"When the tree is not green"* section. It said a real hit in `seed-branch.ts` is *"the defect of the sibling ticket … do not fix the command here"*. The ticket's answer reverses that: `seed-branch.ts` has no sibling ticket, so its four hits are fixed in this ticket, through `output.ts`, with no allow-list entry. Nothing else in `apps/cli/src` changes.

## The ADR lines are not in this worktree yet

`HEAD`'s `doc/decisions/0121-the-cli-output-and-input-contract.md:253-257` has only the `init` bullet under *Not built yet*. The commits that added the bullet this ticket removes (`f4d6fa947`, `8047fba82`, `c274a4e4b`) are on `main`, but `git merge-base --is-ancestor f4d6fa947 HEAD` fails.

Attempt 1 cherry-picked all three (`fc1f3aa0f`, `f061d5786`, `3f6731d2e` on `agent/1807`), and each touches only that ADR. Do the same, then delete the whole *"A unit test holds every command to `output.ts` …"* bullet, including its *"Until it exists, `seed list` and `seed show` …"* sentence. `83999685c`'s ADR hunk is exactly that edit.

0121 is a 0100+ topic ADR, and CLAUDE.md says *"A decision that changes is an edit to its topic's ADR"*. So this is an edit, not a superseding file.

## The four seed-branch lines

A grep for sink calls whose literal starts with a space (`(log|err|error)\(\s*['"\`] `) finds hits in only one file under `apps/cli/src`: these four.

- **`seed-branch.ts:665`**: `for (const line of tried.success.lines) world.log(\`  ${line}\`)`. These are the seed try's lines, shown under the `round N: trying <name>` line at `:649`. Write it as `for (const line of under(tried.success.lines)) world.log(line)`, where `under` is from `output.ts:76`. That function's comment: *"The lines of a section's body, two columns in (0121 §1); a blank line stays blank."*
  - The only change in what prints: a blank line in a try's output now prints as `''`, not `'  '`.
  - This is not 0121 §5's *"a run's own lines"* exemption. That covers the run's text, not an indent the command adds in front of it, which is why the answer says not to allow-list it.
- **`seed-branch.ts:994-996`**: the three `world.err(\`  git -C ${mergePath} …\`)` lines after *"the conflict is not resolved … to finish it by hand:"* at `:993`. Build the three commands as an array without the indent, pass it through `under(...)`, and `world.err` each result.
  - Keep the text after the indent byte-identical, including `commit        (after resolving and adding the files)`. Its inner spaces are not leading spaces, so the scan does not flag them.
  - Do not use `renderNextBlock` (`output.ts:190`). It draws a `NEXT` badge in the label column, which changes the layout of a stderr refusal rather than only moving where the indent comes from, and the ticket allows only the indent to move.
- `seed-branch.ts` imports nothing from `output.ts` today (its imports are at `:17-23`). Add `import { under } from './output.ts'`.

The text is uncoloured before and after, so plain mode has nothing to differ on. `under` adds no escape codes.

## Tests to add beside the scan

The scan proves the indent no longer comes from `seed-branch.ts`. These two prove the lines still read the same.

- In `apps/cli/unit/seed-branch.test.ts`, the test *"leaves an unresolved merge in its worktree and says how to finish it"* (`:621-636`) uses `toContain('git -C /wt/seed-merge.admins status')`. That passes with or without the indent. Add an assertion that `r.err` contains the exact element `'  git -C /wt/seed-merge.admins status'`, and the same for the `push` line.
- The test that briefs the next round (`:261`) feeds `lines: ['did not take: no row']`. Assert that `r.out` contains `'  did not take: no row'`.

These pin the 0121 layout on fixed input. They are not tied to the log or the machine: `SeedWorld` is injected (`seed-branch.ts:133-140`).

## When the scan is red on something else

The grep above only sees direct sink calls, not arrays that are printed. If the scan finds a hit outside `seed-branch.ts`:

1. First ask whether the detector is wrong, for example a literal that is never printed. If so, narrow the detector and add that case to the fixed-source must-pass list.
2. If the hit is real, it belongs to that command's sibling ticket. Report it as a finding naming the `file:line`. Do not fix it here, and do not allow-list it. The allow-list is only for 0121 §4's help prose and 0121 §5's run lines.

## Checks

Everything here is unit-level: the scan reads source through `new URL('../src/', import.meta.url)`, as `one-parser.test.ts:22` does. So `pnpm typecheck`, `pnpm lint`, `pnpm fmt:check` and `HOME=/nonexistent pnpm test` cover all of it, and nothing depends on `pnpm test:integration`.

The ticket's plain-mode box is answered by the fixed-source detector tests and the two seed-branch assertions above. No colour is involved in either.
