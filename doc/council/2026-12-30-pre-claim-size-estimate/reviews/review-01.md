# Blind architecture review of #938

**Prefer P-A for production. Keep #938 open for one bounded offline investigation.** Neither proposal justifies interrupting a claim. The evidence also falls short of settling whether earlier scoping would prevent costly exhaustion.

## Scope and shared checks

HEAD matched `edc5e24075b11b7a4523d710a7fc2aa0f143163d`. I checked the code and ADR claims below. History, issue accounts and live settings come from the packet alone. I could not inspect events, reproduce predictions, verify historical inputs or measure savings. I did not independently check GitHub, run tests, verify every secondary ADR reference or inspect excluded material.

- Discovery offers no body to the scheduler. Selection subtracts logged states and sorts by kind and number (`packages/conductor/src/discover.ts:745-753`, `packages/conductor/src/queue.ts:82-117`). On a targeted pass, discovery reads the issue first. A second read supplies the body for claim or continuation, while fresh claim title and kind come from discovery (`packages/conductor/src/discover.ts:613-616`, `packages/conductor/src/conduct.ts:3620-3628,3661,3691-3709`). P-B repeats the original packet's single-fetch error. P-A correctly relies on the recorded snapshot. Neither introduces another writer, stale override or restart dependency. This preserves the single projection writer and pure replay (`CLAUDE.md:45-51`) and the serial-look and expected-version rules (`doc/decisions/0122-several-passes-share-one-conductor.md:40-44`).
- The reviewer checks strict UTF-16 length before dispatch. Rename summaries, markers and context still count (`packages/actions/src/agent-action.ts:727-735,1056-1074`, `packages/domain/src/review-diff.ts:29-49,148-153`). Clipped approval is scoped to run, step and head (`packages/conductor/src/conduct.ts:2008-2024`).
- Both correctly preserve split ownership. Triage validates a blocked wait and freezes a plan alongside its decision. The writer checks that wait and resumes the same plan. A person cannot issue a fresh Split resolution (`packages/domain/src/ticket.ts:1150-1155,1505-1531`, `packages/conductor/src/split-ticket.ts:229-244`). Prior starts and child markers consume the root allowance, and database tickets get zero (`apps/cli/src/triage.ts:1090-1099,1122-1125`). Counting only completed `TicketSplit` events cannot independently rule out failed starts.

## P-A

**Strengths.** The local skill explicitly delegates general rules to CLAUDE.md (`.claude/skills/write-ticket/SKILL.md:11`). Adding one author check there fills a real gap (`CLAUDE.md:119-135,163-186`, `doc/tickets.md:90-106`). It separates landable decisions from research without introducing a numeric proxy. It accurately distinguishes the existing start estimate, a median of per-ticket machine time divided by passes (`apps/board/src/lib/queued-estimate.ts:29-44`), from ability to finish. It addresses all seven questions and six failure cases, distinguishes elapsed delay from labor, and requires prospective evidence before intervention.

**Blockers.** None. The brief permits declining the feature. No ADR change is necessary.

**Risks and repairs.** Assign the authoring-guidance owner the 90-day review. Count distinct first-claimed roots including closures, keep unresolved outcomes visible, group by recipe, separate exhausted bounds, record active human effort prospectively and inspect a sample of authored tickets for actual use of the guidance. Do not infer adoption from fewer incidents. ADR 0133's status is indeed proposed (`doc/decisions/0133-a-prompt-is-measured-by-evals.md:3`), but an eval command exists for layout alone (`package.json:20`, `apps/cli/src/evals/run.ts:29,107-114`). There is no ready sizing grader.

**Fit and recommendation.** Adopt for carefully curated queues. Guidance alone is unacceptable where scoping failures recur despite compliance or the owner requires enforced pre-spend control. Its marginal impact here is unknown.

## P-B

**Strengths.** It makes a definite disposition, recognizes that child attempts and parent acceptance cost money (`doc/decisions/0118-a-hold-explains-itself.md:894-904`), and proposes explicit reopening conditions. Its discrepancy about a missing split plan checks out. Code returns `unclear` where the ADR says `limit` (`packages/domain/src/failure/respond.ts:1094-1097`, `doc/decisions/0108-a-refusal-buys-a-round.md:141`).

**Blocker to adopting the rationale as written.** The brief requires evidence-based judgment. The asserted universal break-even, queue impact and predictor failures below do not follow from context §3. Remove those claims and frame closure as willingness to bear residual risk. No runtime invariant blocks leaving the scheduler unchanged.

**Risks and repairs.** Keep one authoritative rule. Drop the 15-path heuristic derived from two selected positives. Triage asks whether work separates, which path counts cannot establish (`packages/conductor/src/triage.ts:185-189`). Define the denominator of “false-stop rate,” require meaningful recall and specify who samples misses. Monitoring and duplicate prose have maintenance cost.

A queued-detail warning need not add listing reads or body columns. That page already loads the issue and reads report history (`apps/board/src/lib/task.ts:2475-2478,2959-2976,3002-3014`). A kind baseline needs only existing fields (`packages/projector/src/ticket-report.ts:150-188`). A body regression would still need historical features or fitted parameters.

**Fit and recommendation.** Prefer revised closure if the owner declines research and accepts missed cases. Reject the proposed triggers as binding policy until calibrated. Future incidence and intervention value remain unknown.

## Weighted scores

| Criterion | P-A | P-B |
|---|---|---|
| Architecture 25% | 5 — single source, unchanged ownership | 4 — preserves split boundary, overstates queue constraints |
| Reliability 25% | 4 — careful inference, uncertain adoption | 2 — unsupported universal claims drive closure |
| Requirements 20% | 5 — explicit answers, recovery and follow-up | 4 — covers questions, weak intervention costing |
| Maintainability 10% | 5 — one instruction | 3 — duplicate rules and ongoing triggers |
| Cost and feasibility 10% | 5 — small edit and bounded review | 4 — cheap edit, recurring classification |
| Testability 10% | 4 — time window and sampling, missing adoption measure | 3 — numeric triggers with ambiguous populations |
| **Weighted total / 5** | **4.65** | **3.30** |

## Was agreement induced?

Both. Weak targeting and the cost of a human interruption genuinely argue against a gate. The packet explicitly invites closure, highlights the local documentation gap and calls two tickets “the two tickets that did need one.” That frames recorded splits as exhaustive ground truth. Version 1 omitted exhausted fix budgets, near misses, blinded separability judgments, and marginal cost of asking the existing designer. Absence of measured oversize stops cannot establish absence of wasted effort.

## Arithmetic and inference

- Both use landings as the backdrop for incidents that include closures. P-B also conflates four affected tickets with four stops. Context lists repeated measurements and #1242 closed. Spending on an incident establishes neither waste nor savings. P-A's “real loss” should read “spend exposed.”
- P-B's $24.55 / 1,330 is about 1.85 cents per landing under its optimistic two-incident scenario. Calls follow eligible candidates, including failures. The four reported buckets do total $4,139, but the incident accounting basis is unverified and the buckets incomplete. The 0.59% ratio cannot calibrate a share-of-reported-spend trigger. Keep estimates, reported amounts and unknowns distinct (`packages/projector/src/ticket-report.ts:748-761`).
- Only regression ranks are supplied for both incidents. Neither the kind nor the shared-path result on them is given. A 39th-percentile cutoff implies roughly 61% above it in that reference distribution alone. Neither every rule nor the future queue follows. The wrong-decile fractions are approximately correct but measure errors among flags against proxy labels. Multiplying 133 by a 0.95-hour median gives a scenario, not expected delay or labor. Correlations cannot assign causality or prove fixed overhead. The historical absence of completed automatic splits tells us little about their effectiveness.

## Effect of addendum 2

No score or blocker changes. Neither proposer had it. It changes my verdict from accepting P-A’s deferral to favoring an offline study now. Fix rounds have their own ceiling, distinct from turns, wall time and optional dollars (`packages/domain/src/failure/respond.ts:655-656,686-695,1015-1039`). P-B's limit list is incomplete. The Chair’s text matches identify 18 finished tickets accounting for 7.6% of finished spend. Only seven exceeded the lines cutoff. Kind-based cost ranking found eight of 13 test cases among 127 flags, leaving 119 flags without that match. These are noisy exhaustion labels. Neither avoidability nor split value was judged.

## Strongest case against deferral

November's concern survives. A costly ticket may eventually land after exhausting rounds. A code reader could recognize independent changes or sweeping mechanical work missed by body statistics.

**Record a design judgment without stopping.** This uses an already commissioned code read before implementation and captures prospective examples. It comes after claim and is optional (`doc/decisions/0103-a-pass-is-ten-fixed-steps.md:27-30,161-169`). There is no structured size field (`packages/domain/src/action.ts:74-78,277-308`). Frontmatter can influence the implementer because it receives the document (`packages/conductor/src/conduct.ts:6057-6068`). Isolate any future prediction from that document, preserve empty designs and treat missing or unreadable judgments as abstentions. Extra tokens and changed planning behavior make this inferior as a first test.

**Prefer one capped offline test.** First adjudicate whether exhaustion plausibly reflected separable scope. If so, blind a code-reading agent to outcomes on those cases, both historical splits and representative controls including wide successful changes. Use first-claim bodies and verified contemporaneous trees. Check `RunStarted.baseSha` against claim timing before use (`packages/domain/src/events.ts:252-260,694-709`). Exclude unreconstructable inputs. Freeze the rubric and limits before scoring. Compare with kind history, weight for sampling and count misses, abstentions, unnecessary interventions per 100 candidates and call costs. Require reviewers to judge a feasible split separately from predicting a limit breach. Include child and parent overhead plus human effort in any savings scenario. Stop if no useful discrimination. Even success only warrants prospective testing. This buys evidence without altering live decisions.

**One owner decision.** Authorize a budget-capped, one-off offline study before disposing of #938, with no production gate or shadow collection? I recommend yes.
