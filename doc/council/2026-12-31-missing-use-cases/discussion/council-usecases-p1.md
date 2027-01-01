# council-usecases-p1

Source: the worker's saved chat `569d1a30-5911-4dde-ae84-09e810d6181f` on this Mac, whole. Visible text only: no reasoning, tool calls or tool output.

---

**To the worker** · 2026-12-31T07:19:23

Intent: a dispatched worker is to write one blind-review design proposal for how Lingtai handles a `feature` ticket with no `## Use cases`, then report it to the coordinator.

1. **IDs and settings**
   - Coordinator: `orca_session_id:72fd4da3-29bb-4d82-ad0e-373f2d0717cc`
   - Worker: `orca_session_id:a26128cc-733a-4d45-937f-5ee14e332b84`
   - Task: `task_42e7d0678988`; dispatch: `ctx_b7c9ef328951`
   - Settings, quoted without guessing if asked: `model=claude-sonnet-5-6 effort=high`
2. **Reporting**
   - Use `orca orchestration ask` for questions (then end the turn), `send --type escalation` for blockers, and one `send --type worker_done` to finish, with `--outcome succeeded` unless the work could not be finished.
   - Progress mail isn't needed; `task-update --note` is optional. Don't send acknowledgements or thanks.
   - After `worker_done`, go idle without polling. A direct user request is still handled.
3. **Working limits**
   - Do only this task and start no helper workers or other agents.
   - Read only: no edits, commits, pushes, issues, ADR or config changes, evals, model calls or installs. Never run a bare `git stash pop`, `drop` or `clear`.
   - Don't read other proposals, meeting files, chats or worktrees, and don't ask the owner; put open questions in the proposal.
   - Follow `CLAUDE.md` and `doc/council/workflow.md`; cite evidence, separate facts from assumptions, and invent nothing.
   - The evidence is at `c3b2f0d2ba982dd8ddf37812555808a90f241aac`; if `HEAD` differs, use `git show` and say so.
4. **Role:** senior technical product strategist. Identify the real user problem, propose a complete minimal design, and show alternatives, operator effects, failure behavior and verification.
5. **Settled by the owner**
   - A person may write a `feature` ticket without `## Use cases`.
   - If Lingtai can list claims from its text, a red result after the fix rounds goes to a person. Kind `bug` and a person's own label work as today.
   - Derived content appears only on the board's ticket page, marked as derived. Only the owner's answers go into the GitHub body.
   - Lingtai asks only when the ticket is too thin to say what is right, or two readings give different results.
   - This is built with step 6 of ADR 0134's order of work. Before that, a small separate ticket only loosens the `CLAUDE.md` rule.
6. **Questions the design must answer**
   1. When and by what is `spec` or `brief` decided, and what do the label, events and board show before and after?
   2. What makes a ticket "too thin", how does this fit ADR 0134 §3 and §4, and what about a ticket with nothing to check on a page?
   3. What does the ticket page show, and how does a person correct it?
   4. What happens on a new attempt, an edited body, or an unclear or missing answer?
   5. Which words change in ADR 0132, ADR 0134, `CLAUDE.md` and the `write-ticket` skill?
   6. How is claim correctness measured within ADR 0134 §7, preferably without a new kind of eval?
7. **Evidence to verify**
   - Mode selection is at `packages/conductor/src/labels.ts:95-120`.
   - See also `doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md:296-301`, `packages/actions/src/acceptance-action.ts:299-300`, `ASKING_BLOCK` in `packages/actions/src/agent-action.ts`, `doc/decisions/0118-a-hold-explains-itself.md:18` and `:254`, `LINGTAI_HOME/lingtai/recipe.yml:123-128`, and `CLAUDE.md:143`.
   - ADR 0134 is proposed and not built (`:139-150`, `:181-184`, `:232-234`, `:248-263`).
   - Of the 40 newest `feature` issues, 7 have the section and 33 don't.
8. **Deliverable:** anonymous plain-English Markdown, at most about 1,200 words, preferring the smallest change to ADR 0134, with these sections:
   1. Problem, facts, assumptions, missing evidence
   2. Design and answers, with reasons and refused alternatives
   3. Case table
   4. Failures, edge cases and tests
   5. Smallest order of work and exact document wording
   6. Costs, limits, first cuts and owner decisions
   7. Fit with architecture and ADRs, scale, complexity and security
9. **Delivery:** send the complete proposal as the `worker_done` body using a body file, and repeat it as the last chat message.

To be confirmed
- The CLI instructions say the `worker_done` body is three sentences, but the task says it must be the whole proposal.
- The shared prompt says to write at the allocated meeting path and report it, but no path is given.

---

**Worker** · 2026-12-31T07:19:58

Still reading the evidence: next I'm checking where the `spec`/`brief` label is actually applied at `admit` and how `design` asks its questions.

---

**Worker** · 2026-12-31T07:23:15

The draft is written and the worktree is untouched, but at about 1,700 words it's well over the limit, so I'm cutting it down before sending.

---

**Worker** · 2026-12-31T07:24:18

# A ticket with no use cases is held to its claims

## 1. Problem, facts, assumptions, missing evidence

**Problem.** A person's `feature` ticket without `## Use cases` is `brief`, so a failed acceptance lands anyway. Success: no format demanded, stated wants binding, few questions, inventions marked.

**Facts** (`HEAD` is `c3b2f0d2b`):
- No section means `brief` (`packages/conductor/src/labels.ts:115-119`).
- ADR 0134, not built, lists claims from what such a ticket "says it wants" (`0134:143-145`) and lets an unlistable one go on (`:232-234`). It gives no mode.
- Under 0134 a missing seed stops neither mode (0132 §7): only red differs.
- The mode label is added at `admit`, never removed, and a later `admit` cannot tell it from a person's (`AcceptanceModeDecided`, `packages/domain/src/events.ts`).
- Today `build` accepts "no cases" only for `brief` (`packages/actions/src/verify-action.ts:396-397`).
- 7 of the 40 newest `feature` issues have the section. No open issue here wears `lingtai:brief`.

**Corrections.** The design prompt's "not a question in itself" concerns a missing `## Edges`, not use cases. `doc/council/workflow.md` is absent at this commit.

**Assumption.** 0134's claims are the "derived use cases".

**Missing.** No log evidence on derived claims. The trial's #1992 and #1852 had the section. How many of the 33 change a page, and listing cost, are unknown.

## 2. The design

**In brief:** kind `bug` is `brief`; every other ticket is `spec`. The claims `design` lists are what holds it; with none, the page says *not accepted*.

**1. Mode.** Decided at `admit`, as now: person's label, else `bug` → `brief`, else `spec`. Without the section, the label is `lingtai:spec`, the event `AcceptanceModeDecided {mode: spec, by: rule, reason: no-use-cases}`, and the board reads "Acceptance is spec, by the rule". After `design`, 0134's claims event, with a new `derived` flag, shows the claims or *not accepted*; the mode stays.
*Reason:* red needs a case, and a case needs a claim, so nothing is decided twice. *Refused:* deciding after `design`, because turning `brief` into `spec` means removing a label. *Cost:* `spec` no longer implies a check ran.

**2. Too thin.** The ticket asks for something a person would see, and none of its words say **what they should see**; or only *appearance* could check it. Step 1 quotes the visible request and marks which claims state its result; code asks when none does.

Not too thin:
- nothing to see on a page: empty list with a reason, *not accepted: nothing could be tested*;
- an ability is off: *cannot be tested*, Lingtai's gap;
- listing failed twice: goes on, *not accepted*.

So 0134 §3 covers a failed listing, §4 a hole found. Two readings stay as in §4. All questions share one wait; a thin one always offers *there is nothing to check on a page*. *Refused:* asking because the section is missing.

**3. The page.** The *Use cases* tab, from `design` on, headed *Derived by Lingtai: this ticket has no Use cases section*: each claim with its quoted words and state, then the cases, assumptions and answers.
To correct one, a person writes into the ticket: edit the issue, or on a red check use *Write it into the body & start a new attempt*. Anything that leaves the text alone keeps the wrong claim; the page says so. *Refused:* an edit button per claim, a second source of truth.

**4. Later events.**
- New attempt, same text: claims and assumptions are reused.
- Edited body or answer: listed afresh. A running attempt keeps its claims.
- Unclear answer: if the hole remains, ask again, naming it. The `personAsks` bound ends with a person, never a guess.
- No answer: the wait stays open.

**5. Wording:** see section 5.

**6. Measurement.** In 0134 §7's *writing* eval, add about 12 tickets without the section, a third held out: clear, thin, nothing on a page, two readings, a doubt the words settle, and documentation or command-line work. A person writes the expected facts and their source words. Code fails a missing fact, an extra claim or a wrong question; step 3's slots check expected values. Three runs must pass. Corrections made in real use become cases. *Refused:* a model judging claims.

## 3. The cases

"Questions" means the thin and two-readings tests; "—" means either.

| Kind | Section | Claims | Person's label | Mode | Asked | Red |
|---|---|---|---|---|---|---|
| bug | — | found | none | brief | questions | lands, *not passed* |
| other | yes | found | none | spec | questions | to a person |
| other | none | found | none | **spec (new)** | questions | to a person |
| other | — | thin | none | spec | what should be seen | once answered, to a person |
| any | — | none on a page | none | by kind | nothing | none possible |
| any | — | none testable | none | by kind | nothing for an off ability | none possible |
| any | — | listing failed | none | by kind | nothing | none possible |
| any | — | found | spec | spec | questions | to a person |
| any | — | found | brief | brief | questions | lands, *not passed* |

## 4. Failure and edge cases

| Case and rule | Test |
|---|---|
| `spec` with no cases must pass as *not accepted*, never *passed*; today it fails | unit, `verify` |
| A quote that is absent, or from `## Out of scope` or `## Related`, refuses the claim | unit |
| A claim saying more than its quote escapes code | eval; quote shown |
| An old `lingtai:brief` label stays until a person removes it | unit, mode rule |
| Same text on a new attempt calls no model | unit |
| A new attempt from the home card writes recommended answers into the body (0118 §6) | existing |

## 5. Order of work and exact words

**Now, one small ticket.** In `CLAUDE.md` and `.claude/skills/write-ticket/SKILL.md`, "A `feature` ticket carries" becomes "A `feature` ticket may carry", then add: "An agent writing a ticket writes the section; a person need not, and its absence is not an error." The `brief` sentence stays, being still true. Also fix the skill's stale "at `design`" to "at `implement`".

**With step 6**, once the eval passes: claims with the quote rule, thin test and flag; `labels.ts:118` `brief` → `spec`; `verify` reads the claims result; the page. Words:

- **0132 §8, `CLAUDE.md`, the skill:** "kind `bug`, or no `## Use cases` section, is `brief`; anything else is `spec`" → "kind `bug` is `brief`; anything else is `spec`, with or without a `## Use cases` section".
- **0132:** delete "the cases agent may write no cases and say why" and, under *Not built yet*, "refusing to claim a `spec` ticket that has no use cases (it needs 0.18's drafting page)".
- **0134 §3, add:** "With no `## Use cases`, a claim may quote the title or any part of the body but `## Out of scope` and `## Related`; the list is marked *derived*. An answer in the body may always be quoted. Claims do not change the mode. For derived claims the PR gives counts, not text."
- **0134 §4:** replace the *appearance* bullet with "A ticket is too thin where it asks for something a person would see and none of its words say what they should see, or only *appearance* could check it. It is asked, and *there is nothing to check on a page* is always an answer."
- **0134 §4:** "on the ticket's page and in the PR" → "on the ticket's page; the PR shows it too unless the claims are derived, when it gives the count".
- **Also:** 0118 §2's tab appears "where an attempt has claims or results"; `doc/acceptance.md`, `doc/tickets.md` and their Chinese pages take the new rule.

## 6. Costs, limits, cuts, decisions

**Cost:** no model call beyond 0134's; wrong derived claims will cost fix rounds and waits.
**Limits:** a wrong claim that passes lands unless someone looks. Nothing happens where acceptance is off.
**Cut first:** claims shown before results, then PR counts.

**Open decisions for the owner**
1. "Board only" conflicts with 0134's "and the PR". I followed "board only", but a GitHub reader may not reach the board. Should the PR show the text, marked derived?
2. The rule also covers `tech-debt` and `documentation`. Is that meant?
3. A recommended answer can become ticket text unread. Accept that for thin tickets?

## 7. Fit

- **Architecture and ADRs:** no new process, writer, projection or event type beyond 0134's; one field. It amends 0132 §8 and 0134 §3–4.
- **Scale:** N/A. **Needless complexity:** removes one condition.
- **Security:** derived text comes from the ticket, so render it as plain text.

