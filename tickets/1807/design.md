# #1807 design: start from attempt 2. It is already built on this HEAD

## Start from attempt 2's commits

Branch `agent/1807` is attempt 2, and `git merge-base HEAD agent/1807` is `689c63d07`, this worktree's HEAD. So its commits apply cleanly here. Bring over these five in order with `git cherry-pick`. Do not take `6ed656998`, the earlier design file.

1. `e1fc9282d`, `95988ac7f` and `a87c3eece`: ADR 0121's three amendments. On `main` these are `f4d6fa947`, `8047fba82` and `c274a4e4b`.
   - None of them is an ancestor of this HEAD (`git merge-base --is-ancestor f4d6fa947 HEAD` fails).
   - Without them, this worktree's `doc/decisions/0121-the-cli-output-and-input-contract.md:253-257` has no *"A unit test holds every command to `output.ts`"* bullet to remove, and no §1 rule that its failure message can quote.
   - Each commit touches only that ADR.
2. `e49cbc270`: adds `apps/cli/unit/output-only.test.ts` and deletes that *Not built yet* bullet, including its *"Until it exists, `seed list` and `seed show` …"* sentence.
3. `d30b71e0b`: the four `seed-branch.ts` lines, plus two assertions in `seed-branch.test.ts`.

0121 is a topic ADR (0100+). CLAUDE.md says *"A decision that changes is an edit to its topic's ADR"*, so removing the bullet is an edit, not a superseding file.

**I checked that the scan goes green on this HEAD.** I extracted `scan()` from `agent/1807:apps/cli/unit/output-only.test.ts` and ran it over this HEAD's `apps/cli/src`. It reports four hits and nothing else:

- `seed-branch.ts:665` `` `  ${line}` ``
- `seed-branch.ts:994`, `:995` and `:996`, the three `` `  git -C ${mergePath} …` `` lines

`d30b71e0b` removes exactly those four. `oxfmt --check` also passes on both files from `agent/1807`.

## The test's design, which stays as written

- It parses with the TypeScript AST. `typescript` is in `apps/cli/package.json:40`, and the same approach is used by `packages/event-store/unit/on-postgres.test.ts`.
- Sinks are `log`/`err`/`error`, bare or as a property, except on `Effect`, `Console` and `Logger` (test `:32`).
- `.write` is not a sink, so the clack frame in `prompt.ts` is not flagged.
- Regex literals and `new RegExp` are never read.
- Arrays are followed only within the same file.
- `ALLOWED` is empty (test `:42`), and a `stale` check fails any entry whose literal is gone.
- A fixed-source `describe` tests the detector.
- For `seed-branch.ts`, the answer on the ticket rules out an allow-list entry. Line 665 is the command's own indent in front of a try's lines, not "a run's own lines".

## Fix one thing in the test

The escape clause's fix text at test `:38` says *"or label() for a badge"*. No `label()` exists:

- `output.ts` exports `labelled` (`output.ts:159`).
- `packages/env/src/colour.ts:162` exports `badge(kind, word)`.

The ticket says the failure must say how to fix it, so a fix naming a function that doesn't exist fails that requirement. Change the text to name `badge()` from `@lingtai/env/colour` (and `labelled()` in `output.ts` for the label column).

## seed-branch.ts: what `d30b71e0b` does, and why

- `:665` becomes `for (const line of under(tried.success.lines)) world.log(line)`.
  - `under` is at `output.ts:76`, and its comment says: *"The lines of a section's body, two columns in (0121 §1); a blank line stays blank."*
  - The only visible change: a blank line from a try now prints as `''` instead of `'  '`.
- `:994-996` becomes `under([...three commands...])`, with `world.err` called on each line. The text after the indent stays byte-identical, including `commit        (after resolving and adding the files)`, whose inner spaces the scan correctly ignores.
  - Do **not** use `renderNextBlock` (`output.ts:190`). It adds a `NEXT` badge, which changes the layout of a stderr refusal. The ticket only allows the indent to move.
- It adds `import { under } from './output.ts'` next to the imports at `seed-branch.ts:17-23`.
- Neither line is coloured before or after, so plain mode has nothing to differ on.

## Why there is an attempt 3: the log decides, not the code

Attempt 2's work matches the ticket and the answer, and on this base its scan is green. Why it didn't land is in its run stream, which I can't read. Before changing anything, read the last `StepEnded` events of attempt 2's run (`agent/1807`, head `d30b71e0b`). Their `outcome.actions[]` hold each plugin's verdict and findings for `build` and `review`.

- **A review finding:** fix that finding on top of the cherry-picks. The `label()` fix above is the one I can see.
- **A red build:** rerun the same command. `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `HOME=/nonexistent pnpm test` are all unit-level here. The scan reads source through `new URL('../src/', import.meta.url)` (test `:213`), so nothing depends on `pnpm test:integration`.

## If the scan flags anything beyond the four lines

Something may land on the base before this work does.

1. First ask whether the detector is wrong, for example a literal that is never printed. If so, narrow the detector and add the case to the fixed-source must-pass list.
2. If the hit is real, it belongs to that command's sibling ticket. Report it as a finding with its `file:line`. Do not fix it here, and do not allow-list it.
