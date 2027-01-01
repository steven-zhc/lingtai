# Ticket plan: Lingtai's evals run in parts

- **Design**: *A part is for working, one full run is for passing*, version 2, sha256 `c8e7ca39e3278124c8318c8ef08887e629043d8da79399890f68843f7991c793`; owner's answers to §8: 1 yes, 2 no (names only), 3 yes.
- **Checked against**: `c3b2f0d2ba982dd8ddf37812555808a90f241aac`; open and closed issues read on 2026-12-30.
- Nothing is published. Before publishing: answer the questions, remove every `[NEEDS CLARIFICATION]` from the bodies, replace `E1`…`E7` with issue numbers, and set each *blocked by* in GitHub.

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
| R17 | Two pages over 300 snapshot lines for each ability, one held out, from the board on seeded data (§3.6) | E5 (act), E7 (layout) |
| R18 | About 24 act cases, a third held out (§6.6) | E6 |
| R19 | Act is next, then seed params, value with state, count (§3.7) | E5 (ADRs); `edit-1940.md` |
| R20 | Layout passes with the two large pages before it is turned on (§8.1) | E7 (ADR); turning on is the owner's edit |
| R21 | ADR 0133 §1, §5, §7, §8, §9; ADR 0134 §2, §7, *Order of work* (§6) | 0133: §1 E2, §5 E5, §7 E2+E3, §8 E1+E2, §9 E2+E3. 0134: §2 E3, §7 E2+E7, Order of work E5 |
| R22 | #1940 and #1942 are read again (§6) | `edit-1940.md`, `edit-1942.md` |
| R23 | The paid `--full` runs after steps 3, 6 and 7 | none: the owner's, not a ticket |

## Tickets

Every ticket gets `lingtai:hold`. The order is the design's seven steps; no step is split or joined.

| ID | Title | Kind | Blocked by | Body |
|---|---|---|---|---|
| E1 | evals: a measurement that failed is never graded right | `bug` | none | `E1.md` |
| E2 | evals: a part of an ability runs for a quick answer, and only `--full` can pass | `feature` | E1 | `E2.md` |
| E3 | evals: `pnpm evals --dry` says which abilities need a new full run | `feature` | E2 | `E3.md` |
| E4 | verify: `fill` on a drop-down chooses the option with that label, and refuses one missing or there twice | `bug` | none | `E4.md` |
| E5 | evals: act's click, fill and select are graded on the choice and the effect | `feature` | E2, E4 | `E5.md` |
| E6 | evals: act's eval covers press, hover and scroll, and act can run `--full` | `feature` | E5 | `E6.md` |
| E7 | evals: layout has two pages of real size, one of them held out | `feature` | E2 | `E7.md` |

Acceptance for each is its *Done when*.

### Why each is one landable unit

| ID | Why it lands alone | Size and risk |
|---|---|---|
| E1 | A change to how one eval treats one fault; nothing else depends on new names or files. | Small: `layout.ts`, one test file, one ADR sentence. |
| E2 | Folders, names, `--full` and result locations are one command's contract: moving the cases without the names, or adding `--full` while `--held-out` still writes a half pass, leaves a command that misleads. | **The largest.** `run.ts`, `score.ts`, `layout.ts`, about 4 test files, 20 folders moved (no content change), 2 ADRs. |
| E3 | Adds one record and one comparison; before it, every full run is simply *never measured* by it. | Medium. |
| E4 | One action on one kind of element; useful to acceptance with or without any eval. | Small. |
| E5 | One eval with its cases; `--full` is refused by E2's rule while three scenarios are empty. | Large, and **not landable until Q1 is answered**. |
| E6 | Cases for three more scenarios on E5's runner. | Medium. |
| E7 | Two cases and their counts. | Small, and **not landable until Q1 is answered**. |

- E6 is blocked by E5: the design lists no edge for step 6, but it adds cases to the eval step 5 builds, so the edge is real.
- E3, E5 and E7 have no edge between them, as the design has none, but all touch `apps/cli/src/evals/` and the case tests. Release them one at a time.
- No Epic: seven tickets in two short chains are readable from their edges.
- No separate documentation ticket for the ADRs: the task and design have them change with the step that makes each true, which overrides the planner role's default. The README stays #1942.
- E4 also edits ADR 0132 §2's `do:` row, which the design does not name; it would otherwise be out of date.
- No `## Use cases` section: none of these is something a person does on a page (CLAUDE.md), and #1995 and #1996, the same kind of work, landed `lingtai:brief`. Without the section `admit` labels the `feature` tickets `brief`.
- E5 and E7: the cases' labels are proven by `--dry`, which an attempt cannot run (#1995, #1997). The operator runs it before the first paid run.

## Owner's runs, not tickets

After E3, E6 and E7: `pnpm evals act --full` and `pnpm evals layout --full` (the design estimates about $0.10 and $0.05).

## Edits to open issues (drafts only; no issue was changed)

| Issue | Does the design make its text wrong? | Draft |
|---|---|---|
| #1942 `evals/README.md` | Yes: `--held-out`, one name, no parts, `--full` or `--list`, summaries | `edit-1942.md` |
| #1940 seed params | Yes, in part: no scenarios or held-out cases; the runner it names changes | `edit-1940.md` |
| #1938 acceptance-red judge | Yes: `--dry` writes the snapshot, the plain command commits a summary | `edit-1938.md` |
| #1642 `check: style` | Yes, for its eval: flat case folder; the rest is parked for another reason | `edit-1642.md` |
| #1941 cold reviewer | No: it names no removed flag and no rule the design changes; its own comment already says to rewrite it when picked up. Whether held-out and `--full` apply is Q12 | none |
| #1725, #1844, #1735, #1414, #1335, #1478, #340, #304 | No: not about evals | none |

Closed work that no ticket here repeats: #1994 (a call can end at the first answer that does not fit), #1995 (the layout runner, grades, `--dry`), #1996 (the paid run, caps, `--held-out`, summary), #1997 (20 layout cases, 6 held out), #2003 (the picture before an act).

## Questions (not decided here)

**Blocking a ticket as written**

1. **Who saves the two large pages (E5, E7)?** The design has the board started on seeded data and the page saved. An attempt cannot start a local server or Chromium (#1995). Choices: a person saves the pages and the tickets add labels; a small ticket writes a script the owner runs, ahead of E5 and E7; or the agent writes them by hand from the board's components, which the design does not say.
2. **Act: the model chose the labelled element and action, and `Page.act` fails.** §3.5 makes it wrong (*the effect is there*); it also says a fault of the page is not a grade. Which? (E5)
3. **Act: is the value compared for every action?** A click's value is unused and a model may fill it. (E5)
4. **`act/select` and `act/fill` share the action `fill`.** How does code check the folder, above all for a `select` case whose element is not on the page? (E5)
5. **How is one case named**, and may `--dry` take names of two abilities? §3.2 refuses *naming a held-out case*, and §4 gives no form for a case's name. (E2)

**Changing what a ticket does**

6. **Ctrl+C or a crash during `--full`**: is an incomplete summary written? §3.3 wants an unfinished run in the repository; §4 lists only the cap and a fault; #1996 writes none on Ctrl+C. (E2)
7. **What is a finished run?** Is one that stopped early on the ordinary cases finished? Where the newest full run is incomplete and an older one passed, does `--dry` still say `no new run needed`? (E3)
8. **What becomes of `measured()`, `passed` and the summary's `measured` line?** ADR 0134 §2 says the list keeps what an entry passed with and `lingtai doctor` says it is stale; `doctor` does not call `measured` today. (E3, `edit-1942.md`)
9. **Exit code of `--dry`** when the labels are right and a new run is needed. (E3)
10. **A model call that fails or times out**: still *no answer*, or a fault that makes the run incomplete? As *no answer*, an outage gives a finished `fails` run that then decides freshness. (E2)
11. **A failed read in production** stays a `failed` step. §3.5 speaks of *every eval* only; E1 leaves the runner as it is. Is that meant? (E1)
12. **Which evals follow the abilities' rules?** Do scenarios, held-out cases and `--full` apply to the judge (#1938), the reviewer (#1941), seed params (#1940) and style (#1642)? Does #1938 still come before #1940, and should #1642 stop holding #1942?
13. **`fill` on a `<select multiple>`**: replace or add? (E4)

**About the inputs**

14. The design's header says *Not approved* and that version 2 was not reviewed again; the task says the owner approved it. This plan takes the task's word.
15. `doc/council/workflow.md` is not in the tree at this revision; it was read from an Orca checkpoint commit (`c619afa6e`).
