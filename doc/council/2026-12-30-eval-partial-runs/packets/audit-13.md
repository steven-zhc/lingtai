raw: Council ticket audit, draft 13: the last small changes

Below: the Chair's decisions on your last findings, the diff from draft 12 to draft 13, and the full text of L4, L5, L6, L7 and L8 as they now stand. The other files changed only where the diff says. Same worktree, commit and rules: read only, no eval, no model call, nothing on GitHub.

Check only the changed lines: that each accepted finding is settled, and that the new text agrees with the rest of these five tickets and with the code. Do not look for more elsewhere.
Blocking means: an agent that follows the text would build the wrong thing, lose money or a result, or record a wrong version. What an agent would settle sensibly by itself, or what one person running one command will not meet, is a note.

Return as `worker_done`, starting with `raw:`, at most 300 words in full sentences: ready or blocked; each blocking finding with file and line and exact replacement text; notes.

===== THE CHAIR'S DECISIONS =====

**Accepted**

1. L4, failures. Add: a call that reached its own $0.50 (`out-of-usd`, `packages/agent/src/claude-code.ts:394`) or was cancelled is not tried again. The first of these interrupts the run like a service error. After the second service error the recording model answers no further ask in this command, so production's own second ask cannot spend or hide it; calls already out are waited for and counted before the result is saved. A `misfit` gets no second try from us, and production may still ask again, as it does.
2. L4, `notRun`. Say what each word covers: `page` is a page operation that failed, `measurement` is `seen`, `window` or `unstyled`, `case` is a label that fits no line or an expectation that does not hold, `service` is the two failed calls. Only the case that stopped the run has one. The cap and Ctrl+C belong to no case: give the result one field for them beside `ended`, such as `stoppedBy: 'case' | 'cap' | 'ctrl-c' | null`, and let L5 and L7 read it.
3. L4, writing. A lost call record and a result that cannot be written are two things. Lost record: as now. **The result or the report cannot be written anywhere**: the report is printed on the screen, which says that nothing was saved, and the command exits 1. A test for each. In L5 the same holds after both the repository and this machine refuse.
4. L5, names. One sentence on where a held-out case may be named: in the JSON, by `--dry`, and where the command refuses before it starts over a file the person changed, since that person already has it open. Nowhere else, error text included.
5. L6 and L8, which `live.json`. Both read **the one in HEAD**, at the start of a run and at adoption, never the working tree's. L6's text says what the file held, and would then see one that a failed commit left behind. An unreadable one is not the same as none: the comparison and the advice say *cannot tell*, and `--adopt <run>` still works, since it replaces the file, but only for a run that was itself run beside the same one or adopted before; say which in the message. Everything is checked against HEAD before a file is written. *Nothing to commit* means that what would be written is what HEAD has.
6. L8, tests: the first adoption whose commit fails, and then the same command again; the same for `--adopt none`.
7. `plan.md`, A: keep "a few fixed inputs to hash it with", and add that the entry also gives the text production builds from each. Then it is wording. E has to be agreed before L8, F before L6.

**Not taken**

- Waiting for reserved money to come free before the cap ends a run: a run costs $0.05 and the cap is $5. It may stop early.
- Keeping failed records in memory to recover them: the result has the answer, the items and the cost.

Say in L4 that `result.json` keeps the first answer of each run and not production's second, whose text is only in the call's record.

Return as `worker_done`: for each of the 7 the file and line, the body lengths, and a unified diff from draft 12 to draft 13 saved as `tickets/draft-13.diff`.

===== DIFF =====
diff -u -r draft-12/L4.md draft-13/L4.md
--- draft-12/L4.md	2026-12-31 22:16:40
+++ draft-13/L4.md	2026-12-31 22:21:35
@@ -7,36 +7,32 @@
 
 | | |
 |---|---|
-| **Problem** | A developer changing `layout`'s prompt has to pay for all 14 ordinary cases each time, and gets a count of grades in the repository. The report does not say what the model answered, which element was wanted, or which prompt it was. |
-| **Want** | `pnpm evals layout/align` runs the ordinary cases of one scenario on the code as it is, and writes `result.json` and `report.md` under `LINGTAI_HOME/evals/layout/<run>/`. The report is enough by itself. |
-| **Fix** | The paid path runs the cases a name selects, saves one result in the form below, and makes the report from it. `score.ts` and its `.md` go. `evals/adopt.ts` starts, with the rule of three runs and three more. |
-| **Watch out** | **No test may call a model, and the agent never starts a paid run.** Four cases run at once, so **the cap has to count the calls that are still out**, or four of them pass it together. |
+| **Problem** | A developer changing `layout`'s prompt pays for all 14 ordinary cases each time, and gets only a count of grades. |
+| **Want** | `pnpm evals layout/align` runs the ordinary cases of one scenario, and `pnpm evals layout` all of them, on the code as it is, and writes `result.json` and `report.md` under `LINGTAI_HOME/evals/layout/<run>/`. |
+| **Fix** | The paid path saves one result in the form below and makes the report from it. `evals/adopt.ts` starts, with the rule of three runs and three more. |
+| **Watch out** | **No test may call a model, and the agent never starts a paid run.** Four cases run at once, so **the cap has to count the calls that are still out**. |
 
 ## Use cases
 
 ### One scenario is run after a prompt was changed
-With an uncommitted change to the prompt, `pnpm evals layout/align` runs the 11 ordinary `align` cases. The screen ends with the heading of the report and its path, and nothing in the repository has changed.
+With an uncommitted change to the prompt, `pnpm evals layout/align` runs the 11 ordinary `align` cases. The screen ends with the report's heading and path. The repository is unchanged.
 
 ### The report says why a case is wrong
-Its table of wrong cases has, for each, how many runs were right, the item that failed, the element that was wanted and the one that was given.
+For each: how many runs were right, the item that failed, the element wanted and the one given.
 
-### A broken service is not the model's fault
-When the model's service fails twice on one call, the run stops. The report says it is not finished, and which case it stopped at and why.
-
 ---
 
-**What is there.** `realRun` takes every ordinary case, three times, one at a time (`apps/cli/src/evals/run.ts:202-296`), after a free check of the same cases (`:174-189`). `budgeted` holds the cap (`score.ts:80-113`). A call's failure is `<kind>: <detail>`, a timeout's kind is `timeout`, and an answer that did not fit its form is marked `misfit` (`apps/cli/src/verify.ts:164-168`).
+**What is there.** `realRun` takes every ordinary case, three times, one at a time (`apps/cli/src/evals/run.ts:202-296`). `budgeted` holds the cap (`score.ts:80-113`). A call's failure is `<kind>: <detail>`, a timeout's kind is `timeout`, and an answer that did not fit its form is marked `misfit` (`apps/cli/src/verify.ts:164-168`).
 
 **What is decided.** ADR 0133 §7, §8 and §9. Exactly:
 
 - **Three runs of a case. Three more only when exactly one of them was wrong**, and the case is right when all of those are. Two or three wrong ends it: the case is wrong.
-- **What is tried again is the one call to the model that failed**, once, inside the recording model, with a call id and a record of its own; the session's id is made from the call's (`packages/agent/src/claude-code.ts:92`). So a good first answer is kept when production's second ask meets a service error.
-  - Two service errors, or one of each: the run is interrupted.
+- **What is tried again is the one call to the model that failed**, once, inside the recording model, with a record and a call id of its own, since the session's id comes from it (`packages/agent/src/claude-code.ts:92`).
+  - Two service errors, or one of each, interrupt the run. So does the first call that reached its own $0.50 (`out-of-usd`, `packages/agent/src/claude-code.ts:394`) or was cancelled, with no second try. **From then on the recording model answers no ask in this command**, so production's second ask can neither spend nor hide it. Calls already out are waited for and counted before the result is saved.
   - Two timeouts: production gets a failed call. Where that was its first ask, this run of the case is wrong, even if its second ask recovers.
-  - A `misfit` is the model's answer, and is not tried again.
-- **The cap keeps back $0.50 for each call that is out**, which is what one may spend (`apps/cli/src/verify.ts:141`). A call tried again counts like any other. `claude` checks its own limit between turns, so the $5 is close and not exact. The old stop at one call over $0.30 goes.
-- `pnpm evals layout` runs every ordinary case, a part like any other.
-- **The free check stays before the first paid call**, and prints a line only for a problem. Then nothing is spent or saved.
+  - A `misfit` is the model's answer: no second try from us, and production may ask again, as it does.
+- **The cap keeps back $0.50 for each call that is out**, which is what one may spend (`apps/cli/src/verify.ts:141`). A second try counts too. `claude` checks its own limit between turns, so the $5 is close and not exact. The old stop at $0.30 a call goes.
+- **The free check of the same cases stays before the first paid call** (`run.ts:174-189`), and prints a line only for a problem. Then nothing is spent or saved.
 - The exam starts the runtime as production does (`realModel`, `run.ts:299-311`).
 - A prompt's hash is the first 12 hex digits of a SHA-256 over the samples' texts and the answer's form. A case's is over its input, its expected result and its files, and **not** its name, `why`, `heldOut` or `from`.
 
@@ -47,24 +43,28 @@
   prompt: { file, function, hash, recipeHash: null, texts: string[], answerForm }, agent, model,
   cases: [{ name, heldOut, hash, promptHash, input, expected, right,
             runs: [{ output, secondCall: { recovered } | null, items, right, costUsd: number | null, seconds }] }],
-  notRun: [{ name, heldOut, why, stopped: 'page' | 'measurement' | 'case' | 'service' | null }],   // first: what stopped the run
-  ended: 'finished' | 'interrupted', live: null, against: null, advice: null,      // L6 and L7 fill these
+  notRun: [{ name, heldOut, why, stopped: 'page' | 'measurement' | 'case' | 'service' | null }],   // only the one that stopped the run has one
+  ended: 'finished' | 'interrupted', stoppedBy: 'case' | 'cap' | 'ctrl-c' | null,
+  live: null, against: null, advice: null,      // L6 and L7 fill these
   rules, grader: { kind, version }, commit, uncommittedChanges, startedAt, seconds,
   cost: { pricedUsd, unpricedCalls }, recordsLost: string[] }
 ```
 
-`output` is what production's first ask got, and `secondCall` is production's second. A run's cost and time count every call. Each call and grade is kept beside it: `<scenario>/<case>/<n>/call-1.json`, `grade.json`.
+`stopped`: `page` is a page operation that failed; `measurement` is `seen`, `window` or `unstyled`; `case` is a label that fits no line, or an expectation that does not hold; `service` is the failed calls above. The cap and Ctrl+C belong to no case: only `stoppedBy` has them.
 
-The report's headings: `# layout/align：…`, `## 考的是什么`, `## 这次的结果`, `## 做错的题`, `## 提示词`. The first says *没法比* while there is nothing to compare with. *What was run* gives commit, prompt, hash, model and the file and constant that name it. *This run* gives cases and runs right, cases run three times more, how often production asked again, each item's passes, the cost, and **two times, each with its label**: how long the run took, and the waiting for the model added up over the runs. *The prompt* has each sample whole, the first open and the others folded.
+`output` is the first answer. Production's second is not in the result: its text is only in the call's record. A run's cost and time count every call. Beside the result: `<scenario>/<case>/<n>/call-1.json`, `grade.json`.
 
+Headings of the report: `# layout/align：…`, `## 考的是什么`, `## 这次的结果`, `## 做错的题`, `## 提示词`. The first says *没法比* until L6. *What was run* gives commit, prompt, hash, model and the file and constant that name it. *This run* gives cases and runs right, cases run three times more, how often production asked again, each item's passes, the cost, and **two times, each with its label**: how long the run took, and the waiting for the model, added up. *The prompt* has each sample whole, the first one open.
+
 ## Edges
 
-- **A held-out case named on the command line**: refused. `--held-out` goes, so held-out cases have no paid run until L5 lands.
-- **`--model`**: a name that does not start with `claude-`, or that no model could have, is refused before anything starts. One the service does not know is a service error, twice, and the run is interrupted.
+- **A held-out case named on the command line**: refused. `--held-out` goes: no paid run of one until L5.
+- **`--model`**: a name that does not start with `claude-`, or that no model could have, is refused before anything starts. One the service does not know fails twice: interrupted.
 - **Ctrl+C**: the run ends as *interrupted* and is saved. A second one kills the process.
 - **Two runs in one minute**: the second is refused before it spends.
-- **A call with no price, or one cut short**: counts $0.10. A case with one has no cost in the report.
+- **A call with no price, or one cut short**: counts $0.10, and its case has no cost in the report.
 - **A call's record that cannot be written**: said on the screen and in the report; the run goes on and counts.
+- **The result or the report cannot be written anywhere**: the report is printed on screen, which says nothing was saved. Exit 1.
 - **Exit code**: 0 when the run finished, whatever it found; 1 when it was interrupted or refused; 2 for the command line.
 
 ## Out of scope
@@ -74,13 +74,13 @@
 ## Done when
 
 - [ ] Unit tests with a fake model and browser: which cases each name selects; **a case with none, one, two and three wrong runs of its first three**; the cap with four calls out and one tried again; Ctrl+C; both kinds of bad `--model`.
-- [ ] Unit tests of each way a call fails twice, on production's first ask and on its second, and that the second try has its own call id and record.
-- [ ] Unit tests of the report from a saved result: every heading, a wrong case's row, both times, a run that did not finish, a case with no price, a lost record.
-- [ ] `result.json` holds no personal path and no session's id, also where a failure's own text had one.
-- [ ] `score.ts`, `prompt.snapshot.md` and `--held-out` are gone. The two old `.md` in `results/` stay. In `apps/cli/unit/evals-layout.test.ts`, `:431`, `:443` and `:452` change: a lost record no longer makes a run *incomplete*.
+- [ ] Unit tests of each way a call fails, on production's first ask and on its second: the second try has its own call id and record, no ask is answered after a stop, and calls still out are counted.
+- [ ] Unit tests of the report from a saved result: every heading, a wrong case's row, both times, a run that did not finish, a case with no price, a lost record. Another where neither file can be written.
+- [ ] `result.json` holds no personal path and no session's id, not even in a failure's text.
+- [ ] `score.ts`, `prompt.snapshot.md` and `--held-out` are gone. The two old `.md` in `results/` stay. In `apps/cli/unit/evals-layout.test.ts`, `:431`, `:443` and `:452` change.
 - [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm fmt:check` pass; no ratchet number or `HOST_EDGES` row moved up. The agent does not run `pnpm evals`.
 
-After the merge the owner runs `pnpm evals layout/align` once: about 39 calls, about $0.02. The ticket is done without it.
+After the merge the owner runs `pnpm evals layout/align` once (about $0.02). The ticket is done without it.
 
 ## Related
 
diff -u -r draft-12/L5.md draft-13/L5.md
--- draft-12/L5.md	2026-12-31 22:16:40
+++ draft-13/L5.md	2026-12-31 22:21:23
@@ -8,9 +8,9 @@
 | | |
 |---|---|
 | **Problem** | No run covers all of `layout`: the held-out cases are never in the same run as the ordinary ones. A result also does not say which version it measured if the code had changes that were not committed. |
-| **Want** | `pnpm evals layout --full` runs all 20 cases on committed code, says whether the standard is met, and writes `evals/layout/results/<run>.md` and `.json`. `--model` measures another model. |
+| **Want** | `pnpm evals layout --full` runs all 20 cases on committed code, says whether it meets the standard, and writes `evals/layout/results/<run>.md` and `.json`. `--model` measures another model. |
 | **Fix** | One more way to choose the cases, a check of the working tree before anything starts, another place to save, and what a full report says beyond a part's. |
-| **Watch out** | **A held-out case is never named**, in the report, on the screen or in an error, also when it is the one that stopped the run. `git status` prints a new folder as one line, so **list untracked files one by one**, or a new result hides what lies beside it. |
+| **Watch out** | **A held-out case is named in three places only**: in the JSON, by `--dry`, and where the command refuses before it starts over a file the person changed, who already has it open. Nowhere else, error text included. `git status` prints a new folder as one line, so **list untracked files one by one**, or a new result hides what lies beside it. |
 
 ## Use cases
 
@@ -35,14 +35,14 @@
 - The commit is taken before the first case, as 9 digits.
 - The heading is `# layout：达到标准`, `没达到标准` or `没考完`, until L7 puts the advice there.
 - *What was run* also says that this is the n-th full run of this prompt and model, with each earlier run's name and how many cases were right.
-- **Where a held-out case stopped the run**, the report and the screen say so, and on what: the page, the measurement, the case itself or the service. They say that the JSON beside the report has its name, and do not repeat the failure's own text. A held-out case's progress line and a lost record of one carry no name either.
+- **Where a held-out case stopped the run**, the report and the screen say so, and on what (`stopped`), and that the JSON beside the report has its name. Where `stoppedBy` is the cap or Ctrl+C, they say that.
 
 ## Edges
 
 - **Changes under `evals/*/results/` or to `evals/*/live.json`**: do not count as uncommitted.
 - **A commit made while the run goes on**: the result has the commit it started at.
-- **The result cannot be written to the repository**: it is kept under `LINGTAI_HOME`, and the screen says so.
-- **A run that was interrupted**: saved in the repository too, so that the good ones are not the only ones seen.
+- **The result cannot be written to the repository**: it is kept under `LINGTAI_HOME`, and the screen says so. Where that fails too, as in L4: printed, nothing saved, exit 1.
+- **A run that was interrupted**: saved in the repository too, so that not only good ones are seen.
 - **`layout/align --full`**: refused. A full run is of the whole eval.
 - **The free check finds a held-out case wrong**: the screen says that one is, and to run `pnpm evals --dry layout`, which names it. Nothing is spent or saved.
 - **`--full` with `--dry`**: refused. A bad `--model` ends as it does in L4.
@@ -55,7 +55,7 @@
 
 ## Done when
 
-- [ ] Unit tests with fakes: all 20 cases are chosen; a tree that is not clean is refused with the file's name and no call; `results/` and `live.json` do not count; the fallback when the repository cannot be written; a `--model` that is malformed, and one the service does not have.
+- [ ] Unit tests with fakes: all 20 cases are chosen; a tree that is not clean is refused with the file's name and no call; `results/` and `live.json` do not count; the repository cannot be written, and then neither place can; a `--model` that is malformed, and one the service does not have.
 - [ ] Unit tests of the report: the standard met and not met; earlier runs of the same version; a wrong held-out case counted and not named. For each kind of stop, a held-out case's name is in the JSON and neither in the report nor on the screen.
 - [ ] An integration test with real git in a scratch repository and a fake model: a full run is saved, and a changed file is refused. The agent writes it and does not run it.
 - [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm fmt:check` pass; no ratchet number or `HOST_EDGES` row moved up. The agent does not run `pnpm evals`.
diff -u -r draft-12/L6.md draft-13/L6.md
--- draft-12/L6.md	2026-12-31 22:15:49
+++ draft-13/L6.md	2026-12-31 22:21:23
@@ -28,28 +28,27 @@
 
 ---
 
-**What is there.** After L5, results in `evals/layout/results/*.json` and under `LINGTAI_HOME`. No `live.json` exists until L8, so until then `--against` is the way to compare. This ticket reads the file and never writes it: `{ "commit": "c3b2f0d2b", "model": "claude-haiku-5-5", "run": "2027-01-05-0930" }`.
+**What is there.** After L5, results in `evals/layout/results/*.json` and under `LINGTAI_HOME`. No `live.json` exists until L8, so until then `--against` is the way to compare. This ticket reads **the one in HEAD**, at the start of a run, never the working tree's, and writes none: `{ "commit": "c3b2f0d2b", "model": "claude-haiku-5-5", "run": "2027-01-05-0930" }`.
 
 **What is decided.** ADR 0133 §7: which cases are shared, the first three runs, *better*, *worse* and *wavered*, the word for the whole run, cost and time. §8: `--against`. §9: the report's order. Also:
 
 - **Each shared case is in one list**, by the first that fits: 变好的 and 变差的 (two runs or more), 新做错的 and 新做对的 (right changed, by fewer runs), 有波动的, 两次都错的. A row in the first two also says when the case's right changed. The word for the whole run still comes from better and worse alone.
 - Wrong cases that are not shared are listed apart.
-- Under `## 和在用的比` there is a row for cases, runs, each scenario, held-out cases, how often production asked again, cost, and **the waiting for the model, labelled so**. It is not the length of the run.
-- `live` in a result is what `live.json` held, and `against` is the run it was compared with.
+- Under `## 和在用的比` there is a row for cases, runs, each scenario, held-out cases, how often production asked again, cost, and **the waiting for the model, labelled so**.
+- `live` in a result is what HEAD's `live.json` held, or `{ unreadable: <hash of its text> }`, which is not `null`. `against` is the run it was compared with.
 - Where the prompt's hash is the same and a prompt that was sent is not, the report says so: the snapshot's form changed.
 
 ## Edges
 
-- **No `live.json`**: nothing is compared, and the report says so.
+- **No `live.json` in HEAD**: nothing is compared, and the report says so.
 - **A full run's heading**: stays what L5 made it, until L7.
-- **`live.json` cannot be read, or names a run that is not there or did not finish; another grader or version; no shared case**: *没法比*, with the reason, and never a crash. Advice needs more, which is L7's.
+- **`live.json` cannot be read, or names a run that is not there or did not finish; another grader or version; no shared case**: *没法比*, with the reason, and never a crash.
 - **This run did not finish**: it is not compared.
 - **A price is missing in either**: *花费没法比*, and never *cheaper*.
 - **A case held out since the other run**: held out in both, so its name is not shown.
 - **Another model**: compared, and both models are named.
-- **A result with a `format` this code does not know**: refused by name, and never guessed at.
+- **A result with a `format` this code does not know**: refused by name.
 - **`--against` with no result but the one named, or a name that is not there**: says so and exits 1.
-- **The two old `.md` in `results/`**: have no data and take no part.
 
 ## Out of scope
 
@@ -57,11 +56,11 @@
 
 ## Done when
 
-- [ ] Unit tests: a difference of two, one and none; 3 of 3 and then 2 of 3 with a second three that fails is in 新做错的 and not in 有波动的; the same for 新做对的; better and worse together; cases that are not shared; each reason for *没法比*, a `live.json` that is not JSON or lacks a field among them.
+- [ ] Unit tests: a difference of two, one and none; 3 of 3 and then 2 of 3 with a second three that fails is in 新做错的 and not in 有波动的; the same for 新做对的; better and worse together; cases that are not shared; each reason for *没法比*, a `live.json` that is not JSON or lacks a field among them; one in the working tree that HEAD does not have is not read.
 - [ ] Unit tests of the report: the table's rows, each list, the prompt's changed lines, held-out cases counted and not named, `--against` naming the other run also where it is the one in use.
 - [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm fmt:check` pass; no ratchet number or `HOST_EDGES` row moved up. The agent does not run `pnpm evals`.
 
-After the merge the owner may compare two full runs: a second `--full` is about $0.04, and `--against` is free.
+After the merge the owner may compare two full runs, for about $0.04.
 
 ## Related
 
diff -u -r draft-12/L7.md draft-13/L7.md
--- draft-12/L7.md	2026-12-31 22:16:40
+++ draft-13/L7.md	2026-12-31 22:21:23
@@ -44,7 +44,7 @@
 - **The agent's reason is empty, or does not fit its form**: a failed answer. It is asked once more.
 - **The reason says *adopt* where code said no**: the advice stays *不建议采用*.
 - **A newly wrong case where the version in use had a wrong one too**: not row 3. The agent is told of it by name, or as a count where it is held out.
-- **The run stopped at the cap or by Ctrl+C**: row 1. No summary is asked for.
+- **The run was stopped (`stoppedBy`), or HEAD's `live.json` is unreadable**: row 1, and no summary.
 - **A part**: no advice, and no money set aside.
 
 ## Out of scope
diff -u -r draft-12/L8.md draft-13/L8.md
--- draft-12/L8.md	2026-12-31 22:16:40
+++ draft-13/L8.md	2026-12-31 22:21:23
@@ -21,7 +21,7 @@
 After the prompt was changed again, adopting the older run is refused. The message says that the prompt has changed since, and what to do.
 
 ### A prompt is put to use unmeasured
-`pnpm evals layout --adopt none` removes `live.json` and commits that. The next full run is held to the standard alone.
+`pnpm evals layout --adopt none` removes `live.json` and commits that.
 
 ### A change nobody recorded is found
 With the prompt changed and `live.json` left alone, `pnpm test` fails and prints both commands.
@@ -36,7 +36,7 @@
 - The commit's subject is `evals(layout): adopt <run>`, or `adopt none`.
 - A run that was advised against is adopted all the same.
 - **Both forms of `--adopt` refuse uncommitted changes outside `results/` and `live.json`**, as `--full` does. Otherwise a model changed and not committed passes the check, while the commit still has the old one.
-- **Today's `live.json` is the one git has**, and git says whether there is anything to commit. So a commit that failed is made by the same command again.
+- **Today's `live.json` is the one in HEAD**, never the working tree's, and everything is checked against HEAD before a file is written. *Nothing to commit* means that what would be written is what HEAD has. So the same command makes a commit that failed.
 - The report of a finished full run ends its advice with the command: `pnpm evals layout --adopt <run>`. No other report has it.
 - **The unit test needs no git.** It reads `live.json`, the result it names and the entry, and goes over every folder with an `entry.ts`.
 
@@ -46,12 +46,11 @@
 - **A part, an unfinished run, or a result only on this machine**: refused, each with its own reason.
 - **A run on another model than production's**: refused. Change production first, and commit it.
 - **A run made beside another `live.json` than today's, or beside none where there is one today**: refused, unless git's history shows that `live.json` once named it. So one can go back. None then and none now is the same: that is the first adoption.
+- **Today's `live.json` cannot be read**: not the same as none. `--adopt <run>` replaces it, but only for a run that was run beside that same one or adopted before; the message says which.
 - **A full run saved before there was advice**: adopted, and the command says it has none.
-- **The commit fails**: the files stay, and git's own reason is printed. The same command tries again.
-- **The same run again, or `none` with no file in git**: nothing to commit. Says so and exits 0.
+- **The commit fails**: the files stay, and git's own reason is printed.
+- **The same run again, or `none` with no file in HEAD**: nothing to commit. Says so and exits 0.
 - **No `live.json`**: the test passes. That is how this ticket lands.
-- **A rebase that loses the commit**: nothing breaks; the result has the prompt's text and hash.
-- **Two people adopt at once**: git's conflict in `live.json`. A person settles it.
 
 ## Out of scope
 
@@ -60,13 +59,13 @@
 
 ## Done when
 
-- [ ] Unit tests: each refusal, a model changed and not committed among them; the first adoption; `none`; the command in a finished full report and in no other; going back to a run adopted before; the test's own function on a changed prompt, form and model, on a result that is missing and on one unfinished, each message naming `--adopt` and `--adopt none`.
-- [ ] An integration test with real git in a scratch repository: the commit holds the two paths and leaves another eval's staged result staged; a commit that a hook refused is made by the second try. The agent writes it and does not run it.
+- [ ] Unit tests: each refusal, a model changed and not committed among them; the first adoption; an unreadable `live.json`; `none`; the command in a finished full report and in no other; going back to a run adopted before; the test's own function on a changed prompt, form and model, on a result that is missing and on one unfinished, each message naming `--adopt` and `--adopt none`.
+- [ ] An integration test with real git in a scratch repository: the commit holds the two paths and leaves another eval's staged result staged; a first adoption whose commit a hook refused is made by the same command again, and so is `--adopt none`. The agent writes it and does not run it.
 - [ ] `evals/unit/live.test.ts` is there and passes with no `live.json`.
 - [ ] `passed`, `falseAlarms`, `Passed`, `Measured`, `measured` and `promptIdOf` are gone from `packages/verify`, with their tests; `use` and `asks` stay.
 - [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm fmt:check` pass; no ratchet number or `HOST_EDGES` row moved up. The agent does not run `pnpm evals` and adds no `live.json`.
 
-**After the merge, the first version in use is the owner's**, from a clean checkout of `steven-zhc/studio` with this in it: `pnpm evals --dry layout`, then `pnpm evals layout --full` (about $0.05), then read the report, then `pnpm evals layout --adopt`, then push that commit. A full run made after L7 will do if neither the prompt nor the cases have changed since.
+**After the merge, the first version in use is the owner's**, from a clean checkout of `steven-zhc/studio` with this in it: `pnpm evals --dry layout`, then `pnpm evals layout --full` (about $0.05), then read the report, then `pnpm evals layout --adopt`, then push that commit.
 
 ## Related
 
diff -u -r draft-12/plan.md draft-13/plan.md
--- draft-12/plan.md	2026-12-31 22:16:56
+++ draft-13/plan.md	2026-12-31 22:21:23
@@ -1,6 +1,6 @@
-# Ticket plan: the first steps of the `layout` eval (draft 12)
+# Ticket plan: the first steps of the `layout` eval (draft 13)
 
-Nothing here is published. Eight new drafts (`L1.md` to `L8.md`) and one edit (`edit-1942.md`), changed after an independent audit of draft 11.
+Nothing here is published. Eight new drafts (`L1.md` to `L8.md`) and one edit (`edit-1942.md`), changed after an independent audit of draft 11 and a re-check of draft 12.
 *The trial* below is the proof of concept.
 Base: `481e3b1b6`, which is on `origin/steven-zhc/studio`. Design: `solution.md`. Decisions: ADR 0133, and 0134 §2 and §7.
 Steps 4 to 9 of the design have no ticket here, as the task says.
@@ -39,7 +39,7 @@
 
 The sizes are estimates, taken from the trial's files. For scale: #1993 added 585 lines, #1995 1155, #1996 885 and #1997 645, each in one attempt. L2 and L4 are at that upper end. I did not split them: half of L2 leaves two forms of a case side by side, and half of L4 spends money and saves nothing readable.
 
-**Body lengths:** L1 45, L2 76, L3 61, L4 80, L5 60, L6 61, L7 59, L8 66, #1942 50. The aim was 60. L4 and L2 carry the formats that later tickets read and ADR 0133 gives only in prose, and L4 also the exact rules for a call that fails twice. L8 is over for its refusals, each of which is a test; L3 and L6 by a line or two.
+**Body lengths:** L1 45, L2 76, L3 61, L4 80, L5 60, L6 60, L7 59, L8 65, #1942 50. The aim was 60. L4 and L2 carry the formats that later tickets read and ADR 0133 gives only in prose, and L4 also the exact rules for a call that fails twice. L8 is over for its refusals, each of which is a test; L3 by a line.
 
 **Labels.** `lingtai:hold` on each. `lingtai:brief` is the owner's to add, see question 4.
 
@@ -54,7 +54,7 @@
    - *If only a person may*: every agent ticket that changes the prompt, its form or its model stops with a red test until you run one of the two commands.
    - I recommend yes, with a sentence in `CLAUDE.md` that the agent has to say so in its PR text, and the change to §7 below. Until you answer, it is *only a person*, since that is what the ADR says. L8 fits both.
 2. **Are the three new held-out cases right?** Their table is in L3. ADR 0133 §5 has a person settle the expected result. I recommend approving them. Otherwise L3 waits, and L4 can go first.
-3. **Do you agree to the changes of the ADRs marked *change* below?** I recommend yes, before L6 starts. Otherwise L6 and L8 build what the ADR does not say, and a reviewer may refuse them for it.
+3. **Do you agree to the changes of the ADRs marked *change* below?** I recommend yes: F before L6 starts, and E before L8. Otherwise they build what the ADR does not say, and a reviewer may refuse them for it.
 4. **Will you put `lingtai:brief` on L2 to L8 when they are published?** They have use cases, so `admit` would label them `spec` (ADR 0132 §8), and acceptance only opens pages. I recommend yes; the earlier eval tickets ran that way. Otherwise, once acceptance is on again, an agent writes page tests for a command and the ticket may stop there.
 5. **May the trial's branch be pushed, for reading only?** I recommend yes, and never merging it. Otherwise every ticket is still doable, and its agent writes again what already works.
 6. **Will you run and adopt the first version?** After L8, as below, about $0.05. Otherwise there is no `live.json`, the test on it checks nothing, and each run is held to the standard alone.
@@ -112,7 +112,7 @@
 
 | | Where | It says now | It should say | |
 |---|---|---|---|---|
-| A | 0133 §3, `entry.ts` gives | *"a few fixed inputs to hash it with (`samples`), one for each branch the prompt has"* | the prompts production builds from a few fixed inputs, each with a label; also a case's scenario, and where the model is named | wording |
+| A | 0133 §3, `entry.ts` gives | *"a few fixed inputs to hash it with (`samples`), one for each branch the prompt has"* | keep that, and add: the entry also gives the text production builds from each, with a label; a case's scenario; and where the model is named | wording |
 | B | 0133 §3, the tree | no tests of the shared files | add `evals/unit/` | wording |
 | C | 0133 §7, `--adopt` refuses | *"one that was run beside another `live.json` than today's, or beside none"* | *or beside none where there is one today*. As written it refuses the first adoption | wording |
 | D | 0133 Status, and order of work 1 | *"partly built: …"*, and `layout.ts:201-216` | as the tickets land; L2 deletes that file | wording |

===== FILE tickets/draft-13/L4.md =====
Title: evals: a paid run of any part of layout leaves one report to read, and the JSON it is made from
Kind: feature
Labels: feature, lingtai:hold
Blocked by: L3

---

| | |
|---|---|
| **Problem** | A developer changing `layout`'s prompt pays for all 14 ordinary cases each time, and gets only a count of grades. |
| **Want** | `pnpm evals layout/align` runs the ordinary cases of one scenario, and `pnpm evals layout` all of them, on the code as it is, and writes `result.json` and `report.md` under `LINGTAI_HOME/evals/layout/<run>/`. |
| **Fix** | The paid path saves one result in the form below and makes the report from it. `evals/adopt.ts` starts, with the rule of three runs and three more. |
| **Watch out** | **No test may call a model, and the agent never starts a paid run.** Four cases run at once, so **the cap has to count the calls that are still out**. |

## Use cases

### One scenario is run after a prompt was changed
With an uncommitted change to the prompt, `pnpm evals layout/align` runs the 11 ordinary `align` cases. The screen ends with the report's heading and path. The repository is unchanged.

### The report says why a case is wrong
For each: how many runs were right, the item that failed, the element wanted and the one given.

---

**What is there.** `realRun` takes every ordinary case, three times, one at a time (`apps/cli/src/evals/run.ts:202-296`). `budgeted` holds the cap (`score.ts:80-113`). A call's failure is `<kind>: <detail>`, a timeout's kind is `timeout`, and an answer that did not fit its form is marked `misfit` (`apps/cli/src/verify.ts:164-168`).

**What is decided.** ADR 0133 §7, §8 and §9. Exactly:

- **Three runs of a case. Three more only when exactly one of them was wrong**, and the case is right when all of those are. Two or three wrong ends it: the case is wrong.
- **What is tried again is the one call to the model that failed**, once, inside the recording model, with a record and a call id of its own, since the session's id comes from it (`packages/agent/src/claude-code.ts:92`).
  - Two service errors, or one of each, interrupt the run. So does the first call that reached its own $0.50 (`out-of-usd`, `packages/agent/src/claude-code.ts:394`) or was cancelled, with no second try. **From then on the recording model answers no ask in this command**, so production's second ask can neither spend nor hide it. Calls already out are waited for and counted before the result is saved.
  - Two timeouts: production gets a failed call. Where that was its first ask, this run of the case is wrong, even if its second ask recovers.
  - A `misfit` is the model's answer: no second try from us, and production may ask again, as it does.
- **The cap keeps back $0.50 for each call that is out**, which is what one may spend (`apps/cli/src/verify.ts:141`). A second try counts too. `claude` checks its own limit between turns, so the $5 is close and not exact. The old stop at $0.30 a call goes.
- **The free check of the same cases stays before the first paid call** (`run.ts:174-189`), and prints a line only for a problem. Then nothing is spent or saved.
- The exam starts the runtime as production does (`realModel`, `run.ts:299-311`).
- A prompt's hash is the first 12 hex digits of a SHA-256 over the samples' texts and the answer's form. A case's is over its input, its expected result and its files, and **not** its name, `why`, `heldOut` or `from`.

`result.json`, which L5 to L8 read:

```ts
{ format: 1, run, eval, kind: 'full' | 'part',
  prompt: { file, function, hash, recipeHash: null, texts: string[], answerForm }, agent, model,
  cases: [{ name, heldOut, hash, promptHash, input, expected, right,
            runs: [{ output, secondCall: { recovered } | null, items, right, costUsd: number | null, seconds }] }],
  notRun: [{ name, heldOut, why, stopped: 'page' | 'measurement' | 'case' | 'service' | null }],   // only the one that stopped the run has one
  ended: 'finished' | 'interrupted', stoppedBy: 'case' | 'cap' | 'ctrl-c' | null,
  live: null, against: null, advice: null,      // L6 and L7 fill these
  rules, grader: { kind, version }, commit, uncommittedChanges, startedAt, seconds,
  cost: { pricedUsd, unpricedCalls }, recordsLost: string[] }
```

`stopped`: `page` is a page operation that failed; `measurement` is `seen`, `window` or `unstyled`; `case` is a label that fits no line, or an expectation that does not hold; `service` is the failed calls above. The cap and Ctrl+C belong to no case: only `stoppedBy` has them.

`output` is the first answer. Production's second is not in the result: its text is only in the call's record. A run's cost and time count every call. Beside the result: `<scenario>/<case>/<n>/call-1.json`, `grade.json`.

Headings of the report: `# layout/align：…`, `## 考的是什么`, `## 这次的结果`, `## 做错的题`, `## 提示词`. The first says *没法比* until L6. *What was run* gives commit, prompt, hash, model and the file and constant that name it. *This run* gives cases and runs right, cases run three times more, how often production asked again, each item's passes, the cost, and **two times, each with its label**: how long the run took, and the waiting for the model, added up. *The prompt* has each sample whole, the first one open.

## Edges

- **A held-out case named on the command line**: refused. `--held-out` goes: no paid run of one until L5.
- **`--model`**: a name that does not start with `claude-`, or that no model could have, is refused before anything starts. One the service does not know fails twice: interrupted.
- **Ctrl+C**: the run ends as *interrupted* and is saved. A second one kills the process.
- **Two runs in one minute**: the second is refused before it spends.
- **A call with no price, or one cut short**: counts $0.10, and its case has no cost in the report.
- **A call's record that cannot be written**: said on the screen and in the report; the run goes on and counts.
- **The result or the report cannot be written anywhere**: the report is printed on screen, which says nothing was saved. Exit 1.
- **Exit code**: 0 when the run finished, whatever it found; 1 when it was interrupted or refused; 2 for the command line.

## Out of scope

- `--full`, and saving in the repository: L5. Comparing: L6. Advice: L7.

## Done when

- [ ] Unit tests with a fake model and browser: which cases each name selects; **a case with none, one, two and three wrong runs of its first three**; the cap with four calls out and one tried again; Ctrl+C; both kinds of bad `--model`.
- [ ] Unit tests of each way a call fails, on production's first ask and on its second: the second try has its own call id and record, no ask is answered after a stop, and calls still out are counted.
- [ ] Unit tests of the report from a saved result: every heading, a wrong case's row, both times, a run that did not finish, a case with no price, a lost record. Another where neither file can be written.
- [ ] `result.json` holds no personal path and no session's id, not even in a failure's text.
- [ ] `score.ts`, `prompt.snapshot.md` and `--held-out` are gone. The two old `.md` in `results/` stay. In `apps/cli/unit/evals-layout.test.ts`, `:431`, `:443` and `:452` change.
- [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm fmt:check` pass; no ratchet number or `HOST_EDGES` row moved up. The agent does not run `pnpm evals`.

After the merge the owner runs `pnpm evals layout/align` once (about $0.02). The ticket is done without it.

## Related

- #1996 decided the cap, the run's name and that answers stay under `LINGTAI_HOME`.

===== FILE tickets/draft-13/L5.md =====
Title: evals: `pnpm evals layout --full` runs every case on committed code and saves the result in the repository
Kind: feature
Labels: feature, lingtai:hold
Blocked by: L4

---

| | |
|---|---|
| **Problem** | No run covers all of `layout`: the held-out cases are never in the same run as the ordinary ones. A result also does not say which version it measured if the code had changes that were not committed. |
| **Want** | `pnpm evals layout --full` runs all 20 cases on committed code, says whether it meets the standard, and writes `evals/layout/results/<run>.md` and `.json`. `--model` measures another model. |
| **Fix** | One more way to choose the cases, a check of the working tree before anything starts, another place to save, and what a full report says beyond a part's. |
| **Watch out** | **A held-out case is named in three places only**: in the JSON, by `--dry`, and where the command refuses before it starts over a file the person changed, who already has it open. Nowhere else, error text included. `git status` prints a new folder as one line, so **list untracked files one by one**, or a new result hides what lies beside it. |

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
- **Where a held-out case stopped the run**, the report and the screen say so, and on what (`stopped`), and that the JSON beside the report has its name. Where `stoppedBy` is the cap or Ctrl+C, they say that.

## Edges

- **Changes under `evals/*/results/` or to `evals/*/live.json`**: do not count as uncommitted.
- **A commit made while the run goes on**: the result has the commit it started at.
- **The result cannot be written to the repository**: it is kept under `LINGTAI_HOME`, and the screen says so. Where that fails too, as in L4: printed, nothing saved, exit 1.
- **A run that was interrupted**: saved in the repository too, so that not only good ones are seen.
- **`layout/align --full`**: refused. A full run is of the whole eval.
- **The free check finds a held-out case wrong**: the screen says that one is, and to run `pnpm evals --dry layout`, which names it. Nothing is spent or saved.
- **`--full` with `--dry`**: refused. A bad `--model` ends as it does in L4.
- **Two runs in one minute**: the second is refused, whichever place has the first.

## Out of scope

- Comparing (L6), advice (L7), `--adopt` (L8).
- Several evals in one command, or `--full` with no eval named.

## Done when

- [ ] Unit tests with fakes: all 20 cases are chosen; a tree that is not clean is refused with the file's name and no call; `results/` and `live.json` do not count; the repository cannot be written, and then neither place can; a `--model` that is malformed, and one the service does not have.
- [ ] Unit tests of the report: the standard met and not met; earlier runs of the same version; a wrong held-out case counted and not named. For each kind of stop, a held-out case's name is in the JSON and neither in the report nor on the screen.
- [ ] An integration test with real git in a scratch repository and a fake model: a full run is saved, and a changed file is refused. The agent writes it and does not run it.
- [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm fmt:check` pass; no ratchet number or `HOST_EDGES` row moved up. The agent does not run `pnpm evals`.

After the merge the owner may run `pnpm evals layout --full`: about 69 calls, about $0.04. The ticket is done without it.

## Related

- #1996 decided that a summary is committed and raw answers are not.

===== FILE tickets/draft-13/L6.md =====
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

**What is there.** After L5, results in `evals/layout/results/*.json` and under `LINGTAI_HOME`. No `live.json` exists until L8, so until then `--against` is the way to compare. This ticket reads **the one in HEAD**, at the start of a run, never the working tree's, and writes none: `{ "commit": "c3b2f0d2b", "model": "claude-haiku-5-5", "run": "2027-01-05-0930" }`.

**What is decided.** ADR 0133 §7: which cases are shared, the first three runs, *better*, *worse* and *wavered*, the word for the whole run, cost and time. §8: `--against`. §9: the report's order. Also:

- **Each shared case is in one list**, by the first that fits: 变好的 and 变差的 (two runs or more), 新做错的 and 新做对的 (right changed, by fewer runs), 有波动的, 两次都错的. A row in the first two also says when the case's right changed. The word for the whole run still comes from better and worse alone.
- Wrong cases that are not shared are listed apart.
- Under `## 和在用的比` there is a row for cases, runs, each scenario, held-out cases, how often production asked again, cost, and **the waiting for the model, labelled so**.
- `live` in a result is what HEAD's `live.json` held, or `{ unreadable: <hash of its text> }`, which is not `null`. `against` is the run it was compared with.
- Where the prompt's hash is the same and a prompt that was sent is not, the report says so: the snapshot's form changed.

## Edges

- **No `live.json` in HEAD**: nothing is compared, and the report says so.
- **A full run's heading**: stays what L5 made it, until L7.
- **`live.json` cannot be read, or names a run that is not there or did not finish; another grader or version; no shared case**: *没法比*, with the reason, and never a crash.
- **This run did not finish**: it is not compared.
- **A price is missing in either**: *花费没法比*, and never *cheaper*.
- **A case held out since the other run**: held out in both, so its name is not shown.
- **Another model**: compared, and both models are named.
- **A result with a `format` this code does not know**: refused by name.
- **`--against` with no result but the one named, or a name that is not there**: says so and exits 1.

## Out of scope

- Any advice, and what makes two runs too different to advise on: L7. Writing `live.json`: L8. `--history`.

## Done when

- [ ] Unit tests: a difference of two, one and none; 3 of 3 and then 2 of 3 with a second three that fails is in 新做错的 and not in 有波动的; the same for 新做对的; better and worse together; cases that are not shared; each reason for *没法比*, a `live.json` that is not JSON or lacks a field among them; one in the working tree that HEAD does not have is not read.
- [ ] Unit tests of the report: the table's rows, each list, the prompt's changed lines, held-out cases counted and not named, `--against` naming the other run also where it is the one in use.
- [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm fmt:check` pass; no ratchet number or `HOST_EDGES` row moved up. The agent does not run `pnpm evals`.

After the merge the owner may compare two full runs, for about $0.04.

## Related

- #1996 decided the first summary, which nothing compared.

===== FILE tickets/draft-13/L7.md =====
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
- **The run was stopped (`stoppedBy`), or HEAD's `live.json` is unreadable**: row 1, and no summary.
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

===== FILE tickets/draft-13/L8.md =====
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
`pnpm evals layout --adopt none` removes `live.json` and commits that.

### A change nobody recorded is found
With the prompt changed and `live.json` left alone, `pnpm test` fails and prints both commands.

---

**What is there.** After L7, full results with `live` and `advice`, and a comparison that reads `live.json`. The abilities hold `falseAlarms` and `passed` (`packages/verify/src/abilities.ts:62`, `:67`), read by `measured` (`:331`) and its tests. The eval's old summary read them too (`apps/cli/src/evals/run.ts:268-285`), and L4 took it out.

**What is decided.** ADR 0133 §7: what `--adopt` records and refuses, and what the test checks. §10: the test is free and in `pnpm test`. ADR 0134 §2: an entry keeps `use` and loses the other two. Also:

- `live.json` is `{ "commit", "model", "run" }`, taken from the result.
- The commit's subject is `evals(layout): adopt <run>`, or `adopt none`.
- A run that was advised against is adopted all the same.
- **Both forms of `--adopt` refuse uncommitted changes outside `results/` and `live.json`**, as `--full` does. Otherwise a model changed and not committed passes the check, while the commit still has the old one.
- **Today's `live.json` is the one in HEAD**, never the working tree's, and everything is checked against HEAD before a file is written. *Nothing to commit* means that what would be written is what HEAD has. So the same command makes a commit that failed.
- The report of a finished full run ends its advice with the command: `pnpm evals layout --adopt <run>`. No other report has it.
- **The unit test needs no git.** It reads `live.json`, the result it names and the entry, and goes over every folder with an `entry.ts`.

## Edges

- **No run named**: the latest finished full run in the repository. None there: says to run `--full`.
- **A part, an unfinished run, or a result only on this machine**: refused, each with its own reason.
- **A run on another model than production's**: refused. Change production first, and commit it.
- **A run made beside another `live.json` than today's, or beside none where there is one today**: refused, unless git's history shows that `live.json` once named it. So one can go back. None then and none now is the same: that is the first adoption.
- **Today's `live.json` cannot be read**: not the same as none. `--adopt <run>` replaces it, but only for a run that was run beside that same one or adopted before; the message says which.
- **A full run saved before there was advice**: adopted, and the command says it has none.
- **The commit fails**: the files stay, and git's own reason is printed.
- **The same run again, or `none` with no file in HEAD**: nothing to commit. Says so and exits 0.
- **No `live.json`**: the test passes. That is how this ticket lands.

## Out of scope

- Adopting `layout` itself: the owner's, below. `--list`, `--history`.
- Turning an ability on, and any other change to `packages/verify`.

## Done when

- [ ] Unit tests: each refusal, a model changed and not committed among them; the first adoption; an unreadable `live.json`; `none`; the command in a finished full report and in no other; going back to a run adopted before; the test's own function on a changed prompt, form and model, on a result that is missing and on one unfinished, each message naming `--adopt` and `--adopt none`.
- [ ] An integration test with real git in a scratch repository: the commit holds the two paths and leaves another eval's staged result staged; a first adoption whose commit a hook refused is made by the same command again, and so is `--adopt none`. The agent writes it and does not run it.
- [ ] `evals/unit/live.test.ts` is there and passes with no `live.json`.
- [ ] `passed`, `falseAlarms`, `Passed`, `Measured`, `measured` and `promptIdOf` are gone from `packages/verify`, with their tests; `use` and `asks` stay.
- [ ] `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm fmt:check` pass; no ratchet number or `HOST_EDGES` row moved up. The agent does not run `pnpm evals` and adds no `live.json`.

**After the merge, the first version in use is the owner's**, from a clean checkout of `steven-zhc/studio` with this in it: `pnpm evals --dry layout`, then `pnpm evals layout --full` (about $0.05), then read the report, then `pnpm evals layout --adopt`, then push that commit.

## Related

- #1993 decided the list of abilities and that every entry is off.
