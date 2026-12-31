## 1. Problem and scope (facts, assumptions, missing evidence)

**Decline the pre-claim estimator and stop in #938. Adopt one advisory check while drafting tickets here.** The decision worth predicting is whether dividing the work before implementation would avoid a failed attempt and leave independently acceptable pieces. An expensive success can be the cheapest way to finish.

The frozen history (packet §3) identifies two genuine cases, #1118 and #1242. The other two tickets with `DiffTooLarge` exposed measurement problems (#892, #937, #1723, #1727). The packet reports no further `DiffTooLarge` after December 9. There was one routed turn-limit stop (seq 478). The sole `TicketSplit` (seq 36819) predates automatic splitting (#1262). Its effectiveness is unmeasured.

Among 636 later landings, the body regression flagged 63 for lines. Only 26 were in the largest tenth. For cost, 18 of 63 reached the dearest tenth. Even these easier targets would produce 37 and 45 wrong flags respectively. Neither count measures false split stops. The two genuine cases ranked at the 39th and 59th percentiles for lines and 25th and 36th for cost. A landed-only evaluation also misses closed failures such as #1242.

The most expensive tenth consumed 39% of spend and averaged 5.0 fix rounds (packet §3). Some cost emerges through rework. Correlation cannot tell us whether splitting would prevent it.

Assume the owner values uninterrupted execution. We lack a price for attention, current-policy incidence over a long period, and the cost of completing the same work both ways. These results concern one already curated project.

## 2. Proposed approach and mechanism

Put this question in `CLAUDE.md` under *Opening an issue* (`CLAUDE.md:57-185`), which the local writing skill already references (`.claude/skills/write-ticket/SKILL.md:8-11`). Align with `doc/tickets.md:87-106` and `doc/skills/write-ticket/SKILL.md:16-26`.

> Can I describe the complete change someone will review in one sitting? For repeated edits, name what changes at each site and how far it spreads. If the work separates, show where the first part can land with its own passing checks and which acceptance items each part covers.

Apply this while drafting, including a single decision repeated widely. Both genuine cases were mechanical changes naming many paths (packet §3). That suggests a question, never a path-count cutoff. For example, a compatible API addition can land before caller migrations and eventual removal. Keep a change together if an intermediate state would break consumers. Keep pure moves together when easy to review.

Show alternative drafts only when useful. The author can keep one, revise scope, or choose separate tickets and express dependencies through GitHub *blocked by* (`CLAUDE.md:71-82`). No required answer, new template field, automatic publication or additional human checkpoint.

## 3. Answers to the issue's seven questions

1. **Target.** No numerical forecasts of diff, rounds, dollars or duration. Retain enforcement on actual review text and actual run limits. Judge avoidable oversize failures separately from expensive landings.
2. **Similarity.** Use the intended edits, independent decisions and acceptance boundaries. No historical neighbors. Shared paths got only 9 of 64 cost flags right even against the proxy (packet §3).
3. **Who.** The current writer, with no separate model call or online statistic.
4. **When.** Before opening or releasing a draft. Queue lookup and claim do no extra work. Leave #914 alone.
5. **Choices.** No stop and no remembered override. Keeping the original needs no action. Later approval to read a clipped diff stays specific to the run, step and head (`packages/conductor/src/conduct.ts:2008-2024`).
6. **Thresholds.** No recipe key or inferred cutoff. The review limit compares UTF-16 length strictly above `runtime.budget.diff` (`packages/conductor/src/conduct.ts:5520-5524`, `packages/actions/src/agent-action.ts:730-735,1056-1073`). Landed lines cannot substitute for that measure.
7. **Judgment.** Compare whole requirements with the current unattended process, including children, retries, author effort and delay. Use the audit below before considering any gate.

## 4. Alternatives and why not

A queue range would imply predictive confidence without identifying a useful action. #914 actually takes the median of eligible tickets’ machine time **per attempt** and distinguishes insufficient data from a failed read (`apps/board/src/lib/queued-estimate.ts:29-45,109-122`). The report exposes landed file and line counts and ticket totals, without first-claim text or a review-length field (`packages/projector/src/ticket-report.ts:150-192`).

An agent reading code might do better. A dedicated call charges every candidate. Reusing optional design comes after claim and would change a result contract with no structured size (`doc/decisions/0103-a-pass-is-ten-fixed-steps.md:27-32,161-169`, `packages/domain/src/action.ts:73-79,277-309`). Neither has measured accuracy.

## 5. Invariants, interfaces, ownership, what a person sees

The writer owns the advice. The board gains no warning or control. Queue selection filters offers against projected state and orders by ranked kind and number (`packages/conductor/src/queue.ts:82-118`). The conductor’s Ticket command reads the aggregate, calls the domain transition and appends at the version it read (`packages/conductor/src/ticket/commands.ts:159-165,197-222`). A historical report must never authorize or veto that transition (ADR 0129 §6).

Keep the automatic split confined to wait triage. Turn and wall limits already have a route for distinguishing `Unfinished` from `TicketTooBig` (`packages/domain/src/failure/respond.ts:1030-1048`, `packages/domain/src/ticket.ts:1495-1504`). The triage brief expressly asks whether the work separates (`packages/conductor/src/triage.ts:185-189`). A valid plan on a matching block freezes with `WaitTriaged` and `SplitStarted`. The split writer checks the wait and requires its frozen plan before external writes (`packages/domain/src/ticket.ts:1492-1531`, `packages/conductor/src/split-ticket.ts:229-244`). Preserve the one-split bound, child marker check and GitHub restriction (`packages/domain/src/failure/respond.ts:592-593,1085-1097`, `apps/cli/src/triage.ts:1090-1099,1122-1125`). Author-created drafts consume no such decision. Never fabricate a wait or attempt for advice.

## 6. Failure modes, edge cases, recovery, testing

Missing history, unreadable advice, a disconnected board or an absent skill have no scheduling effect. No sizing state survives or needs recovery on restart, replay, pause or drain. Two passes share no sizing state. A same-version claim race still returns `lost-race` to the loser (`packages/conductor/src/ticket/commands.ts:212-222`, ADR 0122 §§1–2).

**Packet correction.** The portable listing and runnable offer omit bodies (`packages/conductor/src/discover.ts:48-72,745-753`), though GitHub maps them (`packages/github/src/client.ts:768-771,1091-1107`). “Fetched once” is inaccurate as an IO count. Targeted eligibility calls `getIssue` via `only`, then the pass fetches again (`packages/conductor/src/conduct.ts:3620-3628,3658-3661`, `packages/conductor/src/discover.ts:613-616`). The latter body feeds claim or continuation and the pass (`packages/conductor/src/conduct.ts:3691-3710,3742-3749`). Edits after that read cannot revise its snapshot. A direct GitHub edit does not advance the stream version (`packages/domain/src/ticket.ts:1354-1356`). Reconsider advice on redrafting. Preserve split markers during edits.

Also, #1727 compresses renames and retains context and markers on long lines. Their contribution is nonzero (`packages/domain/src/review-diff.ts:29-49,142-154`).

Test the wording on blinded drafts for both genuine cases, a rename sweep, a broad atomic migration and ordinary small work. Verify useful boundaries, complete acceptance coverage and no forced split. These are examples for checking comprehension, never independent validation.

## 7. Smallest incremental route, compatibility and migration

If approved separately, add only the authoring guidance. Withdraw it if burdensome. No ADR change, schema, prompt contract, projection, migration, backfill or service restart. Preserve pure replay and the conductor-lock holder as sole projection writer (ADR 0100 §13). Any future backend audit IO belongs in an Effect (ADR 0101 §6).

## 8. Cost, limits, trade-offs, open decisions

A false stop costs an interruption and delays dependent work. Across 334 human-resolved waits the median elapsed delay was 0.95 hours and p90 was 10.1 hours (packet §3). Those are neither active labor nor predictions for this gate. Advice still costs reading time and may multiply design and review work. It reaches only writers who see it. The owner must set an acceptable interruption budget before evaluating a stop.

## 9. What would change this recommendation

After a month of use, review all first-claimed roots in that period, including closures. Group repeated waits and known children, flag uncertain manual links and keep unresolved outcomes separate. Use the same follow-up time for each cohort. Inspect oversize, run-limit and split outcomes for real scope failures versus measurement errors or recoverable interruptions. Compare with an equal preceding window by kind and recipe, documenting exposure where known. Sample authors for needless fragmentation and time spent. Report confirmed late splits per root, elapsed time, rounds, reported dollars, estimated dollars and unknown coverage separately (`packages/projector/src/ticket-report.ts:71-78,150-167`). Sparse outcomes or changed recipes make a trend inconclusive.

Revisit on recurring material waste despite triage. Freeze a candidate rule and the owner’s tolerance first. Replay chronologically using only first-claim inputs and earlier landings, then score unseen cases silently. Exclude continuations from new claims and abstain on missing historical bodies, without fetching today’s text (`packages/domain/src/claims.ts:22-27`, `packages/domain/src/events.ts:254-260`). Count misses, abstentions, false stops per claim, precision and uncertainty against independently reviewed need for a split. Require credible savings after estimation, added passes and human delay within the agreed tolerance. A controlled comparison of complete requirements would establish savings better than prediction alone.

## 10. Evidence references

Frozen packet v1 §§1–4, 2026-12-30, sole log evidence. Source revision `edc5e24075b11b7a4523d710a7fc2aa0f143163d`. Issue references from the brief and packet include #938, #891, #892, #937, #1260–1263 and #1727. See ADRs 0108 §§6,12,14, 0109 §§1,5, 0110 §§4–5, 0118 §12 and 0123 §§1–2.
