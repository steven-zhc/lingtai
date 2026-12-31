# Blind review: P-C and P-B

Prefer P-C's advisory drafting guidance to P-B's categorical closure. Build no automatic stop now; with addendum 2, commission a capped offline agent evaluation before deciding permanent closure.

## Evidence checked

HEAD matches `edc5e24075b11b7a4523d710a7fc2aa0f143163d`. I read CLAUDE.md fully. I accessed no council directory, other worktree, agent session, or event log; there was no accidental exposure. Behavioral numbers below are supplied evidence, not independently reproduced queries.

I checked the claims carrying both designs:

- Queue offers omit bodies and sort by kind/number (`packages/conductor/src/queue.ts:111-116`; `packages/conductor/src/discover.ts:745-753`). Targeted eligibility fetches the issue before a second fetch supplies the claim body (`packages/conductor/src/conduct.ts:3620-3624,3661,3707`; `packages/conductor/src/discover.ts:613-616`). P-C correctly catches the packet's error; P-B repeats it. Direct GitHub edits do not change stream version (`packages/domain/src/ticket.ts:1354-1355`).
- Review measures UTF-16 string length, strictly greater than the limit, and returns before dispatch unless clipped review was approved (`packages/actions/src/agent-action.ts:730-735,1056-1073`). Approval is run/step/head specific (`packages/conductor/src/conduct.ts:2008-2019`). Rename summaries and long-line markers retain nonzero text (`packages/domain/src/review-diff.ts:29-49,149-154`).
- Splitting requires the matching blocked wait and frozen plan (`packages/conductor/src/split-ticket.ts:229-244`), system triage authorization (`packages/domain/src/ticket.ts:1150-1154`), and a one-split bound (`packages/domain/src/failure/respond.ts:593`). Child-marker and GitHub restrictions are checked at `apps/cli/src/triage.ts:1090-1099,1122-1125`.
- Design has a document but no size field (`packages/domain/src/action.ts:73-78,277-309`); it already receives ticket/worktree and permits project prompt additions (`packages/actions/src/agent-action.ts:1648-1681`). `ticket_report` has neither body nor paths (`packages/projector/src/ticket-report.ts:150-192`). #914 takes median per-ticket machine time divided by passes, with eligibility filters and five-ticket minimum (`apps/board/src/lib/queued-estimate.ts:29-44`).
- The authoring gap exists (`doc/tickets.md:90,104-106`; `doc/skills/write-ticket/SKILL.md:16-26`; `.claude/skills/write-ticket/SKILL.md:8-11`; CLAUDE.md's issue section). P-B's three incidental discrepancies are supported by `packages/domain/src/failure/respond.ts:1096`, `packages/conductor/src/conduct.ts:5718-5724`, and `doc/decisions/0118-a-hold-explains-itself.md:962-971`.

I did not independently verify public issue histories, deployed recipe/model settings, predictor implementation, historical body/commit availability, or log totals. No tests ran: this is a read-only design review.

## P-C

**Strengths.** It chooses an actionable target—independently landable work—rather than conflating expense with failure. The wording covers wide single-decision changes while preserving atomic migrations. This fits existing guidance without another scheduling mechanism. Referencing CLAUDE.md through the local skill avoids duplicating policy. It preserves aggregate authority (`doc/decisions/0129-one-module-owns-each-aggregate.md:118-123`) and existing split safeguards. All seven questions and required operational cases receive explicit dispositions; no estimator means no new stale-score, restart, override, or concurrency state. Existing claims still append at expected version and return `lost-race` (`packages/conductor/src/ticket/commands.ts:197-222`).

**Blocking defects: none.** Declining estimation is permitted by the brief; advisory wording makes no unsupported safety promise.

**Risks and improvements.** Guidance may miss writers who bypass it and cause needless fragmentation. Keep its question optional and avoid making “one sitting” a hidden acceptance gate. Its month-long audit may produce almost no informative outcomes and requires manual family linkage; cap that work. Explicitly include every exhausted recovery bound, closures, and unresolved roots, rather than emphasizing diff/run limits. Blinded examples check comprehension, not predictive effectiveness, as P-C correctly acknowledges.

The claim that reusing design necessarily changes its result contract is too broad: an advisory paragraph fits the existing `document` string. A structured size field would change the contract. Separate those costs.

**Preferable** for this curated repository when unattended execution and low operational overhead matter. **Unacceptable** as assurance that large tickets are prevented, or as the final response for an uncurated repository with demonstrated recurring waste.

**Recommendation:** approve the wording in principle, with the audit narrowed and broadened to the correct outcomes. Uncertain: adoption, fragmentation cost, and whether author-time judgment predicts problems better than design-time judgment.

## P-B

**Strengths.** Correctly resists a new pre-claim state machine and widening a carefully constrained split writer. It notices fixed design overhead and correctly distinguishes top-decile prediction from evidence that splitting saves money. Its explicit revisit triggers and shadow-design alternative are useful starting points. It covers all seven questions and operational cases without runtime changes.

**Blocking defect in the decision rationale:** its universal economic rejection fails the requirement to base the decision on supported evidence. The claimed 1.8-cent ceiling covers only two observed diff-stop tickets, not all potentially avoidable waste; even version 1 supplied no cost for the routed turn-limit event. It also applies that ceiling to alternatives with no additional dispatch. Remove the universal proof before approving categorical closure. No runtime invariant violation is demonstrated.

**Risks and improvements.** “Refutes the premise” mistakes rarity for absence: both genuine cases still spent money before stopping. The “~15+ paths” authoring trigger is fitted to two examples and encourages an unjustified cutoff; use P-C's qualitative breadth question. Treat triage's instruction as a separability rule, not proof that the two mechanical changes could never split (`packages/conductor/src/triage.ts:185-189`). Remove unrelated ADR cleanup from this decision. Replace arbitrary revisit percentages with owner-approved attention/savings tolerances and root/finished-cohort denominators. Include missed exhaustions and unknown costs. Documentation and ongoing monitoring have maintenance costs, despite “0 added maintenance.”

**Preferable** when the owner explicitly chooses to accept current risk and close the topic without further investigation. **Unacceptable** as proof that agent judgment cannot pay, or as a transferable rule for other repositories.

**Recommendation:** retain “no stop now,” reject permanent closure on this rationale. Uncertain: whether a useful agent signal exists and whether splitting reduces whole-requirement cost.

Both avoid new estimator-generated false stops. Such stops would consume human attention and delay dependents; the packet's 0.95-hour median and 10.1-hour p90 are elapsed waits, not labor costs or forecasts for a new gate. Advisory drafting still consumes author time.

## Scores

Weights apply to scores out of five; totals are also out of five. These judge the proposals against evidence available when written.

| Criterion | Weight | P-C | P-B |
|---|---:|---|---|
| Architecture consistency | 25% | 5 — preserves claim, projection and split boundaries | 5 — no runtime changes |
| Reliability/correctness | 25% | 4 — safe operationally; guidance efficacy unknown | 3 — safe mechanism; invalid universal economic inference |
| Requirements | 20% | 4 — all questions/edges; exhaustion audit needs precision | 4 — all questions/edges; evaluation declared complete prematurely |
| Maintainability | 10% | 5 — one authoritative wording location | 4 — duplicated guidance and arbitrary monitoring triggers |
| Cost/feasibility | 10% | 5 — small reversible edit | 5 — feasible docs/decision only |
| Testability | 10% | 4 — concrete audit with counterfactual limits | 3 — measurable triggers, insufficient benefit/label definition |
| **Weighted total** | **100%** | **4.45** | **4.00** |

## Set-wide answers

**1. Evidence or framing?** Both. Weak simple predictors, two genuine diff cases, expensive human interruptions, and untested splitting support avoiding a stop now. But the packet foregrounds “every DiffTooLarge,” measurement fixes and “only two genuine cases,” while counting one routed turn limit and omitting exhaustion of fix/attempt/redo bounds. That steers “too big” toward review length. Chair-selected predictors favor rejecting those specific statistics; they cannot adjudicate an agent reading code. Authoring-gap emphasis also points directly toward the shared docs recommendation. November's owner agreement remains relevant intent; changed evidence warrants reassessment, not treating that agreement as mistaken.

**2. Strongest honest opposing case.** Preventive information can help before implementing money is spent without blocking anything. Ask the existing design agent to record likely spread, separability and uncertainty in its document. No new dispatch or structured field is inherently necessary; incremental tokens, prompt distraction and measurement still cost. Design is optional and follows claim (`doc/decisions/0103-a-pass-is-ten-fixed-steps.md:27-29,161-169`), so this is not literal pre-claim coverage. Require no size-triggered `Asked` response.

A capped offline evaluation is an even smaller first experiment: freeze a rubric, use historical claim bodies and pre-work code, include closures and exhausted rounds, blind outcome labels, and reserve unseen cases. Missing snapshots mean abstention; contemporary code leaks answers. Two known split examples can test comprehension but cannot train and validate a gate. With addendum 2, this bounded experiment is preferable to unconditional closure; shipping design annotations is premature until it shows useful information. Neither experiment proves splitting saves money.

**3. Arithmetic/inference failures.** P-B's $24.55/1,330 = $0.01846 and $24.55/$4,139 = 0.593% are arithmetically correct. Their meanings fail: #1242 closed; landed tickets are not all exposures; the packet permits mixed reported/estimated cost for analysis while $4,139 covers only four reported buckets, without establishing like-for-like coverage; total ticket cost is not avoidable waste. These are not a universal break-even or spend-share estimate. A monotone cutoff on the particular low-percentile score might flag over 60%; “any statistical rule” need not. Multiplying 133 by a 0.95-hour median gives 126.35, not expected aggregate waiting time; elapsed waiting is not active attention or serial queue delay. The back-test is temporally ordered, not causal. Proxy false positives are not false split stops; correlation does not establish a rework intervention. P-C's 37 and 45 incorrect proxy flags are correct and appropriately qualified.

**4. Single owner decision.** Authorize a capped, non-blocking offline evaluation before closing #938, or accept advisory drafting alone and close it? I recommend authorizing that evaluation, with its cost cap chosen by the owner.

## Effect of addendum 2

Scores remain unchanged: neither author had this evidence. It strengthens the existing blocker against treating $24.55 as the complete preventable-cost pool: 18 finished exhausted-round tickets cost $732/7.6%, though none of that is established savings. Capturing 4/13 with 64 flags or 8/13 with 127 flags still does not justify stops; split-worthiness is unlabeled. It changes my verdict from preferring advisory-only action now to preferring a capped offline evaluation before permanent closure, while retaining P-C's guidance and rejecting a production gate.
