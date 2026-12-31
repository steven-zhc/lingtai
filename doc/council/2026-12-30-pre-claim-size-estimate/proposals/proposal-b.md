# Close #938 Without Building Pre-Claim Estimation

**Recommendation:** Do not build a ticket size or cost estimator, a pre-claim stop, or a new split entry point. Keep the reactive `DiffTooLarge` and run-limit triage path, close #938 on measured history, align this repository's ticket-writing skill with its handbook's sizing check, and set explicit log triggers before revisiting.

## 1. Problem and scope

Issue #938 (2026-11-06) assumed oversized tickets are caught only after wasting money on unreviewable diffs or exhausted turns. The current log (2026-10-20 to 2026-12-30, 120,745 events, 1,330 landed tickets) refutes that premise for this setup.

### Facts

- **Oversized diffs are rare.** Only four `DiffTooLarge` stops occurred across 1,330 landed tickets:
  - #892 (11-05): measurement bug, fixed by #937.
  - #1723 (12-09): 1,263 pure renames, fixed by #1727.
  - #1118 (11-13): genuine, 439,570 chars; split by hand into 2 children; 24 minutes, **$8.55** total.
  - #1242 (11-18): genuine, 434,778 then 438,359 chars; split by hand into 4 tickets; **$16.00** total.
- **Zero `DiffTooLarge` stops occurred after 2026-12-09.** The only routed turn-limit stop occurred once (2026-10-20, 351 vs 350 turns).
- **The automatic split (#1262, closed 2026-11-19) has never run.** `TicketSplit` appears once (#1118, pre-#1262).
- **Cost is driven by rework, not size alone.** On log-scale correlations (analysis-only combined figures in the packet), cost tracks fix rounds (0.76) more than lines changed (0.69), while lines correlate weakly with fix rounds (0.40). The dearest tenth averaged 5.0 fix rounds versus under 0.5 for the bottom half.
- **Fixed per-ticket overhead is high.** Across the packet's four reported-dollar buckets (excluding unpriced Codex reviews and unlisted steps), `design` spent **$1,484**—more than first `implement` (**$1,424**), later `implement` rounds (**$976**), or judges (**$255**). One `design` pass costs **$0.87** median (**$1.57** p90).
- **Human waits are slow.** Across 334 waits resolved by a person, median wait was **0.95 hours** (p90: **10.1 hours**).
- **Simple pre-claim predictors fail.** In the packet's causal back-test (last 636 of 936 tickets with recorded bodies):
  - Best cost predictor (regression): rank correlation 0.49, median error >1.60x, top-10% precision **18/63** (71% false positives).
  - Best lines predictor (regression): rank correlation 0.66, top-10% precision **26/63** (59% false positives).
  - Kind median / shared paths: 9–18 right of 64–68 flagged (72–86% false positives).
  - The regression scored **#1118** at the 39th percentile for lines and 25th for cost, and **#1242** at the 59th for lines and 36th for cost. Both were wide mechanical `tech-debt` changes naming 18 and 19 paths—the kind triage itself declines to split when driven by one reason (`packages/conductor/src/triage.ts:185-189`).
- **Sizing docs disagree.** `doc/tickets.md:90,104-106` and `doc/skills/write-ticket/SKILL.md:20-25` tell writers to know what the diff looks like and split along seams; `.claude/skills/write-ticket/SKILL.md:1-42` and `CLAUDE.md:57-186` omit size.

### Packet code-claim checks

Verified at `edc5e24075b11b7a4523d710a7fc2aa0f143163d`: `BOUNDS.ticketSplits: 1` (`packages/domain/src/failure/respond.ts:593`); `actionFor` for `TicketTooBig` (`respond.ts:1094-1097`); `splitTicketHoldingEffect` requires `blocked` on `waitId` and `systemSplitAllowed` (`packages/conductor/src/split-ticket.ts:236-244`, `packages/domain/src/ticket.ts:1153-1155`); queue fetches no body (`packages/conductor/src/queue.ts:82-119`, `0109 §1`); body is fetched once pre-claim and recorded on `TicketClaimed` (`packages/conductor/src/conduct.ts:3661,3701-3710`, `packages/domain/src/events.ts:228-260`); `clippedAt` checks `diff.length > limit` before paying a reviewer (`packages/actions/src/agent-action.ts:733-735,1062-1073`); `DesignAction` carries no size (`packages/domain/src/action.ts:277-309`); `ticket_report` lacks body and paths (`packages/projector/src/ticket-report.ts:150-192`); `#914` uses 30-day median machine time, null under 5 (`apps/board/src/lib/queued-estimate.ts:17-45`).

Three minor discrepancies:
- `respond.ts:1096` returns `askPerson` with `why: { _tag: 'unclear' }` for unplanned `diff-too-large` (pinned at `packages/domain/unit/triage-answered.test.ts:98`); `doc/decisions/0108-a-refusal-buys-a-round.md:141` says `askPerson(limit)`.
- `admit: []` resolves identically to omitted and still cuts the worktree (`packages/conductor/src/conduct.ts:5718-5724`, `packages/recipe/src/recipe.ts:881`, `0103` *Not built yet*).
- `doc/decisions/0118-a-hold-explains-itself.md:962-971` still marks built split behavior as *Not built yet*.

### Assumptions and missing evidence

- **Assumption:** Future tickets here remain similarly scoped by writers.
- **Missing:** (1) Dollar cost of the 2026-10-20 turn-limit stop. (2) Most Codex reviews report no dollars; reported sums are lower bounds (`0110 §2`). (3) Whether splitting dear tickets reduces total cost after extra `design`, review, build, merge, and parent acceptance passes (`0118 §12.8`). (4) How well an agent reading body plus code predicts oversized diffs. (5) Cross-repo generality (other projects have only 1–8 landed tickets each).

## 2. Proposed approach and mechanism

**Build nothing in the scheduler, queue, claim, `admit`, `design`, `review`, `split-ticket`, or `ticket_report`.**

1. **Close #938**, citing #937, #1727, #1260, #1262, and the back-test. Keep `DiffTooLarge` (`0108 §14`), run-limit triage (`0108 §12`), and automatic `splitTicket` (`0118 §12`) as the reactive safety net.
2. **Fix the upstream doc gap** (separate small ticket after this meeting): add a sizing check to `.claude/skills/write-ticket/SKILL.md` and `CLAUDE.md`'s *Opening an issue*, referencing `doc/tickets.md:90,104-106` and flagging wide mechanical changes (~15+ named paths) so writers check separability or rename exclusion (#1727).
3. **Gate future work on objective revisit triggers** (Section 9).

**Break-even arithmetic:** Both genuine `DiffTooLarge` stops totaled **$24.55** across 1,330 landed tickets—**$0.018 per landed ticket**, even assuming splitting saved 100% of their cost and human waits were free. That is **0.59%** of the packet's **$4,139** across four reported step buckets (`1424 + 976 + 1484 + 255`). Any pre-claim agent costing over ~1.8 cents/ticket loses money even with perfect recall and zero false stops. Any statistical rule catching #1118 (p39 lines / p25 cost) would stop **>60% of the queue**—hundreds of waits averaging ~1 hour—to prevent two events totaling $24.55.

## 3. Answers to the issue's seven questions

1. **What is estimated, and which decides a stop?** Nothing pre-claim. Only exceeding `runtime.budget.diff` (400,000 chars) or `run.turns`/`run.wall` warrants stopping; `agent-action.ts:1062` already enforces the diff limit exactly before paying a reviewer. Cost tracks fix rounds (0.76) more than lines (0.69), and splitting multiplies fixed `design` ($0.87 median) and review overhead.
2. **From what, and how is "similar" decided?** Not applicable without an estimator; kind median, body regression, and shared paths all failed on both genuine cases.
3. **Who estimates: statistic or cheap agent?** Neither. Statistics yield 59–86% false positives on top-decile flags and miss both real cases. A per-ticket pre-claim agent fails the $0.018/ticket break-even and lacks a worktree unless duplicating `design`.
4. **When: queue time or claim?** Neither. Queue listings omit bodies (`0109 §1`, `queue.ts:82-119`); fetching bodies per queued ticket or caching scores breaks that invariant without payoff.
5. **What does a stop offer, and is "run anyway" remembered?** Not applicable. Reactive `DiffTooLarge` `Approve` already remembers clipped approval for that head (`conduct.ts:2012-2023`), and `#1262` splits automatically once per root (`0118 §12.2`). No manual `Split` resolution exists (`ticket.ts:1153`).
6. **Thresholds: fixed or derived?** Not applicable; two events cannot calibrate a threshold. Existing `runtime.budget.diff` and `runtime.limits.run.*` stay unchanged.
7. **How is it judged?** The pre-build log measurement the issue requested is complete and rejects building a stop. Afterward, watch rolling 30-day genuine `DiffTooLarge`/run-limit stops and `#1262`'s first real runs.

## 4. Alternatives and why not

- **Statistical warning on the queued page (no stop):** Still puts #1118 at p39/p25 and #1242 at p59/p36—reassuring on real blow-ups while crying wolf on 59–71% of top-decile flags—and forces body features into `ticket_report` or body fetches into queue listing (`0109 §1`).
- **Pre-claim statistical stop:** Worse. A 10% flag rate (133 waits across 1,330 tickets) costs ~126 ticket-hours at the 0.95h median wait while missing both real cases; catching #1118 stalls >60% of the queue.
- **New pre-claim cheap agent:** Fails the $0.018/ticket break-even (an illustrative $0.10/ticket = $133 across 1,330 tickets, >5x both real stops), adds a new pre-claim failure/wait state, and duplicates `design` if given code access.
- **Pre-claim `Split` button via `split-ticket.ts`:** `splitTicketHoldingEffect` (`split-ticket.ts:236-244`) and `systemSplitAllowed` (`ticket.ts:1153-1155`) restrict splits to `by: 'triage'` on a `blocked` `waitId`. Widening them breaks `0118 §12.1` for a path hit twice in 71 days and zero times post-#1727.
- **Shadow size tag inside `design`:** The strongest future option—`design` already reads body and code for $0.87 median and has a frontmatter precedent (`seedsDesignBlock`, `agent-action.ts:1622-1645`). Rejected today because zero post-12-09 stops leaves nothing to calibrate against.

## 5. Invariants, interfaces, ownership, what a person sees

No ADR or invariant changes: `0103`, `0108`, `0109`, `0110` (reported and estimated dollars kept separate), and `0118` stand. No new projection, event, Effect, or UI chip is added (`CLAUDE.md:314-316`). Queued cards look unchanged; existing `DiffTooLarge` waits and `#1262` splits remain untouched.

## 6. Failure modes, edge cases, recovery, testing

- **Missing history:** Queue and claim run normally; no estimate exists.
- **Unreadable estimate:** Impossible; nothing is estimated or parsed.
- **Restart:** Zero new persisted or cached state.
- **Two passes at once (`0122`):** No shared score cache, lock, or race.
- **Edited body:** Claim fetches and records the live body (`conduct.ts:3661,3707`); no stale score persists.
- **Person's override:** Existing `DiffTooLarge` `Approve` (`conduct.ts:2012-2023`) and `lingtai:hold` suffice; no new override state.
- **Residual risk:** An oversized ticket spends one `implement` pass before `agent-action.ts:1062` stops it (~$8–$16 each, twice in 1,330 tickets).
- **Testing:** No runtime tests needed; doc/skill changes are reviewed as prose.

## 7. Smallest incremental route, compatibility and migration

1. Close #938 with no runtime change (zero migration, zero `effect-ratchet.baseline.json` impact).
2. Open a small ticket mirroring `doc/tickets.md:90,104-106` into `.claude/skills/write-ticket/SKILL.md` and `CLAUDE.md`'s *Opening an issue*.
3. Later, when touching `respond.ts` or `0108`/`0118`, reconcile `respond.ts:1096` (`unclear`) with `0108 §6:141` (`limit`) and clear the stale `0118:962-971` *Not built yet* note.

## 8. Cost, limits, trade-offs, open decisions

- **Cost:** $0 runtime spend, 0 new waits, 0 false stops, 0 added maintenance.
- **Trade-off:** Accept rare reactive stops ($24.55 in 71 days) over permanent per-ticket overhead or false-stop latency.
- **Limit:** Does not address rework cost (top decile = 39% of spend); that is a fix-round, review/acceptance, and `design`-ROI question, not pre-claim sizing.
- **Open decision:** Approve closing #938 now versus running a one-off offline eval of agent-based size prediction first.

## 9. What would change this recommendation

Reopen #938 (starting **shadow-only** inside the existing `design` step, not pre-claim or statistical) if:

1. **Frequency/cost:** Genuine (non-bug, non-rename) `DiffTooLarge` or run-limit `TicketTooBig` stops reach **>= 2% of landed tickets**, **>= 10 stops** in 30 days, or **>= 3% of reported spend** (~5x today's 0.59%).
2. **New repo:** Onboarding a project whose uncurated tickets routinely hit oversized stops.
3. **Offline eval:** A standalone eval (outside the scheduler, including #1118 and #1242 at pre-claim commits) shows an agent reading body + code predicts `DiffTooLarge`/run-limit with **>= 50% precision** and **< 5% false-stop rate**, netting positive savings after human wait cost.
4. **Split economics:** Once `#1262` runs repeatedly, split children plus parent acceptance demonstrably cost and wait less than comparable whole runs.

## 10. Evidence references

- Context packet (2026-12-30, `lingtai`, 2026-10-20 to 2026-12-30, 120,745 events, 1,330 landed; `edc5e24075b11b7a4523d710a7fc2aa0f143163d`).
- Issues: #938, #892, #914, #937, #1118, #1242, #1260, #1262, #1723, #1727.
- Code: `packages/domain/src/failure/respond.ts:593,1094-1097`; `packages/conductor/src/split-ticket.ts:236-244`; `packages/domain/src/ticket.ts:1153-1155`; `packages/conductor/src/queue.ts:82-119`; `packages/conductor/src/conduct.ts:2012-2023,3661,3701-3710,5718-5724`; `packages/domain/src/events.ts:228-260`; `packages/actions/src/agent-action.ts:733-735,1062-1073,1622-1645`; `packages/domain/src/action.ts:277-309`; `packages/projector/src/ticket-report.ts:150-192`; `packages/recipe/src/recipe.ts:881`; `apps/board/src/lib/queued-estimate.ts:17-45`; `packages/domain/unit/triage-answered.test.ts:98`; `packages/conductor/src/triage.ts:185-189`.
- Docs/ADRs: `CLAUDE.md:57-186,314-316,510-526`; `doc/tickets.md:90,104-106`; `doc/skills/write-ticket/SKILL.md:20-25`; `.claude/skills/write-ticket/SKILL.md:1-42`; `doc/decisions/0103-a-pass-is-ten-fixed-steps.md:27-43,216-220`; `doc/decisions/0108-a-refusal-buys-a-round.md:133-146,406-415`; `doc/decisions/0109-the-core-takes-a-ticket.md:29-40`; `doc/decisions/0110-tokens-on-the-event-money-at-display.md:1-17`; `doc/decisions/0118-a-hold-explains-itself.md:264-266,843-904,962-971`.
