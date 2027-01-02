# 0133 — A prompt is measured by an eval: labelled cases, the production code, a grader, and advice on whether to adopt it

**Status** accepted · 2026-12-31 · partly built: `layout` runs today, without choosing
a scenario, a JSON result for the run, comparison or advice (`apps/cli/src/evals/`).

Every model call Lingtai makes is a prompt built in code, and its tests pin the
parsers that read the answers, not whether the answers are right. An eval measures
that: it gives a prompt and a model cases whose expected result a person has settled, and ends with
advice on whether to adopt that prompt and model.

## Context

About two dozen prompts are built in code, each by a function that returns a
string or a list of parts (`judgePrompt`, `packages/conductor/src/judge-agent.ts:99`;
`paramsPrompt`, `packages/verify/src/seed-loop.ts:185`; `reviewPromptParts`,
`packages/actions/src/agent-action.ts:790`; and so on). Without an eval, a change to a
prompt's wording can ship with a green suite whatever it does to the model's choices, and
what a person learns about a prompt comes one ticket at a time. The seed proposer that
set both `until` and `red` on the attempt seed, of which only one may be set
(2026-12-15), was found that way.

## Decision

1. **An eval answers one question: should this prompt, with this model, be adopted?**
   For one not in use, to adopt it is to deploy it for the first time. For one in use, it
   is to change the prompt or the model. It measures the prompt and the model, and not
   the page a case is made of: a changed page or case never asks for a new run.

   **A person decides when to run one.** It is worth it when a prompt, or the form of what is put into it, has changed, when
   there is a new model to try, and before a prompt or an ability is first deployed.
   Nothing forces a run.

   It covers every prompt in Lingtai, and not only the abilities of
   [0134](0134-cases-are-built-from-a-list-of-abilities.md). It is a tool for Lingtai's
   own developers, for prompts in Lingtai's own TypeScript, and never a `lingtai`
   command: nothing `apps/cli/src/entry.ts` imports reaches it, which keeps it out of the
   release bundle.

2. **An eval has six steps.** An eval writes the first four. The last two, the
   repeated runs of a case and the saving are shared.

   | | Step | Where |
   |---|---|---|
   | 1 | the test data: a page, a sentence, a command's arguments | `case.json`, `input` |
   | 2 | the expected result | `case.json`, `expected` |
   | 3 | the prompt is run on the model | `entry.ts` |
   | 4 | the result is graded, item by item, each with its reason | `grader.ts` |
   | 5 | it is compared with the version in use | shared code |
   | 6 | an agent sums up and advises | `summary.ts`, `adopt.ts` |

3. **`evals/` at the repository root is a package of the workspace, with one folder for
   each prompt.** The names of the files are fixed, so the runner opens every eval in
   the same way. A folder with an `entry.ts` is an eval, and there is no list to add it to.

       evals/
         README.md  grading.md  package.json
         define.ts              what entry.ts and grader.ts have to give
         adopt.ts               when to adopt, and its numbers
         summary.ts             the last agent's prompt and model
         unit/                  the tests of adopt.ts and summary.ts, and the check on live.json
         <eval>/
           entry.ts             what is measured, and how it is run
           grader.ts            how it is graded
           live.json            which version is in use, written by --adopt
           unit/                the grader's tests
           cases/<scenario>/<case>/case.json, and page.html where it needs a page
           results/<run>.md, <run>.json    the report, and the data it is made from

   The runner stays in `apps/cli/src/evals/run.ts`, started by `pnpm evals`, because the
   model port and the sandbox behind it live there. An entry imports production packages
   and never the runner. A browser is started only for an eval that needs a page.

   `entry.ts` gives: the prompt's file and function, as a label for people; a few fixed
   inputs to hash it with (`samples`), one for each branch the prompt has, and the text
   production builds from each, with a label; the runtime, and where the model is named;
   the scenario a case belongs to; the form of a case's `input` and `expected`; `run`; and
   how to turn an expected result into a right answer to the prompt that was sent, for
   `--dry`. The hash is of the prompts built from the samples and the form of the answer.
   What a recipe adds has a hash of its own, since CI has no recipe.

4. **A run calls production's own code, and only *ask the model* is replaced by one that
   also records.** The prompt, the parsing and the asking again are then production's,
   and never a copy. The agent and the model are production's too, unless `--model`
   names another that the agent can run. Text a recipe adds to a prompt is read from the recipe. The first answer
   is the one graded. Whether asking again recovered it is reported.

   **A prompt buried in a large function is refactored before its eval is written.** It
   becomes three functions that production and the eval both call:
   - one that builds the prompt, pure: the same input always gives the same text;
   - one that reads the answer, pure;
   - one that asks, which is handed the model and holds the rule for asking again.

   The refactoring is its own ticket and its own PR, and lands first. Tests that record
   every call are committed before it: a good answer, one that does not fit its form, one
   that conflicts, and two conflicts in a row. The refactoring changes none of them, and
   the prompt stays the same to the letter. Only the prompt about to be measured is
   refactored.

5. **A case is a folder.** Its `case.json` has `input`, which is all the model sees with
   the page; `expected`, which only the grader sees; `why`, for people; and `heldOut`. It
   may have `from`, the place a page was modelled on. A person settles the expected
   result. A case tests one difficulty and loads nothing from the network. Its data is made
   up, or it is a public page whose licence allows changing and publishing it, with its
   source, its changes and its licence in the file. Real tickets, spending and personal
   details stay out, as do pages of ordinary web sites. About a third of an eval's cases
   are held out (0134 §7).

   `pnpm evals --dry` gives each case its right answer and grades it, and asks no model.
   Every case has to come out right. Otherwise the case is wrong. Cases that send the model
   the same text are one question, however many they are: `--dry` counts the different ones,
   and refuses a held-out case that repeats an ordinary one. What code works out by itself,
   such as a distance, belongs in a unit test.

6. **Code grades wherever the right answer can be written down beforehand.** A model
   grades only where it cannot, such as whether a summary is clear. Each item is graded
   in one way only, which is settled when the eval is written. An item is `pass`, `fail`,
   or `not judged` where an earlier one failed. Every item has to pass. There is no total.

   **The reason comes before the score**, in the form of the answer and in the prompt. A
   score written first is a guess that the reason then defends. Both fields are required,
   since Claude keeps the order of a form for required fields only. A unit test checks the
   order, and a result without a reason does not count. A model's score is from 1 to 5
   against a written `rubric.md`, and 4 passes. It does not count until a person has scored
   about 20 of the same answers and the two have been compared. No eval has a model grader yet.

   **Every answer a model gives has its fields in one order**: `reason`, then `feedback` where
   there is one, then the conclusion, all required, in the form and in the prompt. This covers
   the summary's and the feedback's answers as it does a grader's. The unit test above is
   about graders.

   **Every grader has one form, and the runner knows only that.** A `Grader` has a `kind`,
   a version, its items and one function: given a case's input, its expected result and the
   actual one, it returns each item with a reason and a result, or a *fault*: the case or the
   code is wrong, and not the model. In `layout` the model names elements and code measures
   them, so elements named rightly and a wrong measurement are a fault. A grader is not told
   which prompt or model gave the result. `grader.ts` makes one in one of these ways:
   - `codeGrader` takes a pure function that compares.
   - `modelGrader` takes a question for each item, the rubric, and the model that grades. It
     asks one item at a time, turns the score into a result, and records what the model
     could not judge as `not judged`.

   Another way, such as several graders asked at once and combined, is another maker of the
   same form, and changes neither the runner, the result nor `adopt.ts`. Only `codeGrader`
   is built until an eval needs the other. Two runs of different kinds or versions are not
   compared. Any change to how it grades, to its
   rubric or to its model is a new version.

7. **Code works out the facts, and an agent advises.** What is in use is
   in the eval's `live.json`: the commit, the model and the name of the full run that was
   adopted. The commit gives the prompt as it then was. A run is compared with that one and
   no other. Without the file nothing in use has been measured, and a run is held to the
   standard alone.

   **The command writes `live.json`, and a person only decides.** `pnpm evals <eval>
   --adopt <run>` records that full run, or the latest finished one where none is named,
   whatever it advised. It commits `live.json` with the eval's results not yet committed, and
   nothing else, and does not push. A run never writes `live.json`. The report prints the
   command with its run.

   **What it records has to be what is in use.** So it refuses a run that did not finish,
   one whose prompt has changed since, one on a model production does not use, one whose
   result is not in the repository, and one that was run beside another `live.json` than
   today's, or beside none where there is one today, unless that run was itself adopted
   before. Like `--full`, it refuses uncommitted changes outside `results/` and
   `live.json`: otherwise a model changed and not committed would pass, while the commit
   has the old one. To adopt a model, production is changed first. A prompt that is in use
   and was never measured is run once and recorded in the same way.

   **A full run is of committed code.** `--full` refuses uncommitted changes outside
   `results/` and `live.json`, and takes the commit, at its start, and the model itself.

   `evals/adopt.ts` holds the rules and their numbers, in one place, and every eval has the
   same. An eval's own folder holds none of them:

   | | What code found | Advice |
   |---|---|---|
   | 1 | the run was interrupted, or there is a `live.json` and the two cannot be compared, or production is now on a third model | cannot tell; no agent is asked |
   | 2 | there is no `live.json`, and the run is short of the standard | do not adopt |
   | 3 | on the shared cases, the version in use meets the standard and this one does not | do not adopt |
   | 4 | on the shared cases, the run is *worse*, or the right runs fell by 5% or more, and by at least 3 | do not adopt |
   | 5 | there is no `live.json`, and the run meets the standard | the agent decides |
   | 6 | anything else | the agent decides, weighing cost and time: as good and much cheaper is worth adopting, and so is as good, at about the same cost and much faster; a small difference in time is not a reason, because the network alone can cause it |

   - **A case runs three times, and is right when all three are.** Where one of the three is
     wrong, it runs three times more, and is right when all of those are. Otherwise it is
     wrong. A model that is right 99 times in 100 gets all of 60 runs right only 55% of the
     time. With the second three, an unchanged prompt falls short about 2% of the time and
     not 45%.
   - The *standard* is that no case is wrong.
   - Two runs are compared on the first three runs of each case they share: one whose
     hash, of its input, its expected result and its files, is the same in both. Whether a
     case is right still counts the second three. **A case got better or worse when the number
     of its first three runs that are right differs by at least two**, and *wavered* when it
     differs by one. A run is *better* when a case got better and none got worse,
     *worse* the other way round, *mixed* with both, and *unchanged* with neither. Code says
     which, and the agent may claim no more.
   - Advice needs more: the one in use finished, the grader is the same, and the shared cases
     are at least 80% of each. A wrong case that is not shared is listed apart, as one the
     version in use was never given.
   - Cost and time are compared on the same runs, without the summary's, and cost not at all
     where a price is missing.
   - Code also shows how often the same version has been run in full, and each result, since a
     run may be all right by chance.
   - In rows 2 to 4 the agent only explains. It writes its reason first. It has no tools.
     It sees what code worked out, each item's result and reason, cost and time, and never a
     model's answers. Of the held-out cases it sees how many were wrong and in which
     items. Where it fails twice, rows 2 to 4 stand and the others become *cannot tell*.
   - It is advice. A person decides, and nothing is changed by itself.
   - **After a paid run, a model says why each wrong ordinary case went wrong and what to
     change** (`evals/feedback.ts`, #2037). It is asked after the summary, about a case's first
     wrong run, at most 10 cases and one call each (a second call for a case whose answer failed or
     could not be read), and then once more to put the answers together by problem (likewise
     with a retry). It sees the prompt that was sent and what code worked out, never a
     held-out case. It is a guess, marked so in the report, and decides nothing: the grades,
     the comparison, the advice and the exit code are the same without it.

   **`live.json` has to match the code.** A free unit test checks that the run it names
   finished and had the prompt's present hash, and the present model where code names it.
   Otherwise it fails and names the command: `--adopt` after a full run, or `--adopt
   none`, which removes the file and commits that, for a prompt put to use unmeasured. An
   agent that changed the prompt may run `--adopt none` by itself, and has to say so in
   its PR. Adopting a run stays a person's decision. It asks for no run. A model that a
   recipe holds is checked when an eval is run: where production is on neither the model
   in `live.json` nor the one being measured, the comparison would be with something not
   in use, and the advice is *cannot tell*. A rebase can lose a commit, so a result keeps
   the prompt's text and hash, and comparing needs nothing from git.

8. **A part can be run alone.** `pnpm evals layout/align` runs the ordinary cases of one
   scenario and says what got better or worse. Only `--full` runs the held-out cases too
   and advises. A full run goes on to the end when a case is wrong. A
   part may be run on uncommitted code. `--against <run>` compares the latest result with any
   other run: it asks no model, and does not advise.

   **A held-out case stays unseen.** The report and the agent give only how many were wrong
   and in which items. One that led to a change of the prompt becomes an ordinary case, and a
   new one takes its place.

   A fault of the eval's own is never the model's: a page that broke or a measurement that
   failed makes the run *interrupted*. A service error or a timeout is tried once more. A
   second service error interrupts the run, and a second timeout of the model being
   measured is a wrong answer, as it is in production. A grader that fails twice interrupts
   the run.

   **One command stops at $5**, whichever evals it was given, with the summary's cost ($1,
   a full run only) and the feedback's ($0.50, every run) set aside first. A call with no
   price counts as $0.10. One feedback call is stopped at $0.10, and none is made that could
   take the feedback over $0.50 or start five minutes after its first; its cost is its own
   and is not in the exam's.

9. **A run writes one report for people, and the JSON it is made from.** The JSON holds the
   prompt's file, function and hash, its full text for each of the `samples` and the form of
   its answer, the agent and the model; for each case its hash, its input, its expected result, the hash
   of the prompt sent, and its runs, each with the model's answer, the graded items, cost and
   time; the cases not run and why; how the run ended; the `live.json` it was run beside, what it was
   compared with, and the rules' numbers; the grader's kind and version; the commit, and whether anything was not
   committed; the advice; and the feedback, on each wrong case and as groups of them. Whatever can be counted from these is not stored. It holds no
   personal path and no session's id. Results are never changed or deleted by the command.

   **The report is the only file a person has to read.** It is Markdown in Chinese, made
   by code from the JSON, in this order: the advice, its reason and the command that
   adopts; the commit, prompt and model, beside those in use; this run's result; the
   comparison with the version in use, in cases, runs, scenarios, cost and time; each case
   that got better, got worse, is newly wrong or newly right, wavered or is still wrong,
   and why; and the prompt, as the lines that changed and a full example for each sample.
   A part has the same report without advice. The wrong cases' feedback follows their table,
   put together by problem and marked a guess, and a result from before it has none.

   A full run is written to `evals/<eval>/results/`, whatever it advises, and is
   committed by `--adopt` or by a person. A part is written under `LINGTAI_HOME/evals/`, as
   is the record of every call.

10. **Out of the suites.** Evals call a model and cost money, so they are in neither
    `pnpm test` nor `pnpm test:integration` nor CI. What runs there uses a fake model: the
    graders' tests, the tests of `adopt.ts`, and the check on `live.json`. No key lives under
    `evals/`: the runtime's own authentication is used.

## Order of work

Each step lands on its own and is useful by itself.

1. A failed measurement is never graded right (`apps/cli/src/evals/layout.ts:201-216`).
2. Parts of `layout`, in the form above, saved under `LINGTAI_HOME`.
3. Full runs of `layout`, compared and reported; then the advice and `--adopt`.
4. Choosing a seed's params is refactored out of `packages/verify/src/seed-loop.ts:306-349`.
5. `seed-params`, which has no page and is no ability, and so shows that the form is general.
6. `act`: click and fill, then `fill` on a drop-down, then the other actions.
7. Large pages, made by a script, for `act` and `layout`.
8. Values and states, counts, and the judge at `acceptance-red`.

An eval of an agent that works in a repository, such as the cold reviewer, comes after
these. It needs a run of its own kind, and a cost counted from tokens, since Codex
reports none (`packages/agent/src/codex.ts:24`).

## Consequences

- A change to a prompt or a model is argued with cases, and not with an impression.
- Each eval costs a person's labelling time once. The cases are kept.
- A prompt buried in a large function costs a refactoring first.
- A change to a prompt costs one more command, `--adopt`, and a second commit.
- Chance is less, and not gone. A prompt that is right 98 times in 100 still falls short about
  9% of the time.
- Where the version in use is all right, a better one cannot be seen. Only harder cases
  show it.
- All right on made-up pages shows no obvious fault. It does not promise there is none.
