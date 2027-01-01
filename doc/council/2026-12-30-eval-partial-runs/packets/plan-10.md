raw: Council evals: draft 10, the findings on draft 9

Copy `tickets/draft-9/` to `tickets/draft-10/` and change only the copy. The audit is below. Check each finding against the code first; where one does not hold, say so with file and line and leave the text.

The Chair's rulings:
- Finding 1: accept both parts, if they hold.
- Finding 2: accept. Also, so that *same* cannot hide a lost pass: where both runs are full, E9 prints both verdicts beside the word; and a case still wrong whose kind of mistake changed (false alarm, miss, another element) says then and now. The word itself keeps its rule.
- Held-out line: a held-out case shows its name and failed items only. Drop runs right of three for it, and make the example, the text and *Done when* agree.
- Finding 3: accept. `page` joins `request` and `case` in what needs a new full run; the table, *The three fields*, the tests, E9 and #1942's edit follow. This changes a rule of the approved design (version 2: only what the model sees of a page counts), so mark it in `plan.md` as a change the owner must approve with publication.
- Finding 4: accept.
Your open point 1 is settled by finding 3. Open points 2 to 4 stay as they are.

Keep E9 short: replace rules, do not pile new ones on old. End with `tickets/draft-10/changes.md`: each finding, what you checked, what changed. Report the path and anything you did not take.

===== AUDIT 6 =====

1. E2b prevents replacement. The losing result survives locally if fallback succeeds, though E9 hides it behind the repository name. Direct wx can leave truncated JSON on interruption or failed write, concealing an older pass from E3. Replace the wx instruction with "Write complete JSON to a unique sibling temporary file, then link it exclusively into place. Ignore temporary files. Keep the local fallback. Test interrupted and competing writes." See apps/cli/src/doc-images.ts:212-245. Add "Give each invocation a unique runStamp component." Same-minute concurrent calls otherwise reuse session IDs (apps/cli/src/evals/run.ts:256, apps/cli/src/verify.ts:132, packages/agent/src/claude-code.ts:92-99).

2. E9's word is sound over matched case booleans only. A false alarm becoming a wrong element can mean same while losing a pass (score.ts:26-43). Cut "it is chance or a change to the code". Models and exact requests can differ (packages/verify/src/abilities.ts:70-80,319-323).

Replace conflicting selection and counting rules with "Scan older finished results newest first, naming and skipping unreadable files. Stop at a different grader. Otherwise skip zero overlap, including changed pages. If exhausted, distinguish no earlier run from no overlap. Pair equal case and page hashes first, requiring equal names for repeated keys on either side. Pair remaining same names once for exclusions, in priority order no hashes, case changed, page changed. Count each leftover once on its own side." Test these combinations and a rename that reuses an old name. Replace the held-out acceptance line with "For held-out cases show only names and failed items. Never echo parse errors containing file text, including in history or --against refusals." The proposed fields otherwise expose no held-out values.

3. E3 follows the approved rule but can preserve a false pass. In evals/layout/cases/hidden-element/page.html:1-4, first Board/null triggers retry. Retry Board/Cancel can start passing after CSS aligns Cancel, changing right to miss. Dry returns null for B twice (packages/verify/src/run.ts:940-945,1010-1013, apps/cli/src/evals/layout.ts:169-180,201-216). Act's labelled dry path checks the expected effect but misses changed wrong-control handlers, including one that now throws. Return to Chair for approval of "For page cases include page in freshness alongside request and case. Test unchanged requests with changed pages."

4. E9 is landable, dependencies acyclic. Add "When history's preceding line is unreadable, print cannot compare. Show the compared count alongside each word." Keep history's distinct baseline explicit. Omitting free comparison is reasonable. No eval or GitHub access.
