Subject: Eval ADR review recommends six fixes

## Must fix

Mirror the 0133 edits in Chinese.

1. **Case identity, 0133 §§7, 9.** Rewrite five of twenty seed sentences while keeping their expected answers. The phrase “the same page and labels” (Chinese “页面和标准答案都一样”) lets all twenty count. Only 15/20 are shared, below 80%, so advice must be *cannot tell*. Replace with “the same case hash, covering input, expected result and all fixture files” and replace “for each case its input” with “for each case its hash, input”. The sent prompt’s hash changes when the prompt under test changes.

2. **Change, 0133 §7 and `doc/glossary.md:106`.** Pass/pass/fail → fail/pass/pass flips two positions but stays 2/3. 0/3 → 3/3 must count as better. Replace “A case got better or worse when two of its three runs changed, and *wavered* when one did” and the glossary’s *Wavered* definition with “Compare counts of correct answers in the first three runs. A difference of one is *wavered*, at least two is *better* or *worse*, and zero is unchanged.” In Chinese use “前三遍做对的遍数至少差两遍”.

3. **Stale advice, 0133 §§7, 9.** Two runs A and B of the same version finish before any adoption. Adopt B, then A. A compared against nothing, so “one that was compared with a `live.json` since replaced” misses it. Replace with “one whose recorded `live.json` differs from today’s, including creation or deletion”. Replace “what it was compared with” with “the starting `live.json` or null, and what it was compared with”.

4. **Expected absence, 0134 §7:301.** The phrase “an element not found” would fail three correct nulls for the missing logo (`evals/layout/cases/missing-element/case.json:5–7`, `apps/cli/unit/evals-layout.test.ts:156–161`). Replace with “failure to find an element expected to be present”.

5. **Timeout, 0133 §8.** A correct answer followed by two grader timeouts becomes wrong. Replace “a second timeout is a wrong answer” with “a second timeout by the model under test counts as a wrong answer”. Add “Two failed grader calls interrupt the run. Summary failures follow §7.”

6. **Grader versions, 0133 §6.** A code grader starts rejecting swapped elements. Unchanged answers now look worse. Replace “A new rubric or a new grading model is a new version” with “Any change to grading rules, rubric or grading model requires a new version.”

## May wait for a ticket

None.

## Recommendation

Commit with these fixes. All five files applied cleanly against `origin/steven-zhc/studio` in a temporary directory. The hashes, links and cited code locations checked out.

