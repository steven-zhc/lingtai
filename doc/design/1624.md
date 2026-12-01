## The shape of #1624

There are two changes. Everything else in the ticket is already settled.

**1. The range is one flag in the workflow.** Delete `--first-parent` from `.github/workflows/release.yml:227` and keep `--no-merges`. Rewrite the step comment at `:220–221` ("*ADR commits (`NNNN: …`) land directly on the first-parent line; the ones inside an agent branch are already in the tickets section (#777)*"). It should say the log reads every non-merge commit in the range, because a team project's ADR commits reach `main` behind a PR merge's second parent. Copy the wording #1623 used one step up, at `:205–207`. Keep `:222` ("*`git` runs here so a failure fails the step; the script reads files*"). It is still true.

**2. Deduplication goes in `renderDecisions`, not in `decisionCommits`.**
- `decisionCommits` (`apps/release/src/decisions-changed.ts:14`) stays a plain filter: one entry per matching subject, in log order. The Done-when count of 30 is a count of commits, so this function must not collapse anything.
- The ticket's test hands the duplicate to `renderDecisions`, so the rule has to live there.
- Rewrite the docstring at `:13` ("*ADR commits from first-parent subjects*") and the header at `:2–4` ("*directly on the first-parent line … ADR edits inside an agent branch are in the tickets section*"). They should say every non-merge commit in `PREV..TAG`. The header keeps its #777 citation, but must not repeat the agent-branch exclusion.

**The trap is which end of the input "oldest" is.** `:40` builds each ADR's list by prepending, on the comment "*log is newest first*". So the input is newest-first, and the oldest occurrence of a sentence is its **last** occurrence in `commits`.
- The obvious implementation is a `Set` that skips a sentence already seen while walking `commits` forwards. That keeps the **newest** position, which is wrong.
- Two correct options:
  - In the `:40` loop, when the sentence is already in that ADR's list, remove it before prepending.
  - Or build the lists as today, then keep the first occurrence of each sentence in each list. The list is already oldest-first by then, so "first" means oldest.

  Either is fine. Pick whichever reads plainer, and keep the "*log is newest first*" comment accurate.
- Deduplicate within one ADR only. The same sentence under two ADRs prints under both, because the key is (adr, sentence).

**How to write the test.** The ticket's case is: input `[{0121,'x'}, {0121,'y'}, {0121,'x'}]`, newest first. Assert the exact output with `toBe`, as the existing test at `apps/release/unit/decisions-changed.test.ts:32` does. The expected lines under 0121 are `  - x` then `  - y`. That is the order you get by reversing the input and keeping the first `x`; it is not just "contains `x` once". The forward-`Set` bug would print `y` then `x`, so this assertion catches it.

**The other Done-when items:**
- **v0.16.0 count.** The "30 entries over 0108/0112/0125/0130/0131" check is a person running `git log --no-merges --format=%s v0.15.0..v0.16.0`. They feed the output to `decisionCommits`, for example with `node -e` importing the module, or simply by running the script with the two files. That runs `git` on the real history, so per 0060 §1 it is not a unit test. Do not add it to `unit/`. The unit-level stand-in is the existing `decisionCommits` test at `:6` (it takes every matching subject, in order) plus the new dedupe test.
- **Ordering.** Dropping `--first-parent` changes git's default order to commit-date order across both parents. The ticket rules out any assertion beyond "the reverse of the input lines", and the existing test at `:23` already asserts only that.
- **ADRs.** No ADR owns the release notes, and none is contradicted. The #777 reversal is the ticket's own decision, not an ADR edit.
- **Effect ratchet.** It is unaffected. The change adds no `async` and no `Effect.run*`, and the script stays synchronous file reads at its `import.meta.main` edge.
