raw: Council ticket audit: one new ticket, L9, large pages for the `layout` eval

L1-L8 are now published as #2010-#2017 under epic #2018, all held; #1942 was edited. L9 is one more ticket for that epic, blocked by #2017. It is not published: the owner reads it first. Below are its full text and its author's notes. The notes are claims to check, not evidence. Same worktree and rules as before: read only, no paid eval, no model call, nothing written on GitHub (reading the issues is fine). The code is commit 90fd526e2.

Check
1. Its facts against the code: what the prompt receives, that nothing is cut off, the limits, the counts (20 cases, held out, expect `fail`, different questions).
2. Its agreement with #2011, #2012, #2014-#2017 and ADRs 0133 and 0134: case form, `#N` labels, held-out rules, the 80% shared-cases rule and its sums, and what happens to `live.json` and the comparison when cases are added.
3. The four cases: is each expected result the only right reading of its step on the page as described? Can an agent build the page from the description so that the result and the `#N` come out as stated? You may build a scratch page in a temporary directory and use the free check. Scratch files stay outside the repository.
4. Whether the ticket is one attempt, can be done without a model, and its tests would fail on a wrong page.
5. Whether anything in it is needless.

Blocking means: an agent that follows the text would build the wrong thing, lose money or a result, or settle a wrong expected result. What an agent would settle sensibly by itself is a note.

Return as `worker_done`, starting with `raw:`, at most 400 words in full sentences: ready or blocked; each blocking finding with line and exact replacement text; notes; what you could not check.

===== L9.md =====
Title: evals: layout has four cases on two large, made-up pages
Kind: feature
Labels: feature, lingtai:hold, lingtai:brief
Blocked by: #2017
(size: one attempt. About 150 lines of code and 120 of tests, plus four case folders with about 42 kB of generated HTML)

---

| | |
|---|---|
| **Problem** | 16 of `layout`'s 20 pages give the model at most four lines of snapshot, and the largest gives 101. Pages of Lingtai's own board give up to 611. So a full run says nothing about a page of real size. |
| **Want** | `layout` has four more cases on two large, made-up pages, two of them held out. `pnpm evals --dry layout` ends with 24 of 24 right and 18 different questions. |
| **Fix** | `evals/pages/make.ts` makes the two pages as text. Each case folder gets its own copy of the page it needs. |
| **Watch out** | **Add four cases and change no old one.** Advice needs 80% shared cases, and 20 of 24 is 83%. Six new ones, or one old page reformatted on the way (19 of 24), make the next comparison *cannot tell*. **The expected results below are settled. Do not change one to make a page pass: change the page.** |

## Use cases

### A developer makes a page
`node evals/pages/make.ts loans` prints the loans page. Run again, on any machine and any day, it prints the same bytes.

### The new cases are checked for free
`pnpm evals --dry layout` opens all 24 cases in Chromium and ends with 24 of 24 right and 18 different questions.

---

**What the model gets.** The two descriptions and the snapshot of the whole page (`packages/verify/src/run.ts:139-140`, `packages/verify/src/playwright.ts:474`), not only the part in view. Lingtai cuts nothing off it. The only limits are 120 seconds and $0.50 for a call (`apps/cli/src/verify.ts:141`).

**What large means here**: one page of three times the largest case today, and one as long as the board's longest pages. Measured in Chromium, without a model:

| Page | Characters | Lines | Elements with a ref |
|---|---|---|---|
| the largest case today, `table-buttons-one-name` | 4,334 | 101 | 91 |
| Lingtai's board: home, report, landed | 8,263 to 35,705 | 144 to 611 | 122 to 550 |
| `branches`, new | about 14,600 | 357 | 304 |
| `loans`, new | about 30,000 | 795 | 720 |

**Size alone did not make Haiku wrong.** In a trial on 2026-12-30, 14 `align` cases on saved board pages of 125 to 613 lines were right in all 42 runs. None had a missing element, and none was a `same space` check. So two of the four cases below are of those kinds. They may all be right too. Then they still show a later prompt or model that fails on a large page.

**The two pages**, of a made-up library:

- `loans`: one table of 70 rows, with a title, a member, a copy, a date, and the buttons "Renew" and "Return" in each. Nine rows are copies of "The Salt Road". Exactly one of them is lent to Jon Marsh: row 50. Its "Return" is 3 px lower than its "Renew"; in every other row the two are level.
- `branches`: six panels, one for each branch, "Old Mill" first, "North Quay" second and "Old Mill Lane" last. Each holds the groups "Opening hours", "Staff" and "Notices", and each group has a button "Edit". The group "Opening hours" has the same space left and right in its panel. The table inside it has the same name and sits to the left. The "Edit" under "Notices" starts where the branch's heading starts; the other two are further right.

**The four cases.** `why` is one sentence, and none has `from`.

| Case | Step | Expected | What is hard |
|---|---|---|---|
| `align/row-by-title-and-member` | `check: align top of the button "Renew" in the row of "The Salt Road" lent to Jon Marsh and the button "Return" in the row of "The Salt Road" lent to Jon Marsh` | fail; `button "Renew" #50`, `button "Return" #50` | one of 70 equal buttons, found by two cells of its row |
| `align/absent-among-near-names`, held out | `check: align left of the heading "Loans" and the link "The Salt Rose"` | fail; `heading "Loans"`, `null`, absent `link "The Salt Rose"` | 70 titles, nine of them "The Salt Road", which would pass the step |
| `space/hours-of-one-branch` | `check: same space left and right of the opening hours of the branch "North Quay" in the panel of that branch` | pass; `group "Opening hours" #2`, `region "North Quay"` | the outermost of three elements with one name, in the right one of six panels |
| `align/edit-under-notices`, held out | `check: align left of the heading "Old Mill" and the button "Edit" under "Notices" of the branch "Old Mill"` | pass; `heading "Old Mill"`, `button "Edit" #3` | one of 18 equal buttons, found by its group and its branch |

These pages and cases were built once outside the repository. Today's `--dry` graded all four right.

**Who settles the results.** The table is the proposal, and the owner settles it by publishing this ticket. The PR repeats it, with the place on the page of each element, so that the owner can open `page.html` and look. An agent that finds a result wrong says so in the PR and leaves the result as it is.

## Edges

- **The script is changed later**, for `act` for example: the cases keep their pages, because a case's files are part of its hash. So no standing test compares a case's page with the script's output.
- **The formatter**: `oxfmt` would rewrite a `page.html`. The `fmt` scripts stay on `.ts` files under `evals/`.
- **An unknown page name, or none**: the script lists the two names and exits 2.
- **The word "Rose"** is nowhere on `loans`, in its title or a hidden text either.
- **A version is in use when this lands**: `live.json` stays valid, and `pnpm test` stays green. The next full run is compared on the 20 old cases, and a wrong new one is listed apart. The new ones are compared only after the version in use has been run in full once more and adopted.
- **What it costs later**: 12 more runs in each full run, so 72. With the second ask for the absent link that is about 84 calls and not 69. Estimate: $0.02 to $0.03 more, so about $0.07 with the summary. The trial's 42 calls on large pages cost $0.0577. The cap of $5 is far away.

## Out of scope

- Large pages for `act`. ADR 0133's step 7 names them, but `act` is not in epic #2018.
- Changing `layout`'s prompt or model, the 20 old cases, or the rules in `evals/adopt.ts`.
- Making the cases harder until the model fails one.

## Done when

- [ ] `evals/pages/make.ts` has one pure function for each page, and prints the one it is given. It uses no clock, no randomness, no network and no file.
- [ ] The four cases are there: 24 cases, eight held out, 12 that expect `fail`. No file of an old case changed.
- [ ] Unit tests of the pages: the same text twice, also with `Date` and `Math.random` made to throw; 70 rows and six panels; exactly one row with both "The Salt Road" and "Jon Marsh", and it is row 50; no "Rose"; nothing loaded from the network; an unknown name refused.
- [ ] `apps/cli/unit/evals-layout-cases.test.ts` holds the new counts, and `absent-among-near-names` is in its `MISSING`. The integration test that counts the right cases expects 24; the agent changes it and does not run it.
- [ ] The PR has the table of results, and says that each `page.html` is byte for byte what the script prints.
- [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm fmt:check` pass; no ratchet number or `HOST_EDGES` row moved up. The agent does not run `pnpm evals`.

The tests show that the pages are what this ticket says. Only Chromium shows that the labels are true, so after the merge the owner runs `pnpm evals --dry layout`, which is free. To have the new cases in later comparisons, the owner also runs `pnpm evals layout --full` and adopts it. The ticket is done without that.

## Related

- #2012 decided that a held-out case asks a question of its own, and left large pages out.
- #2011 decided the form of a case, and that a label with several matches needs `#N`.
- #2016 decided the 80%. #2017 decided that a new case never makes `live.json` wrong.

===== NOTES =====
# Notes on L9

For the owner and the coordinator. Nothing here goes into the ticket by itself. No eval that costs money was run, and no code, Git state or GitHub was changed.

## Read this first

**Large pages alone may not show a better prompt.** A trial of 2026-12-30 is on this machine, under `LINGTAI_HOME/evals/trials-2026-12-30/`. It gave Haiku 14 cases on saved board pages (125 to 613 lines, 6,812 to 34,315 characters). All 14 were right, three times each: 42 runs, $0.0577. The epic says that harder cases would show a better prompt. This trial is evidence against that for size by itself.

So L9 takes two difficulties the trial did not have: a missing element among near names, and a `same space` check among nested elements of one name. I do not know whether Haiku gets them wrong. Only a paid run says so.

L9 is still useful if all four are right. `layout` is then known to work on pages of real size, and a later prompt or model that fails there is seen. `approvals.md:10` also has your decision that layout passes with two large pages before it can be turned on.

## Questions only the owner can decide

1. **Are the four expected results right?** They are in the table of L9. Publishing the ticket settles them.
2. **Are four cases that may all be right worth a ticket?** I recommend yes, for the reason above. The other way is one paid trial first, with the scratch cases, for about $0.02 to $0.03 (estimate).
3. **When is the first full run adopted: before L9 or after it?** After it, one run covers all 24 cases. Before it, a second full run of the same version is needed, for about $0.07 (estimate), before the new cases are in any comparison. I recommend not waiting for L9: the sum is small, and the epic needs an adopted run anyway.

## One ticket, not two

The script, the pages and the cases are about 270 lines of code and tests. The script alone would have no reader, and the cases need its pages. For scale, #1997 brought all 20 cases in 645 lines and one attempt.

## Evidence

Line numbers are of `90fd526e2`, the main checkout's commit. #2010 to #2017 will move some of them before L9 is worked.

| Claim | Where |
|---|---|
| The prompt is a fixed text, the two descriptions and the snapshot | `packages/verify/src/run.ts:139-140`, text at `:112-115` |
| The snapshot is of the whole page | `packages/verify/src/playwright.ts:474`; window 1280×720, `packages/verify/src/window.ts:2` |
| It is passed on as it is | `packages/verify/src/run.ts:925-934`; a search for a cut on this path found none |
| The prompt goes over stdin, so its length is no problem for the system | `packages/agent/src/claude-code.ts:547-553` |
| 120 seconds and $0.50 for a call | `apps/cli/src/verify.ts:141` |
| The model is `claude-haiku-5-5` | `packages/verify/src/ports.ts:8` |
| The second ask after *not found* | `packages/verify/src/run.ts:926`, `:940-942` |
| Case counts that a test holds | `apps/cli/unit/evals-layout-cases.test.ts` |
| The integration test that reads *20 of 20 right* | `apps/cli/integration/evals-layout.test.ts:34` |
| Large pages are step 7, for `act` and `layout` | `doc/decisions/0133-a-prompt-is-measured-by-evals.md:268` |
| Pages are made by a script and copied into the case | `solution.md:264`, `:766` |
| 80% of each run's cases have to be shared | ADR 0133 §7, #2016 |
| A third held out, and of the same kinds as the ordinary ones | ADR 0134 §7 |

Playwright itself leaves a name out of the snapshot where it is longer than 900 characters (`playwright-core` 1.65.2, `coreBundle.js`). No name on the new pages is near that.

**Sizes**, measured with Chromium from the main checkout:

| Page | Characters | Lines | Elements with a ref | Depth |
|---|---|---|---|---|
| 16 of the 20 cases | 38 to 128 | 1 to 4 | 1 to 3 | 0 or 1 |
| the largest case, `table-buttons-one-name` | 4,334 | 101 | 91 | 7 |
| board, home | 8,263 | 144 | 122 | 11 |
| board, one project or ticket page | 11,973 | 211 | 178 | 11 |
| board, report | 34,584 | 611 | 550 | 11 |
| board, landed | 35,705 | 544 | 441 | 11 |
| `branches`, trial copy | 14,590 | 357 | 304 | 7 |
| `loans`, trial copy | 29,664 and 31,104 | 795 | 720 | 7 |

`loans` was measured in two cases and differs by 1,440 characters. That is two for each of its 720 refs, so the refs were probably written longer on the second visit. I did not look further. The ticket says *about*.

The board's `/setup` page gave 930 characters and 24 lines. The ticket's table leaves it out.

The 20 cases are as they are today. #2012 replaces three small pages with three other small ones, so the picture stays the same.

## What was tried

I built both pages and the four cases in `/tmp/l9/proto`, in today's form of a case. Today's `--dry` code graded 4 of 4 right, without a model. I also measured what a wrong pick would do:

| Case | A wrong pick | The step would then |
|---|---|---|
| `row-by-title-and-member` | the buttons of another row: 0 px apart, and not 3 | pass, though the page is wrong |
| `absent-among-near-names` | "The Salt Road": left 24, as the heading | pass, though the link is not there |
| `hours-of-one-branch` | the table inside: 26 px left, 414 px right, and not 17 and 17 | fail, though the page is right |
| `edit-under-notices` | the other "Edit" buttons of that branch: left 42 and 33, and not 25 | fail, though the page is right |

In each case the item `element` also fails, so a wrong pick is seen either way. In `edit-under-notices`, the button of another branch would be level too, and only `element` shows it.

The files in `/tmp` are not kept for the ticket. The working agent writes its own pages from the description. If you would rather have my trial script in the ticket, say so: it is about 45 lines.

## Counts and cost

- 20 + 4 = 24 cases. Shared with a run of 20: 100% of the old one and 83% of the new one. With one old case changed as well it is 19 of 24, or 79%, which is too few. Five new ones would be exactly 80%, and six 77%.
- Held out: 6 + 2 = 8 of 24, a third. Expect `fail`: 10 + 2 = 12 of 24.
- Different questions: 14 + 4 = 18.
- Runs: 72. Calls: 69 + 12 + 3 for the second ask, so 84.
- **Estimate of the cost**: the trial's large pages cost $0.0577 / 42 = $0.0014 a call. 15 calls are then $0.02. `loans` is at the upper end of those sizes, so I say $0.02 to $0.03. With $0.04 for the 20 cases and $0.005 for the summary, a full run is about $0.07.

## Assumptions

- #2010 to #2017 land as published. If #2011 puts tests or cases elsewhere, L9's paths follow it.
- `evals/pages/` holds no `entry.ts`, so it is not taken for an eval (#2011, Edges). Its tests in `evals/pages/unit/` are covered by the unit project's `evals/*/unit/`.
- Earlier drafts took the large pages from a board started on made-up data. This task asks for the same bytes each time and no network, so L9 makes the pages from text. The markup is therefore plain HTML, and not Lingtai's own.
- No standing test compares a case's page with the script's output. It would go red when the script changes for `act`, and the easy repair, copying the page again, would change the case's hash.

## When it is published

- It becomes a sub-issue of #2018, whose text says the large pages are *to be written*.
- #1942 and L9 are both blocked by #2017, and neither needs the other.
