## 1. Problem and scope (facts, assumptions, missing evidence)

**Recommendation: do not build a runtime estimator or pre-claim stop now. Align ticket-writing guidance, retain the existing measured limits and split recovery, and reconsider a gate only after a separately approved experiment demonstrates useful decisions.** This is a decision against the mechanism requested by #938 on present evidence, not a claim that all tickets are well sized.

The frozen context packet supersedes the issue's November examples. Among 1330 landings it identifies two genuine oversize cases, two measurement defects, and one routed turn-limit stop. There has been no `DiffTooLarge` since December 9. Automatic splitting has never run in this log. These observations establish neither a reliable future incidence nor split savings.

The regression correctly flags only 18 of 63 predicted expensive tickets and 26 of 63 predicted large tickets. Those are top-decile labels, not “needs splitting.” Both actual split cases fall below the upper half for predicted cost, and below the upper decile for predicted lines. Raising confidence thresholds does not fix demonstrated misses. Cost correlates more with fix rounds than lines, but the packet supplies no reliable pre-claim round predictor.

Missing evidence: performance of code-reading agents; current-regime incidence across less carefully scoped projects; whether splitting reduces total cost; and active human time per intervention. I cannot read the event log; all behavioral numbers here come solely from context §§3–4.

## 2. Proposed approach and mechanism

Ship only a guidance correction through normal approval, after this meeting. Put the sizing rule in CLAUDE.md's authoritative “Opening an issue” section: one independently checkable outcome; explain the expected diff; separate unresolved discovery; split independent decisions along landable seams. The local skill already delegates general rules to CLAUDE.md (`.claude/skills/write-ticket/SKILL.md:11`). This brings local practice into agreement with `doc/tickets.md:90` and `doc/tickets.md:104` and the public skill (`doc/skills/write-ticket/SKILL.md:20`). Avoid duplicated instructions or compulsory numeric estimates.

No additional queue fetch, agent call, event, projection, recipe field, warning badge, or stop. The queue currently subtracts logged states and orders kind then number (`packages/conductor/src/queue.ts:82`, `packages/conductor/src/queue.ts:100`). Leave that mechanism intact.

Keep measured oversize recovery: the reviewer action checks the actual diff against its budget before dispatch (`packages/actions/src/agent-action.ts:1062`; ADR 0108 §14). A split is already a bounded response to `TicketTooBig` with a plan (`packages/domain/src/failure/respond.ts:1094`, `packages/domain/src/failure/respond.ts:593`). This is recovery after expenditure, so it does not fulfill the original pre-claim ambition; present evidence does not justify buying that ambition with interruptions.

## 3. Answers to the issue's seven questions

1. **What?** No per-ticket runtime prediction. Evaluate genuine inability to finish/review within existing limits if research is later authorized. Cost, rounds, lines and machine time are secondary outcomes, not substitute split labels. Lines cannot directly enforce a character budget.
2. **From what; similar?** No production similarity function. The measured kind, regression and shared-path baselines have insufficient demonstrated decision quality. Future comparisons must use only history landed before the candidate claim, within project and documented recipe regimes; abstain where comparable history is absent.
3. **Who?** Neither statistic nor paid estimator in production. If revisited, compare those baselines with a code-reading agent offline, charging every call. Reuse of a design agent is a candidate experiment, not established accuracy: current design results have `Drafted` and `Asked`, with no sizing field (`packages/domain/src/action.ts:277`).
4. **When?** No size check at queue or claim. Preserve #914's distinct start estimate: median machine time per attempt over 30 days, absent below five eligible tickets (`apps/board/src/lib/queued-estimate.ts:29`). A future pre-claim experiment should use the body available immediately before claim, rather than fetching every queued body (`packages/conductor/src/conduct.ts:3658`).
5. **Stop options?** No new stop, Split button, Edit-body action or override memory. A person may scope the ticket before releasing it. Keep existing wait handling; do not silently turn an estimator into automatic child creation.
6. **Thresholds?** No new thresholds. Future split recommendations must concern actual recipe limits, not an arbitrary expensive decile. A dollar cap would be a separate budget-policy decision, not evidence of excessive scope.
7. **Judgment?** The packet already fails the case for a stop. Judge the guidance change descriptively after a predeclared 90-day observation window: genuine size/limit incidents, intervention burden, total ticket cost by accounting category, fix rounds and recipe changes. Zero incidents is not proof the guidance caused improvement. No recurring evaluator is installed.

## 4. Alternatives and why not

**Statistic plus warning:** cheap computation, but weak predictions still consume attention and create anchoring. Calling it advisory does not make its benefit established.

**Cheap pre-claim agent:** may recognize mechanical breadth, but its accuracy and savings are unknown. Paying on every ticket to catch rare failures needs evidence.

**Extend design to stop early:** promising if future evidence warrants it, since the packet says this installation already buys design. It still happens after claim, design is optional (ADR 0103 §10), and a new route needs explicit semantics rather than an overloaded question.

**Reuse automatic splitting before claim:** not a small extension. The writer requires a ticket blocked on the specified wait and a previously frozen plan (`packages/conductor/src/split-ticket.ts:229`). Inventing a wait to fit that interface would conceal a new lifecycle policy.

## 5. Invariants, interfaces, ownership, what a person sees

No ADR decision changes. The project instructions remain owned by CLAUDE.md; the ticket author owns scope. A person sees the existing ticket, start estimate when available, and measured waits when necessary, with improved authoring guidance.

Preserve pure log-derived projections and Effect-based backend IO (ADR 0100 §2; ADR 0101 §6). Historical reported, priced-estimated and unknown dollars remain separate; a forecast would require another explicitly named quantity, never addition to spend (ADR 0110 §5). `ticket_report` exposes outcomes, rounds, time, purpose costs and landed diff counts, without bodies or path lists (`packages/projector/src/ticket-report.ts:150`). Do not expand it for an unvalidated similarity scheme.

## 6. Failure modes, edge cases, recovery, testing

**Missing history/unreadable estimate:** there is no new estimate dependency; tickets proceed under existing rules. This is not permission to bypass a current queue/report failure.

**Restart/two passes:** no sizing cache, reservation or override can become stale or duplicate. Existing claim logic receives the fetched body (`packages/conductor/src/conduct.ts:3675`); preserve ADR 0122 §1's serial looks and expected-version backstop.

**Edited body:** no estimate invalidation. Each new claim or continuation uses its fetched snapshot; earlier snapshots remain historical (ADR 0109 §1; `packages/conductor/src/conduct.ts:3691`).

**Person's override:** there is no predictive restriction to override or remember. Existing approval of an actual oversized diff keeps its existing meaning: allow clipped review (ADR 0108 §14), not unlimited future permission.

**False stops:** avoid introducing any. A false positive consumes decision effort and delays work; the packet's existing person-resolved waits last 0.95 hours median and 10.1 hours p90. These are elapsed times, not measured active labor or an estimate of future sizing waits. Cost regression's 45 wrong top-decile flags out of 63 illustrates weak targeting, not a measured false-split rate.

For a prose-only change, review consistency with both writing guides; add no brittle string tests. Run no paid eval or implementation tests during this meeting. If future evaluation code is approved, test temporal leakage, abstention, accounting separation and parser failures; infrastructure correctness cannot establish prediction quality.

## 7. Smallest incremental route, compatibility and migration

Approve or reject this no-gate decision. If approved, make the single-source guidance correction separately, then observe using existing logs and human incident review. No data migration, rebuild, event compatibility work, daemon restart or recipe change is needed for that proposed prose change.

Do not bundle an evaluation framework. ADR 0133 is explicitly **proposed/not built** (`doc/decisions/0133-a-prompt-is-measured-by-evals.md:3`); it is useful design guidance, not an available dependency to assume. No code, issue, configuration or ADR is changed by this proposal.

## 8. Cost, limits, trade-offs, open decisions

Runtime estimator cost is zero; maintenance is one authoritative guidance passage and occasional incident review. This accepts the risk of spending implementation money before discovering another oversized ticket. The packet's $8.55 and $16.00 incidents demonstrate real loss, but not recoverable net savings from a gate. Splitting also adds child overhead and the parent's final acceptance pass (ADR 0118 §12).

The main limitation is selection: guidance may do little in projects whose authors already scope carefully. The owner must decide whether to accept that residual risk or authorize further research; no statistical threshold can settle an unmeasured human-time valuation.

## 9. What would change this recommendation

Repeated genuine size failures under corrected measurement, especially in a different project, or a blind evaluation showing a code-reading estimator catches such cases with few unnecessary interventions.

Before a live stop, require prospective shadow results: freeze inputs/version/limits, record unreadable answers and abstentions, label actual split necessity separately from expensive outcomes, and measure false interventions per 100 candidates. Review all flags plus a sample of nonflags. Compare expected avoided expenditure with call costs, split overhead and human effort using a valuation agreed in advance. Retrospective repository snapshots must exclude future commits; insufficiently reconstructable cases stay unknown. A successful shadow result authorizes another design decision, not automatic activation.

## 10. Evidence references

Commit verified: `edc5e24075b11b7a4523d710a7fc2aa0f143163d`. Frozen context §§1–4 supplies all log evidence; #938 supplies the request, #1118/#1242 genuine cases, #937/#1727 measurement corrections, and #1262 split history. Dependent packet code claims checked above agree with this checkout. ADR references name current topic documents in `doc/decisions/`; no competing proposals or machine-local logs were consulted.

ADR anchors: `doc/decisions/0100-one-append-only-log.md:25`; `doc/decisions/0101-typescript-packages-effect-unbuilt.md:105`; `doc/decisions/0103-a-pass-is-ten-fixed-steps.md:161`; `doc/decisions/0108-a-refusal-buys-a-round.md:406`; `doc/decisions/0109-the-core-takes-a-ticket.md:29`; `doc/decisions/0110-tokens-on-the-event-money-at-display.md:131`; `doc/decisions/0118-a-hold-explains-itself.md:843`; `doc/decisions/0122-several-passes-share-one-conductor.md:40`.
