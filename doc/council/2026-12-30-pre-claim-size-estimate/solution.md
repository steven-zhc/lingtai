# Solution: issue #938, estimate a ticket's size before it is claimed

**Version 2, for the owner's decision. Not approved.** Code claims are at `edc5e24075b11b7a4523d710a7fc2aa0f143163d`. Log figures were read on 2026-12-30. Version 1 was rejected in review and is kept in `drafts/solution-v1-rejected.md`.

## 1. Recommendation

1. **Do not build a pre-claim estimate, warning or stop.** The rankings we could test from history give too little ground for interrupting a ticket.
2. **Add one short sizing passage to CLAUDE.md**, for whoever writes a ticket.
3. **Close #938 for now**, and say in it that nobody has measured whether an agent could judge size from the ticket and the code.

Nothing in the scheduler, the event log, the recipe or the board changes.

## 2. Problem, evidence and scope

#938 asks Lingtai to judge, before a claim, whether a ticket is too big, and to propose a split. Today's size check runs on the finished diff, when the implementation may already be paid for (`packages/actions/src/agent-action.ts:1056-1073`).

**Facts from the log**

| Fact | Figure |
|---|---|
| Finished tickets | 1,350: 1,330 landed, 20 closed |
| Stopped because the diff was too large to review | 4: two real (#1118, #1242), one measurement bug (#892), one of renames (#1723) |
| Stopped at the run's turn limit | 1 |
| Ran out of fix rounds, attempts or redos | 20, of which 18 are finished |
| Cost of those 18 | $320.13 reported, 6.8% of all reported; $412.31 estimated, 8.4% of all estimated |
| Automatic split after a too-large diff | never ran |
| Wait for a person, once one is needed | median 0.95 h, 90th percentile 10.1 h (elapsed time, not work) |

**How well history ranks tickets**, using only what was known before each claim:

- Regression got 18 of 63 flags right for the most expensive tenth, and 26 of 63 for the largest tenth.
- It put #1118 at the 39th percentile for size and #1242 at the 59th. A cut at the top tenth passes both.
- For tickets that ran out of rounds, the best method found 8 of 13 by flagging 127. The other 119 had not run out of rounds. Whether any of them needed a split is unknown.

**One sign that a reader might do better.** #1118's body, as recorded at its claim, said "expect to use the split rule" and named where to cut. It was claimed whole, and a person later split it there. In a loose text search of 951 recorded bodies, it was the only ticket found that planned its own split.

**In scope:** whether to estimate before a claim, and what to do instead. **Out of scope:** the split after a too-large diff, review limits, and budgets.

## 3. Alternatives

| Option | For | Against | Result |
|---|---|---|---|
| Statistic with a stop | Cheap to compute | Weak ranking; passes both real cases; a wrong stop waits for a person | Rejected |
| Statistic shown as a warning | Stops nothing | Same weak ranking, still takes attention | Rejected |
| Agent judgement before each claim | Can read breadth and seams | Accuracy never measured; a cost on every ticket | Rejected for now |
| Size note from the design agent | That call is already paid for, and it reads the code | Runs after the claim; its text goes to the implementer; changes a live prompt | Rejected for now |
| One offline test, then decide | Answers part of the open question, touches nothing live | See section 5 | **Open to the owner** |
| Do nothing | Free | Leaves a known gap in the ticket-writing rules | Rejected |
| **Guidance, then close** | Almost free, reversible | May change little; leaves the agent question open | **Selected** |

## 4. Selected design

Add this to "Opening an issue" in CLAUDE.md, and nowhere else. The local ticket-writing skill already defers to that file (`.claude/skills/write-ticket/SKILL.md:11`).

> **Size it before filing.** Can you describe the diff, finish it in one attempt and review it in one sitting? Split distinct decisions into separately checkable tickets. For a broad mechanical change, give the expected reach in Watch out. If you already expect to split, do it now (#1118). Order dependent tickets with GitHub's blocked by.

It is advice. Nothing enforces it, and it sets no line or file count. It matches the existing test in `doc/tickets.md` ("one attempt can finish it", "check the result in one sitting").

**When to look again.** An oversized diff or a ticket out of rounds already waits for a person. While clearing it, that person asks whether the original ticket shows a cut that was missed, and if so notes it on #938. Reopen #938 when such cases build up. No number is set, because the data does not support one.

**What stays true**

- Claims, queue order and `ticket_report` are unchanged. No event, projection, recipe field, migration or ADR change.
- There is no estimate, so there is no threshold, override or stale value to handle on a failed read, a restart, two passes at once or an edited ticket.
- The split after a too-large diff keeps its rules (`packages/domain/src/failure/respond.ts:593`, `packages/conductor/src/split-ticket.ts:229-244`).

## 5. Why this one

- **A stop needs a signal good enough to be worth a person's time.** None of the tested rankings is.
- **#1118 shows a cheaper fix.** The writer already knew. Asking writers to cut before filing goes straight at that case.
- **The offline test does not earn its cost yet.** Its cases are tickets that ran out of rounds, which mixes size with crashes, wrong approaches and merge conflicts. The two clear cases cannot be scored, because the Council has studied them. Even a pass would say nothing about savings or about ordinary tickets, so a further trial would follow. New cases noted on #938 would make a better test later.

**Why not close it as disproved?** Only statistics were measured. The closing note must say so.

## 6. Reviews

**Round one: three proposals, reviewed without author names.** Out of 5.

| Proposal | Reviewer 1 | Reviewer 2 | Reviewer 3 |
|---|---|---|---|
| A: guidance, no stop, 90-day look back | 4.65 | not assigned | 4.35 |
| B: guidance, close now, numeric triggers | 3.30 | 4.00 | 3.65 |
| C: guidance for wide changes, monthly audit | not assigned | 4.45 | 4.15 |

**Round two: version 1 of this solution, reviewed by a new session. 3.25, rejected.** Version 1 kept #938 open for a $60 offline test.

| Finding | What was done |
|---|---|
| **Blocker, round one, on B:** closing is presented as proven | Fixed. We close it as unmeasured |
| **Blocker, round two:** the test could pass while most of its flags were wrong | Confirmed by reading the rule. Test removed |
| **Blocker, round two:** labels made after seeing the diff credit cuts nobody could have seen before | Accepted. Test removed |
| **Blocker, round two:** nothing enforced the $60 cap | Accepted. Test removed |
| **Blocker, round two:** reported and estimated dollars were added together, against the brief | Confirmed. Separate figures throughout |
| B's cost ratios and "15 or more paths" do not hold | Neither is used |
| A's 90-day and C's monthly look back expect too few events | Both dropped |
| The first evidence packet left out tickets that ran out of rounds | Measured, and sent to the round-one reviewers before they finished |

Version 2 is close to B's outcome, with A's restraint about the evidence and round two's wording for the passage. It contains only parts that reviewers have already assessed, so the Chair did not order another review. Nobody has reviewed version 2 as a whole.

## 7. Dissent, trade-offs, risks and unknowns

**Dissent, and it is substantial.** All three round-one reviewers wanted a capped offline test before closing #938. They argued that closing leaves the main question unanswered and that the test is cheap and harmless. They had not seen a concrete test. The one reviewer who did rejected it and preferred to close. The Chair sided with that review because its defects are specific and could be checked, not because of the count, which is three to one the other way.

**Trade-off.** An oversized ticket will still be found only after work has been paid for.

**Assumption.** Whoever writes tickets here reads CLAUDE.md.

**Risks**

- The passage may change nothing. One reviewer expects this, since #1118's author had already sized the ticket.
- It may cause needless small tickets. Withdraw it if writers report that.
- Nobody may note the missed cuts, and then #938 stays closed by default.

**Unknown**

- Whether an agent can judge size before a claim.
- Whether splitting would have saved any of the money above.
- Why the 20 tickets ran out of rounds.

**Found on the way, not part of this decision:** code returns `unclear` where ADR 0108 says `limit` (`packages/domain/src/failure/respond.ts:1094-1097`, `doc/decisions/0108-a-refusal-buys-a-round.md:141`); ADR 0118 still lists the split as not built (`doc/decisions/0118-a-hold-explains-itself.md:962-971`).

## 8. Implementation and verification

| Step | Work | Check |
|---|---|---|
| 1 | One documentation ticket: the passage in CLAUDE.md | It appears once; the skill still points to that file; no other rule contradicts it |
| 2 | Closing note on #938: what was measured, what was not, when to reopen | Read back from GitHub after posting |

Each step needs its own publication approval. To undo step 1, revert the paragraph.

**Verification is limited.** We can check the wording. We cannot show that it works: about two oversized tickets in ten weeks is too few to see a change.

## 9. Decision for the owner

**Approve version 2: no stop, the sizing passage, and #938 closed as unmeasured?**

The real alternative is to **keep #938 open for an offline test**. Choose it if knowing the answer is worth up to $60 and your time labelling up to 38 tickets from their text alone. The round-two review contains a stricter test design (`reviews/review-04-combined.md`). Nobody else has reviewed that design, so it would need one more review before any money is spent.
