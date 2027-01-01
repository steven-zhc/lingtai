raw: Revise L9 after the independent check

The check found the four expected results sound, and two places where a page could satisfy the ticket and still be wrong. Both are accepted. Draft 1 is kept as `/Volumes/Forge/workspace/lingtai/doc/council/2026-12-30-eval-partial-runs/tickets/large-pages/L9-draft-1.md`; edit `/Volumes/Forge/workspace/lingtai/doc/council/2026-12-30-eval-partial-runs/tickets/large-pages/L9.md`.

**Accepted, blocking**
1. `branches`. A transparent centred group with left-aligned content measures 17 and 484.7 px, not 17 and 17, because contents are measured where nothing is painted (`packages/verify/src/playwright.ts:154-170`). Swapping the first two panels still passes both checks with the element in the wrong branch, since `apps/cli/src/evals/layout.ts:87-104` counts occurrences and not ancestry. Say: each panel is a region named for its heading; the centred group has a solid background, is named "Opening hours", and holds a heading and a narrower left-aligned table, both of that name. Test both saved branch pages for the order of panels and groups, one "Edit" in each group, the second "Opening hours" group inside North Quay, and the third "Edit" under Old Mill's "Notices".
2. `loans`. A unique "Jon Marsh", or titles in plain text, pass the listed tests and remove the difficulty. Say: all 70 titles are links, aligned left with the heading "Loans"; exactly nine say "The Salt Road"; Jon Marsh also borrows another title. Test these and the one pair in row 50 on both saved loans pages.

**Accepted, notes**
- Seven days of hours for each branch, so that the page stays large. Rebuild your scratch pages to this text, run the free check again, and correct the line counts if they move.
- Drop exact character counts. Cut the trial to one sentence.
- Keep advice and comparison apart where the 80% is named (lines 14 and 63): under 80% there is no advice. Check the wording against #2016.
- Say that 84 calls assume right answers and leave out the summary.

Keep the body no longer than draft 1. Save `/Volumes/Forge/workspace/lingtai/doc/council/2026-12-30-eval-partial-runs/tickets/large-pages/L9-draft-2.diff` (unified, draft 1 to the new text). Same rules: write only in `/Volumes/Forge/workspace/lingtai/doc/council/2026-12-30-eval-partial-runs/tickets/large-pages/`, no code, Git, GitHub or paid eval. Finish with worker_done: for each point the line, the free check's result, and anything you disagree with.
