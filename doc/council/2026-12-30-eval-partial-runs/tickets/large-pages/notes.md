# Notes on L9

For the owner and the coordinator. Nothing here goes into the ticket by itself. No eval that costs money was run, and no code, Git state or GitHub was changed.

## Read this first

**Large pages alone may not show a better prompt.** A trial of 2026-12-30 is on this machine, under `LINGTAI_HOME/evals/trials-2026-12-30/`. It gave Haiku 14 cases on saved board pages (125 to 613 lines, 6,812 to 34,315 characters). All 14 were right, three times each: 42 runs, $0.0577. The epic says that harder cases would show a better prompt. This trial is evidence against that for size by itself.

L9 keeps one sentence of this trial. It takes two difficulties the trial did not have: a missing element among near names, and a `same space` check among nested elements of one name. I do not know whether Haiku gets them wrong. Only a paid run says so.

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
| `branches`, trial copy | 15,570 | 381 | 328 | 7 |
| `loans`, trial copy | 29,664 and 31,104 | 795 | 720 | 7 |

`loans` was measured in two cases and differs by 1,440 characters. That is two for each of its 720 refs, so the refs were probably written longer on the second visit. I did not look further. The ticket gives no character counts.

The board's `/setup` page gave 930 characters and 24 lines. The ticket's table leaves it out.

The 20 cases are as they are today. #2012 replaces three small pages with three other small ones, so the picture stays the same.

## What was tried

For draft 2 I built both pages again to the corrected text, in `/tmp/l9/proto` and in today's form of a case: the group with a solid background and no border, seven days of hours, and one style rule for the left edge of the heading and the titles. Today's `--dry` code graded 4 of 4 right, without a model. The saved pages also have the structure that the new tests ask for: 70 title links, nine "The Salt Road", eight loans to Jon Marsh with the pair in row 50 only, six panels in order, and one "Edit" in each group.

The unit tests read that style rule, because nothing free measures the left edge of the titles: in `--dry` the right answer for the absent link is `null`, so nothing is measured. I also measured what a wrong pick would do:

| Case | A wrong pick | The step would then |
|---|---|---|
| `row-by-title-and-member` | the buttons of another row: 0 px apart, and not 3 | pass, though the page is wrong |
| `absent-among-near-names` | "The Salt Road": left 24, as the heading | pass, though the link is not there |
| `hours-of-one-branch` | the table inside: 25 px left, 415 px right, and not 17 and 17 | fail, though the page is right |
| `edit-under-notices` | the other "Edit" buttons of that branch: left 41 and 33, and not 25 | fail, though the page is right |

In each case the item `element` also fails, so a wrong pick is seen either way. In `edit-under-notices`, the button of another branch would be level too, and only `element` shows it.

The files in `/tmp` are not kept for the ticket. The working agent writes its own pages from the description. If you would rather have my trial script in the ticket, say so: it is about 45 lines.

## Counts and cost

- 20 + 4 = 24 cases. Shared with a run of 20: 100% of the old one and 83% of the new one. With one old case changed as well it is 19 of 24, or 79%, which is too few. Five new ones would be exactly 80%, and six 77%.
- Held out: 6 + 2 = 8 of 24, a third. Expect `fail`: 10 + 2 = 12 of 24.
- Different questions: 14 + 4 = 18.
- Runs: 72. Calls: 69 + 12 + 3 for the second ask, so 84.
- The 84 assume that every answer is right, since a wrong one is asked three times more. They leave out the summary.
- **Estimate of the cost**: the trial's large pages cost $0.0577 / 42 = $0.0014 a call. 15 calls are then $0.02. `loans` is at the upper end of those sizes, so I say $0.02 to $0.03. With $0.04 for the 20 cases and $0.005 for the summary, a full run is about $0.07.

## Assumptions

- #2010 to #2017 land as published. If #2011 puts tests or cases elsewhere, L9's paths follow it.
- `evals/pages/` holds no `entry.ts`, so it is not taken for an eval (#2011, Edges). Its tests in `evals/pages/unit/` are covered by the unit project's `evals/*/unit/`.
- Earlier drafts took the large pages from a board started on made-up data. This task asks for the same bytes each time and no network, so L9 makes the pages from text. The markup is therefore plain HTML, and not Lingtai's own.
- No standing test compares a case's page with the script's output. It would go red when the script changes for `act`, and the easy repair, copying the page again, would change the case's hash.

## When it is published

- It becomes a sub-issue of #2018, whose text says the large pages are *to be written*.
- #1942 and L9 are both blocked by #2017, and neither needs the other.
