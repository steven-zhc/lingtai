# Solution: issue #938, estimate a ticket's size before it is claimed

**Version 1, draft for independent review. Not approved.** Code claims are at `edc5e24075b11b7a4523d710a7fc2aa0f143163d`. Log figures were read on 2026-12-30.

## 1. Recommendation

1. **Do not build a pre-claim estimate, warning or stop now.** The statistics we can compute from history miss the tickets that needed a split and flag many that did not.
2. **Add one short sizing passage to CLAUDE.md**, for whoever writes a ticket.
3. **Keep #938 open for one offline test**, with a spending cap and a pass rule fixed first. It asks whether an agent that reads the ticket and the code can see what the statistics cannot. If it fails, close #938. If it passes, that opens a new design decision. It does not switch anything on.

Nothing in the scheduler, the event log, the recipe or the board changes.

## 2. Problem, evidence and scope

#938 asks Lingtai to judge, before a ticket is claimed, whether it is too big, and to propose a split. The money is spent before today's checks can fire: the review size check runs on the finished diff (`packages/actions/src/agent-action.ts:1056-1073`).

**Facts from the log**

| Fact | Figure |
|---|---|
| Finished tickets | 1,350 (1,330 landed, 20 closed), $9,648 |
| Stopped because the diff was too large to review | 4: two real (#1118 $8.55, #1242 $16.00), one measurement bug (#892), one of renames (#1723) |
| Stopped at the run's turn limit | 1 |
| Ran out of fix rounds, attempts or redos | 20; the 18 finished ones cost $732, 7.6% of spend |
| Automatic split after a too-large diff | never ran |
| Wait for a person, once one is needed | median 0.95 h, 90th percentile 10.1 h |

**How well history predicts**, using only what was known before each claim:

- For the most expensive tenth, regression got 18 of 63 flags right. For the largest tenth, 26 of 63.
- It ranked #1118 at the 39th percentile for size and #1242 at the 59th. It would have passed both.
- For tickets that ran out of rounds, the best method found 8 of 13 by flagging 127 tickets.

**What the statistics could not read.** #1118's body, as recorded at its claim, said "expect to use the split rule" and named the seam. It was claimed whole, and a person later split it along that seam. #1242's body said more than 45 test files were affected. This is two cases seen in hindsight. It shows a reader might do better, not that one would.

**In scope:** whether to estimate, what to do instead, and how to settle what is unknown. **Out of scope:** changing the split after a too-large diff, review limits, budgets, and two documentation mismatches found on the way (section 7).

## 3. Alternatives

| Option | For | Against | Result |
|---|---|---|---|
| Statistic with a stop | Cheap to compute | Misses both real cases; each wrong stop waits for a person | Rejected |
| Statistic shown as a warning | Stops nothing | Same weak signal, still takes attention | Rejected |
| Agent judgement before each claim | Can read breadth and seams | Accuracy never measured; a cost on every ticket | Not before the test |
| Size note from the design agent | That call is already paid for, and it reads the code | Runs after the claim; its text goes to the implementer; changes a live prompt | Second step, if the test passes |
| Guidance only, close #938 now | Almost free | Records an unmeasured question as settled | Rejected as the whole answer; good fallback |
| Do nothing | Free | Leaves a known gap in the ticket-writing rules | Rejected |
| **Guidance plus one offline test** | Bounded, touches nothing live, answers the open question | Costs up to $60 and some of the owner's time; small sample | **Selected** |

## 4. Selected design

### 4.1 Sizing passage

Add to "Opening an issue" in CLAUDE.md, and nowhere else. The local ticket-writing skill already defers to that file (`.claude/skills/write-ticket/SKILL.md:11`). Proposed text:

> **Size it before you file it.** A ticket is one decision a reviewer can accept or refuse on its own. If two parts could each land and be useful alone, file two tickets. One change made in many places, such as a rename or a removal, can still be one decision: say how many places, and where you would cut it. If you already expect to cut it, cut it now. #1118 said it would need its split rule, was claimed whole, and was split only after the work was paid for.

It is advice. No check enforces it, and it sets no line or file count.

### 4.2 Offline test

**Question.** Given only the ticket as claimed and the code of that moment, does an agent say "split this, here" for the tickets where a split would have made sense, and stay quiet on the rest?

**Cases, 61 calls at most**

- 19 tickets that ran out of rounds. The twentieth, #1722, has no run recorded for its first claim, so its starting commit is unknown.
- 40 controls that landed without running out: 30 drawn at random and 10 at random from those above 1,306 changed lines. Tickets that came out of an earlier split are excluded, because their text says so.
- #1118 and #1242, reported separately and not scored. The Council has studied them, so they cannot test anything fairly.

**Sequence**

1. Freeze the case list, the prompt, the model and the pass rule in one file, and record its digest.
2. The owner labels the 19 cases: could this work have landed as two or more independent tickets, and where is the cut? The sheet shows the ticket text and the latest diff, never an agent's answer. Label five first and see how long it takes.
3. **Early stop:** if fewer than 6 of the 19 are labelled separable, stop. There is too little to catch. Close #938. No model money has been spent.
4. Run one call per case. The agent gets the body from the first `TicketClaimed` and an export of the code at that run's `baseSha`, with no Git history and no network. It answers `fine`, `split` with the cut, `clarify the text`, or `cannot tell`.
5. Score, write a one-page report, and bring it to the owner.

**Pass rule, both needed**

- It says `split` for at least half of the tickets labelled separable, with a cut the owner accepts.
- It says `split` for at most 4 of the 40 controls.

Anything else closes #938, including a run that reaches its cap before finishing. `Cannot tell` counts as not caught.

**Limits on the run**

- Hard cap of $60. Design's median of $0.87 a call gives about $53 for 61 calls, so the cap is an estimate with little room.
- A throwaway script kept out of the product. It reads the log in a read-only transaction and writes only its report.
- A missing body or a commit that cannot be fetched drops the case. Replace a dropped control by the next random draw. Never use today's text or code instead.

### 4.3 What stays true

- Claim, queue order and `ticket_report` are unchanged. No event, projection, recipe field or migration is added.
- The split after a too-large diff keeps its owner and its limit of one (`packages/domain/src/failure/respond.ts:593`, `packages/conductor/src/split-ticket.ts:229-244`).
- No ADR changes. ADR 0133, still marked proposed, would cap an evaluation run at $5 (`doc/decisions/0133-a-prompt-is-measured-by-evals.md:103`). This test is larger, so it needs the owner's own approval of its budget.

## 5. Why this one

- **A stop needs a signal, and there is none yet.** For tickets that ran out of rounds, the best method raised 127 flags, and 119 of them were on tickets that did not.
- **Closing now would overstate what we know.** Only statistics were measured. All three reviewers, working separately, asked for the offline test before closing.
- **The test can end the question cheaply.** Its first gate costs no model money, and every unclear result closes the issue.
- **Guidance alone is not enough.** #1118's author had already seen the split. Only the last sentence of the new passage speaks to that case.

## 6. Reviews

Three proposals, reviewed without author names. Scores are out of 5 on the shared rubric.

| Proposal | Reviewer 1 | Reviewer 2 | Reviewer 3 |
|---|---|---|---|
| A: guidance, no gate, 90-day look back | 4.65 | not assigned | 4.35 |
| B: guidance, close #938 now, numeric triggers | 3.30 | 4.00 | 3.65 |
| C: guidance for wide changes, monthly audit | not assigned | 4.45 | 4.15 |

Averages do not compare fairly, because reviewers saw different sets. The choice rests on the findings.

| Finding | What was done |
|---|---|
| **Blocker, all three, on B:** closure is presented as proven, but only statistics were measured | Accepted. #938 stays open until the test |
| B's $0.018 per ticket and 0.59% leave out tickets that ran out of rounds and mix cost types | Accepted. Neither figure is used |
| B's "15 or more paths" is fitted to two cases | Accepted. No number in the guidance |
| A's 90-day and C's monthly look back expect too few events to show anything | Accepted. Both dropped |
| A treats evaluations as not built; a runner exists, for `layout` only | Accepted. The test does not depend on it |
| The evidence packet leaned towards "nothing more to learn" and left out tickets that ran out of rounds | Accepted. Measured, and sent to all three reviewers before they finished |
| Reviewers 1 and 2 would test historical splits; reviewer 3 would include every known case | Partly. The two known splits are run but not scored |

A supplies the base: no gate, one place for the guidance. C supplies the target, work that could land independently, and the advice on wide changes. The test comes from the reviewers. B's proposal to close now is the fallback when the test fails.

## 7. Dissent, trade-offs, risks and unknowns

**Dissent**

- B holds that closing now is right. Its case is still fair if the owner values a closed question more than $60 and some labelling.
- Reviewer 3 doubts the guidance will change anything here.

**Trade-offs.** Until a later decision, an oversized ticket is still found only after it has been worked on. We accept that rather than interrupt good tickets.

**Risks**

- **Small sample.** Four wrong flags in 40 could still mean a true rate near one in four. The test can reject the idea. It cannot prove a stop is safe.
- **One person's labels.** The owner may judge separability with hindsight. Fixing the question and hiding the agent's answers reduces this, and does not remove it.
- **Too much splitting.** The guidance could produce needless small tickets. Withdraw it if so.

**Unknown**

- Whether a split would have saved any of the $732. That is what those tickets cost, not what was wasted.
- Whether running out of rounds came from size, from unclear text, or from neither.
- How long labelling takes.
- Whether the controls can all be rebuilt. For the 19 cases, #1118 and #1242, the ticket text and the commit are both confirmed present.

**Found on the way, not part of this decision:** code returns `unclear` where ADR 0108 says `limit` (`packages/domain/src/failure/respond.ts:1094-1097`, `doc/decisions/0108-a-refusal-buys-a-round.md:141`); ADR 0118 lists the split as not built (`doc/decisions/0118-a-hold-explains-itself.md:962-971`).

## 8. Implementation and verification

| Step | Work | Check |
|---|---|---|
| 1 | Sizing passage in CLAUDE.md, one documentation ticket | The passage appears once; the skill still points to it |
| 2 | Freeze cases, prompt, model and rule | Digest recorded before any label or call; every case has a body and a fetchable commit |
| 3 | Owner labels 19 cases | Early stop applied as written |
| 4 | Run the calls | Spending recorded per call, stops at $60; exported code holds no Git history |
| 5 | Report and decide | Pass rule applied as written; #938 closed, or a new design meeting |

Step 1 stands alone. Steps 2 to 5 run in order. There is no migration, restart or rollback beyond reverting a paragraph.

## 9. Decisions for the owner

1. Approve this design: no stop now, the sizing passage, and one offline test before #938 is closed?
2. If yes, is $60 the right cap, and will the owner label the 19 cases?

If the answer to the test is no, the fallback is the sizing passage alone. #938 is then closed with a note that agent judgement was never measured.
