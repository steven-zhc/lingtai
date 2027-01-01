raw:
# P-62 blind review

I verified HEAD at `c3b2f0d2ba982dd8ddf37812555808a90f241aac` and checked the code, saved results and referenced issues. I ran no evals. The requested `doc/council/workflow.md` is absent at this revision, so I followed the supplied stage rules.

## Strengths

- Resolving every selector before spending, rejecting mistakes and running overlaps once directly serves the owner. Today a second name disappears and the first ability’s ordinary cases run (`apps/cli/src/evals/run.ts:87–99,138–139`).
- One explicit `--full` applies the false-alarm limit once, as [#1996](https://github.com/steven-zhc/lingtai/issues/1996) requires. The two saved summaries each report a limit of one and say “passes” on different commits (`evals/layout/results/2026-12-31-0242.md` and `-0247.md`, lines 4–9, 21, 32). Neither should qualify alone.
- Keeping activation with the owner respects ADR 0134 §2. Production page-text checks need no extra model call (`packages/verify/src/run.ts:705–719`).

## Blocking defects

1. **A wrong answer can pass an absent-target case.** P-62 accepts failure with no effect. No answer, an invented ref, a legitimate null and a tool error can all fail the action (`packages/verify/src/run.ts:650–687`). Failure skips the final observation (1081–1086, 1155–1161). A retry can also produce the desired effect after an unreadable first answer. ADR 0133 §§3–4 requires grading the first answer. Require a valid first response, the expected action and value, and an allowed target. For an absent click target require a proven absence, null ref and zero calls to `Page.act`. Report retry recovery separately. For positive cases require the effect too. Explicitly allow equivalent descendants where appropriate.
2. **The proposed freshness check cannot establish its own promise.** P-62 §4 says a changed step invalidates a pass. The hash in Q4 omits the step. Layout asks only for descriptions and a snapshot, then applies the edge in code (`packages/verify/src/run.ts:139–140,929–934,1010–1013`). In `evals/layout/cases/off-top-2px/page.html:2–3` both boxes have equal height, so switching top to bottom would still fail by 2 px, with unchanged labels and the same expected result. Include the parsed step, expected outcome and grading-rule version. Compare a sorted list retaining duplicates. Include held-out membership so relabelling familiar examples cannot certify fresh holdouts (ADR 0134 §7).

## Nonblocking risks and repairs

- Stopping after ordinary failures could leave an older pass visible because only finished runs are committed. Record a decisive failure with held-out cases marked unrun. Distinguish that from an outage. Keep the owner’s historical approval separate from the latest evidence.
- A harness stop loses the summary, though per-call costs can survive (`apps/cli/src/evals/run.ts:258–262`, `score.ts:97–105`). Preserve that ledger and keep partial prompt snapshots local too.
- Seeded pages are feasible (`e2e/seeds/ticket/SEED.md:4–16`). Strip application scripts and external URLs, retain only fixture handlers, and block unexpected requests. Loopback serving alone controls incoming requests (`apps/cli/src/evals/run.ts:343–364`).

- Test a mixed valid and invalid selection with zero calls, duplicate case names across folders, and one false alarm in each partition. Use fakes for policy and integration tests for real file reads (`CLAUDE.md:401–406`).

## Seven answers

1. **Agree.** One folder per case. Validate act folders against labels. The parser yields free-form instructions and actions have no `select` verb (`packages/verify/src/cases.ts:270–272`, `ports.ts:164`).
2. **Agree.** Reject paid direct selection, allow explicit dry validation, and hide held-out details during tuning.
3. **Agree.** Print parts and retain details locally.
4. **Disagree as specified.** Keep dry comparison with the corrections above. A label replay alone cannot prove a changed executor handles alternate answers.
5. **Disagree with effect alone.** Check both. Name the PR title link explicitly.
6. **Agree.** Measure synthetic pages by accessibility snapshot length and include confusing near matches.
7. **Agree.** Act next, then seed parameters under #1940, consistent with ADR 0134’s order of work.

## Cut or defer

Drop fixed page-size quotas per ability and detailed changed-case reports initially. Start with one realistic ordinary page and one held out. Keep browser requirements specific to browser evals.

## Scores

| Criterion | Weight | /5 | Reason |
|---|---:|---:|---|
| Architecture | 25% | 4 | Clear ownership and reusable selection, weaker fit for non-browser prompts |
| Reliability and security | 25% | 2 | False passes possible, network isolation unspecified |
| Requirements | 20% | 4 | Covers all seven questions and the click workflow |
| Maintainability | 10% | 4 | Simple folders, extra fixture upkeep |
| Cost and feasibility | 10% | 4 | Plausible trial-based estimate, timing uncertain |
| Testability | 10% | 4 | Fakes suit selection and scoring, browser effects need integration coverage |

**Weighted score 3.5/5. Recommend revision.** Adopt selection and full-run scoring after repairing grading and freshness. This is the wrong choice when one ability cannot finish within the $5 cap. Paid duration, cross-machine prompt stability and performance beyond 613 lines remain unverified.
