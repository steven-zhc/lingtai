# Reliability review of #938

**Reject the combined design.** Adopt revised guidance and retire #938 for now. Leave agent accuracy explicitly unknown.

## Blocking defects

- **The test can pass while wasting attention.** Suppose six exhausted cases are labelled separable. An agent finding three good cuts, flagging all thirteen inseparable cases and four controls passes with three supported cuts in twenty flags. This hypothetical follows §4.2 exactly. A bad cut on a positive also escapes the false alarm count. Conversely a useful cut on an easy landing counts against the model without adjudication. This defeats #938’s central safeguard.
- **The labels answer the wrong question.** Possible decomposition after seeing the latest diff is much easier than justifying interruption before starting. Later edits and fixes can create the very seam being credited. The report only takes diff statistics from the landing run, with no such facts for open or closed tickets (`packages/projector/src/ticket-report.ts:395-401,450-452`). Addendum 3 verifies starting commits, not latest diffs.
- **The cap has no enforcement mechanism.** Even if a design call were comparable, multiplying its median by 61 gives no upper bound. One last call can exceed the balance before its receipt arrives. The Claude runtime flag is optional and per invocation (`packages/agent/src/claude-code.ts:290-294`). A missing receipt or crash leaves spend uncertain. Incomplete measurement cannot establish model failure.
- **Combined dollar totals violate the brief.** Context permits internal analysis. Remove combined amounts from §2 and §7, including individual examples unless independently verified as reported. Replace with “The 18 finished matches account for 7.6% of spend on the packet’s analytical basis. Avoidable spend is unknown.” Show reported, estimated and unpriced usage separately when available (`doc/decisions/0110-tokens-on-the-event-money-at-display.md:193-197`).

## Is a trial worth it?

**For** — The regression missed both documented splits at the proposed ranking cutoffs. A reader could recognize migration breadth and dependencies. Addendum 3 makes replay plausible and an isolated screen risks no live waits.

**Against** — Both direct examples are withheld, rightly. The remaining proxy mixes causes including crashes, wrong approaches and conflicts (`packages/domain/src/failure/respond.ts:579-581,1090-1104`). Only one explicit self-split plan surfaced in the loose search. Neither separability nor exhaustion measures savings. A positive result still leaves the owner needing evidence on ordinary claims and the cost of interruptions. I would wait for new independently documented cases before paying for judgement and labels.

## If the owner still wants a screen

The 30 random and 10 large draws can overlap and overweight a future outcome. The 16 features among 18 finished matches could make kind alone look predictive against unmatched controls. The pooled 4/40 cannot estimate ordinary false stops. Six has no evidentiary basis beyond limiting effort. Replace §4.2 and corresponding verification rows with the following.

> Ask whether an agent recognizes splits the owner would request before implementation in this selected sample. Make no claim about savings, population precision or outperforming statistics.
>
> A human operator exports one read-only snapshot locally. Check the 19 reconstructible exhaustion matches against the recorded waits, retaining cause and attempt for reporting. Exclude #1722, the two studied splits and identifiable split children from both groups. For each eligible match draw one distinct finished nonmatch of the same first-claim kind nearest in claim date, breaking ties by frozen seed. Require first-claim body and that run’s local base export on both sides. Report all exclusions and unmatched cases. Freeze pairs, shuffled order, prompt, model, limits and scoring by digest before labelling. No substitutions thereafter.
>
> Give owner and model only identical first-claim text and read-only source. Hide groups, outcomes, later edits, diffs and answers. The owner labels every item before calls. Would I interrupt this ticket because one pass or review looks implausible? If yes, record a concrete cut covering the requirements in independently checkable stages, ordered if necessary. Otherwise mark no or uncertain. Time the first five. If fewer than six exhausted items are yes, stop as inconclusive.
>
> Ask for fine, split with cut, clarify or cannot tell. Run once per item in fresh isolation without history, other cases, credentials, database or network access for agent tools. Use a human-run offline script outside CI and both test suites. Require owner approval and a verified enforceable maximum per call. Run serially, reserving that maximum against $60 before dispatch. If enforcement is unavailable, do not start. On missing receipt, interruption or insufficient balance stop as incomplete without retries or restart.
>
> Advance only to discussion if at least half of exhausted yes items receive a cut satisfying the recorded coverage and boundaries, with zero unsupported split flags across both groups. Every split outside a recorded yes or failing its criteria is unsupported. A wrong cut counts against both tests on an exhausted yes. Clarification and abstention never trigger intervention and miss positives. Report all answers by group, including uncertainties. Unreadable output makes the screen inconclusive. Record a complete miss separately from an inconclusive or unfunded run. Archive #938 in either case with that reason. These are screening choices. One run cannot certify safety.

This tests **prepared** code. Claim precedes provisioning and `RunStarted.baseSha` records the resulting tree (`packages/conductor/src/conduct.ts:3701-3708,3837-3851,6006-6025`). A concurrent landing could intervene. Pre-claim equivalence remains unverified. Keep live credentials with the operator (`CLAUDE.md:501-505`). ADR 0133 is proposed and its $5 concerns that runner (`doc/decisions/0133-a-prompt-is-measured-by-evals.md:3,103-111`).

## Guidance and conclusions

The location is right (`.claude/skills/write-ticket/SKILL.md:11`). No direct conflict, but “useful alone” overlooks ordered work like #1133 and #1134. Preserve landability and avoid implying a second body format (`doc/tickets.md:15-25,90-99,106`, `CLAUDE.md:71-80,119-137`). Replace §4.1’s quotation with

> **Size it before filing.** Can you describe the diff, finish it in one attempt and review it in one sitting? Split distinct decisions into separately checkable tickets. For a broad mechanical change, give the expected reach in Watch out. If you already expect to split, do it now (#1118). Order dependent tickets with GitHub’s blocked by.

The evidence supports deferral. It cannot establish absence of signal, that guidance will fail or that closing implies certainty. Replace §§1, 2 and 5’s overclaims with

> The tested rankings give insufficient grounds for interruption. Of 127 flags, 119 lacked the exhaustion match. Their need for splitting is unknown. A false stop requires human attention and delays work. Historical human waits lasted 0.95 h median and 10.1 h p90, measuring elapsed delay. Implementation may already be paid when the diff check saves reviewer spend. No estimator means no similarity rule, timing, threshold, override or new behavior on missing inputs, edits, concurrency or restart. At the next oversized review or exhaustion, inspect the original ticket for a missed cut and revisit guidance if writers report needless fragmentation.

Confirmed review and split guards (`packages/actions/src/agent-action.ts:1056-1073`, `packages/conductor/src/split-ticket.ts:229-244`). Checked public #938, #1118, #1133, #1134 and #1242. History relies on the packet alone. No log access, replay, tests or live configuration checks.

## Draft scores

| Criterion | Weight | /5 | Reason |
|---|---:|---:|---|
| Architecture consistency | 25% | 5 | Live boundaries preserved |
| Reliability and correctness | 25% | 2 | False flags escape scoring |
| Requirements | 20% | 3 | Sound deferral, weak evaluation and reporting |
| Maintainability | 10% | 4 | Single guidance source |
| Cost and feasibility | 10% | 3 | Label burden and cap uncertain |
| Testability | 10% | 2 | Frozen inputs, asymmetric ground truth |

**Weighted total 3.25/5.**
