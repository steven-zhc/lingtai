# Ticket audit 4 (of draft 6): blocked on E2c, E2b, E5 and the #1938 edit

By codex gpt-6.3-astra on Harbor, `ctx_7520f79a30da`. As received.

raw: Draft 6 is blocked for publication. I checked ddfa1ae1c against c3b2f0d2b, the supplied design and decisions, and the four live GitHub issues and dependencies. All OLD excerpts and titles match.

- Ready individually — E1, E2a, E3, E4, E6, E7, E8, edits #1642 (still parked), #1940 and #1942.
- Blocked — E2c, E2b, E5 and edit #1938.
- Ready with notes — doc-grading-guide.md. Apply E2b’s wording fix to results-format.md before publication.

**Blocking replacements**

1. E2c, replace the answer and element predicates and clarify the first two rows. In a window case, correct A and a distinct extra B can be right today. “Exactly” could reject it. A missing required B wins even if A is wrong (apps/cli/src/evals/layout.ts:192–216, packages/verify/src/run.ts:309–317,940–945).

“Fail answer as no answer if the call failed, asPlace returns null or the first labels are null. An unresolved label still stops before grading. For element use namedLabelled unchanged. Compare A always and B only when labelled, including null labels. Reject identical non-null refs even for the window. Before classifying any other mismatch, return not found if either required non-null label got null. Test both window cases and mixed mismatches.”

2. E2b and results-format, replace every ‘no Markdown’ requirement, including acceptance. “Write no Markdown result. Keep prompt.md for parts and prompt.snapshot.md for full runs when a first prompt exists.” Today the first paid call supplies the snapshot (apps/cli/src/evals/score.ts:93–97) and a test requires it (apps/cli/unit/evals-layout.test.ts:418–420). Add to E2b “On an accepted part or full run, a failed dry pass saves incomplete in its usual location with zero cost, no grades and the reason. Standalone dry writes nothing. A failed repository write saves incomplete locally. A failed prompt write also means incomplete.” See apps/cli/src/evals/run.ts:174–189,227–235 and score.ts:39–43.

3. E5, amend the four-step description. “For a missing target check that a forbidden effect marker is absent before and after the do. Expect no Page.act and unchanged text, read before close even when the last check is skipped. For present targets require exactly one Page.act for action to pass. Observe uncaught script errors independently of Page.act and text. A script or measurement fault overrides even a wrong choice or unreadable answer.” A handler can write the right line then throw. Page exposes no script errors (packages/verify/src/ports.ts:184–248, run.ts:685–689,1155–1161). Test that case. E5/E6 otherwise distinguish extra visible lines.

4. #1938, replace the added second sentence. “E2b leaves the judge’s commands and rule for committing results undecided. Before lifting the hold, reconcile the requested committed result, --model override and snapshot timing.” E2b’s Names explicitly excludes it. Use a fake filesystem for unit tests (CLAUDE.md, suite rules).

**Notes**

E2b is large but reviewable after E2c. Pass, ordinary early failure, combined limit, cap, partial case and Ctrl+C are clear. Keep held-out values out of progress and why on screen. Scrub modelReason too and retain the home-path and session-id ban across all JSON fields.

E3 preserves newest finished, early failure, limit changes, grader changes and unreadable-result rules. Incomplete runs are reported and skipped. A finished E2b file lacking hashes means never measured.

The guide should label comparison views and model grading future work and limit three-run data to completed cases. Results-format should omit act expect and distinguish the pre-run commit from the later snapshot commit.

No cycle. Keep all holds and the operator’s page prerequisite. I ran no eval and called no model. I could not verify operator trials or event logs. I could not verify doc/council/workflow.md locally or at c619afa6e.
