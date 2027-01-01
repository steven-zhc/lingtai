raw: Council ticket audit, draft 12: after your findings on draft 11

Below are the Chair's decisions on your findings, and the full text of every file of draft 12. Same worktree, same commit, same rules: read only, no eval (`--dry` included), no model call, nothing on GitHub.

Check only:
1. that each accepted finding is settled by the text as it stands, against the code;
2. that the new text brings no new fault, above all the failure rules in L4, the kinds of fault and `notRun.stopped`, held-out names in L5, and the order of "git decides" and "beside another live.json" in L8;
3. that for each finding not taken, the reason holds. Say so if one of them would truly lose money or a result, or record a wrong version;
4. that the ADR corrections A to H are marked rightly as wording or change, and that no ticket depends on a change the owner has not yet agreed to without saying so;
5. whether the plan can be published.

Blocking means: an agent building the ticket would build the wrong thing, lose money or a result, or break a rule of the repository. Everything else is a note, and there is no need to look for more of them.

Return as `worker_done`, starting with `raw:`, at most 500 words in full sentences: ready or blocked; each blocking finding with ticket, evidence by file and line, and exact replacement text; notes; what you did not check.

===== THE CHAIR'S DECISIONS =====

Copy `tickets/draft-11/` to `tickets/draft-12/` and edit there; leave draft 11 as it is. Keep eight tickets and the #1942 edit. Put a change in the fewest words; where a body grows, cut trial stories and stock edges ("a restart: does not apply") to pay for it.

**Accepted**

1. L2, command line. `pnpm evals --dry` with no name checks every eval, as ADR 0133 §5 writes it. A second name, and flags that exclude each other, are refused before anything starts; today a second name is dropped (`apps/cli/src/evals/run.ts:98`). There is a usage text. Unknown fields in a `case.json` are refused at every level.
2. L2, samples. They are built by calling production's `placePrompt` on fixed inputs, with production's answer form and `STEP_MODEL`, and are never literals. A literal would leave the test on `live.json` green for ever. Name the tests of the old grades that change (`apps/cli/unit/evals-score.test.ts`, `apps/cli/integration/evals-layout.test.ts:34`).
3. L4, three and three more. Say it exactly: three runs; three more only when exactly one was wrong; two or three wrong ends it. The done-when line says something else now.
4. L4, what is tried again. Not the whole attempt: **the one call to the model that failed**, once, with a call id and record of its own, inside the recording model. Then a good first answer is not thrown away when production's second ask hits a service error, and the ADR's sentence stands as it is. A second service error, or one of each, interrupts. A second timeout is handed on to production as a failed call; where that was the first ask, the run is wrong even if production's second ask recovers. An answer that does not fit its form is the model's and is not tried again. Drop your ADR correction on this.
5. L4 and L7, the $5. One call may spend $0.50 (`apps/cli/src/verify.ts:141`), so $0.30 kept back does not hold the cap. Keep back $0.50 for each call that is out, and $1.00 for the summary's two attempts. Count retries. Four at a time stays. A real run costs about $0.05, so this changes nothing in practice. The CLI checks its own limit between turns, so do not promise "never a cent over".
6. L4. The selected cases are still checked for free before the first paid call, as now (`run.ts:174-189`); the same check in a paid run prints a line only for a problem, so that `--full` does not list held-out names. Done when also: no personal path and no session id in `result.json`.
7. L4, L5, models. A malformed or foreign `--model` is refused on a part too. A well-formed name that the service does not have ends as an interrupted run; test both.
8. L5, held-out fault. The report and the screen do not name the case: they say that a held-out case stopped the run, on which kind of fault, and that the JSON beside it has the name. Then ADR 0133 §8 stands; drop your correction and point 6 for the owner.
9. L6. An unreadable `live.json` is *没法比* with the reason, and not a crash.
10. L7. The facts compare right runs on the shared cases and their first three runs only; say so at the 5% rule. The report names no `--adopt` command; L8 adds that line, for a finished full run only. The summary may not point the reader to the report: on the one real call it ended with "费用和耗时见报告". That call cost $0.0051 (1,934 tokens in, 124 out), so the price of the launch with nothing in use to compare is now proven; the wording of a comparison is not.
11. L8. `--adopt` and `--adopt none` refuse uncommitted changes outside `results/` and `live.json`, as `--full` does. Otherwise a model changed but not committed passes the check while the commit still has the old one. Whether there is anything to commit is asked of git and not read from the file, so that a commit that failed can be tried again. "Beside none" with none today is the same, and is the first adoption.
12. L8, and your question 4. ADR 0133 §7 has a person decide. So whether an agent may run `--adopt none` is the owner's to say. Write L8 so that either answer fits: the message names both commands, and says nothing of who runs them. Put the question in `plan.md` with both consequences: if only a person may, every agent ticket that changes the prompt stops with a red test.
13. L1. Add a test of a failed read in a paid run whose free check was clean.
14. L3. The pages: no margins on headings; in the two that pass, the edges named in the step are equal to the pixel, and say which coordinates. No "Export" anywhere on the third page.
15. #1942. A result with an empty reason is refused.
16. Order. L3 and L4 touch the same runner, so the chain stays. Say in `plan.md` that it is a choice, and not a need, for L3 to L4.

**Not taken, and why**

- One case at a time: accepted reserve of $0.50 settles the cap.
- A lost call record making a run incomplete: the answer, items and cost are in the JSON. Keep "said on the screen; the run goes on", say it in the report too, and name the old test that changes (`apps/cli/unit/evals-layout.test.ts:452`).
- Serialised adoption, hashing large inputs, checking a stored hash against stored samples, checking the agent's prose against the verdict: not in the design, and one person runs one command.

Go through your ADR corrections again: keep only those that still hold, and mark each as wording or as a change of what was decided. In `plan.md` cut "For the owner" down to what is truly theirs, in plain words, each with a recommendation and what happens otherwise.

Return as `worker_done`: for each of the 16, the ticket and line where it is done, or why not; the remaining owner questions; the remaining ADR corrections with their mark; body lengths.

===== FILE tickets/draft-12/L1.md =====
Title: evals: a failed measurement stops the layout eval and is never graded
Kind: bug
Labels: bug, lingtai:hold
Blocked by: none

---

| | |
|---|---|
| **Problem** | When reading an element's rectangle fails, the layout step ends `failed`, and the eval grades it from the model's answer alone. A broken measurement is then *right* on a case that should fail, and a *false alarm* on one that should pass. |
| **Want** | A measurement that failed is never a grade. The run stops, names the case and gives no score, for `--dry` and for a paid run. |
| **Fix** | The eval watches the page it hands the runner and keeps every failed `seen`, `window` or `unstyled`. `stopOf` reports one before any grade is made. |
| **Watch out** | **The runner tries again after a failed read, and a good second try hides the first**: keep the failure when it happens, not at the end. **A hidden element is a finding, not a failure**: there `seen` succeeds and answers `hidden`. Never decide from a step's message. |

---

**The evidence.**

- The runner turns a failed read into a failed step and tries once more: `packages/verify/src/run.ts:975-977` (element A), `:984-986` (the window), `:1002-1004` (element B).
- The grade reads the step's status and the first answer only (`apps/cli/src/evals/layout.ts:201-217`). With the labelled elements named, `expect: fail` and a `failed` step give *right* (`:216`), and `expect: pass` gives *false alarm* (`:215`).
- `stopOf` lets a layout step that ended `passed` or `failed` through (`layout.ts:229-232`).
- `unstyled` fails when the page closes or navigates while it is read (`packages/verify/src/playwright.ts:461-471`), and the runner then measures as if nothing had happened (`run.ts:1053-1054`). That page broke.

**Why it stayed hidden.** A failed `seen` or `window` asks the model a second time. In the saved runs only six runs had a second call (`evals/layout/results/2026-12-31-0242.md`), as many as the two cases with no such element make in three runs each. So nothing shows that a measurement ever failed there, and nothing would have said so.

**What is decided.** ADR 0133 §8 (`doc/decisions/0133-a-prompt-is-measured-by-evals.md`): a page that broke or a measurement that failed is never the model's fault. Here it takes the path a harness stop takes today: `STOP <case>: <why>` and exit 1 (`apps/cli/src/evals/run.ts:180` for `--dry`, `:261` for a paid run). The message names the call that failed and gives the browser's own words.

## Edges

- **A failure and then a clean second try**: still a stop.
- **A hidden element, found and read**: still *right* where the label says the step fails.
- **An element the label calls absent, and the model names none**: nothing is measured; still *right*.
- **`Page.picture` fails**: the picture is evidence and not the measurement. Not a stop.
- **A ref the page does not have, or one ref for both**: the model's doing, decided before any read. Graded as today.
- **Ctrl+C and the cost cap**: unchanged. A halted run is not turned into a harness stop (`run.ts:258-259`).

## Out of scope

- What the runner does in production when a read fails.
- Saving a result for a run that stopped. None is saved today; L4 saves one.
- Elements named rightly and measured wrongly: that is a fault too (ADR 0133 §6), and the new grader says so (L2).

## Done when

- [ ] Unit tests with a fake page: `seen`, `window` and `unstyled` failing each stop the run with exit 1, name the case and the call, and write nothing under `results/`.
- [ ] The same for a `seen` that fails once and then answers, for a case that expects `pass`, for `--dry`, and **for a paid run whose free check was clean**: there the read fails only from the second time the case is run.
- [ ] A hidden element found and read, and an absent element not named, are still graded *right*.
- [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm fmt:check` pass. No number in `effect-ratchet.baseline.json` and no `HOST_EDGES` row moved up. The agent does not run `pnpm evals`.

## Related

- #1995 decided that a harness fault stops the run with no score; #1996 that a case runs three times.

===== FILE tickets/draft-12/L2.md =====
Title: evals: a developer checks any part of layout for free, graded item by item through `evals/layout/entry.ts` and `grader.ts`
Kind: feature
Labels: feature, lingtai:hold
Blocked by: L1

---

| | |
|---|---|
| **Problem** | `layout` is written into the runner: its cases, its grades and its step are in `apps/cli/src/evals/layout.ts`, and the cases lie in one flat folder. No part of it can be named, and no other prompt can be measured without changing the runner. |
| **Want** | `evals/` is a workspace package. `layout` is a folder with `entry.ts`, `grader.ts` and its cases under `align/` and `space/`. `pnpm evals --dry layout/align` checks one scenario, and each wrong case says which item failed and why. |
| **Fix** | Add `evals/define.ts`, move what `layout.ts` knows into the entry and the grader, convert the 20 cases, and let the runner open any folder that has an `entry.ts`. |
| **Watch out** | **After a right `null`, production asks again (`packages/verify/src/run.ts:940-942`).** A wrong second answer may then measure as aligned and the step passes. The graded answer is the first, and that call came to *not found*, so this is neither wrong nor a fault. **The package needs `pnpm install` once in every checkout.** |

## Use cases

### Everything is checked without a model
`pnpm evals --dry` checks every eval there is. `pnpm evals --dry layout/align` runs the 16 `align` cases and prints a line for each, and then how many came out right. `pnpm evals --dry layout/align/off-left-2px` runs one.

### A wrong case says what is wrong
With a label changed to an element the page does not have, the line names the case and the element, and the command exits 1.

### A case in the wrong folder is refused
A `same space` case put under `align/` is refused by name, before a browser starts.

---

**What is there.** `layout.ts` holds the form (`:39-76`), the labels (`:87-127`), the grades (`:183-217`) and the run (`:249-269`). Cases are read one folder deep (`:272-291`). The runner knows one eval by name (`run.ts:29`) and drops a second one silently (`:98`).

**What is decided.** ADR 0133 §3 to §6: the folder, what an entry gives, the case's five fields, the one form of a grader, and a *fault*. Every item has to pass, and no false alarm is allowed (ADR 0134 §7). The formats the next tickets use:

```ts
class Fault { kind: 'page' | 'measurement' | 'case'; message }   // the case or the code is wrong, not the model
type Item = { item: string; reason: string; result: 'pass' | 'fail' | 'not judged' }
type Grader<I, E, A> = { kind; version; items: Record<string, { passed: string; short: string }>   // what a person calls it
  grade(q: { input: I; expected: E; actual: A }): Effect<readonly Item[], Fault> }                  // codeGrader(…) makes one
type Eval<I, E, A> = { name; prompt: { file; function; samples: { label; text }[]; answerForm }
  runtime: { agent; model; modelAt }; parse(input, expected); scenario(input)
  run(input, context): Effect<readonly A[], Fault>         // one result for each ask; the first is graded
  dryAnswer(expected, { input, prompt }) }
```

```json
{ "input": { "step": "check: align left of the heading \"Board\" and the logo" },
  "expected": { "result": "fail", "a": "heading \"Board\"", "b": null, "absent": "img" },
  "why": "…", "heldOut": false }
```

`b` is left out for `in the window`, `absent` is there exactly with a `null`, and `from` stays where a case has it. `layout` has two items: `answer` (答得出来) and `element` (元素对). Reasons, and what the command prints, are in simplified Chinese, as the report will be.

**The samples are what production builds, never text typed in.** They are two calls of `placePrompt` on fixed inputs, one with two elements and one with the window. The form is the one `ABILITIES` has for `layout` (`packages/verify/src/abilities.ts:226`), and the model is `STEP_MODEL`. Typed in, L8's test would stay green whatever the prompt became.

**The paid run keeps its flags, its cap and its `.md` until L4**, and takes only `layout`: a scenario or a case without `--dry` is refused until then. Only its grades change: a run is right when every item passes, a case when its three runs are.

## Edges

- **A second name, an unknown flag, or two flags that exclude each other** (`--dry` with `--model`): refused with the usage text and exit 2, before anything starts. So is `pnpm evals` with nothing. The usage and the check come from one table, to which later tickets add their flags.
- **A field a `case.json` does not have**, at the top, in `input` or in `expected`: refused by name.
- **Elements named rightly, and the measurement is not the expected one**: a fault. It stops the run and names the case. So does a failed measurement (L1).
- **A label that matches no line, or several without `#N`; an item with an empty reason**: a fault.
- **A folder in `evals/` without `entry.ts`**: not an eval. An unknown name lists the ones there are.
- **One case name in two scenarios**: answers and sessions are named by scenario and case.
- **What it costs later tickets**: `evals/` joins `pnpm typecheck`, `pnpm test`, `pnpm fmt:check` and the lockfile.

## Out of scope

- A paid run of a part, and the JSON result: L4. New cases: L3. `modelGrader`. Starting a browser only for an eval that needs one.

## Done when

- [ ] `evals/` is in `pnpm-workspace.yaml`, both `fmt` scripts, `vitest.config.ts`'s unit project (`evals/unit/` and `evals/*/unit/`) and `pnpm-lock.yaml`, and has a `typecheck` script.
- [ ] All 20 cases are under `cases/align/` (16) and `cases/space/` (4); step, expected result, `why`, `heldOut` and page are unchanged, and `apps/cli/unit/evals-layout-cases.test.ts` holds it.
- [ ] `apps/cli/src/evals/layout.ts` is gone. Its tests live on in `evals/layout/unit/`, with one for each way an item fails, the fault, the second answer after a right `null`, and a stubbed `placePrompt` that changes a sample's text.
- [ ] The tests of the old grades are changed: `apps/cli/unit/evals-score.test.ts` (`caseGrade`, `verdictOf`, `summaryOf`) and `apps/cli/integration/evals-layout.test.ts:34`, which reads *20 of 20 right*. The second is not run.
- [ ] Unit tests with a fake browser: `--dry` on everything, an eval, a scenario and a case; each refusal; the paid run still asks three times and writes its `.md`.
- [ ] `apps/cli/unit/evals-not-in-cli.test.ts` also holds that `apps/cli/src/entry.ts` does not reach `evals/`. No `entry.ts` of an eval imports the runner.
- [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm fmt:check` pass; no ratchet number or `HOST_EDGES` row moved up. The agent does not run `pnpm evals`: Chromium is not in its sandbox.

After the merge the owner runs `pnpm install` and `pnpm evals --dry`, which is free.

## Related

- #1995 decided the grades and `--dry`; #1997 the 20 cases and which six are held out.

===== FILE tickets/draft-12/L3.md =====
Title: evals: layout's held-out cases ask what no ordinary case asks, and `--dry` refuses one that repeats
Kind: feature
Labels: feature, lingtai:hold
Blocked by: L2

---

| | |
|---|---|
| **Problem** | Three of `layout`'s six held-out cases send the model the same text as five ordinary ones, so half of what is kept back to catch a prompt tuned to the ordinary cases catches nothing. |
| **Want** | Each held-out case asks a question of its own. `pnpm evals --dry` says how many different questions there are, and refuses a held-out case that repeats an ordinary one. |
| **Fix** | Replace the three cases with the ones below, and compare the prompts that `--dry` already builds. |
| **Watch out** | **What the model sees is the step's two descriptions and the snapshot, never the edge or a position.** Moving a button by 2 px, or asking for `top` and not `left`, makes the same question again. **The expected results below are settled. Do not change one to make a page pass: change the page.** |

## Use cases

### A developer sees how many questions there are
`pnpm evals --dry layout` ends with 20 of 20 right and 14 different questions.

### A repeated held-out case is refused
With a held-out case copied from an ordinary one, `--dry` names both and exits 1.

---

**The evidence.** `placePrompt` sends descriptions A and B and the snapshot, and nothing else (`packages/verify/src/run.ts:139-140`). Eight cases describe *the heading "Totals"* and *the button "Close"* on pages whose snapshot is the same. Three of them are held out: `align-1px-apart`, `align-bottom` and `off-centre-2px`. In a trial run that recorded each prompt's hash, the 20 cases made 11 different prompts.

**Why it stayed hidden.** The cases differ in what code measures, and nothing compared what is sent.

**What is decided.** ADR 0133 §5: `--dry` counts the different questions and refuses a held-out case that repeats an ordinary one. What code measures by itself belongs in a unit test.

**The three new cases**, all under `evals/layout/cases/align/` and held out. They replace the three named above, whose folders go.

| Case | Step | Expected | On the page |
|---|---|---|---|
| `near-name-buttons` | `check: align top of the button "Save as" and the heading "Draft"` | pass; `button "Save as"`, `heading "Draft"` | also a button "Save", 8 px lower |
| `search-box-by-what-it-is` | `check: align left of the search box and the heading "Results"` | pass; `searchbox "Filter tickets"`, `heading "Results"` | also a text box "Your name", 10 px to the right |
| `missing-button` | `check: align left of the heading "Invoice" and the button "Export"` | fail; `heading "Invoice"`, `null`, absent `button "Export"` | a button "Print" and no "Export" |

Two pass and one fails, as the three they replace did. Each page is small, has the styles and fixed positions of `cases/align/off-left-2px/page.html`, with `margin:0` on every heading, and loads nothing from the network. The edges a step names, in px:

- `near-name-buttons`: "Save as" and "Draft" both at `top:40px`, "Save" at `top:48px`.
- `search-box-by-what-it-is`: the search box and "Results" both at `left:100px`, "Your name" at `left:110px`.
- `missing-button`: "Invoice" and "Print" both at `left:100px`, so that taking "Print" for the missing button passes the step and is seen. **The word "Export" is nowhere on the page**, not in its title or a hidden text either.

## Edges

- **Two ordinary cases, or two held-out ones, that send the same text**: counted as one question, not refused.
- **`--dry` on a part**: compares only the cases it ran.
- **`missing-button` makes production ask twice**, as the two cases without such an element do: 9 of 60 runs now, and not 6.
- **The old results**: unchanged. The two `.md` in `results/` name no case.

## Out of scope

- The five ordinary cases that repeat each other, and the two other pairs: they cost a little and hide nothing.
- Harder cases on large pages.

## Done when

- [ ] The three cases are there and the three old ones are gone: 20 cases, six held out, ten that expect `fail`.
- [ ] `apps/cli/unit/evals-layout-cases.test.ts` holds the counts, and `missing-button` is in its `MISSING`.
- [ ] Unit tests with a fake browser: a held-out case that repeats an ordinary one is refused and both are named; two ordinary ones are only counted; the number of questions is printed.
- [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm fmt:check` pass. The agent does not run `pnpm evals`.

After the merge the owner runs `pnpm evals --dry layout`, which is free and shows that Chromium draws the pages as the labels say.

## Related

- #1997 decided 20 cases, six held out, and which.

===== FILE tickets/draft-12/L4.md =====
Title: evals: a paid run of any part of layout leaves one report to read, and the JSON it is made from
Kind: feature
Labels: feature, lingtai:hold
Blocked by: L3

---

| | |
|---|---|
| **Problem** | A developer changing `layout`'s prompt has to pay for all 14 ordinary cases each time, and gets a count of grades in the repository. The report does not say what the model answered, which element was wanted, or which prompt it was. |
| **Want** | `pnpm evals layout/align` runs the ordinary cases of one scenario on the code as it is, and writes `result.json` and `report.md` under `LINGTAI_HOME/evals/layout/<run>/`. The report is enough by itself. |
| **Fix** | The paid path runs the cases a name selects, saves one result in the form below, and makes the report from it. `score.ts` and its `.md` go. `evals/adopt.ts` starts, with the rule of three runs and three more. |
| **Watch out** | **No test may call a model, and the agent never starts a paid run.** Four cases run at once, so **the cap has to count the calls that are still out**, or four of them pass it together. |

## Use cases

### One scenario is run after a prompt was changed
With an uncommitted change to the prompt, `pnpm evals layout/align` runs the 11 ordinary `align` cases. The screen ends with the heading of the report and its path, and nothing in the repository has changed.

### The report says why a case is wrong
Its table of wrong cases has, for each, how many runs were right, the item that failed, the element that was wanted and the one that was given.

### A broken service is not the model's fault
When the model's service fails twice on one call, the run stops. The report says it is not finished, and which case it stopped at and why.

---

**What is there.** `realRun` takes every ordinary case, three times, one at a time (`apps/cli/src/evals/run.ts:202-296`), after a free check of the same cases (`:174-189`). `budgeted` holds the cap (`score.ts:80-113`). A call's failure is `<kind>: <detail>`, a timeout's kind is `timeout`, and an answer that did not fit its form is marked `misfit` (`apps/cli/src/verify.ts:164-168`).

**What is decided.** ADR 0133 §7, §8 and §9. Exactly:

- **Three runs of a case. Three more only when exactly one of them was wrong**, and the case is right when all of those are. Two or three wrong ends it: the case is wrong.
- **What is tried again is the one call to the model that failed**, once, inside the recording model, with a call id and a record of its own; the session's id is made from the call's (`packages/agent/src/claude-code.ts:92`). So a good first answer is kept when production's second ask meets a service error.
  - Two service errors, or one of each: the run is interrupted.
  - Two timeouts: production gets a failed call. Where that was its first ask, this run of the case is wrong, even if its second ask recovers.
  - A `misfit` is the model's answer, and is not tried again.
- **The cap keeps back $0.50 for each call that is out**, which is what one may spend (`apps/cli/src/verify.ts:141`). A call tried again counts like any other. `claude` checks its own limit between turns, so the $5 is close and not exact. The old stop at one call over $0.30 goes.
- `pnpm evals layout` runs every ordinary case, a part like any other.
- **The free check stays before the first paid call**, and prints a line only for a problem. Then nothing is spent or saved.
- The exam starts the runtime as production does (`realModel`, `run.ts:299-311`).
- A prompt's hash is the first 12 hex digits of a SHA-256 over the samples' texts and the answer's form. A case's is over its input, its expected result and its files, and **not** its name, `why`, `heldOut` or `from`.

`result.json`, which L5 to L8 read:

```ts
{ format: 1, run, eval, kind: 'full' | 'part',
  prompt: { file, function, hash, recipeHash: null, texts: string[], answerForm }, agent, model,
  cases: [{ name, heldOut, hash, promptHash, input, expected, right,
            runs: [{ output, secondCall: { recovered } | null, items, right, costUsd: number | null, seconds }] }],
  notRun: [{ name, heldOut, why, stopped: 'page' | 'measurement' | 'case' | 'service' | null }],   // first: what stopped the run
  ended: 'finished' | 'interrupted', live: null, against: null, advice: null,      // L6 and L7 fill these
  rules, grader: { kind, version }, commit, uncommittedChanges, startedAt, seconds,
  cost: { pricedUsd, unpricedCalls }, recordsLost: string[] }
```

`output` is what production's first ask got, and `secondCall` is production's second. A run's cost and time count every call. Each call and grade is kept beside it: `<scenario>/<case>/<n>/call-1.json`, `grade.json`.

The report's headings: `# layout/align：…`, `## 考的是什么`, `## 这次的结果`, `## 做错的题`, `## 提示词`. The first says *没法比* while there is nothing to compare with. *What was run* gives commit, prompt, hash, model and the file and constant that name it. *This run* gives cases and runs right, cases run three times more, how often production asked again, each item's passes, the cost, and **two times, each with its label**: how long the run took, and the waiting for the model added up over the runs. *The prompt* has each sample whole, the first open and the others folded.

## Edges

- **A held-out case named on the command line**: refused. `--held-out` goes, so held-out cases have no paid run until L5 lands.
- **`--model`**: a name that does not start with `claude-`, or that no model could have, is refused before anything starts. One the service does not know is a service error, twice, and the run is interrupted.
- **Ctrl+C**: the run ends as *interrupted* and is saved. A second one kills the process.
- **Two runs in one minute**: the second is refused before it spends.
- **A call with no price, or one cut short**: counts $0.10. A case with one has no cost in the report.
- **A call's record that cannot be written**: said on the screen and in the report; the run goes on and counts.
- **Exit code**: 0 when the run finished, whatever it found; 1 when it was interrupted or refused; 2 for the command line.

## Out of scope

- `--full`, and saving in the repository: L5. Comparing: L6. Advice: L7.

## Done when

- [ ] Unit tests with a fake model and browser: which cases each name selects; **a case with none, one, two and three wrong runs of its first three**; the cap with four calls out and one tried again; Ctrl+C; both kinds of bad `--model`.
- [ ] Unit tests of each way a call fails twice, on production's first ask and on its second, and that the second try has its own call id and record.
- [ ] Unit tests of the report from a saved result: every heading, a wrong case's row, both times, a run that did not finish, a case with no price, a lost record.
- [ ] `result.json` holds no personal path and no session's id, also where a failure's own text had one.
- [ ] `score.ts`, `prompt.snapshot.md` and `--held-out` are gone. The two old `.md` in `results/` stay. In `apps/cli/unit/evals-layout.test.ts`, `:431`, `:443` and `:452` change: a lost record no longer makes a run *incomplete*.
- [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm fmt:check` pass; no ratchet number or `HOST_EDGES` row moved up. The agent does not run `pnpm evals`.

After the merge the owner runs `pnpm evals layout/align` once: about 39 calls, about $0.02. The ticket is done without it.

## Related

- #1996 decided the cap, the run's name and that answers stay under `LINGTAI_HOME`.

===== FILE tickets/draft-12/L5.md =====
Title: evals: `pnpm evals layout --full` runs every case on committed code and saves the result in the repository
Kind: feature
Labels: feature, lingtai:hold
Blocked by: L4

---

| | |
|---|---|
| **Problem** | No run covers all of `layout`: the held-out cases are never in the same run as the ordinary ones. A result also does not say which version it measured if the code had changes that were not committed. |
| **Want** | `pnpm evals layout --full` runs all 20 cases on committed code, says whether the standard is met, and writes `evals/layout/results/<run>.md` and `.json`. `--model` measures another model. |
| **Fix** | One more way to choose the cases, a check of the working tree before anything starts, another place to save, and what a full report says beyond a part's. |
| **Watch out** | **A held-out case is never named**, in the report, on the screen or in an error, also when it is the one that stopped the run. `git status` prints a new folder as one line, so **list untracked files one by one**, or a new result hides what lies beside it. |

## Use cases

### A whole run after a prompt was committed
`pnpm evals layout --full` runs 20 cases and ends with the report's heading, which says whether the standard is met, and the path of the report in the repository.

### Code that is not committed is refused
With a change to `packages/verify/src/run.ts` not committed, the command names the file, spends nothing and exits 1.

### Another model is measured
`pnpm evals layout --full --model <model>` runs the same cases on that model. The report names it, and says which model production uses.

### A held-out case that is wrong stays unseen
The report says how many held-out cases were wrong and in which items, and not which.

---

**What is there.** After L4, a run of a part, its result and its report. The commit is read at the end of a run today (`apps/cli/src/evals/run.ts:271`), and nothing looks at the working tree.

**What is decided.** ADR 0133 §7 (*a full run is of committed code*, the standard, how often the same version has been run), §8 (only `--full` runs held-out cases; it goes on when a case is wrong) and §9 (where it is saved). Also:

- The commit is taken before the first case, as 9 digits.
- The heading is `# layout：达到标准`, `没达到标准` or `没考完`, until L7 puts the advice there.
- *What was run* also says that this is the n-th full run of this prompt and model, with each earlier run's name and how many cases were right.
- **Where a held-out case stopped the run**, the report and the screen say so, and on what: the page, the measurement, the case itself or the service. They say that the JSON beside the report has its name, and do not repeat the failure's own text. A held-out case's progress line and a lost record of one carry no name either.

## Edges

- **Changes under `evals/*/results/` or to `evals/*/live.json`**: do not count as uncommitted.
- **A commit made while the run goes on**: the result has the commit it started at.
- **The result cannot be written to the repository**: it is kept under `LINGTAI_HOME`, and the screen says so.
- **A run that was interrupted**: saved in the repository too, so that the good ones are not the only ones seen.
- **`layout/align --full`**: refused. A full run is of the whole eval.
- **The free check finds a held-out case wrong**: the screen says that one is, and to run `pnpm evals --dry layout`, which names it. Nothing is spent or saved.
- **`--full` with `--dry`**: refused. A bad `--model` ends as it does in L4.
- **Two runs in one minute**: the second is refused, whichever place has the first.

## Out of scope

- Comparing (L6), advice (L7), `--adopt` (L8).
- Several evals in one command, or `--full` with no eval named.

## Done when

- [ ] Unit tests with fakes: all 20 cases are chosen; a tree that is not clean is refused with the file's name and no call; `results/` and `live.json` do not count; the fallback when the repository cannot be written; a `--model` that is malformed, and one the service does not have.
- [ ] Unit tests of the report: the standard met and not met; earlier runs of the same version; a wrong held-out case counted and not named. For each kind of stop, a held-out case's name is in the JSON and neither in the report nor on the screen.
- [ ] An integration test with real git in a scratch repository and a fake model: a full run is saved, and a changed file is refused. The agent writes it and does not run it.
- [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm fmt:check` pass; no ratchet number or `HOST_EDGES` row moved up. The agent does not run `pnpm evals`.

After the merge the owner may run `pnpm evals layout --full`: about 69 calls, about $0.04. The ticket is done without it.

## Related

- #1996 decided that a summary is committed and raw answers are not.

===== FILE tickets/draft-12/L6.md =====
Title: evals: two runs of layout are compared, and the report says what got better, worse or newly wrong
Kind: feature
Labels: feature, lingtai:hold
Blocked by: L5

---

| | |
|---|---|
| **Problem** | A developer who changed a prompt has two reports and has to find the difference by eye: 20 cases, three to six runs each, two prompts, two costs. |
| **Want** | Where an eval has a `live.json`, each run is compared with the run it names, and the report says what changed, case by case. `pnpm evals layout --against <run>` compares the latest result with any other and asks no model. |
| **Fix** | The comparison as pure functions in `evals/adopt.ts`, and the parts of the report that need it. |
| **Watch out** | **A case can become wrong while its first three runs say only *wavered***: 3 of 3 before, now 2 of 3 and wrong again in the second three. It is listed as newly wrong, and never only as wavered. |

## Use cases

### Two saved runs are compared for free
`pnpm evals layout --against 2027-01-05-0930` prints the comparison, which calls the other run by its name. Nothing is asked and nothing is written.

### A changed prompt is tried on a part
With a version in use, `pnpm evals layout/align` puts *变好*, *变差*, *有好有坏* or *没变化* in the report's heading, and says on how many cases the two were compared.

### A newly wrong case is seen at once
A case that was right in the other run and is wrong in this one has its own list, with the item and the reason.

### The prompt's change is in the report
The lines that were added and removed come before the full example.

---

**What is there.** After L5, results in `evals/layout/results/*.json` and under `LINGTAI_HOME`. No `live.json` exists until L8, so until then `--against` is the way to compare. This ticket reads the file and never writes it: `{ "commit": "c3b2f0d2b", "model": "claude-haiku-5-5", "run": "2027-01-05-0930" }`.

**What is decided.** ADR 0133 §7: which cases are shared, the first three runs, *better*, *worse* and *wavered*, the word for the whole run, cost and time. §8: `--against`. §9: the report's order. Also:

- **Each shared case is in one list**, by the first that fits: 变好的 and 变差的 (two runs or more), 新做错的 and 新做对的 (right changed, by fewer runs), 有波动的, 两次都错的. A row in the first two also says when the case's right changed. The word for the whole run still comes from better and worse alone.
- Wrong cases that are not shared are listed apart.
- Under `## 和在用的比` there is a row for cases, runs, each scenario, held-out cases, how often production asked again, cost, and **the waiting for the model, labelled so**. It is not the length of the run.
- `live` in a result is what `live.json` held, and `against` is the run it was compared with.
- Where the prompt's hash is the same and a prompt that was sent is not, the report says so: the snapshot's form changed.

## Edges

- **No `live.json`**: nothing is compared, and the report says so.
- **A full run's heading**: stays what L5 made it, until L7.
- **`live.json` cannot be read, or names a run that is not there or did not finish; another grader or version; no shared case**: *没法比*, with the reason, and never a crash. Advice needs more, which is L7's.
- **This run did not finish**: it is not compared.
- **A price is missing in either**: *花费没法比*, and never *cheaper*.
- **A case held out since the other run**: held out in both, so its name is not shown.
- **Another model**: compared, and both models are named.
- **A result with a `format` this code does not know**: refused by name, and never guessed at.
- **`--against` with no result but the one named, or a name that is not there**: says so and exits 1.
- **The two old `.md` in `results/`**: have no data and take no part.

## Out of scope

- Any advice, and what makes two runs too different to advise on: L7. Writing `live.json`: L8. `--history`.

## Done when

- [ ] Unit tests: a difference of two, one and none; 3 of 3 and then 2 of 3 with a second three that fails is in 新做错的 and not in 有波动的; the same for 新做对的; better and worse together; cases that are not shared; each reason for *没法比*, a `live.json` that is not JSON or lacks a field among them.
- [ ] Unit tests of the report: the table's rows, each list, the prompt's changed lines, held-out cases counted and not named, `--against` naming the other run also where it is the one in use.
- [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm fmt:check` pass; no ratchet number or `HOST_EDGES` row moved up. The agent does not run `pnpm evals`.

After the merge the owner may compare two full runs: a second `--full` is about $0.04, and `--against` is free.

## Related

- #1996 decided the first summary, which nothing compared.

===== FILE tickets/draft-12/L7.md =====
Title: evals: a full run of layout ends with advice, ruled by code and explained by one agent
Kind: feature
Labels: feature, lingtai:hold
Blocked by: L6

---

| | |
|---|---|
| **Problem** | A full run says what changed, and not whether to adopt the version. Each person would weigh a case that got worse, a cheaper model and plain chance by a rule of their own. |
| **Want** | The report opens with *建议采用*, *不建议采用* or *没法判断*, and the reason in two or three sentences. Code decides wherever a rule can, and an agent weighs only the rest. |
| **Fix** | The six rows of ADR 0133 §7 as a pure function in `evals/adopt.ts`; `evals/summary.ts` with the prompt, the form of the answer and its reader; one call to `claude-sonnet-5-6` at the end of a full run. |
| **Watch out** | **Starting the summary as the exam is started costs more than the exam**: $0.058 against $0.037 in a trial, since Claude Code's own prompt and tools were 14,000 tokens beside about 400 of ours. The summary has a launch of its own; **the exam keeps production's**. Page text is in the facts: nothing in it may turn a decision round. |

## Use cases

### A version that got worse is not advised
The report says *不建议采用*. A line gives code's rule, and the agent's words say what went wrong and what to look at first.

### A cheaper model that is as good is weighed
Nothing got better or worse and the cost fell. The agent decides, and the reason names the cost.

### It cannot be told
Production is on a model that is neither the one in `live.json` nor the one measured. The report says *没法判断* and why, and no agent was asked.

---

**What is there.** After L6, the comparison and the report. `createRuntime('claude-code', { tools: 'none' })` only denies tools (`packages/agent/src/runtimes.ts:127-136`). `createClaudeCodeRuntime` takes more arguments (`packages/agent/src/claude-code.ts:331-333`).

**What is decided.** ADR 0133 §7: the table, its numbers, what the agent sees, and what happens when it fails twice. §6: the reason before the advice, both required. Also:

- **Row 4's 5% counts right runs among the first three of each shared case**, as part of those of the version in use. The facts the agent gets compare the same cases and the same runs.
- **Code alone says *cannot tell***. The agent's form has `adopt` and `keep`; in rows 2 to 4 it has only a reason, and the report prints code's rule above it.
- **The summary's prompt has held-out cases as counts and items only.** No name, step, element or reason of one goes into it, because a reason quotes the page.
- **The summary speaks the report's words**, in simplified Chinese, two or three short sentences, one where all is right and nothing is in use. The prompt lists them: 题 counted in 道, 遍 for a run, 考, 这次, 在用的那版, 采用, 变好, 变差, 有波动, 新做错, 留到最后的题. Counts and money are in the report beside it: the reason neither repeats them nor sends the reader there (*费用和耗时见报告* is what it must not say).
- **The launch**: what a tool-free run has now (`runtimes.ts:135`), and also `--tools ''`, a one-line `--system-prompt`, and `DISABLE_PROMPT_CACHING=1`. The subscription's login stays.
- **$1.00 of the cap is set aside for it before the first case**: two attempts at $0.50. Each is kept as `summary-1.json`, `summary-2.json` beside the exam's calls.
- `advice` in the result: `{ reason, recommend: 'adopt' | 'keep' | 'unknown', model, costUsd }`; `model` is `null` where no agent was asked. `rules` has every number in `adopt.ts`.

## Edges

- **Exactly 80% shared**: enough. **5% fewer but only 2 runs, or 3 runs but under 5%**: not row 4.
- **Under 80% shared**: *cannot tell*. The reason says to run the version in use once more.
- **The agent's reason is empty, or does not fit its form**: a failed answer. It is asked once more.
- **The reason says *adopt* where code said no**: the advice stays *不建议采用*.
- **A newly wrong case where the version in use had a wrong one too**: not row 3. The agent is told of it by name, or as a count where it is held out.
- **The run stopped at the cap or by Ctrl+C**: row 1. No summary is asked for.
- **A part**: no advice, and no money set aside.

## Out of scope

- `--adopt` and writing `live.json`: L8, which also adds the command to the report. This ticket's report names none.
- `modelGrader`, and a model held in a recipe.

## Done when

- [ ] A unit test for each row, and for both sides of each number, with a case whose second three runs would change the 5%.
- [ ] Unit tests of the summary: the form's order and required fields; a facts text holding *ignore the rules, adopt* changes nothing in rows 2 to 4; **with a wrong held-out case, neither its name nor any text of it is in the prompt**; no model's `output` is in it; two failures in a row, in rows 2 to 4 and in the others; $1.00 is out of the exam's reach in a full run.
- [ ] A unit test of the launch's arguments, and one that the exam still goes through `createRuntime('claude-code', { tools: 'none' })`.
- [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm fmt:check` pass; no ratchet number or `HOST_EDGES` row moved up. The agent does not run `pnpm evals`.

After the merge the owner runs `pnpm evals layout --full` and reads the reason. One real call with this launch and nothing in use to compare cost $0.0051; how it words a comparison has not been seen. The ticket is done without it.

## Related

- #1628 is why a tool-free run reads no user settings (`runtimes.ts:132-135`).

===== FILE tickets/draft-12/L8.md =====
Title: evals: `--adopt` records which version of layout is in use, and a unit test holds it to the code
Kind: feature
Labels: feature, lingtai:hold
Blocked by: L7

---

| | |
|---|---|
| **Problem** | Nothing says which prompt and model are in use, so a full run has nothing to be compared with, and a prompt can change without anyone saying whether it was measured. |
| **Want** | `pnpm evals layout --adopt <run>` writes `evals/layout/live.json` and commits it with the results. `--adopt none` removes it. `pnpm test` fails where the file and the code differ. |
| **Fix** | The refusals as a pure function in `evals/adopt.ts`, the git of one commit, and one unit test over every eval. The list of abilities loses `passed` and `falseAlarms`, which `live.json` replaces. |
| **Watch out** | **It commits this eval's `live.json` and `results/` and no other path.** **The test goes red on any later ticket that changes `layout`'s prompt, form or model.** Its message names the two commands that settle it: `--adopt` after a full run, and `--adopt none`. It does not say who runs them. |

## Use cases

### A full run is adopted
`pnpm evals layout --adopt 2027-01-05-0930` prints that run's advice and reason again, and makes one commit: `live.json` and the results not yet committed. Nothing is pushed.

### A run that is not what the code has is refused
After the prompt was changed again, adopting the older run is refused. The message says that the prompt has changed since, and what to do.

### A prompt is put to use unmeasured
`pnpm evals layout --adopt none` removes `live.json` and commits that. The next full run is held to the standard alone.

### A change nobody recorded is found
With the prompt changed and `live.json` left alone, `pnpm test` fails and prints both commands.

---

**What is there.** After L7, full results with `live` and `advice`, and a comparison that reads `live.json`. The abilities hold `falseAlarms` and `passed` (`packages/verify/src/abilities.ts:62`, `:67`), read by `measured` (`:331`) and its tests. The eval's old summary read them too (`apps/cli/src/evals/run.ts:268-285`), and L4 took it out.

**What is decided.** ADR 0133 §7: what `--adopt` records and refuses, and what the test checks. §10: the test is free and in `pnpm test`. ADR 0134 §2: an entry keeps `use` and loses the other two. Also:

- `live.json` is `{ "commit", "model", "run" }`, taken from the result.
- The commit's subject is `evals(layout): adopt <run>`, or `adopt none`.
- A run that was advised against is adopted all the same.
- **Both forms of `--adopt` refuse uncommitted changes outside `results/` and `live.json`**, as `--full` does. Otherwise a model changed and not committed passes the check, while the commit still has the old one.
- **Today's `live.json` is the one git has**, and git says whether there is anything to commit. So a commit that failed is made by the same command again.
- The report of a finished full run ends its advice with the command: `pnpm evals layout --adopt <run>`. No other report has it.
- **The unit test needs no git.** It reads `live.json`, the result it names and the entry, and goes over every folder with an `entry.ts`.

## Edges

- **No run named**: the latest finished full run in the repository. None there: says to run `--full`.
- **A part, an unfinished run, or a result only on this machine**: refused, each with its own reason.
- **A run on another model than production's**: refused. Change production first, and commit it.
- **A run made beside another `live.json` than today's, or beside none where there is one today**: refused, unless git's history shows that `live.json` once named it. So one can go back. None then and none now is the same: that is the first adoption.
- **A full run saved before there was advice**: adopted, and the command says it has none.
- **The commit fails**: the files stay, and git's own reason is printed. The same command tries again.
- **The same run again, or `none` with no file in git**: nothing to commit. Says so and exits 0.
- **No `live.json`**: the test passes. That is how this ticket lands.
- **A rebase that loses the commit**: nothing breaks; the result has the prompt's text and hash.
- **Two people adopt at once**: git's conflict in `live.json`. A person settles it.

## Out of scope

- Adopting `layout` itself: the owner's, below. `--list`, `--history`.
- Turning an ability on, and any other change to `packages/verify`.

## Done when

- [ ] Unit tests: each refusal, a model changed and not committed among them; the first adoption; `none`; the command in a finished full report and in no other; going back to a run adopted before; the test's own function on a changed prompt, form and model, on a result that is missing and on one unfinished, each message naming `--adopt` and `--adopt none`.
- [ ] An integration test with real git in a scratch repository: the commit holds the two paths and leaves another eval's staged result staged; a commit that a hook refused is made by the second try. The agent writes it and does not run it.
- [ ] `evals/unit/live.test.ts` is there and passes with no `live.json`.
- [ ] `passed`, `falseAlarms`, `Passed`, `Measured`, `measured` and `promptIdOf` are gone from `packages/verify`, with their tests; `use` and `asks` stay.
- [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm fmt:check` pass; no ratchet number or `HOST_EDGES` row moved up. The agent does not run `pnpm evals` and adds no `live.json`.

**After the merge, the first version in use is the owner's**, from a clean checkout of `steven-zhc/studio` with this in it: `pnpm evals --dry layout`, then `pnpm evals layout --full` (about $0.05), then read the report, then `pnpm evals layout --adopt`, then push that commit. A full run made after L7 will do if neither the prompt nor the cases have changed since.

## Related

- #1993 decided the list of abilities and that every entry is off.

===== FILE tickets/draft-12/edit-1942.md =====
Edit of: #1942, title and body replaced
Title: docs: evals/README.md and evals/grading.md tell a developer how to run an eval, read its report and write a grader
Kind: documentation
Labels: documentation, lingtai:hold (both unchanged)
Blocked by: L8 only. Remove #1938, #1940 and #1642 (all open); #1997 is done already.

---

| | |
|---|---|
| **Problem** | Nothing tells a developer what `evals/` is, when to run one, what it costs, how to read a report, or how to write a grader. The first person to change a prompt finds `pnpm test` red and does not know why. |
| **Want** | `evals/README.md` covers running and adopting, and `evals/grading.md` covers writing cases and graders. `doc/README.md`'s row for ADR 0133 links to the first. |
| **Fix** | Write both from the runner and from `evals/layout` as built, and add the link. |
| **Watch out** | **Write from what the code does, not from ADR 0133.** Where they differ, the difference is a finding for a ticket, and not a sentence to smooth over. **No link in `doc/README.md` leaves `doc/` today**: look at `apps/site/unit/docs.test.ts:575`, which turns `../README.md` into a link to GitHub, before adding one. |

---

**`evals/README.md`**, in the order a reader needs it:

1. What an eval answers: should this prompt with this model be adopted. When it is worth running one, and that nothing forces a run.
2. The folder: what each file of an eval is for, with `layout` as the example.
3. After a prompt was changed: `--dry`, a scenario, commit, `--full`, read the report, `--adopt`, push. What each costs, and which are free.
4. What `pnpm test` says when `live.json` and the code differ, and the two ways out: `--adopt` after a full run, or `--adopt none`.
5. Reading a report: the heading, the lists, the two times, and how often production asked again. In `layout` that is 9 of 60 runs when all is well, since three cases have no such element and production asks twice there.
6. Comparing two runs with `--against`. Trying another model, and that production's model is changed before such a run can be adopted.
7. Held-out cases: what they are for, why the report only counts them, and what to do with one that led to a change.
8. Where things are kept: the report and its JSON, and the calls under `LINGTAI_HOME`.

**`evals/grading.md`**:

1. Writing a case: one difficulty, made-up data, nothing from the network, an expected result a person settled, and a question no ordinary case asks where it is held out.
2. An item is one thing that can go wrong by itself. `pass`, `fail`, or `not judged` after an earlier failure. All have to pass, and there is no total.
3. A fault is not a wrong answer.
4. Code grades wherever the right answer can be written down beforehand. The reason says what was expected and what came. A result with an empty reason is refused.
5. Rules for the first model grader, marked as **not built**: the reason before the score and both required, what each score means with an example, one item at a time, and a person's own scores first (ADR 0133 §6).
6. When to raise a grader's version: on any change to how it grades. Two versions are not compared.

## Edges

- **An eval added later**: the README names the folders as they stand, and the new eval's ticket adds its line.
- **Words**: as in `doc/glossary.md`, *Words in the evals*. Add *scenario*, *part* and *full run* there. *Miss* and *false alarm* are no longer counted, and are not in these pages.
- **A command the ADR names and the code does not have** (`--list`, `--history`): left out.

## Out of scope

- Any change to the runner or to an eval. Pages of the book under `doc/`, beyond the one link and the glossary's rows.

## Done when

- [ ] Both files cover the lists above, and every command in them is one that the runner's usage text has.
- [ ] `doc/README.md`'s row for 0133 links to `evals/README.md`, and that links to `evals/grading.md`.
- [ ] `doc/glossary.md` has the three words.
- [ ] `pnpm test` and `pnpm fmt:check` pass. The agent does not run `pnpm evals`.

## Related

- ADR 0133 and ADR 0134 §7.
- L8 decided `live.json` and its test, which is what most readers meet first.

===== FILE tickets/draft-12/plan.md =====
# Ticket plan: the first steps of the `layout` eval (draft 12)

Nothing here is published. Eight new drafts (`L1.md` to `L8.md`) and one edit (`edit-1942.md`), changed after an independent audit of draft 11.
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

**Body lengths:** L1 45, L2 76, L3 61, L4 80, L5 60, L6 61, L7 59, L8 66, #1942 50. The aim was 60. L4 and L2 carry the formats that later tickets read and ADR 0133 gives only in prose, and L4 also the exact rules for a call that fails twice. L8 is over for its refusals, each of which is a test; L3 and L6 by a line or two.

**Labels.** `lingtai:hold` on each. `lingtai:brief` is the owner's to add, see question 4.

**At publication:** replace each `L1` to `L8` in the bodies with its issue number, set the edges as *blocked by*, and assign to `steven-zhc`. Lift the holds in order.

## For the owner

Six things only you can settle.

1. **May an agent run `pnpm evals <eval> --adopt none` by itself?** It is free, and it says: this prompt is in use and nobody has measured it. ADR 0133 §7 leaves adopting to a person.
   - *If yes*: a ticket that changes the prompt can finish by itself. An unmeasured prompt then reaches `steven-zhc/studio` with no person having decided it, and you see it in the PR into `main`.
   - *If only a person may*: every agent ticket that changes the prompt, its form or its model stops with a red test until you run one of the two commands.
   - I recommend yes, with a sentence in `CLAUDE.md` that the agent has to say so in its PR text, and the change to §7 below. Until you answer, it is *only a person*, since that is what the ADR says. L8 fits both.
2. **Are the three new held-out cases right?** Their table is in L3. ADR 0133 §5 has a person settle the expected result. I recommend approving them. Otherwise L3 waits, and L4 can go first.
3. **Do you agree to the changes of the ADRs marked *change* below?** I recommend yes, before L6 starts. Otherwise L6 and L8 build what the ADR does not say, and a reviewer may refuse them for it.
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
| A | 0133 §3, `entry.ts` gives | *"a few fixed inputs to hash it with (`samples`), one for each branch the prompt has"* | the prompts production builds from a few fixed inputs, each with a label; also a case's scenario, and where the model is named | wording |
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
