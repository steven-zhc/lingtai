# Ticket plan: Lingtai's evals run in parts

- **Design**: *A part is for working, one full run is for passing*, version 2, sha256 `c8e7ca39e3278124c8318c8ef08887e629043d8da79399890f68843f7991c793`, approved (`approvals.md`, 2026-12-31 05:28 UTC; the design's header is from before that). Owner's answers to §8: 1 yes, 2 no (names only), 3 yes. **One rule of it is changed here and is not approved yet** (next section).
- **Decided since**: grading is by item (`doc-grading-guide.md`); a run's result is one JSON file (`results-format.md`, version 3), with the prompt's hash; what got better and worse is printed at the end of a run (E9), and a Markdown or HTML display comes later. Act has four items; `nothing else` is inside `result`.
- **Checked against**: `c3b2f0d2ba982dd8ddf37812555808a90f241aac`; `ddfa1ae1c` on `steven-zhc/studio` adds the glossary's *Words in the evals* (two documents, no code).
- The plan's questions and the rulings on both ticket audits are in the bodies.
- Nothing is published. Before publishing: commit `evals/grading.md` (the Chair, no ticket; E2c, E5 and #1942 cite it); replace `E1`…`E9` and `E2c` with issue numbers; set each *blocked by* in GitHub; hold every ticket.

## Needs the owner's approval with publication

- **A change to a page's file needs a new full run** (E3). The approved design, version 2 §3.4, counts only *what the model sees of a page*. A page can change where that does not, and the dry pass can stay right, so a saved pass can be false. E3's table, its hashes and tests, and the #1942 edit follow the new rule.

## Changed since draft 9

The sixth audit's findings, as the Chair ruled: E2b writes a result whole and gives each invocation its own `runStamp`; E3 counts a changed page; E9's choice of the earlier run, its pairing and its held-out lines are rewritten. No ticket or edge changed. `changes.md` lists each.

## Changed since draft 8

The owner asked that every run end with a comparison. E9 is new, blocked by E3; E3 also writes `page`; E2b and the #1942 edit follow. `changes.md` lists each.

## Changed since draft 7

The fifth audit settled all four findings and found one race: two full runs in the same minute from two homes. E2b now creates the repository file only where none is there, in place of the reservation across homes the audit asked for: the loser keeps an *incomplete* result in its own folder and nothing is lost but its cost. The Chair wrote this and no auditor has read it.

## Changed since draft 6

The fourth audit's four blocking findings and its notes: E2c's `answer` and `element`, E2b's failed runs and held-out screen, E5's missing element and script fault, and the #1938 edit. No ticket, edge or title changed. `changes.md` lists each.

## Changed since draft 5

The three decisions above. E2c is new: layout's grading by item, split from E2b. Then the Chair's rulings: four items for act, no extra control, `prompt` by `promptIdOf`, three words for the glossary in E2b. `changes.md` lists each file.

## Changed since draft 4

Only this file: the owner's choice of E8 is recorded, as the third audit asked. The nine tickets and four edits are unchanged and were called ready.

## Changed since draft 3

The second audit's two blocking findings and three notes, applied by the Chair with the auditor's wording: E8 proves whose listener it is before any request; E2b saves an *incomplete* summary when a full run's dry pass finds a wrong label or grade; one line each in E1, E2b and E5.

## Changed since draft 2

- E2 is split: E2a moves the folders, E2b changes the commands. Nine tickets.
- E5 is also blocked by E3, and E7 by E5: they change the same files.
- E1 counts a failed `unstyled` read as a fault. E3 judges the newest finished run by today's limit.
- E5 and E6 say what a right choice is and how a value is compared. E8 has rules for isolation and for what may be saved.
- E4 names `option.label`; E7 the integration test's count. The #1940 and #1642 edits follow the code as it is now.

## Where the pages of real size come from

The owner chose E8 and the operator will commit the four pages before E5 or E7 starts.

## Requirements to tickets

| # | Requirement (design section) | Ticket |
|---|---|---|
| R1 | A broken measurement is never graded right; `--dry` too (§2, §3.5) | E1 |
| R2 | A run that met a fault ends *incomplete*, with cost and reason (§3.5, §4) | E2b |
| R3 | Ability / scenario / case folders, checked by code; names only, no tags (§3.1, §8.2) | E2a (layout folders), E2b (names), E5, E6 (act) |
| R4 | A part leaves held-out cases out and says how many; naming one in a paid run is refused; `--dry` accepts it (§3.2, §8.3) | E2b |
| R5 | `--full` runs ordinary first and stops if they fail; `--held-out` is removed (§3.2) | E2b |
| R6 | A studied held-out case becomes ordinary and a new one is written (§3.2) | E2b (ADR text) |
| R7 | Part results to `LINGTAI_HOME`; every full run to the repository; snapshot by a full run only (§3.3) | E2b |
| R8 | The command table, the refusals, `--model`, exit codes, `--list` (§4) | E2b |
| R9 | What a pass is (§4) | E2b |
| R10 | A result records how long a run took and the range of snapshot lines (§3.6, §7) | E2b |
| R11 | `--dry` says what needs a new full run; newest finished run decides; *never measured*; nothing turns on or off (§3.4; a changed page file too, **the owner to approve**) | E3 |
| R12 | A full run stops where a case's three first prompts differ (§3.4) | E3 |
| R13 | `fill` chooses a drop-down option by label; refuses a missing or doubled one (§5, §6.4) | E4 |
| R14 | Act graded on choice and effect; the eval wraps the page; missing elements (§3.5) | E5 (click, fill, select), E6 (press, hover, scroll) |
| R15 | *Switch to the new tab* is an ordinary test (§3.5) | none: `packages/verify/unit/run.test.ts` already tests it (from line 1080) |
| R16 | PR card: the step names the link; a wrong example on act's entry (§3.5) | E5 |
| R17 | Two pages over 300 snapshot lines for each ability, one held out, from the board on seeded data (§3.6) | E8 (the pages), E5 (act cases), E7 (layout cases) |
| R18 | About 24 act cases, a third held out (§6.6) | E6 |
| R19 | Act is next, then seed params, value with state, count (§3.7) | E5 (ADRs); `edit-1940.md` |
| R20 | Layout passes with the two large pages before it is turned on (§8.1) | E7 (ADR); turning on is the owner's edit |
| R21 | ADR 0133 §1, §5, §7, §8, §9; ADR 0134 §2, §7, *Order of work* (§6) | 0133: §1 E2a+E2b, §4 E2c, §5 E5, §7 E2b+E3, §8 E1+E2b, §9 E2b+E3. 0134: §2 E3, §7 E2b+E7, Order of work E5 |
| R22 | #1940 and #1942 are read again (§6) | `edit-1940.md`, `edit-1942.md` |
| R23 | The paid `--full` runs after steps 3, 6 and 7 | none: the owner's, not a ticket |
| R24 | Graded by item, each with a reason, all must pass, no total (decision 1) | E2c (layout), E5, E6 (act), E2b (screen) |
| R25 | A run's result is one JSON file, in place of the summary and any second record (decision 2) | E2b, E3 |
| R26 | The result carries the prompt's hash (decision 3) | E2b (`prompt`), E3 (`request`, `case`) |
| R27 | Every run ends by saying what got better and worse; the runs can be listed; counted from the files, never stored (owner) | E9; E3 (`page`) |

## Tickets

Every ticket gets `lingtai:hold`.

| ID | Title | Kind | Blocked by | Body |
|---|---|---|---|---|
| E1 | evals: a measurement that failed is never graded right | `bug` | none | `E1.md` |
| E2a | evals: layout's cases sit in a folder for each scenario | `tech-debt` | E1 | `E2a.md` |
| E2c | evals: each layout case is graded by item, with what was expected and what came | `feature` | E2a | `E2c.md` |
| E2b | evals: a part of an ability runs for a quick answer, and only `--full` can pass | `feature` | E2c | `E2b.md` |
| E3 | evals: `pnpm evals --dry` says which abilities need a new full run | `feature` | E2b | `E3.md` |
| E4 | verify: `fill` on a drop-down chooses the option with that label, and refuses one missing or there twice | `bug` | none | `E4.md` |
| E8 | evals: a developer's script saves four board pages of real size to `evals/pages/` | `feature` | none | `E8.md` |
| E5 | evals: act's click, fill and select are graded on the choice and the effect | `feature` | E2b, E3, E4, E8 | `E5.md` |
| E6 | evals: act's eval covers press, hover and scroll, and act can run `--full` | `feature` | E5 | `E6.md` |
| E7 | evals: layout has two pages of real size, one of them held out | `feature` | E2b, E5, E8 | `E7.md` |
| E9 | evals: each run says what got better and what got worse since the one before | `feature` | E3 | `E9.md` |

Acceptance for each is its *Done when*. The edges, the issue edits below included, have no cycle.

**E5 and E7 also wait for the operator's commit of `evals/pages/`.** GitHub's *blocked by* lifts when E8 lands, not when the pages are committed, so both stay held until the commit is on the branch.

### Why each is one landable unit

| ID | Why it lands alone | Size and risk |
|---|---|---|
| E1 | A change to how one eval treats one fault. | Small: `layout.ts`, one test file, one ADR sentence. |
| E2a | A move with today's commands working as before. | Broad and mechanical: 20 folders, three test files. |
| E2c | The grade changes form and no verdict changes; the reasons show on the screen and in `grade.json` at once. Split from E2b, which was already the largest. | Small: `layout.ts`, `run.ts`'s line, their tests, one ADR paragraph. |
| E2b | Names, `--full`, scoring, the result file and where it goes are one command's contract: a piece of it alone leaves a command that misleads, and a result file for today's two half runs would be neither a part nor a full run. | **The largest.** `run.ts`, `score.ts`, `layout.ts`, their tests, 2 ADRs, the glossary. |
| E3 | Adds three hashes to the result and one freshness check; before it, every full run is simply *never measured* by it. | Medium. |
| E4 | One action on one kind of element; useful to acceptance with or without any eval. | Small. |
| E8 | A script and tests of it with fakes; nothing reads it. | Medium. Not proven until the operator runs it. |
| E5 | One eval with its cases; `--full` is refused by E2b's rule while three scenarios are empty. | Large. |
| E6 | Cases for three more scenarios on E5's runner. | Medium. |
| E7 | Two cases and their counts. | Small. |
| E9 | Reads result files and prints; no run's grade, verdict or file changes. | Medium. One pure comparison, `run.ts`, their tests, one ADR. |

- E6 is blocked by E5: the design lists no edge for step 6, but it adds cases to the eval step 5 builds.
- No Epic: eleven tickets are readable from their edges.
- No separate documentation ticket for the ADRs: they change with the step that makes each true, which overrides the planner role's default. The README stays #1942.
- E4 also edits ADR 0132 §2's `do:` row, which the design does not name.
- No `## Use cases` section: none of these has a page a person uses. CLAUDE.md gives a ticket without that section `brief`, and #1995, #1996, #1997 and #2003 are `feature` tickets that landed that way.
- E5 and E7: the labels are proven by `--dry`, which an attempt cannot run. The operator runs it before the first paid run.

## Owner's runs, not tickets

1. After E8: run its script, check the four line counts, read the diff, commit `evals/pages/`, then lift the holds on E5 and E7.
2. `pnpm evals --dry`, and E5's integration test of a page whose script fails, before the first paid run of E5's and E7's cases.
3. After E3, E6 and E7: `pnpm evals act --full` and `pnpm evals layout --full` (the design estimates about $0.10 and $0.05).

## Later work, no ticket

- **A display** of the result files (Markdown or HTML): each wrong case with its reasons, and the comparison E9 prints; a held-out case by name and failed item only.
- **A model grader** (`evals/grading.md`, question 4): no ticket here builds one. The first eval that needs it is case writing.

## Edits to open issues (drafts only; no issue was changed)

| Issue | What changes | Edges | Draft |
|---|---|---|---|
| #1942 `evals/README.md` | parts, `--full`, `--list`, when a new run is needed; the JSON result, how to read the comparison, the link to `evals/grading.md`, its title | add E3, E9; remove #1938, #1940, #1642 | `edit-1942.md` |
| #1940 seed params | two exports, not three; scenarios, held-out cases, the changed runner, items and the result file, its README row, line numbers | add E2b; remove #1938 | `edit-1940.md` |
| #1938 acceptance-red judge | its title, the sentences about the summary and `--dry`'s snapshot, and one line: read again before its hold is lifted | add E2b | `edit-1938.md` |
| #1642 `check: style` | one scenario folder, `--full`, items and the result file, its README row, line numbers; stays parked | add E2b | `edit-1642.md` |
| #1941 cold reviewer | nothing: the design does not decide its eval | unchanged | none |
| #1725, #1844, #1735, #1414, #1335, #1478, #340, #304 | nothing: not about evals | unchanged | none |

Closed work that no ticket here repeats: #1994 (a call can end at the first answer that does not fit), #1995 (the layout runner, grades, `--dry`), #1996 (the paid run, caps, `--held-out`, summary), #1997 (20 layout cases, 6 held out), #2003 (the picture before an act).

## Found while planning, in no ticket

- `pnpm e2e:start` and the seeds keep an exported `LINGTAI_DATABASE_URL` (`e2e/env/child-env.ts:11-15`, `e2e/seeds/lib/main.ts:87`), which beats the new store's file (`packages/env/src/index.ts:709`): from a shell that exports it, they would read and write the real log. E8 guards only the processes it starts.
- `doc/council/workflow.md` is not in the tree at the revision checked; it was read from an Orca checkpoint commit (`c619afa6e`).
