# #1807: start from attempt 3, which is already built on this HEAD

## Bring over `agent/1807` and do not write the test again

`agent/1807` and `agent/1807-attempt-3` both point to `fd99f66a3`. `git merge-base HEAD agent/1807` is `689c63d07`, which is this HEAD. Cherry-pick these six commits in this order:

1. **`a7badfde4`, `2f6b5c350`, `df8f54335`: ADR 0121's three amendments.**
   - On `main` these are `f4d6fa947`, `8047fba82` and `c274a4e4b`. None of the three is an ancestor of this HEAD (`git merge-base --is-ancestor f4d6fa947 HEAD` fails).
   - Without them, this tree's `doc/decisions/0121-the-cli-output-and-input-contract.md:253-257` has one bullet under *Not built yet*, about `init`. There is no *"A unit test holds every command to `output.ts`"* line to remove, and no §1 two-levels rule for the failure message to quote.
2. **`3e5e6082d`: adds `apps/cli/unit/output-only.test.ts` and deletes that bullet**, together with its *"Until it exists, `seed list` and `seed show` …"* sentence.
   - 0121 is a topic ADR (0100+). CLAUDE.md says *"A decision that changes is an edit to its topic's ADR"*, so this is an edit, not a superseding file.
3. **`6c5ea575e`: the four `seed-branch.ts` lines** that the answer on the ticket assigns to this ticket, plus three assertions in `seed-branch.test.ts`.
   - `:665` becomes `for (const line of under(tried.success.lines)) world.log(line)`. `under` is at `output.ts:76`: *"The lines of a section's body, two columns in (0121 §1); a blank line stays blank."*
   - `:994-996` become `under([...])` with `world.err` on each line. The text after the indent stays byte-identical.
   - It does not use `renderNextBlock` (`output.ts:190`). That would add a `NEXT` badge to a stderr refusal, and this ticket only lets the indent move.
4. **`fd99f66a3`: widens the scan.** The scan now follows a value to the sink through:
   - bindings, resolved by the checker's symbol;
   - template `${}` expressions;
   - `||`, `??` and `&&`;
   - `.map` and the pass-through array methods;
   - `for…of` and `forEach`.

   It adds the four cases the review of attempt 2 reproduced to the fixed-source must-hit list, and adds five cases a literal that is never printed to the must-pass list. It also replaces the escape clause's fix text, which named a nonexistent `label()`, with `badge()` from `@lingtai/env/colour` and `labelled()` (`output.ts:159`).

Do not take `104e6ade3`. It is the previous design file.

## I checked that it is green on this HEAD

I copied `scan()` from `fd99f66a3` out of the tree and ran it over this HEAD's `apps/cli/src`, skipping `output.ts`. Nothing in the worktree was written.

- **Against HEAD as it is:** four hits and nothing else. They are `seed-branch.ts:665` `` `  ${line}` `` and `seed-branch.ts:994`, `:995`, `:996`, the three `` `  git -C ${mergePath} …` `` lines.
- **With `6c5ea575e`'s `seed-branch.ts` swapped in:** zero hits.

So the sibling tickets have landed on this base, and the scan's assertion over the whole tree passes with `ALLOWED` empty. Two other facts the test depends on:

- `typescript` is a dependency of `apps/cli` (`apps/cli/package.json:40`).
- The unit project's `include` is `'{apps,packages}/*/unit/**/*.test.ts?(x)'` (`vitest.config.ts:79`), so the file is picked up.

The test reads source through `new URL('../src/', import.meta.url)` and nothing else. Every check is at unit level and nothing here needs `pnpm test:integration`.

## Before changing anything: why attempt 3 did not land is in the log

Attempt 3's work matches the ticket and the answer, and on this base it is green. The reason it stopped is not in the code. Read the last `StepEnded` events of the run whose branch head was `fd99f66a3`. Their `outcome.actions[]` carry each plugin's verdict and findings for `build` and `review`.

- **A `review` finding:** fix that finding on top of the cherry-picks, and nothing else.
- **A red `build`:** run what the step runs: `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `HOME=/nonexistent pnpm test`. Fix what fails.
  - Lint is the one I could not run without writing in the worktree. `scan` is an `export` from a test file, and attempt 2's version had an IIFE inside a condition; check what the linter says about both.
- **If neither step went red** (the run ended on a wait or a ceiling, not a verdict), the cherry-picks alone are the change.

## Where the scan stops, and keep it there

The ticket's trap is a test that flags a literal it cannot see printed. `fd99f66a3` never follows:

- a call into another file;
- `.length`, `.trimStart()` and similar;
- a regex literal or `new RegExp`;
- `.write`.

The last one is deliberate: `prompt.ts` is the clack frame. If a review asks for any of these to be followed, answer with the test's own header comment, which says why each is left out. Do not widen the scan.

## If the scan flags something beyond those four lines

Something may land on the base between now and this run.

1. **First ask whether the detector is wrong**, for example a literal that is never printed. If it is, narrow the detector and add the case to the fixed-source must-pass list.
2. **If the hit is real**, it belongs to that command's own sibling ticket. Report it as a finding with its `file:line`. Do not fix it here and do not allow-list it.

`ALLOWED` stays empty. Line 665 is the command's own indent in front of a try's lines, not *"a run's own lines"* (0121 §5), and the answer on the ticket rules out an entry for any of the four.
