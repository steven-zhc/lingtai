# council-evals-plan

Source: the worker's saved chat `1b282c47-c4d3-4418-911c-2364319f192d` on this Mac, whole. Visible text only: no reasoning, tool calls or tool output.

---

**To the worker** · 2026-12-31T05:28:51

Turn the owner-approved design for running Lingtai's evals in parts into a ticket plan with draft ticket and issue-edit bodies (task `task_ef51bf17d784`, dispatch `ctx_815abfb29c97`), publishing nothing.

1. **Role and setup**
   - A dispatched Orca worker, acting as ticket planner in the Lingtai Design Council. Configured `model=claude-sonnet-5-6 effort=high`, to be quoted without guessing if asked.
   - Own session `orca_session_id:66c8932e-3d1f-46ff-87ce-66ac8dad87de`; coordinator `orca_session_id:72fd4da3-29bb-4d82-ad0e-373f2d0717cc`.
   - The fresh worktree should be at `c3b2f0d2ba982dd8ddf37812555808a90f241aac`; check it. This machine (local) is the only host.

2. **Required reading**
   - Read `CLAUDE.md` and the `write-ticket` skill (`.claude/skills/write-ticket/SKILL.md` or `doc/skills/write-ticket/SKILL.md`) in full; `CLAUDE.md` wins on conflicts. Follow `doc/council/workflow.md`.
   - Inspect relevant code, ADRs 0133 and 0134, and the evidence packet's files. Use `gh` for reading only.
   - Look at least at open issues #1940 (seed-params), #1942 (`evals/README.md`), #1642 (check: style), #1938 and #1941 (other evals), and at what #1994, #1995, #1996 and #2003 closed.

3. **Planning rules**
   - Keep the order and dependencies of the design's §6; split or join a step only if it cannot land alone, and say why.
   - ADR 0133 and 0134 change with the step that makes each true.
   - Split by landable behavior; use real blocked-by edges; name a non-claimable Epic only if useful.
   - Don't repeat completed or open work, and don't make the owner's paid `--full` runs an agent ticket.
   - Don't invent or decide design points: list unclear or wrong ones as questions.
   - Cite inspected sources for project facts. Use the four-row table, feature use cases (without acceptance-script steps), evidence, edges, out-of-scope and Done when, as the project requires.
   - Respect the unit/integration test distinction; don't ask an agent to wait for the whole integration suite.

4. **Deliverables**, in English under `council-out/tickets/`, uncommitted:
   - `plan.md`: a requirement-to-ticket table; for each ticket its internal ID (E1, E2, …), title, kind label, `lingtai:hold`, body file, blocked-by edges and why it is one landable unit; then edits to open issues; then questions.
   - `E1.md`, `E2.md`, …: each ticket's body.
   - `edit-<number>.md` for each open issue that needs one. For every open issue, say whether the design makes its text wrong and draft the exact edit, without editing the issue.

5. **Limits**
   - Change no other file; don't commit, push, install, start agents or helper workers, or run any eval.
   - Don't create, label, assign or link GitHub issues, or ask the owner.
   - Don't use bare `git stash pop`, `drop` or `clear`.

6. **Communication and finishing**
   - Questions or blockers go to the coordinator through `orca orchestration ask` or `send --type escalation`, never a local question prompt; outbound machine-generated bodies start with `raw:`.
   - Send `worker_done` exactly once, reporting each file's full path and sha256, the titles with their edges, and the questions; then stop and go idle.

7. **Approved design: main shape**
   - `pnpm evals act/click` runs parts and is never a pass; `pnpm evals act --full` runs the whole ability and is the only way to pass; `pnpm evals --dry` is free and says what needs a new full run.
   - Layout is `evals/<ability>/cases/<scenario>/<case>/`, checked by code, with no tags. `--held-out` is removed.
   - Parts exclude held-out cases and report how many; `--full` runs ordinary cases first and stops if they fail.
   - Part results go to `LINGTAI_HOME`; full runs, including failed or unfinished ones, also go to the repository.
   - Freshness is judged by hashes of the real prompts, schema, steps, expected results, labels and held-out marks, plus the model name.
   - A pass is a finished full run on the production model, each case run three times, one shared false-alarm limit, no other wrong grade, and a saved summary. The cap is $5. Exit codes are 0, 1, 2 and 130.
   - The act eval grades both the choice and the effect; a fault in measuring or in the page ends the run *incomplete*, not graded.
   - Large pages are made from the board on seeded data (`e2e/seeds/`), never from cleaned real pages.

8. **Design §6: order of work**
   1. A broken measurement is no longer graded *right*.
   2. Parts and `--full`: names, folders, refusals, result locations; move layout's 20 cases; record run duration (§7).
   3. `--dry` says what needs a new run.
   4. `fill` chooses a drop-down option by label and refuses a missing or duplicated one.
   5. Act eval with `click`, `fill`, `select`, two large pages and the PR card; parts only until step 6.
   6. Act eval's `press`, `hover`, `scroll`; about 24 act cases in all, a third held out.
   7. Two large pages for layout.
   - Dependencies: 1 and 4 none; 2 after 1; 3, 5 and 7 after 2; 5 also after 4. After 3, 6 and 7 the owner runs both `--full` (about $0.10 act, $0.05 layout).
   - #1940 and #1942 are reread against this first.

9. **Owner's answers to §8**: (1) yes, layout must pass with the two large pages before being turned on; (2) no, names only; (3) yes, plain `pnpm evals act` excludes held-out cases.

待确认
- The task says the owner approved the design, but the design's header says "Version 2 … Not approved" and that it has not been reviewed again.
- The role prompt says documentation/ADR work is its own ticket; the task and design say ADR 0133 and 0134 change with the step that makes each true.
- `worker_done`'s `--body` is limited to three sentences, but the task asks it to report all paths, sha256 values, titles with edges and questions.

---

**Worker** · 2026-12-31T05:29:33

I'm reading the current eval code, tests and verify runner, so the ticket drafts rest on real file and line references.

---

**Worker** · 2026-12-31T05:31:10

I've finished reading the code and issues, and I'm now settling the open design questions before writing the ticket drafts.

---

**Worker** · 2026-12-31T05:33:12

I'm about to write the plan, the seven ticket drafts and the issue edits under `council-out/tickets/`.

---

**Worker** · 2026-12-31T05:36:32

I've written all the files and checked that the quoted issue text matches. Now I'm fixing two garbled lines in `plan.md` and sending the report to the coordinator.

---

**Worker** · 2026-12-31T05:36:44

I drafted seven tickets (E1–E7) and four issue edits under `council-out/tickets/`, and sent `worker_done` to the coordinator. Nothing was published or committed, and no eval was run.

- **Start here:** [`plan.md`](/Volumes/Forge/orca/workspaces/lingtai/council-evals-plan/council-out/tickets/plan.md) has the requirement table, the blocked-by edges and 13 open questions.
- **Main blocker:** E5 and E7 can't be landed as written. The design has someone start the board and save two large pages, and an agent's sandbox can't start the board or a browser.
- **Before publishing:** answer the questions, remove the `[NEEDS CLARIFICATION]` markers and have the plan audited.

The report to the coordinator is longer than the usual three sentences, because the task asked for every file's sha256, the titles with their edges and the questions.

---

**To the worker** · 2026-12-31T05:37:34

Revise the plan files in place according to the Chair's answers of 2026-12-31, add `E8.md`, and report the new sha256 of each file.

1. **General:** remove every `[NEEDS CLARIFICATION]`, keep each body as short as possible, and do not cite council files in ticket bodies. Each answer follows from the approved design or current code, except the large-pages one, which is the Chair's proposal and goes to the owner with the plan.
2. **Large pages, new ticket E8:**
   - A developer's script in the repository starts the board on an empty store, fills it from `e2e/seeds/`, and saves pages to `evals/pages/`, with styles inside, scripts and outside links removed, and rows repeated with made-up names.
   - The agent writes it and does not run it. The operator runs it once and commits the output: four pages of over 300 snapshot lines, two for act and two for layout, so no held-out page is also an ordinary one.
   - The script prints each page's snapshot line count and refuses a page that holds an outside link.
   - E8 is blocked by nothing. E5 and E7 are blocked by E8 and say they also need the operator's commit of the pages, which no GitHub edge shows.
   - In `plan.md`, mark this as the owner's to confirm, with the alternative: the agent writes the pages by hand from the board's components, as `bar-middle` was. That needs no run but is less like the real page.
3. **Right choice but `Page.act` fails:** it is a fault, so the run is *incomplete*, and in `--dry` the ability is *broken*. The model did its part.
4. **Value comparison:** compare the value only where it is used (a fill's text or option, a key, a scroll's direction), never for click or hover.
5. **`act/select` and `act/fill`:**
   - Both expect the action `fill`.
   - `--dry` checks that the labelled element is a native `<select>` for `select` and is not one for `fill`.
   - For an element not on the page, `case.json` says which control was meant, and the folder must agree.
6. **Naming:** one case is named `layout/align/off-left-2px`. `--dry` may take names of several abilities; a paid run may not.
7. **Ctrl+C and crashes:** no summary is written, as #1996 decided, and answers already saved stay. State this in E2 as an edge.
8. **Finished runs:**
   - A run that stopped early because ordinary cases failed is finished and ends `fails`.
   - An *incomplete* run is not finished, so an older pass still decides, and `--dry` and `--list` also say a later run did not finish.
   - Where the newest finished run failed, `--dry` says it failed, never `no new run needed`.
9. **Unchanged:** `measured()`, `passed` and the summary's `measured` line stay as they are, and a person records `passed` as today. This is out of scope in E3.
10. **`--dry` exit code:** 0 when every label is right, whether or not a new run is needed.
11. **Failed or timed-out model call:** it is *no answer*, as today.
12. **Production's failed read:** unchanged, and that is intentional.
13. **Which evals:**
    - Scenarios, held-out cases and `--full` apply to what is on the list of abilities and actions (ADR 0134 §2): layout, act, seed params (#1940), style (#1642). They do not decide the judge (#1938) or the reviewer (#1941).
    - Cut `edit-1938.md` to: blocked by E2, plus one line in its body saying E2 changed the runner's commands and the body is read again before its hold is lifted.
    - Proposed edge: #1940 is blocked by E2 and no longer by #1938, since the design puts the seed's params before the judge.
    - Proposed edge: #1942 is blocked by E3 only, because #1642 is parked and would hold it, and each later eval adds its own row.
    - `case-writing` in ADR 0133 §5 stays where it is.
14. **`<select multiple>`:** refused by name, since the design covers a drop-down that holds one choice.
15. **Corrections:**
    - "16 of the 20 pages give the model 4 lines or fewer" was counted in this council by a free dry pass, not by the operator; write *a dry pass on 2026-12-31 counted*.
    - The design is approved (`approvals.md`, 2026-12-31 05:28 UTC); its header predates that.
16. **Worker rules:**
    - Task `task_d0d741ef4476`, Dispatch `ctx_56ef225356dd`, worker session `orca_session_id:66c8932e-3d1f-46ff-87ce-66ac8dad87de`, coordinator `orca_session_id:72fd4da3-29bb-4d82-ad0e-373f2d0717cc`, configured model=claude-sonnet-5-6 effort=high.
    - Do the task yourself unless the task or your settings call for subagents, and start no Orca helpers unless the task asks.
    - Contact the coordinator through `orca orchestration` (`ask` for questions, `send --type escalation` for blockers), never a local question prompt. Send no acknowledgements or thanks.
    - Do not use bare `git stash pop`, `drop` or `clear`; set work aside with a WIP commit.
    - Send `worker_done` exactly once, with a three-sentence body (what was done, what was found, what is left), then stay idle.

---

**Worker** · 2026-12-31T05:40:24

Checking two more lines in ADR 0134, then rewriting the drafts and adding E8.

---

**Worker** · 2026-12-31T05:43:06

E8 is added and most drafts are revised. Writing E2, E5 and `plan.md` now, then checking and reporting.

---

**Worker** · 2026-12-31T05:44:13

I've revised the plan and drafts in `council-out/tickets/` with all the answers, added `E8.md`, and sent the report with the new sha256 of each file. No `[NEEDS CLARIFICATION]` markers remain, and nothing was published or committed.

- **For the owner:** `plan.md` asks them to confirm E8, the script that saves the large pages, or to choose pages written by hand instead.
- **Extra wait:** E5 and E7 also need the operator's commit of `evals/pages/`, so they should stay held after E8 lands.
- **Not covered by any ticket:** `pnpm e2e:start` and the seeds keep an exported `LINGTAI_DATABASE_URL`, so from a shell that sets it they would use the real log. I noted this in `plan.md`.

---

**To the worker** · 2026-12-31T05:49:08

You are working inside Orca, a multi-agent IDE. You are a dispatched worker.
Your coordinator's Orca session ID is: orca_session_id:72fd4da3-29bb-4d82-ad0e-373f2d0717cc
Your task ID is: task_7ec3f308b7a4
Your Orca session ID is: orca_session_id:66c8932e-3d1f-46ff-87ce-66ac8dad87de
Configured model=claude-sonnet-5-6 effort=high. If asked, quote these settings without guessing.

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
  orca orchestration ask --from orca_session_id:66c8932e-3d1f-46ff-87ce-66ac8dad87de --question '<your question>'

  # Blocked, and the coordinator must act before you can continue:
  orca orchestration send --from orca_session_id:66c8932e-3d1f-46ff-87ce-66ac8dad87de --type escalation --subject 'Blocked: <reason>' --body '<details>' --task-id task_7ec3f308b7a4 --dispatch-id ctx_d4c2ad461488

  # Finish: send exactly once. --body is three sentences: what you did, what
  # you found, what is left. --outcome failed means only that you could not
  # finish (e.g. no access to the repo). Finished work is succeeded even when
  # results are bad (e.g. tests found bugs); list the problems in --body.
  # Name any file you made for the user by its full path.
  # Add --files-modified or --report-path only with real values. You are
  # done when it confirms; if it fails, follow the recovery it prints.
  orca orchestration send --from orca_session_id:66c8932e-3d1f-46ff-87ce-66ac8dad87de --type worker_done --subject '<short status>' --body '<3-sentence summary: what you did, what you found, what remains>' --task-id task_7ec3f308b7a4 --dispatch-id ctx_d4c2ad461488 --outcome succeeded

  # Optional passive progress for long runs: orca orchestration task-update --from orca_session_id:66c8932e-3d1f-46ff-87ce-66ac8dad87de --note '<status>'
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
  orca orchestration worker-start --from orca_session_id:66c8932e-3d1f-46ff-87ce-66ac8dad87de --spec "<sub-task>" --worktree current --agent <agent> --json
  # Answer a helper's question by its message ID:
  orca orchestration reply --from orca_session_id:66c8932e-3d1f-46ff-87ce-66ac8dad87de --id <message_id> --body '<answer>'
```

Wait until every helper has settled (worker_done, a failed start, stop, or
abandon) before reporting your own, and name any that failed. Nesting is
capped; your helpers may not be able to start helpers of their own.

---

=== TASK ===
raw: Ticket audit 1 found the plan blocked. The Chair's rulings, 2026-12-31. Revise the same files in place.

The full audit follows the rulings. Check each point against the code before you write it; if one is wrong, say so with the line and leave it
out. Read only outside `council-out/`; change nothing on GitHub; run no eval. Keep each body as short as it can be: put these in as rules in your
own plain words, not by pasting the audit's paragraphs. The approved design does not change.

1. **E8, accepted.** Taking away `LINGTAI_*` is not enough. The processes get a short list of allowed names, a new private home and a store
   named explicitly inside it; inherited `E2E_*` and `LINGTAI_*` and local env files decide nothing. The board listens on loopback only, on a free port,
   and the script makes sure that the listener is its own child, and that the page shows this run's seeded data, before it saves. It
   ends only its own process group. It saves all four pages or none, and none when a page still holds a path or user name of the machine (in text, attributes or
   styles), a script, an outside link, or 300 snapshot lines or fewer. Lines are counted on the cleaned page, opened again. The operator reads
   the diff before committing. Put what can be tested with fakes in *Done when*.
2. **E1, accepted.** A failed `Page.unstyled` counts as a fault of the page too, in the eval only; production is unchanged. Correct the edge that says
   otherwise. Test each of the three calls. Check what the `hidden-element` fixture really does and word its edge and test by that; both it and a hidden
   element that was found and read stay *right*.
3. **E2, split.** E2a, blocked by E1: the 20 cases move to scenario folders, the form and folder checks, paths and tests, with today's commands
   working as before. E2b, blocked by E2a: commands, `--full`, scoring, where results go. Whatever was blocked by E2 is blocked by E2b, and each ADR change
   goes with the ticket that makes it true. Choose E2a's kind label by CLAUDE.md. Add to E2b: a full run whose free dry pass meets a fault ends *incomplete* at no cost, with its reason;
   a part exits 1 on any wrong case; a summary already in the repository under that name is refused before spending, from any `LINGTAI_HOME`; the
   example line for layout reads `part: 14 of 14 right; 6 held out, not run`.
4. **E3, accepted; it corrects my answer 7.** The newest finished run is judged by today's limit, in both directions, as design §3.4 says. Where that
   differs from what the run said then, `--dry` says both. A run that stopped after its ordinary cases can never become a pass. An unreadable newest record is *never
   measured*, with no falling back to an older one. The hash is of the first request as it was sent; nothing is stripped from it. A run ended by Ctrl+C or a crash
   leaves no summary, so `--dry` and `--list` cannot mention it: say so as an edge.
5. **E5, accepted; it makes my answers 2 and 3 exact.** "The right choice" is the action, the element and, where it is used, the value. `Page.act`
   failing after that is a fault; a wrong value stays the model's error, even when `Page.act` fails. Correct the test of the four conditions: each one broken alone makes the case not right.
   Read answers with production's own reader. One click case is the title link on a card. The written integration test holds both large act pages, as cases, to over 300 lines.
   Add the README row if the README is there.
6. **E6, accepted.** Values are compared by their effect: an empty key is Enter; only `up` scrolls up; a scroll to an element ignores the value.
7. **`## Use cases`: not accepted.** These tickets have no page a person uses. CLAUDE.md gives a ticket without that section `brief`, and #1995, #1996, #1997
   and #2003 are `feature` tickets that landed that way. Keep the line in `plan.md`, with this precedent.
   **Order, accepted.** E3, E5 and E7 change the same files: E5 is also blocked by E3, and E7 by E5. Drop the prose about releasing one at a time; keep that E5
   and E7 stay held until the pages are committed.
8. **#1940 and #1642, accepted.** `paramsPrompt` is exported already (`packages/verify/src/index.ts:60`): correct the body's export clauses, after reading the issue as it is
   now. In #1642 use one scenario for its eight cases, and name E3 only where it has landed. It stays parked.
9. **The small notes**: `option.label` in E4, the literal 20 in E7's integration test, and stale line numbers in #1642 and #1940. Take those that are true.

Update `plan.md`: nine tickets, the edges, the trace of requirements, and a short list of what changed since draft 2. Check that the graph has no cycle.
Report with each file's sha256, and any ruling you did not follow with its reason.

--- THE AUDIT ---
**Blocked · approved v2 · `c3b2f0d2b`**

**Ready** E4, edits #1938 and #1942. **Fix first** E1, E2, E3, E5, E6, E7, E8, edits #1642 and #1940.

### Blocking findings and replacement text

1. **E8 cannot guarantee isolation.** Filtering inherited `LINGTAI_*` alone leaves `E2E_HOME`, host and port overrides (`e2e/env/child-env.ts:6–18`, `e2e/seeds/lib/main.ts:85–93`). The default board listens on all interfaces at 17820 (`packages/env/src/index.ts:896,1017,1108–1109`). A readiness probe could reach the operator’s board. The footer exposes the path even in an attribute (`apps/board/src/app/footer.tsx:128–130`). Add to Watch out and Done when

   > Before loading store code, give all processes a clean allowlisted environment, one fresh private home and one explicit SQLite store there (`e2e/env/init.ts:5–16`). Ignore inherited E2E and Lingtai settings. Prevent local environment files from supplying database settings. Start only the isolated board and no-conduct daemon in their own process group. Verify the child owns a fresh loopback listener before connecting. Verify this run’s seeded marker and home before sanitizing. Refuse redirects and requests outside that origin. Save only sanitized synthetic content. Test with fakes that inherited settings cannot change the store or listener and that a foreign listener, wrong marker, machine paths or identities in text, attributes or styles, active content, external references or any page under 301 snapshot lines leave all four outputs untouched. Print counts from reopened sanitized pages using AI snapshots (`playwright.ts:474`). The operator alone runs the script and inspects the diff before committing.

   Group isolation matters because `e2e/env/start.ts:33–36` signals group zero. Owner confirmation remains necessary. Handwritten pages change §3.6.

2. **E1 excludes a page fault.** `packages/verify/src/playwright.ts:461–471` fails on navigation, which `run.ts:1053–1054` swallows. #1997’s hidden fixture has a null label and retries before measurement (`run.ts:940–942,979–981`). Replace both edges and the hidden test

   > Record failed unstyled, seen and window calls in the eval, even after recovery. Test each stop. Separately test a successful hidden read and hidden-element’s absent ref. Both remain right. Production stays unchanged.

3. **E2 mixes migration and paid semantics** (`apps/cli/src/evals/layout.ts:251–290`, `run.ts:138–189,211–294`). Split the independently testable migration per `CLAUDE.md:76–79`

   > E2a after E1 moves 20 unchanged fixtures, validates scenarios and updates paths and tests under existing commands. Include the reach in Watch out. E2b after E2a owns the new commands, scoring and persistence. Redirect E2 dependents to E2b. Test that a full-run preflight page fault writes incomplete with zero cost and reason, a part exits 1 on any wrong case, and duplicate leaf names have distinct session IDs and artifacts. Refuse an existing repository result before spending, even across different homes.

4. **E3 and Chair answer 7 conflict with §3.4 if failure is immutable.** A looser limit could clear the only failure. Return this wording to the Chair

   > Report the historical verdict separately. Rejudge all-case counts under today’s limit in either direction. An ordinary-only failure can never become a pass. A corrupt newest finished record means never measured, without fallback. Hash the actual first request before retries. Keep transient data out of prompt construction, never strip it from the hash input.

5. **E5 misclassifies a wrong option on the right control** (`packages/verify/src/run.ts:685–688`, Chair 2–3). Replace fault rule and inverted “each condition” test

   > A failed act after a fully correct choice, including every used value, is a fault. A wrong value remains wrong. Test each omitted condition separately, including an unreadable first answer followed by null on an absent target. Include a PR title-link case. Use production asAct (`run.ts:263–274`, ADR 0133 §4). Require both final large snapshots over 300 lines in the written integration test. Add act’s README row if present (#1942 may land first).

6. **E6** (`playwright.ts:512–527`, `run.ts:58`). Replace value rule with “Compare effective values. An empty key reaching Page.act means Enter, only up scrolls up, and element scrolling ignores value. Test these and the corrected page-key click (`run.ts:666–669`) with fakes.”

7. **House form and ordering.** `CLAUDE.md:143–151` and `.claude/skills/write-ticket/SKILL.md:15–23` require feature use cases. Replace the blanket exemption with “Add ## Use cases before each feature’s rule, with ### headings for observable developer outcomes. If no page behavior exists, document an approved exception before omitting the section.” Replace prose serialization per `doc/skills/write-ticket/SKILL.md:28–30` with “Where files overlap, order E3 → E5 → E7 through GitHub. Keep E5/E7 held through the pages commit and release individually.”

8. **Open edits.** #1940 still requires three new exports. Replace the export clauses in Fix and Done when with “Reuse paramsPrompt. Export only paramsSchema and asParams from seed-loop.ts and through the index. No other seed-loop changes. Map seed-params to given” (`seed-loop.ts:125,142,185`, `index.ts:60`, `abilities.ts:271–284`). For #1642 replace “(E2, E3)” with “(E2, plus freshness if E3 has landed)”. Three held out cannot cover four scenarios. Propose “One property scenario covers all four examples.” Keep parked.

### Checks and notes

- GitHub confirms proposed removals, #1941 behind #1938, closed blockers and holds. Proposed graph acyclic. Preserve E4 → E5 → E6 and E8 → E5/E7.
- Chair 6’s Ctrl+C exception matches #1996. Clarify that §3.3’s unfinished summaries cover controlled stops. Crash warnings need a durable marker or an explicit exception to answer 7.
- E2’s example should read “14 of 14 right, 6 held out”. #1996 already required combining limits manually.
- E4 use option.label (`playwright.ts:39,99`). E7 update the literal 20 in `apps/cli/integration/evals-layout.test.ts:34` to 22.
- #1642’s skip and placeValue are now `run.ts:620–621,1051`. #1940’s rules and retry are `seed-loop.ts:195–197,307–345`.
- #1995’s sandbox boundary holds. Integration tests are write-only during attempts. No eval run or repository writes. Private trials unverified. Council workflow absent locally and checkpoint unavailable.

---

**Worker** · 2026-12-31T05:51:17

I've checked the audit's points against the code and they mostly hold; one last check on how the board loads local env files, then I'll rewrite the drafts.

---

**Worker** · 2026-12-31T05:53:49

My own scripted edit cut the middle out of `E5.md`, so I'm rewriting that file in full, then re-checking everything and reporting.

---

**Worker** · 2026-12-31T05:54:21

I've revised the drafts in `council-out/tickets/` to follow all nine of the Chair's rulings and sent the report with each file's sha256. Nothing on GitHub changed and no eval ran.

- **Tickets:** E2 is now two tickets, `E2a.md` (the folder move, labelled `tech-debt`) and `E2b.md` (the commands). That makes nine tickets, with no cycle in the *blocked by* graph.
- **One choice of mine:** a wrong label in a full run's free dry pass behaves as it does today, with no model call and no summary. The rulings only covered faults.
- **Extra work found:** E5 needs `asAct` exported from `packages/verify`.
- **Still open:** the owner has to decide on E8. `plan.md` also notes that `pnpm e2e:start` and the seeds keep an exported `LINGTAI_DATABASE_URL`, which no ticket covers.

---

**To the worker** · 2026-12-31T17:28:01

Produce `tickets/draft-6/` as a Ticket Planner, updating draft 5 for the owner's three new decisions, then report back to the coordinator.

1. **Setup:** You are a dispatched worker in Orca.
   - Task ID `task_0106c041cded`, Dispatch ID `ctx_bb2e853e1cd3`.
   - Your session ID is `orca_session_id:66c8932e-3d1f-46ff-87ce-66ac8dad87de`; the coordinator's is `orca_session_id:72fd4da3-29bb-4d82-ad0e-373f2d0717cc`.
   - Configured model=claude-sonnet-5-6, effort=high; quote these if asked, without guessing.
2. **Communication:** The coordinator cannot see this chat.
   - Use `orca orchestration` to ask questions (`ask`, then end your turn), report blockers (`send --type escalation`) and finish (`worker_done`, exactly once).
   - Never use local question prompts such as `AskUserQuestion`.
   - Progress mail is not needed; use `task-update --note` for progress. Answer only what agent mail asks, with no acknowledgements or thanks.
   - The `worker_done` body is three sentences: what you did, what you found, what is left. Name files made for the user by full path, and list any problems. Use `--outcome failed` only if you could not finish.
   - If waiting on CI or review, send `worker_done` and say what is pending, unless task instructions say to wait.
   - After `worker_done`, go idle with no polling. Direct user requests and new dispatches still apply.
3. **Working limits:**
   - Do only this task, yourself unless the task or agent settings call for subagents. Start no Orca helpers unless the task asks.
   - Never run a bare `git stash pop`, `drop` or `clear`; set work aside with a WIP commit, and restore your own stash entry with `git stash apply <sha>`.
   - Terminals you open close with this worker unless created with `--keep-open`.
   - Work only on files: no code, commits, GitHub changes or `pnpm evals`.
4. **Reading:** The folder is `/Volumes/Forge/workspace/lingtai/doc/council/2026-12-30-eval-partial-runs/`.
   - Read all of `tickets/draft-5/`, `results-format.md`, `doc-grading-guide.md` and `solution.md`.
   - Read the repository's `CLAUDE.md` and `.claude/skills/write-ticket` if present.
   - Read the code each changed ticket cites, at `c3b2f0d2b`.
5. **Owner's decisions since draft 5:**
   - Grading is by item, every item has a reason (`doc-grading-guide.md`), all items must pass, and there is no total score.
   - A run's result is one JSON file (`results-format.md`), replacing the Markdown summary and E3's separate record. A display comes later.
   - The result carries the prompt's hash.
6. **Output:** Write `tickets/draft-6/` as a full copy of draft 5, changing only what these decisions require.
7. **E2b:** Cover the JSON result for full runs and parts, its form, the few terminal lines made from it, and layout's grading by item.
   - Explain how layout's items give today's grades (*miss*, *false alarm*, *not found*, *wrong element*, *no answer*), so that **what passes layout does not change**.
   - If E2b is too much for one sitting, split it and say why.
8. **E3:** Its hashes become fields of the JSON file, not a second record. Keep every rule on which run decides.
9. **E5:** Cover act's five items, including `nothing else`: how a page shows that something other than the labelled effect happened, and how `--dry` proves it. Write what it cannot see.
10. **E6, E7, E8, the four edits and `plan.md`:** Change only sentences that are no longer true. #1942 links to `evals/grading.md`.
11. **ADR text in the tickets:** Update 0133 §4 (items, reasons), §7 (JSON, hash) and wherever *summary* now means the JSON.
12. **Scope:**
    - The Chair adds `evals/grading.md` to the repository directly, with no ticket; tickets cite it and do not create it.
    - Add no ticket for the display; list it in `plan.md` as later work.
    - None of these tickets builds a model grader.
13. **Problems:** If a decision cannot work with the code, or `results-format.md` is wrong or missing a field, say so with the line. Do not work around it.
14. **Finish:** Write `tickets/draft-6/changes.md` listing each changed file, what changed and why. Report the path and any open questions.

---

**Worker** · 2026-12-31T17:29:17

Inputs read. Now checking the code at `c3b2f0d2b` against what the new result form needs.

---

**Worker** · 2026-12-31T17:32:25

Code and issues checked. Next: writing draft 6, with layout's item grading split into its own ticket.

---

**Worker** · 2026-12-31T17:34:24

Draft 5 is copied to `draft-6/`. Writing the new item-grading ticket first, then rewriting E2b.

---

**Worker** · 2026-12-31T17:35:05

E2b is done. Now E3, keeping its rules on which run decides.

---

**Worker** · 2026-12-31T17:35:49

Now the four issue edits and `plan.md`.

---

**Worker** · 2026-12-31T17:37:07

Draft 6 is written and checked. Sending the completion report now.

---

**Worker** · 2026-12-31T17:37:13

Draft 6 is written and checked, and the coordinator has recorded the report. It is at `/Volumes/Forge/workspace/lingtai/doc/council/2026-12-30-eval-partial-runs/tickets/draft-6/`; `changes.md` there lists each file and why. Nothing was published or coded, and no eval was run.

- **One new ticket, E2c:** layout's grading by item is split out of E2b, which was already the largest. No layout verdict changes.
- **Unchanged:** E2a, E4, E7 and E8 are byte-for-byte draft 5.
- **Missing from `results-format.md`:** `expect` for each case and `measured` for each run. The tickets add both.
- **Wrong in `results-format.md`:** the `prompt` hash rule (line 63) does not hold for seed params, and the judge and reviewer prompts have no id at all.

Open questions:

1. **`nothing else` never fails a case on its own.** It only tells a wrong act that did something from one that did nothing. Is that what you want from it?
2. **An addition of mine in E5:** each case names one `other` control, and `--dry` clicks it to prove that `nothing else` can fail. Do you want it?
3. **What `prompt` id should seed params and the judge carry?**

Before any of these tickets is published, `evals/grading.md` has to be committed, since it is not in the repository yet.

---

**To the worker** · 2026-12-31T17:37:35

Correct the `tickets/draft-6/` tickets in place according to the rulings on the open points (task "Council evals: draft 6, rulings on your open points"), then report the path and anything that still does not fit.

1. Role and setup: you are a dispatched worker in Orca (Task ID `task_f42e12e9607d`, Dispatch ID `ctx_855c7f50251b`, your session `orca_session_id:66c8932e-3d1f-46ff-87ce-66ac8dad87de`, coordinator `orca_session_id:72fd4da3-29bb-4d82-ad0e-373f2d0717cc`). The configured settings are model=`claude-sonnet-5-6`, effort=`high`; quote them if asked.
2. Work rules:
   - Do only this task, yourself unless the task or your settings call for subagents, and start no Orca helper workers unless the task asks.
   - Don't run a bare `git stash pop`, `drop` or `clear`. Set work aside with a WIP commit, and restore your own stash entry with `git stash apply <sha>`.
   - Terminals you create close with this worker unless you add `--keep-open`.
3. Communication: the coordinator can't see this chat, so use the `orca orchestration` commands.
   - Use `ask` for questions (then end your turn), `send --type escalation` when blocked, and `task-update --note` for progress.
   - Answer only what agent mail asks, with no acknowledgements or thanks.
4. Finishing: send `worker_done` exactly once, with a three-sentence body (what you did, what you found, what is left) and full paths for any files made for the user. Then return to idle. If waiting on CI or review, send it anyway and say what is pending, unless the task says to wait.
5. Read the corrected `results-format.md` (version 2) and `doc-grading-guide.md` (version 3) again.
6. `nothing else` is no longer an item of its own, since it never fails alone. Act has four items: `answer`, `element`, `action`, `result`.
   - `result` passes only where the page shows the labelled effect and no other.
   - Its `got` lists everything the page wrote, to tell a wrong act that did something from one that did nothing.
   - A unit test with a fake page that writes the effect and one thing more proves it.
7. No `other` control in `case.json`, and `--dry` clicks nothing extra. Keep the text of what `result` cannot see.
8. `prompt` is `promptIdOf` of the entry, for seed params too. An eval on no list hashes its own wording and schema the same way; add one sentence on this in the #1938 edit.
9. `doc/glossary.md` has *Words in the evals* since `ddfa1ae1c`. E2b adds *scenario*, *part* and *full run* to that table, in the same diff.
10. Accepted: your additions `expect` and `measured`, the split of E2c, and moving "the effect was there before" to the faults.
11. Correct E5, E6, `plan.md`, `changes.md` and anything else these rulings touch.
12. Check that no ticket still says `nothing else` as an item, `summary` for the result, or a second record.

---

**Worker** · 2026-12-31T17:38:59

Writing the rulings into the tickets now, E5 and E6 first.

---

**Worker** · 2026-12-31T17:40:05

I applied all five rulings in place and sent the report. The tickets are in `/Volumes/Forge/workspace/lingtai/doc/council/2026-12-30-eval-partial-runs/tickets/draft-6/`, and `changes.md` there lists each file. Nothing was published or coded, and no eval was run.

- **Act has four items.** `result` passes only when the page shows the labelled effect and no other, and its `got` lists every line the page gained or lost. A case with a missing element expects `nothing`.
- **The extra control is gone**, and `--dry` clicks nothing more.
- **`prompt` and the glossary** are in. E2b adds *scenario*, *part* and *full run* to *Words in the evals*.
- **Also changed:** some sentences in the #1938, #1942, E1 and E2a drafts that still called the new result a summary. Where E2b and E2c describe today's Markdown file, they still say *summary*.

Two things still do not fit:

1. **The judge eval (#1938) asks for a committed result**, but E2b commits results only for abilities and actions on the list, and the design leaves that eval undecided. This needs deciding when its hold is lifted.
2. **`results-format.md`, line 65, covers only half of the seed-params problem.** The `prompt` id also stays the same when `paramsSchema` changes. The `request` hash catches that, so you are still told when a new run is needed.

`evals/grading.md` still has to be committed before any of these tickets is published.

---

**To the worker** · 2026-12-31T17:43:21

Let me look at the files.

Make draft 7 of the Council evals tickets after audit 4, working as a dispatched Orca worker and reporting back to the coordinator.

1. **Role and IDs**
   - You are a dispatched worker in Orca, a multi-agent IDE.
   - Coordinator session: `orca_session_id:72fd4da3-29bb-4d82-ad0e-373f2d0717cc`
   - Your session: `orca_session_id:66c8932e-3d1f-46ff-87ce-66ac8dad87de`
   - Task: `task_e5e8f48c3004`; dispatch: `ctx_915a58dc00a4`
   - Configured `model=claude-sonnet-5-6 effort=high`; if asked, quote these without guessing.
2. **Communication**
   - The coordinator can't see this chat. Use `orca orchestration` commands to `ask`, report a blocker (`send --type escalation`), and finish with exactly one `worker_done`. Use `--from` with your session ID.
   - After `ask`, end your turn and Orca will wake you with the answer. Never use a local question prompt such as AskUserQuestion.
   - No progress mail is needed unless the task asks; use `task-update --note` for progress. A status to the coordinator without `--item` is recorded passively and doesn't wake it.
   - When answering agent mail, answer only what it asks. No acknowledgements or thanks; write plain sentences.
   - Single-quote `--body`, `--subject`, `--question` and `--note`. Follow the shell-specific escaping rules, using `--body-file` or `--note-file` where needed.
3. **Work rules**
   - Do only this task, yourself unless the task or your settings call for subagents. Start no Orca helpers unless the task asks.
   - If helpers are requested, use `worker-start`, answer them with `reply`, wait until all have settled, and name any that failed.
   - Never run a bare `git stash pop`, `drop` or `clear`, since worktrees share one stash. Set work aside with a WIP commit; restore your own stash entry with `git stash apply <sha>`.
   - Terminals you open close with this worker; add `--keep-open` for ones the user keeps.
   - If only CI or review is pending, send `worker_done` and say what is pending, unless the task says to wait.
4. **Finishing**
   - The `worker_done` body is three sentences: what you did, what you found, what is left. Include `--task-id`, `--dispatch-id` and `--outcome`.
   - `failed` only means you couldn't finish; finished work with bad results is `succeeded`, with problems listed.
   - Give full paths for files made for the user. Add `--files-modified` or `--report-path` only with real values. If sending fails, follow the printed recovery.
   - Then go idle: no other work, no sleep/poll loop, no repeated `check`. Direct user requests and new dispatches are still handled.
5. **Task: draft 7**
   - Copy `tickets/draft-6/` to `tickets/draft-7/` and change only the copy.
   - The audit is `tickets/audit-4.md`; all four blocking findings are accepted. Check each against the code first. Where one is wrong, say so and leave the text.
6. **Finding 1, E2c**
   - Change `answer` and `element` as the audit says.
   - `namedLabelled` is used unchanged, so a window case with a right A and an extra, different B stays right.
   - *not found* is decided before any other mismatch.
   - Test both window cases and a wrong A with a missing B.
7. **Finding 2, E2b**
   - No Markdown *result*. `prompt.md` for a part and `prompt.snapshot.md` for a full run stay, where a first prompt was sent.
   - A failed dry pass in an accepted part or full run saves *incomplete* in that run's usual place, with zero cost, no grades and the reason. `--dry` alone writes nothing.
   - A failed write to the repository saves *incomplete* locally. A failed prompt write is *incomplete*.
   - The ban on home paths and session ids covers every field, including `modelReason`.
   - A held-out case's values never reach the screen, whether through progress lines or `why`.
8. **Finding 3, E5**
   - Include the four steps for an element that is not there, exactly one `Page.act` for `action` to pass where it is there, and a script fault that overrides any grade.
   - For script errors, take the simplest thing that works: each act page's own script writes a fixed marker line on `error` and `unhandledrejection`, the eval reads it as a fault, and code refuses a page without that handler before any paid call.
   - If that misses a case the audit means, say which, and only then add to `Page`.
   - Test a handler that writes the right line and then throws.
9. **Finding 4, Edit #1938**
   - Use the audit's sentence in place of mine; its unit tests use a fake file system.
10. **Notes (you may edit these two files)**
    - `doc-grading-guide.md`: mark the comparison view and model grading as future work, and say three runs for finished cases only.
    - `results-format.md`: no `expect` for act, say no Markdown *result*, and distinguish the commit the run started from and the later commit that holds the snapshot.
11. **E3:** say that a finished result without hashes counts as *never measured*, if it doesn't already.
12. **Deliverable:** end with `tickets/draft-7/changes.md` listing each finding, the file and what you wrote. Report the path and anything you didn't take.

---

**Worker** · 2026-12-31T17:46:57

Draft 7's edits are written; I'm now re-reading them against the code and writing `changes.md`.

---

**Worker** · 2026-12-31T17:47:33

Draft 6 matches its recorded hashes; the only two mismatches are the note files I was told to edit. Sending the report now.

---

**Worker** · 2026-12-31T17:47:39

Draft 7 is written, and I've sent the report. All four blocking findings held against the code at `c3b2f0d2b`, and I applied all of them. I took nothing out of the audit; E3 is unchanged because it already had the missing-hashes rule.

The changes are listed in `/Volumes/Forge/workspace/lingtai/doc/council/2026-12-30-eval-partial-runs/tickets/draft-7/changes.md`.

**The script marker** covers the audit's case of a handler that writes the right line and then throws, so I added nothing to `Page`. It can't see a script that fails after the last time the eval reads the page text.

**Choices I made beyond the audit's wording** (the report to the coordinator named only the first as an addition):
- The run folder is taken before the dry pass, so a failed dry pass can't overwrite another run's result.
- `--dry` also hides a held-out case's values, so you open `case.json` to mend a label.
- In the #1938 edit, I dropped my "read this body again" sentence because the audit's replacement already says it.

The #1938 edit still asks for a committed result, and its changes to `--dry` and the snapshot aren't settled. The new sentence says to reconcile both before the hold is lifted.

---

**To the worker** · 2026-12-31T17:56:38

Write draft 9 of the Council evals tickets so that every run ends by saying whether things got better or worse since an earlier one.

1. Copy `tickets/draft-8/` to `tickets/draft-9/` and change only the copy. Draft 8 is draft 7 with one race closed in E2b (see its `changes.md`).
2. The owner asks that every run ends with a comparison: after some rounds of changing a prompt, is it better or worse? Draft 8 left this as later work. Data and display stay separate: the comparison is counted from the result files and never stored.
3. New ticket E9, `feature`, blocked by E3: *each run says what got better and what got worse since the one before*.
4. After a paid run, part or full, the screen shows:
   - the run it is compared with and both prompt hashes
   - one word: *better*, *worse*, *mixed*, *same* or *cannot compare*
   - the cases newly wrong (with failed items), newly right and still wrong
   - for each item, the count before and now
   - cost and time before and now
5. Meaning of the word:
   - *worse*: at least one comparable case newly wrong and none newly right
   - *better*: the reverse
   - *mixed*: both
   - *same*: neither
   - Cost, time and how many of the three runs were right are shown but never decide the word.
6. What can be compared:
   - Only the same case: same step, expected result, labels, held-out mark and page.
   - The page needs a field: E3 adds `page`, a hash of the page's file, beside `request` and `case`.
   - Say how many cases were left out and why.
   - Another `grader`: *cannot compare*. Another model: compared, and this is said first.
7. The default earlier run is the newest finished one of that ability, part or full, that has a comparable case. `--against <run>` names another, such as the one from before a set of changes. Decide how results in the repository and in `LINGTAI_HOME` are both found, and what a full run may be compared with.
8. `pnpm evals --history <ability>`: one line for each earlier run, newest last, showing time, part or full, prompt hash, model, right of total, and the word against the line before. It is free and writes nothing.
9. A held-out case shows name and failed items only, as everywhere.
10. The ticket must say that one case changing is weak evidence: three runs of a few cases can differ by chance.
11. A comparison never changes a verdict or an exit code. No Markdown, no HTML. If the command is better shaped another way, say why.
12. `plan.md`: eleven tickets, the edge, and the later-work line. #1942's edit: how to read the comparison.
13. `doc-grading-guide.md`: change its *future work* line about the view only where it is no longer true.
14. End with `tickets/draft-9/changes.md`. Report the path and open points.

---

**Worker** · 2026-12-31T17:59:24

E9 is drafted and the related edits to E3, E2b, the plan, #1942 and the guide are in; I'm now checking them and writing `changes.md`.

---

**Worker** · 2026-12-31T17:59:46

E9 on disk is as I wrote it. Draft 8 still matches its hashes; the one mismatch is the grading guide, which I was told to edit. Sending the report.

---

**Worker** · 2026-12-31T17:59:52

Draft 9 is written, and I've sent the report. Draft 8 is unchanged, and nothing was published or run.

It adds **E9** (`E9.md`, blocked by E3): each paid run ends with *better*, *worse*, *mixed*, *same* or *cannot compare*, plus `--against` and `--history`. E3 now also writes a hash of each case's page, and E2b, the #1942 edit, `plan.md` and the grading guide follow from that. Everything is listed in `/Volumes/Forge/workspace/lingtai/doc/council/2026-12-30-eval-partial-runs/tickets/draft-9/changes.md`.

**One line you didn't ask for:** a full run can be compared with a part, over the cases they share. A part has no held-out cases, so the screen then also names the last full run for you to pass to `--against`.

Open points for you:
1. **A style-only change to a layout page:** E9 leaves the case out as changed, while E3 still says no new run is needed. I'd add the page hash to E3's "run again" rows.
2. **Seeing a comparison again costs a paid run**, because `--against` only works on one. A free `--compare <ability> <before> [<after>]` would print it from the two saved files. I'd add it, but it isn't in the ticket.
3. **`--history` can show a different word** than the run printed, because it compares with the line before, as you asked.
4. **E5 and E9 both change `run.ts`** and both unblock after E3. I added no dependency between them.

---

**To the worker** · 2026-12-31T18:17:52

The intent is to have a dispatched Orca worker produce draft 10 of the Council evals tickets by checking the audit's findings on draft 9 against the code and applying the Chair's rulings.

1. **Worker settings:** Orca worker in a multi-agent IDE, configured `model=claude-sonnet-5-6 effort=high` (quote these if asked, without guessing).
   - Task ID: `task_580f1f1a3d96`
   - Dispatch ID: `ctx_93e2fcba0641`
   - Own session ID: `orca_session_id:66c8932e-3d1f-46ff-87ce-66ac8dad87de`
   - Coordinator session ID: `orca_session_id:72fd4da3-29bb-4d82-ad0e-373f2d0717cc`
2. **Communication:** The coordinator cannot see the chat.
   - Use `orca orchestration` commands to ask (`ask`, then end the turn), report a blocker (`send --type escalation`), or record optional progress (`task-update --note`). Never use a local question prompt.
   - Finish with exactly one `send --type worker_done` with `--outcome succeeded` (`failed` only if unable to finish). The body is three sentences (what was done, what was found, what is left) and gives the full path of any file made for the user. If waiting on CI or review, send it then and say what is pending.
   - Answer only what agent mail asks, with no acknowledgements or thanks.
   - After `worker_done`, go idle with no polling. A direct user request or a new Dispatch is handled as new work.
3. **Working limits:** Do only this task, without helpers unless asked. Set work aside with a WIP commit; never run a bare `git stash pop`, `drop` or `clear`, and restore your own entry with `git stash apply <sha>`. Terminals you create close with the worker unless opened with `--keep-open`.
4. **Deliverable:** Copy `tickets/draft-9/` to `tickets/draft-10/` and change only the copy. Check each finding against the code first; where one does not hold, say so with file and line and leave the text.
5. **Finding 1** (Chair: accept both parts, if they hold). E2b prevents replacement; the losing result survives locally if fallback succeeds, though E9 hides it behind the repository name. Direct wx can leave truncated JSON on interruption or failed write, concealing an older pass from E3.
   - Replace the wx instruction with "Write complete JSON to a unique sibling temporary file, then link it exclusively into place. Ignore temporary files. Keep the local fallback. Test interrupted and competing writes." See `apps/cli/src/doc-images.ts:212-245`.
   - Add "Give each invocation a unique runStamp component." Same-minute concurrent calls otherwise reuse session IDs (`apps/cli/src/evals/run.ts:256`, `apps/cli/src/verify.ts:132`, `packages/agent/src/claude-code.ts:92-99`).
6. **Finding 2** (Chair: accept). E9's word is sound over matched case booleans only; a false alarm becoming a wrong element can mean *same* while losing a pass (`score.ts:26-43`). Models and exact requests can differ (`packages/verify/src/abilities.ts:70-80,319-323`).
   - Cut "it is chance or a change to the code".
   - Replace conflicting selection and counting rules with "Scan older finished results newest first, naming and skipping unreadable files. Stop at a different grader. Otherwise skip zero overlap, including changed pages. If exhausted, distinguish no earlier run from no overlap. Pair equal case and page hashes first, requiring equal names for repeated keys on either side. Pair remaining same names once for exclusions, in priority order no hashes, case changed, page changed. Count each leftover once on its own side."
   - Test these combinations and a rename that reuses an old name.
   - Also, so *same* cannot hide a lost pass: where both runs are full, E9 prints both verdicts beside the word, and a case still wrong whose kind of mistake changed (false alarm, miss, another element) says then and now. The word itself keeps its rule.
7. **Held-out cases:** The audit says to replace the held-out acceptance line with "For held-out cases show only names and failed items. Never echo parse errors containing file text, including in history or --against refusals." (The proposed fields otherwise expose no held-out values.)
   - Chair: a held-out case shows its name and failed items only. Drop runs right of three for it, and make the example, the text and *Done when* agree.
8. **Finding 3** (Chair: accept). E3 follows the approved rule but can preserve a false pass.
   - In `evals/layout/cases/hidden-element/page.html:1-4`, first Board/null triggers retry; retry Board/Cancel can start passing after CSS aligns Cancel, changing right to miss. Dry returns null for B twice (`packages/verify/src/run.ts:940-945,1010-1013`, `apps/cli/src/evals/layout.ts:169-180,201-216`). Act's labelled dry path checks the expected effect but misses changed wrong-control handlers, including one that now throws.
   - The audit asks to return to the Chair for approval of "For page cases include page in freshness alongside request and case. Test unchanged requests with changed pages."
   - Chair: `page` joins `request` and `case` in what needs a new full run; the table, *The three fields*, the tests, E9 and #1942's edit follow. This changes a rule of the approved design (version 2: only what the model sees of a page counts), so mark it in `plan.md` as a change the owner must approve with publication.
9. **Finding 4** (Chair: accept). E9 is landable and dependencies are acyclic. Add "When history's preceding line is unreadable, print cannot compare. Show the compared count alongside each word." Keep history's distinct baseline explicit. Omitting free comparison is reasonable.
10. **Audit limitation:** No eval or GitHub access.
11. **Open points:** Open point 1 is settled by finding 3; open points 2 to 4 stay as they are.
12. **Finishing:** Keep E9 short, replacing rules rather than piling new ones on old. End with `tickets/draft-10/changes.md` covering each finding, what was checked and what changed. Report the path and anything not taken.

---

**Worker** · 2026-12-31T18:20:41

Draft 10's edits and `changes.md` are written. I'm confirming draft 9 is untouched, then sending the report.

---

**Worker** · 2026-12-31T18:20:48

Draft 10 is written, and I've sent the report. All four audit findings held against the code and are applied, and I took nothing out. Draft 9 is unchanged, and nothing was published or run.

The changes are listed in `/Volumes/Forge/workspace/lingtai/doc/council/2026-12-30-eval-partial-runs/tickets/draft-10/changes.md`.

**Needs your approval with publication:** a changed page file now requires a new full run. The approved design counts only what the model sees of a page, so `plan.md` marks this as a change to it.

**Two additions your rulings needed:**
- Each run in a result now stores its grade word (such as *false alarm* or *wrong element*), so E9 can say how a mistake changed without copying E2c's grade table.
- The rule against printing parser errors also covers `case.json`, whose parser message `layout.ts:50` prints today, held-out cases included.

`results-format.md` sits outside the draft and I didn't edit it, so it lists neither the page hash nor the grade. No auditor has read draft 10 yet.

