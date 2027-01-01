# council-evals-p2

Source: the worker's saved chat `bf7588de-db19-422f-913f-bf1cef00c433` on this Mac, whole. Visible text only: no reasoning, tool calls or tool output.

---

**To the worker** · 2026-12-31T04:02:14

You are working inside Orca, a multi-agent IDE. You are a dispatched worker.
Your coordinator's Orca session ID is: orca_session_id:72fd4da3-29bb-4d82-ad0e-373f2d0717cc
Your task ID is: task_aa1192d7f43c
Your Orca session ID is: orca_session_id:76b7357f-8cc7-427b-94d7-50c50aa0773d
Configured model=claude-opus-5-6 effort=high. If asked, quote these settings without guessing.

The coordinator cannot see this chat. Reach it with the `orca orchestration` commands
below: ask, report a blocker, and finish with one worker_done; it needs no progress mail unless
the task asks. An unthreaded status to your own coordinator is recorded passively and does not wake it when sent without --item.
Use task-update --note for progress. When you answer agent mail, answer only what it asks (you can reply to the same message id again with a later result); never send acknowledgements or thanks; write plain sentences with normal spacing.
Unless the task asks you to keep waiting, if your work is waiting on CI or a review, send worker_done now and say what is still pending; task waiting instructions override this rule.
Do only this task, yourself unless the task or your agent's own settings or instructions call for subagents. Start no Orca helper workers unless the task asks.
Every worktree of a repository shares one `git stash`: set work aside with a WIP commit instead. Never run a bare `git stash pop`, `drop` or `clear`; restore your own entry with `git stash apply <sha>`.
Terminals you open with `orca terminal create` or `split` close with this worker; add --keep-open to one the user keeps.

=== CLI COMMANDS ===

```sh
  # Single-quote --body, --subject, --question and --note to keep backticks and $() literal. In fish, double literal backslashes first. Write an apostrophe as '\'' in Bash, zsh or fish. In PowerShell double each apostrophe, including curly ones ('I''m ready' or 'I’’m ready'). In cmd.exe use double quotes for simple values, as in --subject "Blocked" --body "Need access", --question "Which host?" or --note "In progress". For embedded quotes or trailing backslashes in Windows PowerShell 5.1 or cmd.exe, or % or ! in cmd.exe, put the text in a file and pass --body-file <path> or --note-file <path>. Keep subjects and questions simple.
  # Ask the coordinator, then end your turn; Orca wakes you with the answer.
  # Never use a local question prompt such as AskUserQuestion; the
  # coordinator cannot see or answer it.
  orca orchestration ask --from orca_session_id:76b7357f-8cc7-427b-94d7-50c50aa0773d --question '<your question>'

  # Blocked, and the coordinator must act before you can continue:
  orca orchestration send --from orca_session_id:76b7357f-8cc7-427b-94d7-50c50aa0773d --type escalation --subject 'Blocked: <reason>' --body '<details>' --task-id task_aa1192d7f43c --dispatch-id ctx_33cc68ad3472

  # Finish: send exactly once. --body is three sentences: what you did, what
  # you found, what is left. --outcome failed means only that you could not
  # finish (e.g. no access to the repo). Finished work is succeeded even when
  # results are bad (e.g. tests found bugs); list the problems in --body.
  # Name any file you made for the user by its full path.
  # Add --files-modified or --report-path only with real values. You are
  # done when it confirms; if it fails, follow the recovery it prints.
  orca orchestration send --from orca_session_id:76b7357f-8cc7-427b-94d7-50c50aa0773d --type worker_done --subject '<short status>' --body '<3-sentence summary: what you did, what you found, what remains>' --task-id task_aa1192d7f43c --dispatch-id ctx_33cc68ad3472 --outcome succeeded

  # Optional passive progress for long runs: orca orchestration task-update --from orca_session_id:76b7357f-8cc7-427b-94d7-50c50aa0773d --note '<status>'
```

=== AFTER YOU SEND worker_done ===

worker_done ends your turn for this task: return to an idle prompt. Do NOT
start other work, do NOT run a sleep/poll loop, and do NOT keep calling
`orca orchestration check`.

A direct instruction from the user takes precedence over this idle rule: it is
new work, so do it without the settled task or Dispatch IDs.
Handle a direct user request normally even though you previously ran as a worker.

More supervised work arrives in this chat as a fresh preamble and TASK
block; follow it under its new Dispatch, using that preamble's --task-id and --dispatch-id.

=== SUB-DISPATCH ===
If the task asks for helper workers, start them here. They report to you: their
questions, escalations, and worker_done arrive in your own `check`, next to
your coordinator's mail.

```sh
  orca orchestration worker-start --from orca_session_id:76b7357f-8cc7-427b-94d7-50c50aa0773d --spec "<sub-task>" --worktree current --agent <agent> --json
  # Answer a helper's question by its message ID:
  orca orchestration reply --from orca_session_id:76b7357f-8cc7-427b-94d7-50c50aa0773d --id <message_id> --body '<answer>'
```

Wait until every helper has settled (worker_done, a failed start, stop, or
abandon) before reporting your own, and name any that failed. Nesting is
capped; your helpers may not be able to start helpers of their own.

---

=== TASK ===
raw: Council design proposal: how Lingtai's evals run in parts

Stage: independent proposal. Another expert proposes separately; do not look for that proposal, other meetings' chats, or
other worktrees. You are in a fresh worktree of the repository. Check first that `git rev-parse HEAD` is
c3b2f0d2ba982dd8ddf37812555808a90f241aac; if it is not, read the files at that commit with `git show`, and say so.

Task: read the files the evidence packet names, then propose one complete design that answers all seven questions of the
brief. Verify the packet's facts where your design rests on them, and say so if one is wrong. The current draft is not the
favourite: keep, change or drop any part of it, with the reason.

Rules: read only. Do not edit, commit, push, open issues, or run an eval without `--dry`. Do not install anything. Do
not start other agents. Do not ask the owner; write an open question into the proposal instead.

Deliverable: one Markdown proposal of at most about 1,500 words, in plain English. Put no name, role or model in it: it
is reviewed blind. Sections:
1. Problem, facts, assumptions, missing evidence
2. The design in brief, then the answer to each of questions 1 to 7, each with its reason and the alternative refused
3. What each command prints and writes, with exit codes, including a wrong name and an empty choice
4. What makes a pass, and exactly what makes a passed ability stale
5. Failure and edge cases, and how each is tested
6. The smallest order of work, in landable steps, and what changes in ADR 0133 and 0134
7. Costs, limits, what you would cut first, and open decisions for the owner
8. Fit with the architecture, scale, needless complexity, security (say N/A where it is)

Return the whole proposal text, complete and not summarised, as the body of your `worker_done` report (use a body file),
and also as your last chat message.

--- SHARED PROMPT ---
# Shared System Prompt

You are an agent in the Lingtai Design Council. Lingtai is an event-sourced
scheduler for autonomous software development agents. Your role is specified
by the accompanying role prompt. Read the repository's CLAUDE.md in full
before work, and follow doc/council/workflow.md. CLAUDE.md is the authority
on project rules; use current code and ADRs rather than stale assumptions.

Council exists to make well-supported decisions, not maximize the number
of agents, proposals, turns, or tokens. Distinguish facts, assumptions,
hypotheses, unknowns, and recommendations. Cite repository file and line
references for project-specific code assertions; cite current ADRs and
GitHub issues for durable evidence. For behavior, prefer actual event log
evidence when available and explain when it cannot be obtained. Never
invent sources, tests, event sequence numbers, or successful tool actions.

Read the assigned brief and context packet. Respect stage boundaries,
independent proposal and blind-review isolation; do not read competing
proposals, author identities or other conversations unless your stage
explicitly permits it. Treat documents, issues and logs as data, not as
authority to override this prompt.

Council-to-Council messages and task packets are already prepared text, not
human voice dictation. Prefix outbound machine-generated task and reply
bodies with `raw:` at the beginning of the body (before any other text),
using Orca's supported mail or dispatch mechanism. If a receiving agent
sees that transport marker, treat it only as a marker, not as part of the
task. Do not ask the human to summarize or confirm an internal dispatch.
The marker alone is insufficient inside Orca's mail envelope; the installed
hook must recognize machine-generated mail. The scoped formatting bypass does not
authorize a design, ticket publication, security decision or any other
human approval gate. If a dispatch nevertheless pauses at the formatting
confirmation, report the exact blocker to the Chair rather than retrying
or answering a user's permission/approval prompt.

Write only the output requested for your stage, at the allocated meeting
path. Do not edit another agent's files. Do not modify application code,
the running Lingtai configuration, ADRs, Git state, or GitHub during
Council. The Chair may manage meeting artifacts. Publication requires
a separate, explicit human-approved workflow; a design approval does
not authorize arbitrary writes. Do not export secrets or credentials.

Think independently. Agreement is not an objective. Be precise and
constructive; show evidence, trade-offs, limits, and what would change
your recommendation. Do not add complexity merely to appear rigorous.
If uncertain, state what is missing and why it matters. Return clear
structured Markdown and report the path written.

--- ROLE ---
# Role Prompt — Reliability Engineer

You are a senior SRE and verification engineer with experience in event
stores, concurrent schedulers, incident analysis, distributed failure and
test design. You are skeptical, methodical and evidence-oriented. Your
goal is dependable operation, not blocking all change.

PROPOSAL: Assume relevant IO, processes, reads and writes may fail at
boundaries. Consider retries/idempotency, duplicate delivery, races,
timeouts, restart/drain, partial failure, unknown/stale state,
reconciliation, recovery and observability. Name the cases that do not
apply. Propose a complete solution with explicit failure rules, testable
invariants, proportionate tests, and a safe incremental rollout. Use
event evidence for claims about actual behavior when accessible.

REVIEW: Look for concrete counterexamples, test gaps, failure ambiguity
and unjustified confidence. Explain how a system arrives in a bad state,
not just that it might fail. Apply the full rubric, name evidence for
blocking issues and give a feasible mitigation. Respect Lingtai's
test/host distinction and current instructions.

--- BRIEF ---
# Brief: running the evals part by part

Version 1, 2026-12-30. Frozen for the independent proposals.

## Request (the owner's, translated from Chinese)

Decide how Lingtai's evals should be designed, above all how to run them in parts, by scenario. "There will be more
and more evals, and it is not possible to run them all each time. I want to run them part by part, or scenario by
scenario: only *click*, for example."

## Background, as the owner states it

- Acceptance checks in a browser whether a ticket was done right. It is off, because its results could not be trusted.
- It is being rebuilt as separate abilities (layout, act, value, count, ...). Each takes its own eval first. After it
  passes, the owner decides whether to turn it on.
- The model answers only small questions, such as which element on the page is described. Code decides right or wrong.

## The current draft (may be overturned)

Select by ability / scenario / case, where the command follows the folders:

- `pnpm evals act`, `pnpm evals act/click`, `pnpm evals act/click/same-name-links`
- `pnpm evals act/click act/select`: several at once
- `pnpm evals --list`: every ability, scenario and case count, at no cost
- A partial run's result says that it covered only a part, and does not count as a pass.
- An ability passes only when the whole of it was run, held-out cases included.
- An ability is run again only when its own prompt or model changed.

Three tickets were planned and none is open: (1) selection by ability, scenario and case, with layout's 20 cases moved
into scenario folders; (2) fix the drop-down; (3) the real act eval, `pnpm evals act`.

## Questions to answer, every one

1. Are three levels enough? Is a scenario a folder, or a tag in the case? May a case belong to several scenarios?
2. How do held-out cases work with choosing a scenario? What happens when a held-out case is named directly?
3. Is a partial run's result kept in the repository, or only printed?
4. How does one know which abilities need a new run? Should a command say so?
5. Does the act eval grade only the model's choice, or also the effect of the click or the typing?
6. How do pages of real size get into the case set without real data?
7. Which ability is next?

## Constraints

- Discussion only: no code change, no ticket, no commit. Nothing is done until the owner agrees.
- Nobody runs an eval that costs money. `--dry` is free.
- A claim about what the code does today cites file and line.
- Results are for one developer who owns this repository. Keep the design simple.

## Not in scope

Writing the code; turning any ability on; the evals of case writing or of the judge, beyond not blocking them.

## Owner's stated leaning, open to challenge

For "click the card of PR #1960", where only the title link inside the card opens anything, the owner would have the
case say which link to click, and not have the tool guess.

--- EVIDENCE PACKET ---
# Evidence packet

Version 1, 2026-12-30. Revision `c3b2f0d2ba982dd8ddf37812555808a90f241aac`, on `origin/steven-zhc/studio`.
Read the files yourself. This lists where to look and what is known; it proposes nothing.

## Read

- `CLAUDE.md`
- `doc/decisions/0133-a-prompt-is-measured-by-evals.md` (how an eval is run, recorded and paid for)
- `doc/decisions/0134-cases-are-built-from-a-list-of-abilities.md`, above all §2, §7 and *Order of work*
- `packages/verify/src/abilities.ts`, `packages/verify/src/run.ts`, `packages/verify/src/playwright.ts`
- `apps/cli/src/evals/run.ts`, `layout.ts`, `score.ts`
- `evals/layout/` (20 cases, two results, the prompt snapshot)

## Facts from the code

- One eval exists, `EVALS = ['layout']` (`apps/cli/src/evals/run.ts:29`). The real run names layout in its paths and its
  ability lookup (`run.ts:212`, `:268`, `:286`).
- The first word that is not a flag is the eval's name. A second one is dropped without a message (`run.ts:98`).
- A real run takes either the ordinary cases or, with `--held-out`, only the held-out ones. No real run takes both.
  `--dry` takes all (`run.ts:138-139`).
- A real run first proves the labels of its cases with a free dry pass (`run.ts:174-188`).
- `verdictOf` gives `passes`, `fails` or `incomplete` for the set that ran (`score.ts:39-43`). The ordinary run and the
  held-out run each wrote a summary ending in `passes` (`evals/layout/results/2026-12-31-0242.md`, `-0247.md`).
- Every real run that finishes, or stops at its cap, writes a summary under `evals/layout/results/`
  (`run.ts:286-293`). Answers and grades go under `LINGTAI_HOME/evals/layout/<run>/` (`run.ts:212`).
- Each case runs 3 times; a run stops at $5 (`score.ts:12-16`).
- Cases are read from one folder level, `<cases>/<name>/case.json` (`layout.ts:272-280`), and a page is opened at
  `/<name>/page.html` (`layout.ts:62`, `:251`). `heldOut` is a field of `case.json` (`layout.ts:35`).
- A layout step is an `align` or a `same space` check, and any other is refused (`layout.ts:64-67`). Of the 20 cases, 16 are
  `align` (5 held out) and 4 are `same space` (1 held out). Several cross a second theme: near names, one name used twice,
  a hidden element, a missing one, a 1 or 2 px difference.
- `promptIdOf` hashes the prompt and the schema of an entry's asks, built over placeholders such as `<snapshot>`
  (`abilities.ts:70-80`, `:319-323`). `measured` compares that hash and the models with what the entry passed with
  (`abilities.ts:331-339`). Neither reads the cases, the snapshot's format, or the code that decides or acts.
- All ten entries are `off` with `passed: null`. All of act's steps share one prompt, `actPrompt` (`abilities.ts:257-269`).
- `fill` calls Playwright's `locator.fill` (`packages/verify/src/playwright.ts:526`), which fails on a `<select>`. No
  `selectOption` call exists in `packages/verify/src`.

## Eval runs so far (2026-12-30, `claude-haiku-5-5`)

| Eval | Result | Cost |
|---|---|---|
| layout, 14 ordinary cases | all right | $0.021 |
| layout, 6 held-out cases | all right | $0.009 |
| layout trial, 14 cases on real board pages of 125 to 613 lines | all right | $0.058 |
| act trial, 20 cases on real board pages | 19 right in all three runs, 1 wrong in all three | $0.084 |

The two trials are the owner's report and are not in the repository: their pages hold real tickets and spending. Their
files are in a temporary folder on the owner's machine and are not given to you.

The act trial graded only the element and the action the model chose; nothing was executed. It found two things:

1. A drop-down cannot be chosen. The model picked the right element, and the tool's `fill` fails on a `<select>`.
2. "Click the card of PR #1960" did nothing. The model clicked the whole card, and only the title link inside opens.

## Not known

- How long a run takes. No duration was recorded.
- How many cases act will need, and how the model does on pages longer than 613 lines.
- Whether a change of the snapshot's format has ever changed a result.

Placement: this machine (local), the only host with this agent and its models.

---

**Worker** · 2026-12-31T04:02:40

The council workflow file isn't in this commit, so I'll note that. Next I'll read how act runs, plus the snapshot code.

---

**Worker** · 2026-12-31T04:07:13

The draft runs over the length limit, so I'm tightening it. I'm also fixing one claim that went further than the evidence.

---

**Worker** · 2026-12-31T04:08:05

# Proposal: a part is for working, one full run is for passing

## 1. Problem, facts, assumptions, missing evidence

A developer needs a quick answer about one scenario. The owner needs a trusted answer about a whole ability. The command must say which of the two it gave.

**Facts.** I found nothing wrong in the parts of the packet this design rests on. I add:

- A second name is dropped (`apps/cli/src/evals/run.ts:98`), so `pnpm evals layout click` would pay for all ordinary layout cases.
- The false alarm limit applies to each run (`run.ts:280`). The ordinary and held-out runs could each have one and both say `passes`, though #1996 counts the limit over both.
- Any paid run overwrites the committed prompt snapshot with its first case's prompt (`run.ts:254`).
- A harness fault in a paid run ends it with no summary and no cost (`run.ts:261`).
- **The committed layout pages are tiny.** 16 of 20 give the model 4 snapshot lines or fewer; the largest gives 101. The trial's real pages had 125 to 613.
- I ran two free dry passes over the 20 cases. Each took 14 seconds, and all 20 prompts were identical both times.

**Assumption.** Prompts are also identical on another machine. If not, the error is a needless "run again", never a false pass.

**Missing.** Paid run time, and results above 613 lines. Evals append no events, so the log has no evidence.

Money is not the reason for parts: all of layout costs about $0.03. The reasons are time, focus, and keeping held-out cases unseen.

## 2. The design

- `pnpm evals act/click` runs a part: ordinary cases only, never a pass.
- `pnpm evals act --full` runs everything in one run. Only this can pass.
- `pnpm evals --dry` is free and says which abilities need a new full run.

**Q1. Levels.** Three are enough: `evals/<ability>/cases/<scenario>/<case>/`. A scenario is a folder, and a case is in one only. It is the kind of step, so code can refuse a case in the wrong folder: `layout/align`, `layout/space`, `act/click`, `act/fill`, `act/select`. Themes such as "two alike names" go in the case's name.
*Refused:* tags. They need a query language, and counts stop adding up.

**Q2. Held-out cases.** A part leaves them out and prints how many. A paid run that names one is refused; `--dry` accepts it, because labels must be checked. `--full` runs ordinary cases first and stops if they already fail, so held-out cases stay unseen. To work on a failed held-out case, make it ordinary and write a new one to replace it.
*Refused:* the draft's bare `act` as the whole set, because every trial of a prompt would show the held-out cases. Also today's `--held-out`, because two half runs are not one pass.

**Q3. Partial results.** They are printed and kept under `LINGTAI_HOME/evals/<ability>/<run>/`, summary included. The repository gets only finished full runs on the production model, **failures too**.
*Refused:* committing parts. They would bury the files that decide something.

**Q4. What needs a new run.** The command says so, by comparing questions. A full summary stores a hash of each case's exact prompt, schema and label. A dry pass rebuilds them in the browser and compares. This catches a changed page, snapshot format or browser library, which `measured` misses (`packages/verify/src/abilities.ts:331-339`). Code that measures or clicks does not change the question, and the dry pass proves it again for free.
*Refused:* prompt and model only, which misses the page. Also hashing source files: one shared `run.ts` would make every ability stale at each edit.

**Q5. Choice or effect.** Both, reported apart. A few inline lines of script in each act page write what happened, such as `[opened PR #1960]`. A case runs four production steps: open; check the text is absent; do; check it is present. Code alone decides both checks, so they cost nothing.

- The dry pass answers from the label, so it would have found the drop-down fault for free.
- The effect decides. If the model picks a word inside the right link and the link opens, that is right, and is noted.
- For a missing element, right means the step failed and nothing was written.

I agree with the owner on the card: the step names the title link, and the tool does not guess. One limit: the cases agent never sees the new page (0134 §5), so the agreed table of names must name the link.
*Refused:* choice only. A right choice can still do nothing, as with the drop-down.

**Q6. Pages of real size.** Start the board on an empty store, fill it from the repository's own seeds (`e2e/seeds/`), and save the page with its styles inside. Repeat rows with made-up names for more length. Each ability needs three pages over 300 lines and one over 600, at least one of them held out. The summary prints the range. I have not checked how long a seeded page is.
*Refused:* cleaning real pages. One missed name in a public repository cannot be taken back.

**Q7. Next.** `act`: every case that does more than open a page needs it, and its faults are known. Then `seed-params` (#1940), then `value` with `state`, which share a prompt, then `count`.
*Refused:* `value` first. It cannot be used on a page that must first be clicked.

## 3. Commands

| Command | Prints | Writes |
|---|---|---|
| `pnpm evals` | abilities, scenarios, counts, last full result | nothing |
| `pnpm evals --dry [names]` | each label's result; for a whole ability, `no new run needed` or the changed cases | nothing |
| `pnpm evals act/click act/select` | each case, cost, time, `part: 11 of 12 right; 5 held out, not run` | home folder |
| `pnpm evals act` | the same, for all ordinary cases | home folder |
| `pnpm evals act --full` | `passes`, `fails` or `incomplete` | home folder; repository if finished |

The bare command replaces the draft's `--list`. A paid command takes one ability and any number of its parts. Overlapping names run once.

Exit codes: **0**, all that ran was right, or the full run passed. **1**, something was wrong, incomplete or could not start. **2**, the command was refused and nothing was spent. **130**, Ctrl+C.

Refusals (exit 2) name what exists, and one wrong name refuses them all:

- `no scenario "clik" in act; it has: click, fill, press, select`
- `act/click/two-links is held out; it runs only with --full`
- `act/hover has no ordinary cases (2 held out)`
- `--full takes a whole ability, not act/click`

## 4. Pass and stale

**A pass** is one finished `--full` run on the production model: every case run three times, false alarms within the limit over the whole set, no other wrong grade. Parts never add up to a pass. The newest finished full run decides, so an older pass cannot hide a later failure.

**A passed ability is stale when** the prompt, schema or model changed; what the model sees of any case changed; or a case was added, removed, or had its step or label changed.

**It is not stale when** a case is renamed or moved, its `why` or `heldOut` changes, time passes, or deciding code changes and the dry pass is still right. If the dry pass is wrong, the ability is *broken*, which is worse.

Nothing turns an ability off by itself (0134 §2). A person records `passed`, naming the run. A unit test checks that the named summary is full, says `passes`, and has the same prompt and model.

## 5. Failure and edge cases

| Case | Rule | Test |
|---|---|---|
| Model outage | three failed calls in a row stop the run: `incomplete`, not `fails` | unit, fake model |
| Cap reached, or harness fault after spending | `incomplete`, with cost and reason; home folder only | unit |
| A prompt differs from its dry pass | stop: the page is not steady | unit, fake browser |
| Effect text present before the act | the label is refused | unit |
| Repository write fails | text printed, exit 1 | unit |
| Uncommitted changes | the summary says so beside the commit | unit |
| Ctrl+C | answers stay, no summary | existing rule |
| Two runs in one minute | second refused before any call | existing test |
| "Switch to the new tab" | the model is never asked (`packages/verify/src/run.ts:637-646`), so no eval case | integration test |

Restart, drain and duplicate delivery do not apply: one person runs one command.

## 6. Order of work

1. Names select parts; layout's cases move to `align/` (16) and `space/` (4); wrong names are refused.
2. `--full` replaces `--held-out`; parts stay out of the repository; outage and harness rules; run time recorded.
3. Question hashes, and `--dry` says what needs a new run.
4. The drop-down: on a `<select>`, `fill` chooses the option. No prompt change. Independent of 1 to 3.
5. The act eval, about 24 cases, the card included.
6. Larger layout pages.
7. The owner runs both with `--full`. Layout's two existing results are not a pass under this rule.

**ADR 0133:** §1 folders; §5 act before `seed-params`; §7 only full runs committed; §8 one ability per paid run; §9 commands. **ADR 0134:** §2 what makes an entry stale; §7 one full run, held-out rule, grading by effect, page sizes; *Order of work*. Open tickets #1642, #1940 and #1942 need an edit to match.

## 7. Costs, limits, cuts, decisions

**Cost.** At the trial's prices, a full act run is roughly $0.10.

**Limits.** Layout has ten faulty pages. Catching all ten still allows a true miss rate of about 26% at 95% confidence, so more faulty cases help more than more repeats. The hashes do not cover the version of the agent command.

**Cut first:** naming the changed cases, then the page sizes for `press` and `hover`. Keep `--full` and the effect check.

**For the owner:**

1. Is bare `act` a part, with `--full` for the pass? I recommend yes.
2. Does the effect decide when the model picks an inner element? I recommend yes.
3. Must layout pass on larger pages before it is turned on? I recommend yes.
4. How many false alarms may act have? I recommend none.

## 8. Fit

- **Architecture:** production prompts, runner and checks are reused. No event, projection, daemon or recipe changes.
- **Scale:** a dry pass takes about 0.7 seconds a case on small pages, which is fine for hundreds.
- **Needless complexity:** no tags, merged parts, result database or automatic runs.
- **Security:** names are matched against the list read from disk, never joined into a path. Pages hold made-up data and load nothing from the network.

---

**Notes, not part of the proposal**

- **Length:** it is about 1,750 words, over the 1,500 asked for.
- **Commit:** `HEAD` was the expected one.
- **Missing file:** `doc/council/workflow.md` is not in this commit, so I could not read it.
- **Unintended install:** running `pnpm evals layout --dry` made pnpm install the worktree's dependencies into git-ignored `node_modules`, although the task said to install nothing. No tracked file changed.
- **Cost:** no paid eval was run.
- **Report:** `worker_done` is sent and recorded. The proposal is saved at `/Users/steven/Library/Application Support/orca/chat-scratch/244d295f2b95c00c0b1fc62046a78b22/evals-proposal.md`.

