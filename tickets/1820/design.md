# Design: #1820, the third attempt

## Start from attempt 2's tree, not from nothing

This worktree is cut at `6b5f649bd`, the base the pass always starts from (0072 §4: *"The cut does not move"*). Attempt 2 is on `agent/1820-attempt-2` (= `agent/1820`, head `746ac1daa`) and descends from exactly that commit (`git merge-base HEAD agent/1820-attempt-2` → `6b5f649bd`). Its shape was not refused. It stopped for a person on two review blockers, and the person answered both:

> Accept the narrow race. Reword the claims in steps-file.ts and tickets/1820/design.md:109 to say a save is preserved unless an editor writes through a descriptor it opened before the rename. Fix the curly-quote line too.

So this attempt is attempt 2 plus two edits. Start by laying attempt 2's diff over the base, leaving out its design note, which this document replaces:

    git diff HEAD agent/1820-attempt-2 -- . ':(exclude)tickets/1820/design.md' | git apply --index

That diff covers 44 files. It holds the whole shape the ticket asks for:
- `does not contain`;
- `cases.steps.json` keyed by sentence hash;
- translation in `checkCases`'s one call;
- `verify run`'s write-back;
- `build` that never writes;
- the implementer guard and the review exclusion over both paths;
- `mistranslated` in the red rounds;
- the PR section;
- the rewritten examples.

**Do not reopen any of it.** In particular, leave alone the keep commits (`d979f17fb`, `c6763331f`, `795b8d967`, `746ac1daa`) and the mechanics of `placeSteps`. Attempt 2's review left the keep commits standing. The question was asked about `placeSteps`, and the answer was *accept it*. Attempts 1 and 2 each spent their late rounds patching this same race (the `546b2d877`, `a22dae9d2`, `449371b58`, `6e03b6adc`, `5a2c5d947` subjects). A third patch is the failure mode the answer exists to stop.

## Edit 1: the write-back's contract is stated as the person worded it

This changes words only. No line of code in `placeSteps` changes. The contract, in one sentence for every place that states it:

> **A save made while `verify run` writes `cases.steps.json` back is preserved, unless an editor writes through a file descriptor it opened before the rename.**

The places in attempt 2 that claim more than that:

- `apps/cli/src/steps-file.ts:1-16`, the header. Line 2 says *"without replacing a save nobody read"* and line 5 says *"This closes it"*. Both are absolute and then contradicted by lines 10-15.
  - Rewrite it to lead with the contract above.
  - Keep the mechanism description: take aside by rename, compare with what the merge read, `link` the temporary into place, put a differing file back and merge again.
  - Keep the costs: the instant with no file, and the `*.aside` left by a kill inside it.
  - Keep the excepted case, stated as the exception and not as a footnote under a closing claim.
- `apps/cli/integration/steps-file.test.ts:1-6`, the header. *"does not replace a save it did not read"* and *"the failure it closes"* make the same overclaim; reword them the same way. The test bodies stay as they are.
- `apps/cli/src/verify.ts:495-500`, the comment above the lock. It already names the accepted case. Make its first claim match the sentence above, and do not add a second wording.

**This document's write-back paragraph, which replaces attempt 2's `design.md:109`:**
- Write-back takes a lock file made with `wx`, so two hand runs take turns.
- Inside the lock, the file is read as it is now. The new translations are laid over it, and an entry a person wrote since the run began stays theirs.
- The result is put in place by taking the file aside by rename, comparing it with what the merge read, and hard-linking the temporary into place (`link` fails rather than replaces). A difference is a save: it is put back and the merge is made again over it.
- A save is therefore preserved, unless an editor writes through a descriptor it opened before the rename. That save goes into the file taken aside, which is dropped, and the run reports success.
- This case is accepted (the person's answer above). A comparison of content cannot freeze an inode, and an editor does not take our lock.
- The other costs are an instant in which readers see no file, and a `*.aside` left beside the file if the process is killed inside that instant.
- A write that fails is said on stderr and is not a pass. The translation is lost and will be paid for again.

## Edit 2: `‘` obeys the opener rule its comment states

The comment at `packages/verify/src/translation.ts:37-39` (attempt 2) says:

> A `'` or `‘` opens a span only where no word comes before it and closes it only where no word follows

The guard at `:48` exempts only `'`:

    if (closer !== undefined && (ch !== "'" || i === 0 || !WORD.test(text[i - 1]!))) {

So a `‘` written after a letter opens a span. I ran the function body against `it said x‘y   z`: it returns `"it said x‘y   z"` with the whitespace kept, because the span is left open to the end. Two sentences that differ only in spacing after that point therefore hash differently.

**The fix is one line.** Apply the no-word-before rule to both openers: `((ch !== "'" && ch !== '\u2018') || i === 0 || !WORD.test(text[i - 1]!))`. Pin it in `packages/verify/unit/translation.test.ts`, beside the `‘…’` cases at `:71-83`:
- `normalSentence('it said x\u2018y   z')` collapses to `'it said x\u2018y z'`;
- the existing `‘don’t  panic’` cases stay green.

## What verifies this before the merge

- The curly-quote fix is unit, under `pnpm test`.
- Edit 1 is comments only. `apps/cli/integration/steps-file.test.ts` sits in the integration half (a temporary directory is the filesystem, 0060 §1), so nothing in the pass runs it. That is acceptable because no behaviour it exercises changes.
- The ticket's own `Done when` unit tests came with attempt 2's diff:
  - `does not contain`;
  - the prompt-leak test;
  - `build` failing an untranslated sentence without writing;
  - translate-once over an in-memory port;
  - `AgentFailed` on the steps file;
  - the review exclusion.

  Confirm they are still there after the `git apply`, rather than assuming it.
- Run `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `HOME=/nonexistent pnpm test`.
  - If the effect ratchet goes red, the fault is in the carried diff. Fix that code; **never raise `effect-ratchet.baseline.json`**.
  - Attempt 2 touched `doc/events.json`. If a check regenerates it and the result differs, take the regenerated one.

## Nothing here contradicts an ADR

0132 §7 says the hand run's entry *"is written back to the file, so the next run is the same run"*. It says nothing about concurrent saves, so the accepted exception is a statement about this implementation, not an amendment to 0132.

## The keep's rollback has one accepted instant (decided 2026-12-16)

`putBack` in `packages/conductor/src/keep-port.ts` reads each path it wrote, resets, reads it again, and only then runs `git restore`. A save made during the reset is seen by the second read and kept. **A person's save in the instant between that last read and the `git restore` can be lost, and the caller is only told the history moved.** The operator accepts this for every check-then-write in this ticket (`placeSteps`, this rollback, and the others): no lock, no rename workaround. A review finding that is only this window is not a blocker.
