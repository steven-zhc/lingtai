# Blind review, issue 938: P-A, P-B, P-C

**Verdict.** All three are right to refuse a pre-claim stop now. None shows the question is finished. Keep #938 open for one capped offline test, then close it or design from the result. P-A is the best base; P-B needs its closure argument rewritten.

**Checked** at `edc5e2407`: the code each argument depends on, ADRs 0103, 0108, 0109, 0110, 0118, 0129 and 0133 where cited, and public issues #938, #1118, #1242, #1262 and #1727. **Not checked:** any log figure, the regression, the live recipe, ADRs 0100, 0101 and 0122, or every secondary citation. I opened no `doc/council` folder. My session auto-loads an index of operator notes; I did not use it.

## A fact no proposal found

#1118 predicted its own failure. Its text **as filed on 2026-11-12**, read from GitHub's edit history, says:

- "If the delete list is over ~40 entries when this is cut, split it at conductor/daemon vs the rest";
- "With about 100 entries likely, expect to use the split rule".

It was claimed whole, cost $8.55, and a person then split it along that seam (#1133, #1134). #1242's *Fix* lists tags, read-model names, CLI verbs and board words, and says "More than 45 test files name the tags". Its replacements, #1267 to #1270, follow those four parts.

So in both cases the information was in the body before the claim; the regression could not read it. This is hindsight: I have no count of similar bodies that landed cleanly.

It also weakens the one action all three propose. #1118's author had already sized the ticket and named the seam; guidance would have added nothing.

## P-B

**Strengths**
- The most complete and concrete answer. Its main code claims hold: `respond.ts:593,1094-1097`, `split-ticket.ts:236-244`, `ticket.ts:1153-1155`, `agent-action.ts:733-735`.
- It finds two real drifts: `respond.ts:1096` returns `unclear` where `0108:141` says `limit`, and `0118:962-971` lists the built split as not built.

**Blocking defect (in "close now", not in "no gate")**
- Q7 says the measurement the issue asked for "is complete and rejects building a stop". Only simple statistics were measured. P-B itself lists agent accuracy as missing (§1) and offers an offline eval as an open decision (§8). This breaks the requirement to rest on measured history. Fix: "complete for statistics only".

**Non-blocking**
- Q2 says kind, regression and shared paths "all failed on both genuine cases". The packet scores those cases with the regression only.
- It says triage declines this kind of change (`triage.ts:185-189`). Both cases were in fact split. If triage did decline them, P-B's automatic-split safety net would miss the only two known cases.
- It wants tickets with "~15+ named paths" flagged, while Q6 says two events cannot calibrate a threshold.
- Nobody owns the revisit triggers, so they can fail silently.

**Preferable** if the owner wants the issue closed today. **Unacceptable** if closure is recorded as proof that prediction fails.

| Criterion | Score | Reason |
|---|---|---|
| Architecture | 5 | No ADR changed; finds drift |
| Reliability | 2 | Several conclusions exceed the evidence |
| Requirements | 4 | All seven answered; Q7 overstated |
| Maintainability | 3 | Rule copied to two files, with a fitted cutoff |
| Cost | 5 | Almost nothing to build |
| Testability | 3 | Numeric triggers, but unowned |
| **Total** | **3.65** | |

**Recommendation:** revise. **Unsure:** how much the owner values closing the issue.

## P-A

**Strengths**
- The best calibrated. It says its evidence establishes "neither a reliable future incidence nor split savings", and that zero incidents would not prove the guidance worked.
- One place for the guidance, since the skill defers to CLAUDE.md (`.claude/skills/write-ticket/SKILL.md:11`).
- Sound shadow rules: abstentions, unreadable answers, a sample of unflagged tickets, no future commits.

**Blocking defects:** none.

**Non-blocking**
- It treats ADR 0133 as not built, from its status line. At this commit a runner exists (`apps/cli/src/evals/run.ts`, `package.json:20`), with 20 layout cases. It serves only `layout`: a pattern, not a ready tool.
- The 90-day review has no owner. At two oversize cases in 71 days it expects about 2.5 events, so it cannot show an effect.
- It says a blind evaluation would change its mind, yet does not ask for one.

**Preferable** as the decision record. **Unacceptable** if the owner expects the guidance to prevent another #1118.

| Criterion | Score | Reason |
|---|---|---|
| Architecture | 5 | Preserves every boundary it cites |
| Reliability | 4 | Careful inference; one stale dependency claim |
| Requirements | 4 | Complete; judging is descriptive only |
| Maintainability | 5 | One passage in one place |
| Cost | 5 | Prose only |
| Testability | 3 | Good future protocol, weak present check |
| **Total** | **4.35** | |

**Recommendation:** accept, with the offline test added. **Unsure:** whether guidance changes anything here.

## P-C

**Strengths**
- The best target: would dividing the work beforehand avoid a failed attempt and leave independently acceptable pieces?
- It corrected the packet from code, on both the two body reads (`conduct.ts:3620-3628,3661`, `discover.ts:613-616`) and the residual rename text (`review-diff.ts:29-49`).
- It notes that GitHub's listing already maps the body (`client.ts:768-771`). Queue-time reading needs no extra request, only a wider port, which weakens P-B's Q4.
- It sees that a landed-only evaluation misses closed failures.

**Blocking defects:** none.

**Non-blocking**
- The one-month audit is heavy (matched windows, sampled authors, manual links) and expects under one oversize case. It will usually end "inconclusive".
- "Recurring material waste" has no number.

**Preferable** if the owner wants a protocol for judging later. **Unacceptable** if nobody will run the audit.

| Criterion | Score | Reason |
|---|---|---|
| Architecture | 5 | Most precise on ownership and versions |
| Reliability | 4 | Finds real packet errors; audit lacks power |
| Requirements | 4 | Complete; fullest on judging |
| Maintainability | 4 | One passage plus a manual audit |
| Cost | 4 | Audit effort is not priced |
| Testability | 3 | Good design, too few events |
| **Total** | **4.15** | |

**Recommendation:** accept in part: its target, its body-read facts and its evaluation rules. **Unsure:** the audit's labour.

## The set as a whole

### 1. Evidence, or the packet?

Both. "No statistical gate" follows from the back-test. "Nothing more to learn" was led:

- "How often a ticket really was too big" counts only `DiffTooLarge` and one turn limit. The brief also says "runs out of rounds". Version 1 did not count that, and no proposal flagged it.
- Calling both cases wide mechanical changes naming 18 and 19 paths makes them look unforeseeable. The packet omits #1118's own split rule.
- "Sizing guidance is written down in one place and missing from another" supplied the only remedy. All three adopted it.
- The brief permits "close the issue" and tells authors not to rest on the issue's picture.
- The packet's best contrary figure went unused by all three: the 135 tickets above 1306 lines averaged 2.81 fix rounds and 0.70 waits, against 0.97 and 0.16. By my arithmetic, a tenth of landed tickets carried about a quarter of fix rounds and a third of waits. Association, not cause.

### 2. The strongest case against

The owner agreed the problem was real. The evidence shows weak statistics, not an unpredictable problem: both real cases were legible in the body. The proposals reject a reader because nobody measured one, yet none recommends measuring it now; only P-B lists that, as an open choice. Their fallback, the automatic split, has never run here.

**Size judgement by the design agent, no stop.** Better placed than a new call: it already reads body and code before `implement`. But its prompt calls an empty reply "the common one" (`agent-action.ts:1666`), and its output goes to the implementer (`:1651`), so a mandatory size changes a production prompt for every ticket. It runs after the claim, and results arrive slowly. Do it second.

**One-off offline test.** Better than all three proposals as the next step. It is bounded, touches nothing in production, and answers the unknown the packet names. Conditions:
- use the body recorded on `TicketClaimed`, never today's GitHub text (#1118's now lists its children), and the base commit of that time;
- include every known case plus random controls, some dear but indivisible;
- ask "split, and at which seam?", with a person labelling blind;
- fix the kill rule first, for example: close #938 if it misses half the cases or flags over one control in ten.

At design's $0.87 median, 80 tickets is about $70. Body-only should cost less. ADR 0133's cap is $5 a run (`0133:103`), so the budget needs its own approval. The test can refute the idea cheaply, not prove a precise false-stop rate.

### 3. What does not hold

- **P-B, 0.59%:** $24.55 adds reported and estimated dollars; $4,139 is reported only and omits most Codex reviews. The ratio mixes the two.
- **P-B, break-even:** $0.018 per ticket holds only if `DiffTooLarge` is the whole problem. It also does not reject a field added to a design run already paid for.
- **P-B, "any statistical rule":** over 60% flagged is true of a cutoff on this regression, not of any rule.
- **P-B, 126 ticket-hours:** multiplies a count by a median, so it probably understates.
- **P-B, eval trigger:** at least 50% precision cannot be established from two positives.
- **P-A and P-C:** I found no wrong arithmetic. Their observation windows cannot support a before-and-after conclusion.

### 4. The one decision for the owner

**"Do we refuse the pre-claim stop now, and keep #938 open only for one capped offline test with its pass or fail rule agreed first?"** If no, close it and record that agent judgement was never measured.

## Effect of addendum 2

**Scores and blockers: unchanged.** No proposer had these figures. P-B's blocker stands on what it did have.

**Verdict: same direction, firmer.**

- **The prize is larger.** Twenty tickets ran out of rounds, and 18 of them cost $732. With the $24.55, the ceiling is about $0.57 per landed ticket, some 30 times P-B's $0.018. That is an upper bound, not a saving.
- **Statistics still fail.** The best method caught 8 of 13 by flagging 127, so 119 flags were wrong. It ranks by kind, and 16 of the 18 are features, so it may mostly detect features.
- **Size may not be the cause.** Eleven of the 18 were at or below 1,306 lines. Unclear requirements may explain some (speculation), so the test should ask whether the ticket needs a split or a clearer body.
- **The offline test becomes more useful,** with at least 13 more positives than the original two. Closing #938 today is harder to defend.
- **P-B's triggers need widening.** They count only oversize and run-limit stops, so they would miss most of these tickets, although the 7.6% cost share exceeds its own 3% line.
