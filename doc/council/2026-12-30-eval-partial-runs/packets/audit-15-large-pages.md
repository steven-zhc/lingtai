raw: Council ticket audit: L9, draft 2, the changed lines only

Both of your blocking findings and your notes were accepted. Below are the diff from draft 1 and the full new text. Same worktree and rules: read only, no paid eval, no model call, nothing written on GitHub.

Check only the changed lines: that each finding is settled, that the new text agrees with the rest of the ticket, the code and the published issues, and that a page which satisfies it gives the four expected results. The author added one thing: one style rule sets the left edge of the heading "Loans" and of the titles, and a unit test reads it. Say whether that is sound or needless. Do not look for more elsewhere.

Blocking means as before: an agent that follows the text would build the wrong thing, lose money or a result, or settle a wrong expected result.

Return as `worker_done`, starting with `raw:`, at most 200 words in full sentences: ready or blocked; each blocking finding with line and exact replacement text; notes.

===== DIFF =====
--- L9-draft-1.md
+++ L9.md
@@ -2,7 +2,7 @@
 Kind: feature
 Labels: feature, lingtai:hold, lingtai:brief
 Blocked by: #2017
-(size: one attempt. About 150 lines of code and 120 of tests, plus four case folders with about 42 kB of generated HTML)
+(size: one attempt. About 150 lines of code and 120 of tests, plus four case folders)
 
 ---
 
@@ -10,8 +10,8 @@
 |---|---|
 | **Problem** | 16 of `layout`'s 20 pages give the model at most four lines of snapshot, and the largest gives 101. Pages of Lingtai's own board give up to 611. So a full run says nothing about a page of real size. |
 | **Want** | `layout` has four more cases on two large, made-up pages, two of them held out. `pnpm evals --dry layout` ends with 24 of 24 right and 18 different questions. |
-| **Fix** | `evals/pages/make.ts` makes the two pages as text. Each case folder gets its own copy of the page it needs. |
-| **Watch out** | **Add four cases and change no old one.** Advice needs 80% shared cases, and 20 of 24 is 83%. Six new ones, or one old page reformatted on the way (19 of 24), make the next comparison *cannot tell*. **The expected results below are settled. Do not change one to make a page pass: change the page.** |
+| **Fix** | `evals/pages/make.ts` makes the two pages as text. Each case folder gets its own copy. |
+| **Watch out** | **Add four cases and change no old one.** Under 80% shared cases a full run is compared but gets no advice: *cannot tell* (#2016). 20 of 24 is 83%. Six new cases, or one old page reformatted (19 of 24), fall below. **The expected results below are settled. Do not change one to make a page pass: change the page.** |
 
 ## Use cases
 
@@ -23,23 +23,23 @@
 
 ---
 
-**What the model gets.** The two descriptions and the snapshot of the whole page (`packages/verify/src/run.ts:139-140`, `packages/verify/src/playwright.ts:474`), not only the part in view. Lingtai cuts nothing off it. The only limits are 120 seconds and $0.50 for a call (`apps/cli/src/verify.ts:141`).
+**What the model gets.** The two descriptions and the snapshot of the whole page (`packages/verify/src/run.ts:139-140`, `packages/verify/src/playwright.ts:474`). Nothing is cut off. The only limits are 120 seconds and $0.50 a call (`apps/cli/src/verify.ts:141`).
 
-**What large means here**: one page of three times the largest case today, and one as long as the board's longest pages. Measured in Chromium, without a model:
+**What large means here**: one page of over three times the largest case today, and one at least as long as the board's longest pages. Measured in Chromium:
 
-| Page | Characters | Lines | Elements with a ref |
-|---|---|---|---|
-| the largest case today, `table-buttons-one-name` | 4,334 | 101 | 91 |
-| Lingtai's board: home, report, landed | 8,263 to 35,705 | 144 to 611 | 122 to 550 |
-| `branches`, new | about 14,600 | 357 | 304 |
-| `loans`, new | about 30,000 | 795 | 720 |
+| Page | Lines | Elements with a ref |
+|---|---|---|
+| the largest case today, `table-buttons-one-name` | 101 | 91 |
+| Lingtai's board: home, report, landed | 144 to 611 | 122 to 550 |
+| `branches`, new | 381 | 328 |
+| `loans`, new | 795 | 720 |
 
-**Size alone did not make Haiku wrong.** In a trial on 2026-12-30, 14 `align` cases on saved board pages of 125 to 613 lines were right in all 42 runs. None had a missing element, and none was a `same space` check. So two of the four cases below are of those kinds. They may all be right too. Then they still show a later prompt or model that fails on a large page.
+In a trial on 2026-12-30, Haiku was right in all 42 runs of 14 `align` cases on saved board pages of 125 to 613 lines, none with a missing element or a `same space` check. So two of the four cases are of those kinds. If all are right too, they still catch a later prompt or model that fails on a large page.
 
 **The two pages**, of a made-up library:
 
-- `loans`: one table of 70 rows, with a title, a member, a copy, a date, and the buttons "Renew" and "Return" in each. Nine rows are copies of "The Salt Road". Exactly one of them is lent to Jon Marsh: row 50. Its "Return" is 3 px lower than its "Renew"; in every other row the two are level.
-- `branches`: six panels, one for each branch, "Old Mill" first, "North Quay" second and "Old Mill Lane" last. Each holds the groups "Opening hours", "Staff" and "Notices", and each group has a button "Edit". The group "Opening hours" has the same space left and right in its panel. The table inside it has the same name and sits to the left. The "Edit" under "Notices" starts where the branch's heading starts; the other two are further right.
+- `loans`: one table of 70 rows, each with a title, a member, a copy, a date, and the buttons "Renew" and "Return". All 70 titles are links, aligned left with the heading "Loans" by one style rule for both. Exactly nine say "The Salt Road", and one of those is lent to Jon Marsh: row 50. Jon Marsh also borrows another title. In row 50 "Return" is 3 px lower than "Renew"; in every other row the two are level.
+- `branches`: six panels, each a region named for its heading: "Old Mill" first, "North Quay" second, "Old Mill Lane" last. Each holds the groups "Opening hours", "Staff" and "Notices", in that order, with one button "Edit" in each. The first group is centred in its panel and has a solid background: without one, its contents are measured (`packages/verify/src/playwright.ts:154-170`). It holds a heading and a narrower, left-aligned table of seven days, both named "Opening hours". The "Edit" under "Notices" starts where the branch's heading starts; the other two are further right.
 
 **The four cases.** `why` is one sentence, and none has `from`.
 
@@ -47,21 +47,19 @@
 |---|---|---|---|
 | `align/row-by-title-and-member` | `check: align top of the button "Renew" in the row of "The Salt Road" lent to Jon Marsh and the button "Return" in the row of "The Salt Road" lent to Jon Marsh` | fail; `button "Renew" #50`, `button "Return" #50` | one of 70 equal buttons, found by two cells of its row |
 | `align/absent-among-near-names`, held out | `check: align left of the heading "Loans" and the link "The Salt Rose"` | fail; `heading "Loans"`, `null`, absent `link "The Salt Rose"` | 70 titles, nine of them "The Salt Road", which would pass the step |
-| `space/hours-of-one-branch` | `check: same space left and right of the opening hours of the branch "North Quay" in the panel of that branch` | pass; `group "Opening hours" #2`, `region "North Quay"` | the outermost of three elements with one name, in the right one of six panels |
+| `space/hours-of-one-branch` | `check: same space left and right of the opening hours of the branch "North Quay" in the panel of that branch` | pass; `group "Opening hours" #2`, `region "North Quay"` | the outermost of three elements with one name, in one of six panels |
 | `align/edit-under-notices`, held out | `check: align left of the heading "Old Mill" and the button "Edit" under "Notices" of the branch "Old Mill"` | pass; `heading "Old Mill"`, `button "Edit" #3` | one of 18 equal buttons, found by its group and its branch |
 
-These pages and cases were built once outside the repository. Today's `--dry` graded all four right.
+Built once outside the repository, all four were graded right by today's `--dry`.
 
-**Who settles the results.** The table is the proposal, and the owner settles it by publishing this ticket. The PR repeats it, with the place on the page of each element, so that the owner can open `page.html` and look. An agent that finds a result wrong says so in the PR and leaves the result as it is.
+**Who settles the results.** The table is the proposal, and the owner settles it by publishing this ticket. The PR repeats it, with where each element is on the page. An agent that finds a result wrong says so in the PR and leaves it as it is.
 
 ## Edges
 
 - **The script is changed later**, for `act` for example: the cases keep their pages, because a case's files are part of its hash. So no standing test compares a case's page with the script's output.
 - **The formatter**: `oxfmt` would rewrite a `page.html`. The `fmt` scripts stay on `.ts` files under `evals/`.
-- **An unknown page name, or none**: the script lists the two names and exits 2.
-- **The word "Rose"** is nowhere on `loans`, in its title or a hidden text either.
-- **A version is in use when this lands**: `live.json` stays valid, and `pnpm test` stays green. The next full run is compared on the 20 old cases, and a wrong new one is listed apart. The new ones are compared only after the version in use has been run in full once more and adopted.
-- **What it costs later**: 12 more runs in each full run, so 72. With the second ask for the absent link that is about 84 calls and not 69. Estimate: $0.02 to $0.03 more, so about $0.07 with the summary. The trial's 42 calls on large pages cost $0.0577. The cap of $5 is far away.
+- **A version is in use when this lands**: `live.json` stays valid, and `pnpm test` stays green. The next full run is compared on the 20 old cases and still gets advice; a wrong new one is listed apart. The new ones are compared only after the version in use has been run in full once more and adopted.
+- **What it costs later**: 12 more runs in each full run, so 72. Where every answer is right, that is about 84 calls and not 69, without the summary. Estimate: $0.02 to $0.03 more, so about $0.07 with the summary.
 
 ## Out of scope
 
@@ -73,15 +71,17 @@
 
 - [ ] `evals/pages/make.ts` has one pure function for each page, and prints the one it is given. It uses no clock, no randomness, no network and no file.
 - [ ] The four cases are there: 24 cases, eight held out, 12 that expect `fail`. No file of an old case changed.
-- [ ] Unit tests of the pages: the same text twice, also with `Date` and `Math.random` made to throw; 70 rows and six panels; exactly one row with both "The Salt Road" and "Jon Marsh", and it is row 50; no "Rose"; nothing loaded from the network; an unknown name refused.
+- [ ] Unit tests of the script: the same text twice, also with `Date` and `Math.random` made to throw; an unknown name, or none, lists the two names and exits 2.
+- [ ] Unit tests of both saved `loans` pages: 70 rows and 70 title links; the one style rule; exactly nine "The Salt Road"; the pair with Jon Marsh in row 50 only; Jon Marsh beside another title; "Rose" nowhere, hidden text and title included.
+- [ ] Unit tests of both saved `branches` pages: the order of panels and groups; one "Edit" in each group; the second "Opening hours" group is inside North Quay and has a solid background; the third "Edit" is under Old Mill's "Notices".
 - [ ] `apps/cli/unit/evals-layout-cases.test.ts` holds the new counts, and `absent-among-near-names` is in its `MISSING`. The integration test that counts the right cases expects 24; the agent changes it and does not run it.
-- [ ] The PR has the table of results, and says that each `page.html` is byte for byte what the script prints.
+- [ ] The PR has the table, and says that each `page.html` is byte for byte what the script prints.
 - [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm fmt:check` pass; no ratchet number or `HOST_EDGES` row moved up. The agent does not run `pnpm evals`.
 
-The tests show that the pages are what this ticket says. Only Chromium shows that the labels are true, so after the merge the owner runs `pnpm evals --dry layout`, which is free. To have the new cases in later comparisons, the owner also runs `pnpm evals layout --full` and adopts it. The ticket is done without that.
+Only Chromium shows that the labels are true, so after the merge the owner runs `pnpm evals --dry layout`, which is free. To have the new cases in later comparisons, the owner also runs `pnpm evals layout --full` and adopts it. The ticket is done without that.
 
 ## Related
 
-- #2012 decided that a held-out case asks a question of its own, and left large pages out.
+- #2012 decided that a held-out case asks a question of its own.
 - #2011 decided the form of a case, and that a label with several matches needs `#N`.
-- #2016 decided the 80%. #2017 decided that a new case never makes `live.json` wrong.
+- #2017 decided that a new case never makes `live.json` wrong.

===== L9.md, draft 2 =====
Title: evals: layout has four cases on two large, made-up pages
Kind: feature
Labels: feature, lingtai:hold, lingtai:brief
Blocked by: #2017
(size: one attempt. About 150 lines of code and 120 of tests, plus four case folders)

---

| | |
|---|---|
| **Problem** | 16 of `layout`'s 20 pages give the model at most four lines of snapshot, and the largest gives 101. Pages of Lingtai's own board give up to 611. So a full run says nothing about a page of real size. |
| **Want** | `layout` has four more cases on two large, made-up pages, two of them held out. `pnpm evals --dry layout` ends with 24 of 24 right and 18 different questions. |
| **Fix** | `evals/pages/make.ts` makes the two pages as text. Each case folder gets its own copy. |
| **Watch out** | **Add four cases and change no old one.** Under 80% shared cases a full run is compared but gets no advice: *cannot tell* (#2016). 20 of 24 is 83%. Six new cases, or one old page reformatted (19 of 24), fall below. **The expected results below are settled. Do not change one to make a page pass: change the page.** |

## Use cases

### A developer makes a page
`node evals/pages/make.ts loans` prints the loans page. Run again, on any machine and any day, it prints the same bytes.

### The new cases are checked for free
`pnpm evals --dry layout` opens all 24 cases in Chromium and ends with 24 of 24 right and 18 different questions.

---

**What the model gets.** The two descriptions and the snapshot of the whole page (`packages/verify/src/run.ts:139-140`, `packages/verify/src/playwright.ts:474`). Nothing is cut off. The only limits are 120 seconds and $0.50 a call (`apps/cli/src/verify.ts:141`).

**What large means here**: one page of over three times the largest case today, and one at least as long as the board's longest pages. Measured in Chromium:

| Page | Lines | Elements with a ref |
|---|---|---|
| the largest case today, `table-buttons-one-name` | 101 | 91 |
| Lingtai's board: home, report, landed | 144 to 611 | 122 to 550 |
| `branches`, new | 381 | 328 |
| `loans`, new | 795 | 720 |

In a trial on 2026-12-30, Haiku was right in all 42 runs of 14 `align` cases on saved board pages of 125 to 613 lines, none with a missing element or a `same space` check. So two of the four cases are of those kinds. If all are right too, they still catch a later prompt or model that fails on a large page.

**The two pages**, of a made-up library:

- `loans`: one table of 70 rows, each with a title, a member, a copy, a date, and the buttons "Renew" and "Return". All 70 titles are links, aligned left with the heading "Loans" by one style rule for both. Exactly nine say "The Salt Road", and one of those is lent to Jon Marsh: row 50. Jon Marsh also borrows another title. In row 50 "Return" is 3 px lower than "Renew"; in every other row the two are level.
- `branches`: six panels, each a region named for its heading: "Old Mill" first, "North Quay" second, "Old Mill Lane" last. Each holds the groups "Opening hours", "Staff" and "Notices", in that order, with one button "Edit" in each. The first group is centred in its panel and has a solid background: without one, its contents are measured (`packages/verify/src/playwright.ts:154-170`). It holds a heading and a narrower, left-aligned table of seven days, both named "Opening hours". The "Edit" under "Notices" starts where the branch's heading starts; the other two are further right.

**The four cases.** `why` is one sentence, and none has `from`.

| Case | Step | Expected | What is hard |
|---|---|---|---|
| `align/row-by-title-and-member` | `check: align top of the button "Renew" in the row of "The Salt Road" lent to Jon Marsh and the button "Return" in the row of "The Salt Road" lent to Jon Marsh` | fail; `button "Renew" #50`, `button "Return" #50` | one of 70 equal buttons, found by two cells of its row |
| `align/absent-among-near-names`, held out | `check: align left of the heading "Loans" and the link "The Salt Rose"` | fail; `heading "Loans"`, `null`, absent `link "The Salt Rose"` | 70 titles, nine of them "The Salt Road", which would pass the step |
| `space/hours-of-one-branch` | `check: same space left and right of the opening hours of the branch "North Quay" in the panel of that branch` | pass; `group "Opening hours" #2`, `region "North Quay"` | the outermost of three elements with one name, in one of six panels |
| `align/edit-under-notices`, held out | `check: align left of the heading "Old Mill" and the button "Edit" under "Notices" of the branch "Old Mill"` | pass; `heading "Old Mill"`, `button "Edit" #3` | one of 18 equal buttons, found by its group and its branch |

Built once outside the repository, all four were graded right by today's `--dry`.

**Who settles the results.** The table is the proposal, and the owner settles it by publishing this ticket. The PR repeats it, with where each element is on the page. An agent that finds a result wrong says so in the PR and leaves it as it is.

## Edges

- **The script is changed later**, for `act` for example: the cases keep their pages, because a case's files are part of its hash. So no standing test compares a case's page with the script's output.
- **The formatter**: `oxfmt` would rewrite a `page.html`. The `fmt` scripts stay on `.ts` files under `evals/`.
- **A version is in use when this lands**: `live.json` stays valid, and `pnpm test` stays green. The next full run is compared on the 20 old cases and still gets advice; a wrong new one is listed apart. The new ones are compared only after the version in use has been run in full once more and adopted.
- **What it costs later**: 12 more runs in each full run, so 72. Where every answer is right, that is about 84 calls and not 69, without the summary. Estimate: $0.02 to $0.03 more, so about $0.07 with the summary.

## Out of scope

- Large pages for `act`. ADR 0133's step 7 names them, but `act` is not in epic #2018.
- Changing `layout`'s prompt or model, the 20 old cases, or the rules in `evals/adopt.ts`.
- Making the cases harder until the model fails one.

## Done when

- [ ] `evals/pages/make.ts` has one pure function for each page, and prints the one it is given. It uses no clock, no randomness, no network and no file.
- [ ] The four cases are there: 24 cases, eight held out, 12 that expect `fail`. No file of an old case changed.
- [ ] Unit tests of the script: the same text twice, also with `Date` and `Math.random` made to throw; an unknown name, or none, lists the two names and exits 2.
- [ ] Unit tests of both saved `loans` pages: 70 rows and 70 title links; the one style rule; exactly nine "The Salt Road"; the pair with Jon Marsh in row 50 only; Jon Marsh beside another title; "Rose" nowhere, hidden text and title included.
- [ ] Unit tests of both saved `branches` pages: the order of panels and groups; one "Edit" in each group; the second "Opening hours" group is inside North Quay and has a solid background; the third "Edit" is under Old Mill's "Notices".
- [ ] `apps/cli/unit/evals-layout-cases.test.ts` holds the new counts, and `absent-among-near-names` is in its `MISSING`. The integration test that counts the right cases expects 24; the agent changes it and does not run it.
- [ ] The PR has the table, and says that each `page.html` is byte for byte what the script prints.
- [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm fmt:check` pass; no ratchet number or `HOST_EDGES` row moved up. The agent does not run `pnpm evals`.

Only Chromium shows that the labels are true, so after the merge the owner runs `pnpm evals --dry layout`, which is free. To have the new cases in later comparisons, the owner also runs `pnpm evals layout --full` and adopts it. The ticket is done without that.

## Related

- #2012 decided that a held-out case asks a question of its own.
- #2011 decided the form of a case, and that a label with several matches needs `#N`.
- #2017 decided that a new case never makes `live.json` wrong.
