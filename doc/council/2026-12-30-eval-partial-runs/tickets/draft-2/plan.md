# Ticket plan: Lingtai's evals run in parts

- **Design**: *A part is for working, one full run is for passing*, version 2, sha256 `c8e7ca39e3278124c8318c8ef08887e629043d8da79399890f68843f7991c793`, approved (`approvals.md`, 2026-12-31 05:28 UTC; the design's header is from before that). Owner's answers to §8: 1 yes, 2 no (names only), 3 yes.
- **Checked against**: `c3b2f0d2ba982dd8ddf37812555808a90f241aac`; issues read on 2026-12-30.
- The plan's questions were answered by the Chair on 2026-12-31 and are in the bodies.
- Nothing is published. Before publishing: the owner confirms the point below; replace `E1`…`E8` with issue numbers; set each *blocked by* in GitHub; hold every ticket.

## For the owner to confirm: where the pages of real size come from

The design wants two pages over 300 snapshot lines for act and two for layout, from the board on seeded data. An attempt cannot start the board or Chromium (#1995).

| Choice | What it takes | What it costs |
|---|---|---|
| **E8, a script (the Chair's proposal, planned here)** | The agent writes it; the operator runs it once and commits `evals/pages/` | E5 and E7 wait for that run |
| Pages written by hand from the board's components, as `bar-middle` was | No script and no run; E5 and E7 write their own pages | The pages are less like the real page |

If the owner takes the second: drop E8 and its edges, and in E5 and E7 replace the pages from `evals/pages/` with pages the ticket writes.

## Requirements to tickets

| # | Requirement (design section) | Ticket |
|---|---|---|
| R1 | A broken measurement is never graded right; `--dry` too (§2, §3.5) | E1 |
| R2 | A run that met a fault ends *incomplete*, with cost and reason (§3.5, §4) | E2 |
| R3 | Ability / scenario / case folders, checked by code; names only, no tags (§3.1, §8.2) | E2 (layout), E5, E6 (act) |
| R4 | A part leaves held-out cases out and says how many; naming one in a paid run is refused; `--dry` accepts it (§3.2, §8.3) | E2 |
| R5 | `--full` runs ordinary first and stops if they fail; `--held-out` is removed (§3.2) | E2 |
| R6 | A studied held-out case becomes ordinary and a new one is written (§3.2) | E2 (ADR text) |
| R7 | Part results to `LINGTAI_HOME`; every full run to the repository; snapshot by a full run only (§3.3) | E2 |
| R8 | The command table, the refusals, `--model`, exit codes, `--list` (§4) | E2 |
| R9 | What a pass is (§4) | E2 |
| R10 | Summaries record how long a run took and the range of snapshot lines (§3.6, §7) | E2 |
| R11 | `--dry` says what needs a new full run; newest finished run decides; *never measured*; nothing turns on or off (§3.4) | E3 |
| R12 | A full run stops where a case's three first prompts differ (§3.4) | E3 |
| R13 | `fill` chooses a drop-down option by label; refuses a missing or doubled one (§5, §6.4) | E4 |
| R14 | Act graded on choice and effect; the eval wraps the page; missing elements (§3.5) | E5 (click, fill, select), E6 (press, hover, scroll) |
| R15 | *Switch to the new tab* is an ordinary test (§3.5) | none: `packages/verify/unit/run.test.ts` already tests it (from line 1080) |
| R16 | PR card: the step names the link; a wrong example on act's entry (§3.5) | E5 |
| R17 | Two pages over 300 snapshot lines for each ability, one held out, from the board on seeded data (§3.6) | E8 (the pages), E5 (act cases), E7 (layout cases) |
| R18 | About 24 act cases, a third held out (§6.6) | E6 |
| R19 | Act is next, then seed params, value with state, count (§3.7) | E5 (ADRs); `edit-1940.md` |
| R20 | Layout passes with the two large pages before it is turned on (§8.1) | E7 (ADR); turning on is the owner's edit |
| R21 | ADR 0133 §1, §5, §7, §8, §9; ADR 0134 §2, §7, *Order of work* (§6) | 0133: §1 E2, §5 E5, §7 E2+E3, §8 E1+E2, §9 E2+E3. 0134: §2 E3, §7 E2+E7, Order of work E5 |
| R22 | #1940 and #1942 are read again (§6) | `edit-1940.md`, `edit-1942.md` |
| R23 | The paid `--full` runs after steps 3, 6 and 7 | none: the owner's, not a ticket |

## Tickets

Every ticket gets `lingtai:hold`. E1–E7 are the design's seven steps; E8 is added for the pages.

| ID | Title | Kind | Blocked by | Body |
|---|---|---|---|---|
| E1 | evals: a measurement that failed is never graded right | `bug` | none | `E1.md` |
| E2 | evals: a part of an ability runs for a quick answer, and only `--full` can pass | `feature` | E1 | `E2.md` |
| E3 | evals: `pnpm evals --dry` says which abilities need a new full run | `feature` | E2 | `E3.md` |
| E4 | verify: `fill` on a drop-down chooses the option with that label, and refuses one missing or there twice | `bug` | none | `E4.md` |
| E8 | evals: a developer's script saves four board pages of real size to `evals/pages/` | `feature` | none | `E8.md` |
| E5 | evals: act's click, fill and select are graded on the choice and the effect | `feature` | E2, E4, E8 | `E5.md` |
| E6 | evals: act's eval covers press, hover and scroll, and act can run `--full` | `feature` | E5 | `E6.md` |
| E7 | evals: layout has two pages of real size, one of them held out | `feature` | E2, E8 | `E7.md` |

Acceptance for each is its *Done when*.

**E5 and E7 also wait for the operator's commit of `evals/pages/`.** GitHub's *blocked by* lifts when E8 lands, not when the pages are committed, so both keep `lingtai:hold` until the commit is on the branch.

### Why each is one landable unit

| ID | Why it lands alone | Size and risk |
|---|---|---|
| E1 | A change to how one eval treats one fault; nothing else depends on new names or files. | Small: `layout.ts`, one test file, one ADR sentence. |
| E2 | Folders, names, `--full` and result locations are one command's contract: a piece of it alone leaves a command that misleads. | **The largest.** `run.ts`, `score.ts`, `layout.ts`, about 4 test files, 20 folders moved (no content change), 2 ADRs. |
| E3 | Adds one record and one comparison; before it, every full run is simply *never measured* by it. | Medium. |
| E4 | One action on one kind of element; useful to acceptance with or without any eval. | Small. |
| E8 | A script and tests of its pure parts; nothing reads it. | Small. Not proven until the operator runs it. |
| E5 | One eval with its cases; `--full` is refused by E2's rule while three scenarios are empty. | Large. |
| E6 | Cases for three more scenarios on E5's runner. | Medium. |
| E7 | Two cases and their counts. | Small. |

- E6 is blocked by E5: the design lists no edge for step 6, but it adds cases to the eval step 5 builds.
- E3, E5 and E7 have no edge between them, but all touch `apps/cli/src/evals/` and the case tests. Release them one at a time.
- No Epic: eight tickets in short chains are readable from their edges.
- No separate documentation ticket for the ADRs: they change with the step that makes each true, which overrides the planner role's default. The README stays #1942.
- E4 also edits ADR 0132 §2's `do:` row, which the design does not name.
- No `## Use cases` section: none of these is something a person does on a page, so `admit` labels the `feature` tickets `brief`.
- E5 and E7: the labels are proven by `--dry`, which an attempt cannot run. The operator runs it before the first paid run.

## Owner's runs, not tickets

1. After E8: run its script, check that the four line counts are over 300, commit `evals/pages/`, then lift the holds on E5 and E7.
2. `pnpm evals --dry` before the first paid run of E5's and E7's cases.
3. After E3, E6 and E7: `pnpm evals act --full` and `pnpm evals layout --full` (the design estimates about $0.10 and $0.05).

## Edits to open issues (drafts only; no issue was changed)

| Issue | What changes | Edges | Draft |
|---|---|---|---|
| #1942 `evals/README.md` | parts, `--full`, `--list`, when a new run is needed | add E3; remove #1938, #1940, #1642 | `edit-1942.md` |
| #1940 seed params | scenarios, held-out cases, the changed runner, its README row | add E2; remove #1938 | `edit-1940.md` |
| #1938 acceptance-red judge | one line: read again before its hold is lifted | add E2 | `edit-1938.md` |
| #1642 `check: style` | scenario folders, held-out cases, `--full`, its README row | add E2 | `edit-1642.md` |
| #1941 cold reviewer | nothing: the design does not decide its eval | unchanged | none |
| #1725, #1844, #1735, #1414, #1335, #1478, #340, #304 | nothing: not about evals | unchanged | none |

Closed work that no ticket here repeats: #1994 (a call can end at the first answer that does not fit), #1995 (the layout runner, grades, `--dry`), #1996 (the paid run, caps, `--held-out`, summary), #1997 (20 layout cases, 6 held out), #2003 (the picture before an act).

## Found while planning, in no ticket

- `pnpm e2e:start` and the seeds keep an exported `LINGTAI_DATABASE_URL` (`e2e/env/child-env.ts:11-15`, `e2e/seeds/lib/main.ts:87`), which beats the new store's file (`packages/env/src/index.ts:709`): from a shell that exports it, they would read and write the real log. E8 guards only the processes it starts.
- `doc/council/workflow.md` is not in the tree at the revision checked; it was read from an Orca checkpoint commit (`c619afa6e`).
