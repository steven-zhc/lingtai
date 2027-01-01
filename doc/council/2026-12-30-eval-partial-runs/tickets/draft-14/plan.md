# Ticket plan: the first steps of the `layout` eval (draft 14)

Nothing here is published. Eight new drafts (`L1.md` to `L8.md`) and one edit (`edit-1942.md`), changed after an independent audit of draft 11 and a re-check of draft 12.
*The trial* below is the proof of concept.
Base: `481e3b1b6`, which is on `origin/steven-zhc/studio`. Design: `solution.md`. Decisions: ADR 0133, and 0134 §2 and §7.
Steps 4 to 9 of the design have no ticket here, as the task says.

## What is asked for, and where it goes

| The owner's four steps | Ticket | What a developer can newly do |
|---|---|---|
| 1. A failed measurement is never graded right | **L1** | trust that a broken page is never a grade |
| 2. `layout` in parts, in the new form | **L2** | check any scenario or case for free, and see which item failed and why |
| 2. The three repeated held-out cases replaced | **L3** | see how many different questions there are; a repeat is refused |
| 2. Parts, paid and saved | **L4** | try a changed prompt on one scenario, and read one report |
| 3. `layout` in full | **L5** | measure a committed version on all 20 cases, or another model |
| 3. Compared, with the whole report | **L6** | see what got better, worse or newly wrong |
| 4. The summary agent's advice | **L7** | read *adopt*, *do not adopt* or *cannot tell*, and why |
| 4. `--adopt`, `live.json` and its unit test | **L8** | record what is in use, and be told when the code no longer matches |
| Documents | **#1942**, edited | learn all of this from `evals/README.md` and `evals/grading.md` |

Steps 2 and 3 are more than one agent run each, so they are split where a developer already gains something. I kept advice and `--adopt` apart because each has a subject of its own: a model call, and git.

## Order, edges, labels, size

One chain. Each later ticket needs the earlier one's code or file form, **except L4, which does not need L3: that edge is a choice**. Both change the runner, so one after the other they do not conflict. If L3 waits for the owner, L4 can go first, with L2 as its blocker and L3 behind it.

| | Kind | Labels | Blocked by | Why the edge is real | Size, as lines added |
|---|---|---|---|---|---|
| L1 | bug | `bug`, `lingtai:hold` | none | | small: 40 code, 120 tests |
| L2 | feature | `feature`, `lingtai:hold` | L1 | moves the code L1 changes | large: 600 code, 400 tests, 20 cases moved |
| L3 | feature | `feature`, `lingtai:hold` | L2 | cases in the new form, the new `--dry` | small: 40 code, 80 tests, 3 pages |
| L4 | feature | `feature`, `lingtai:hold` | L3 | a choice: same runner. What it needs is L2's entry and grader | large: 550 code, 450 tests |
| L5 | feature | `feature`, `lingtai:hold` | L4 | its result, report and runner | medium: 200 code, 250 tests |
| L6 | feature | `feature`, `lingtai:hold` | L5 | needs two results, and the repository's | medium: 300 code, 300 tests |
| L7 | feature | `feature`, `lingtai:hold` | L6 | rows 3 and 4 read the comparison | medium: 350 code, 250 tests |
| L8 | feature | `feature`, `lingtai:hold` | L7 | prints the advice again; takes the list's fields out last | medium: 200 code, 250 tests, 80 removed |
| #1942 | documentation | `documentation`, `lingtai:hold` | L8 | describes what was built | small: two pages |

The sizes are estimates, taken from the trial's files. For scale: #1993 added 585 lines, #1995 1155, #1996 885 and #1997 645, each in one attempt. L2 and L4 are at that upper end. I did not split them: half of L2 leaves two forms of a case side by side, and half of L4 spends money and saves nothing readable.

**Body lengths:** L1 45, L2 76, L3 61, L4 80, L5 60, L6 60, L7 59, L8 65, #1942 50. The aim was 60. L4 and L2 carry the formats that later tickets read and ADR 0133 gives only in prose, and L4 also the exact rules for a call that fails twice. L8 is over for its refusals, each of which is a test; L3 by a line.

**Labels.** `lingtai:hold` on each. `lingtai:brief` is the owner's to add, see question 4.

**At publication:** replace each `L1` to `L8` in the bodies with its issue number, set the edges as *blocked by*, and assign to `steven-zhc`. Lift the holds in order.

## For the owner

Six things only you can settle.

1. **May an agent run `pnpm evals <eval> --adopt none` by itself?** It is free, and it says: this prompt is in use and nobody has measured it. ADR 0133 §7 leaves adopting to a person.
   - *If yes*: a ticket that changes the prompt can finish by itself. An unmeasured prompt then reaches `steven-zhc/studio` with no person having decided it, and you see it in the PR into `main`.
   - *If only a person may*: every agent ticket that changes the prompt, its form or its model stops with a red test until you run one of the two commands.
   - I recommend yes, with a sentence in `CLAUDE.md` that the agent has to say so in its PR text, and the change to §7 below. Until you answer, it is *only a person*, since that is what the ADR says. L8 fits both.
2. **Are the three new held-out cases right?** Their table is in L3. ADR 0133 §5 has a person settle the expected result. I recommend approving them. Otherwise L3 waits, and L4 can go first.
3. **Do you agree to the changes of the ADRs marked *change* below?** I recommend yes: F before L6 starts, and E before L8. Otherwise they build what the ADR does not say, and a reviewer may refuse them for it.
4. **Will you put `lingtai:brief` on L2 to L8 when they are published?** They have use cases, so `admit` would label them `spec` (ADR 0132 §8), and acceptance only opens pages. I recommend yes; the earlier eval tickets ran that way. Otherwise, once acceptance is on again, an agent writes page tests for a command and the ticket may stop there.
5. **May the trial's branch be pushed, for reading only?** I recommend yes, and never merging it. Otherwise every ticket is still doable, and its agent writes again what already works.
6. **Will you run and adopt the first version?** After L8, as below, about $0.05. Otherwise there is no `live.json`, the test on it checks nothing, and each run is held to the standard alone.

Nothing else waits for you. What the chain costs to prove after the merges is under $0.30, and no ticket needs it to be done. `pnpm install` is needed once in every checkout after L2, and a daemon restart after L8, which changes `packages/verify`.

Of the trial's six points, two needed a decision, and it is in the tickets: a repeated held-out case is refused (L3), and a held-out case that stops the run is not named (L5). The others stay as the trial had them: production's second ask is shown, a run advised against may be adopted, four cases run at once, and a case held out today counts as held out in an older run.

### The first version in use

From a clean checkout of `steven-zhc/studio` with L8 in it:

    pnpm install
    pnpm evals --dry layout          # free
    pnpm evals layout --full         # about $0.05
    # read the report
    pnpm evals layout --adopt        # makes one commit
    git push                         # to steven-zhc/studio; if it moved, merge and do not rebase

A full run made after L7 will do too, if neither the prompt nor the cases have changed since. The run adopted in the trial (`2027-01-01-0341`) cannot be carried over: its commit exists only on that branch, and three of its cases are replaced.

### The trial as a source

Branch `steven-zhc/evals-layout-poc`, nine commits on `481e3b1b6`, not pushed. Its commits cut across the tickets, so split by file, as they are at `f7e1b0c2b`:

| Ticket | Files it could take over | What to watch |
|---|---|---|
| L1 | none; the watched page in `evals/layout/entry.ts` shows the idea | it misses a failed `unstyled` |
| L2 | `evals/{define.ts,package.json,tsconfig.json}`, `evals/layout/{entry,grader}.ts` and `unit/`, `evals/layout/cases/`, `apps/cli/src/evals/cases.ts` | `evals-not-in-cli.test.ts` is not extended there; a `Fault` has no kind |
| L3 | none | it only reports a repeat, and has no new case |
| L4 | `apps/cli/src/evals/{ask,store}.ts`, the paid part of `run.ts`, `report.ts` without the comparison, their tests | **it tries the whole attempt again, and keeps back $0.30 a call**: both are decided otherwise now |
| L5 | the `--full` parts of `run.ts` and `store.ts`, `evals-flow` integration test | it names a held-out case that stopped the run |
| L6 | `compare` and `incomparable` in `evals/adopt.ts`, the comparison in `report.ts` | a newly wrong case is only a mark in the wavered list |
| L7 | `decide` in `evals/adopt.ts`, `evals/summary.ts`, `summaryRuntime` in `run.ts` | $0.30 set aside, not $1.00; the facts on this run alone count all its cases |
| L8 | `adoptRefusal` and `liveMismatch` in `evals/adopt.ts`, the commit in `store.ts`, `evals/unit/live.test.ts` | no `--adopt none`, no refusal of uncommitted code; fails on a full run saved without advice |

If it is pushed, add one line to each body: *Files you may take over, and have to check against this ticket: … at `f7e1b0c2b`. Take them, do not build on the branch.* `evals/layout/poc/`, its `live.json` and its results stay behind. I did not check that an attempt's own clone can read another branch.

## Where the design and the ADR differ

I chose none of these silently. The tickets follow what stands in the last column.

| Point | Design | ADR | The tickets |
|---|---|---|---|
| Newly wrong and newly right cases | listed by code | not named | listed (L6), which also answers the reviewers |
| `--list` | in the table of commands, no step | 0134 §2 says it shows a difference | no ticket; the unit test in L8 shows the difference |
| `passed` and `falseAlarms` leave the list | said after the steps, in none of them | 0134 §2, no step | L8 |
| The second three runs | step 3 | 0133 §7, no step | L4, since a saved *right* depends on them |
| What `samples` are | inputs | *fixed inputs to hash it with* | what `placePrompt` builds from fixed inputs, each with a label (L2) |
| Two runs in one minute; a repository that cannot be written | not in either; the trial settled them | | refused; kept on this machine (L4, L5) |

## Sentences in the ADRs to correct

Not edited, and in no ticket. They belong in one direct documentation edit, with `doc/decisions/zh/0133-a-prompt-is-measured-by-evals.md`. *Wording*: the decision stays. *Change*: what was decided changes, so the owner agrees first.

| | Where | It says now | It should say | |
|---|---|---|---|---|
| A | 0133 §3, `entry.ts` gives | *"a few fixed inputs to hash it with (`samples`), one for each branch the prompt has"* | keep that, and add: the entry also gives the text production builds from each, with a label; a case's scenario; and where the model is named | wording |
| B | 0133 §3, the tree | no tests of the shared files | add `evals/unit/` | wording |
| C | 0133 §7, `--adopt` refuses | *"one that was run beside another `live.json` than today's, or beside none"* | *or beside none where there is one today*. As written it refuses the first adoption | wording |
| D | 0133 Status, and order of work 1 | *"partly built: …"*, and `layout.ts:201-216` | as the tickets land; L2 deletes that file | wording |
| E | 0133 §7, `--adopt` refuses | nothing of uncommitted code | both forms refuse uncommitted changes outside `results/` and `live.json` (L8) | change |
| F | 0133 §9, the lists | *"each case that got better, got worse, wavered or is still wrong"* | add newly wrong and newly right (L6). The approved design has them | change |
| G | 0134 §2 | *"`pnpm evals --list` shows where the two differ"* | the free test on `live.json` shows it. No step builds `--list` | change |
| H | 0133 §7, *"a person only decides"* | | only if question 1 is answered *yes*: `--adopt none` may also be run by the agent that changed the prompt, and its PR says so | change |

Dropped since draft 11: a held-out case that stops the run, what is tried again, and the $5, since the tickets now do what §8 says; how often production asked again and code's own line in rows 2 to 4, since the ADR is not wrong without them.

## The documents

**Both pages go into #1942**, as `edit-1942.md` has it. `evals/grading.md` is for whoever writes the second grader (#1940), and `evals/README.md` for whoever finds `pnpm test` red after L8. Writing either before L8 would describe commands that do not exist. Between L8 and #1942 the test's own message names the two commands.
The meeting's `doc-grading-guide.md` is an unreviewed draft in older words (E2b, `failed`, a model grader that is *reported only*). The ticket states its rules itself and does not point there.

## Overlap with open tickets

None of them does what L1 to L8 do. I edited none of them.

| | State | What is now wrong in it | What to do |
|---|---|---|---|
| #1938, the judge at `acceptance-red` | held | names `apps/cli/src/evals/judge-acceptance-red.ts`, `cases/*.json`, `prompt.snapshot.md`, a `.md` summary and the stop at one call over $0.30. Its move of *what two evals share* is done by L2 and L4 | rewrite after L8. **Only its hold keeps it: its blocker is done. Do not lift it before.** |
| #1940, `seed-params` | held, blocked by #1938 | *export only* goes against ADR 0133 §4, which wants a refactoring as a ticket of its own first. It now comes before #1938 | rewrite as the design's steps 4 and 5; its edge to #1938 goes |
| #1941, the cold reviewer | held, after 0.18 | the old runner's form; needs a run of its own kind and a cost from tokens | leave it held |
| #1642, `check: style` | parked | asks for `evals/style/` in the old form of a case | rewrite the eval's part when it is taken up |

## The reviewers' leftovers

| | Where |
|---|---|
| (a) After a right `null`, a wrong second answer that measures as aligned is not a fault | L2, in *Watch out* and a test |
| (b) 3 of 3, now 2 of 3 and wrong again in the second three, is newly wrong and not only wavered | L6, in *Watch out* and a test; L7's facts name it |
| (c) The summary's prompt has held-out cases as counts only | L7, in *What is decided* and a test |

## Not proven

- **How the summary words a comparison.** One real call with the new launch, with nothing in use to compare, cost $0.0051 (1,934 tokens in, 124 out), so that price is known. It ended by sending the reader to the report, which L7 now forbids; the new words have not been tried.
- **`--full --model <another>`.** No run on another model was made, and what the service answers to an unknown name was not seen.
- **The $5 cap with real prices.** Only tests with made-up prices reach it. A real run costs about $0.05.
- **The three new cases.** No browser drew their pages and no model saw them.
- **The counts after L3**: 14 different questions, 9 of 60 runs that ask twice, about 69 calls. Counted by hand from the cases.
- I ran no test, type check, eval or install, and wrote nothing on GitHub, as the task asked.

## Open, and not the owner's

1. `--list`: I recommend a small ticket with the second eval, when there is more than one line to list.
2. L1 also watches `unstyled`, which the trial did not. A failure there means the page closed or moved on, which ADR 0133 §8 covers.
