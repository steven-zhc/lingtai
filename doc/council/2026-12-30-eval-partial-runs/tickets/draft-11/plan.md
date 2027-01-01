# Ticket plan: the first steps of the `layout` eval

Nothing here is published. Eight new drafts (`L1.md` to `L8.md`) and one edit (`edit-1942.md`).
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

One chain. Each edge is real: the later ticket needs the earlier one's code or file form.

| | Kind | Labels | Blocked by | Why the edge is real | Size, as lines added |
|---|---|---|---|---|---|
| L1 | bug | `bug`, `lingtai:hold` | none | | small: 40 code, 120 tests |
| L2 | feature | `feature`, `lingtai:hold` | L1 | moves the code L1 changes | large: 600 code, 400 tests, 20 cases moved |
| L3 | feature | `feature`, `lingtai:hold` | L2 | cases in the new form, the new `--dry` | small: 40 code, 80 tests, 3 pages |
| L4 | feature | `feature`, `lingtai:hold` | L3 | same `run.ts`; L2's entry and grader | large: 550 code, 400 tests |
| L5 | feature | `feature`, `lingtai:hold` | L4 | its result, report and runner | medium: 200 code, 250 tests |
| L6 | feature | `feature`, `lingtai:hold` | L5 | needs two results, and the repository's | medium: 300 code, 300 tests |
| L7 | feature | `feature`, `lingtai:hold` | L6 | rows 3 and 4 read the comparison | medium: 350 code, 250 tests |
| L8 | feature | `feature`, `lingtai:hold` | L7 | prints the advice again; takes the list's fields out last | medium: 200 code, 250 tests, 80 removed |
| #1942 | documentation | `documentation`, `lingtai:hold` | L8 | describes what was built | small: two pages |

The sizes are estimates, taken from the proof of concept's files. For scale: #1993 added 585 lines, #1995 1155, #1996 885 and #1997 645, each in one attempt. L2 and L4 are at that upper end. I did not split them: half of L2 leaves two forms of a case side by side, and half of L4 spends money and saves nothing readable.

**Longer than 60 lines:** L2 (73 in the body) and L4 (71) carry the formats that later tickets read and ADR 0133 gives only in prose: what an entry and a grader give, and `result.json`. L8 (63) and L6 (61) are a little over, for their edges.

**Labels.** A `feature` with `## Use cases` is labelled `spec` at `admit` (ADR 0132 §8). These are command line tools, and acceptance only opens pages. The earlier eval tickets ran as `brief`. I recommend that the owner puts `lingtai:brief` on L2 to L8 at publication; a person's label wins. I did not write it into the files, since it is a person's label.

**At publication:** replace each `L1` to `L8` in the bodies with its issue number, set the edges as *blocked by*, and assign to `steven-zhc`. Lift the holds in order.

## For the owner

The proof of concept left six points. Each ticket already follows my recommendation.

1. **Production asks the model twice when an element is not there.** Keep it, and show how often. With the new cases, 9 of 60 runs do so when nothing is wrong. (L4, L6)
2. **Should `--dry` refuse a held-out case that repeats an ordinary one?** Yes, as ADR 0133 §5 says. The proof of concept only reported it. (L3)
3. **May a run be adopted that was advised against?** Yes. The command prints the advice and reason again first. (L8)
4. **Four cases run at once, and the cap keeps back $0.30 for each call that is out.** Accept it: a run can stop a little before $5, and never goes past it by four calls. (L4)
5. **A case that became held out later counts as held out in an older run too.** Accept it, or the old report would name it. (L6)
6. **When a held-out case breaks the run, its name is shown.** Accept it: somebody has to repair it. The ADR needs this exception written in. (L5)

Also for you:

- **Approving L3 settles the expected results of three new cases.** ADR 0133 §5 says a person does that. Please read its table.
- **What the whole chain costs you to prove after the merges:** under $0.30. `--dry` is free after L2 and L3; `layout/align` about $0.02 after L4; `--full` about $0.04 after L5 and again after L6; about $0.05 after L7. None of these is needed for a ticket to be done.
- **`pnpm install` is needed once in every checkout after L2**, since `evals/` becomes a package.
- **A daemon restart is owed after L8**, because it changes `packages/verify`.

### The first version in use

You run it and you adopt it, once L8 has landed, from a clean checkout of `steven-zhc/studio`:

    pnpm install
    pnpm evals --dry layout          # free
    pnpm evals layout --full         # about $0.05
    # read the report
    pnpm evals layout --adopt        # makes one commit
    git push                         # to steven-zhc/studio; if it moved, merge and do not rebase

A full run you made after L7 will do too, if neither the prompt nor the cases have changed since. The run adopted in the proof of concept (`2027-01-01-0341`) cannot be carried over: its commit exists only on that branch, and three of its cases are replaced.
Until then there is no `live.json`, a run is held to the standard alone, and the unit test checks nothing.

### The proof of concept as a source

Branch `steven-zhc/evals-layout-poc`, nine commits on `481e3b1b6`, not pushed. Every ticket can be done without it.

**I recommend pushing it for reading only, and never merging it.** Its commits cut across the tickets, so split by file, as they are at `f7e1b0c2b`:

| Ticket | Files it could take over | What to watch |
|---|---|---|
| L1 | none; the watched page in `evals/layout/entry.ts` shows the idea | it misses a failed `unstyled` |
| L2 | `evals/{define.ts,package.json,tsconfig.json}`, `evals/layout/{entry,grader}.ts` and `unit/`, `evals/layout/cases/`, `apps/cli/src/evals/cases.ts` | `evals-not-in-cli.test.ts` is not extended there |
| L3 | none | it only reports a repeat, and has no new case |
| L4 | `apps/cli/src/evals/{ask,store}.ts`, the paid part of `run.ts`, `report.ts` without the comparison, their tests | `report.ts` mixes three tickets |
| L5 | the `--full` parts of `run.ts` and `store.ts`, `evals-flow` integration test | |
| L6 | `compare` and `incomparable` in `evals/adopt.ts`, the comparison in `report.ts` | a newly wrong case is only a mark in the wavered list |
| L7 | `decide` in `evals/adopt.ts`, `evals/summary.ts`, `summaryRuntime` in `run.ts` | |
| L8 | `adoptRefusal` and `liveMismatch` in `evals/adopt.ts`, the commit in `store.ts`, `evals/unit/live.test.ts` | no `--adopt none`; fails on a full run saved without advice |

If you push it, add one line to each body: *Files you may take over, and have to check against this ticket: … at `f7e1b0c2b`. Take them, do not build on the branch.* `evals/layout/poc/`, its `live.json` and its results stay behind. I did not check that an attempt's own clone can read another branch.

## Where the design and the ADR differ

I chose none of these silently. The tickets follow what stands in the last column.

| Point | Design | ADR | The tickets |
|---|---|---|---|
| Newly wrong and newly right cases | listed by code | not named | listed (L6), which also answers the reviewers |
| `--list` | in the table of commands, no step | 0134 §2 says it shows a difference | no ticket; the unit test in L8 shows the difference |
| `passed` and `falseAlarms` leave the list | said after the steps, in none of them | 0134 §2, no step | L8 |
| The second three runs | step 3 | 0133 §7, no step | L4, since a saved *right* depends on them |
| What `samples` are | inputs | *fixed inputs to hash it with* | finished prompts, each with a label (L2) |
| Two runs in one minute; a repository that cannot be written | not in either; the proof of concept settled them | | refused; kept on this machine (L4, L5) |

## Sentences in the ADRs to correct

Not edited, and in no ticket. They belong in one direct documentation edit, like `ddfa1ae1c`, together with `doc/decisions/zh/0133-a-prompt-is-measured-by-evals.md`.

| Where | It says now | It should say |
|---|---|---|
| 0133 §3, `entry.ts` gives | *"a few fixed inputs to hash it with (`samples`), one for each branch the prompt has; the runtime; …; `run`"* | the finished prompts for a few fixed inputs, each with a label; also the scenario a case belongs to, the answer's form, and where the model is named |
| 0133 §3, the tree | no tests of the shared files | add `evals/unit/`, the tests of `adopt.ts` and `summary.ts` and the check on `live.json` |
| 0133 §8, held out | *"The report and the agent give only how many were wrong and in which items."* | add: a held-out case that interrupted the run is named in the report, since it has to be repaired |
| 0133 §8, a service error | *"A service error or a timeout is tried once more."* | the whole attempt is tried once more, with production's own second call; an error followed by a timeout interrupts |
| 0133 §8, the cap | *"One command stops at $5"* | it stops before a call that could pass $5, so with several calls out it stops a little earlier |
| 0133 §9, the report's order | *"in cases, runs, scenarios, cost and time"* | add how often production asked again; time is the waiting for the model, added up |
| 0133 §9, the lists | *"each case that got better, got worse, wavered or is still wrong"* | add newly wrong and newly right |
| 0133 §7, rows 2 to 4 | *"In rows 2 to 4 the agent only explains."* | add: the report prints code's own rule above its reason |
| 0134 §2 | *"`pnpm evals --list` shows where the two differ"* | the unit test on `live.json` shows it; or `--list` gets a step |
| 0133 Status and order of work 1 | *"partly built: … without choosing a scenario, …"*, and `layout.ts:201-216` | change as the tickets land; L2 deletes that file |

## The documents

**Both pages go into #1942**, as `edit-1942.md` has it. `evals/grading.md` is for whoever writes the second grader (#1940), and `evals/README.md` for whoever finds `pnpm test` red after L8. Writing either before L8 would describe commands that do not exist. L8's own test message carries the commands until then.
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

- **The summary's prompt and its price on a real model.** What is sent was measured against a fake server; $0.005 to $0.01 is worked out from that. The first real call in this form is the owner's run after L7. One earlier real call, in the old form, cost $0.058.
- **`--full --model <another>`.** No run on another model was made.
- **The $5 cap with real prices.** Only tests with made-up prices reach it. A real run costs about $0.05.
- **The three new cases.** I wrote their steps and pages on paper. No browser drew them and no model saw them.
- **The counts after L3**: 14 different questions, 9 of 60 runs that ask twice, about 69 calls. Counted by hand from the cases.
- I ran no test, type check, eval or install, and wrote nothing on GitHub, as the task asked.

## Open questions

1. `lingtai:brief` on L2 to L8 at publication? I recommend yes (see *Labels*).
2. Push the proof of concept's branch for reading? I recommend yes (see the table).
3. Who makes the ADR corrections, and before L1 or after L8? I recommend before L2, in one edit, except the Status line.
4. Should `CLAUDE.md` say what an agent does when `live.test.ts` goes red after it changed a prompt? I recommend one sentence there when L8 lands: run `pnpm evals <eval> --adopt none`, which is free, and say so in the PR. Without it an agent may read `live.json` as a file to edit.
5. `--list`: drop it from ADR 0134 §2, or give it a step? I recommend a small ticket with the second eval, when there is more than one line to list.
6. L1 also watches `unstyled`, which the proof of concept did not. A failure there means the page closed or moved on, so ADR 0133 §8 covers it. Say if you would rather leave it out.
