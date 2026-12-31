# Review of the #938 offline protocol (e83bfc2d…)

**Verdict: reject this version.** It cannot run: its code-proof rule leaves one pair, and nobody can read its packets. With the replacement text below I would accept a **smaller free stage only**. HEAD verified as `edc5e240`.

## 1. The earlier blocking defects

| Defect | Closed? |
|---|---|
| A wasteful agent can pass | Mostly: three good cuts plus seventeen other flags now fails. Still open when few items are NO (B3). |
| Labels answer the wrong question | On paper: the question is prospective and landing diffs are gone. Memory remains (B5). |
| Cap not enforced | In arithmetic, subject to unverified vendor facts (section 5). |
| Combined dollars | Closed. |

No gate follows, and #938 stays open: both met.

## 2. Blocking defects

### B1. The packet is unreadable and skewed (§3)

- **Size.** At about 4 characters per token (my assumption), 100,000 tokens is 400,000 characters. Eligible files average 42 characters a line, so that is about 9,500 lines per item. Skimming 1,000 lines an hour takes about 9.5 hours per item, 340 in total.
- **Skew.** Whole files are added by shared-word count, which favours long files. `packages/conductor/src/conduct.ts` was 304,902 bytes on 2026-11-14 and is 424,186 now. It fills most of a packet or is skipped as oversized.

The smallest fix is to remove the source. #938 itself lists "a cheap agent call that reads the body".

> **Replace §3's source rules:** The packet is the title, kind and complete body recorded on the first `TicketClaimed`, and nothing else. No repository source is included. An item over 15,000 input tokens, instructions included, is excluded before matching. In each packet, replace `#N`, issue and PR URLs, `agent/N…` and "issue/ticket N" with aliases numbered by first appearance in that packet. The owner and the model receive the same bytes.

Remove every mention of source, bundle, paths and line numbers from the prompt. The claim records the body the pass fetched (`packages/domain/src/events.ts:254-260`, `packages/conductor/src/conduct.ts:3701-3708`), so no code proof is needed.

### B2. The code-proof rule leaves one pair (§2)

The Chair's other test is strong enough in principle. A full SHA logged before the claim proves everything in that commit existed then. Not being the newest head is harmless: this is the commit the attempt started from (`packages/domain/src/events.ts:694-699`). "Appears in any event" is too loose: it accepts free text and unrelated branches.

> **Delete "Close the pre-claim leak". If source is ever restored, use:** Accept an item only if the first claim's `RunStarted.baseSha`, as a full 40-character SHA, equals `IntegrationSucceeded.mergeCommit` or `BaseChecked.baseSha` in an event of the same project and the same base branch whose `seq` is lower than the claim's. Match no other field and no prefix. Otherwise exclude it.

Those fields are at `packages/domain/src/events.ts:1800,1814`; `seq` is the global key (`packages/event-store/src/sqlite.ts:106`). My same-branch condition is new, so recheck the count of 18.

### B3. Twelve NO items cannot support a false-alarm rule (§4, §6)

I recomputed the pass chance for the protocol's good agent (six YES, 80% correct cuts, 2% wrong cuts):

| NO items | False flags 2% | 5% | 10% | 20% | 95% upper bound after one flag |
|---|---|---|---|---|---|
| 12 (allowed) | 94% | 83% | **61%** | **25%** | 34% |
| 24 | 87% | 61% | 26% | 3% | 18% |
| 30 | 83% | 51% | 17% | 1% | 15% |

At the allowed minimum, an agent that wrongly stops one ticket in ten usually passes. With 30 NO items, an agent at 5% is a coin toss. The screen can reject a very noisy agent, not certify a quiet one.

The 75% precision test never decides anything: three supported cuts and one unsupported already give 75%. `clarify` is a loophole: free on every NO item, though live it would cost a person's time.

> **Replace the minima:** at least six exhausted YES and at least 24 NO. **Delete** the 75% clause and the `clarify` answer; use `cannot_tell`. **Add to every report:** "One false flag in 24 NO items is compatible with a true rate up to 18%. A pass does not show that false stops are rare."

### B4. One bad answer discards the paid run (§5, §6)

One malformed, truncated or missing answer, or one `recognized: true`, ends the study. If 2% of calls fail this way, 52% of 36-call runs end with nothing (30% at 1%). The quoted 81% omits this. The 4,000-token output limit makes truncation more likely.

> **Replace:** An unreadable, missing or self-recognized answer consumes its full reservation, is never retried, and scores as a missed positive on YES and as "no answer" otherwise. The run continues. More than two such items makes the run incomplete.

### B5. Memory is tested too late, and no effort figure is given (§4, §7)

Every exhausted case made a person wait, probably the owner, so cases are likelier to be remembered than controls. At best 18 cases exist. Reaching six YES needs (share not remembered) × (share labelled YES) of at least one third. If half are remembered, two thirds of the rest must be YES.

Scoring is not paired, so dropping whole pairs wastes good items. §7 declines to give the effort figure the owner asked for.

> **Insert before labelling:** The owner first sees all titles and Problem rows, shuffled and without groups, and marks each NONE, RECOGNIZED or UNSURE. Items not marked NONE are dropped individually, and dropped counts are reported by group. The operator stops if fewer than ten exhausted items remain. After half the sheets, the operator stops if six exhausted YES can no longer be reached, telling the owner only "stop". The owner's ceiling is ten hours.

My assumptions: ten minutes per NO and 25 per YES, for bodies with a median near 7,000 characters. Twenty-six NO and ten YES take about 8.5 hours. Re-estimate after five.

## 3. Reference and wording

- The question is right, and the sheet and prompt agree closely enough. Keep the strict taint rule.
- The owner knows about half the items ran out, which pushes labels towards YES. Report this.
- "Reference-disputed" can turn a failure into "inconclusive" after answers are seen. Report disputes, but keep the primary result.

## 4. Leaks

- **Split children.** Bodies made by a split carry a fixed marker (`packages/domain/src/split.ts:22`, `packages/conductor/src/split-ticket.ts:110`); public #1133 shows one. Exclude on it.
- **Aliases.** `#number` alone misses `agent/1118-attempt-1`, also in #1133. Study-wide aliases would also link items.
- **Source text and file ranking.** Comments cite issue numbers heavily. B1 removes both problems.
- **Selection and matching.** Sound, but half the sample is chosen by outcome, so no rate carries over to the queue.
- **Model memory.** A stated cutoff before the earliest case is not proof.

## 5. Budget

The arithmetic is sound. The cap is enforceable only if these unverified facts hold: tariff, no long-input premium, output limit covers reasoning, counted tokens match billed tokens, one bill per request, and a pinned model version. Documentation may settle most for free. If none guarantees one bill after a dropped connection, the protocol rightly stops. Add a prepaid balance without automatic top-up as a second barrier.

$60 is larger than needed: only 36 slots are possible, and most input is source.

> **Replace if a paid stage is ever proposed:** at most 15,000 input and 8,000 output tokens per call, or $0.55 at the ceiling rates. Reserve $0.60 × 36 = $21.60, plus $3.40 for fees and tax. **Cap: $25.** If fees could exceed $3.40, do not run.

## 6. Criteria and cuts

No conflict with the architecture or ADRs: nothing enters the product, and dollars stay apart (`doc/decisions/0110-tokens-on-the-event-money-at-display.md:192-197`). Security is adequate. Product restart, concurrency and rollout do not apply.

**Cut:** source packing, file ranking, tree proofs, commit checks, the 75% clause, `clarify`, pair-level taint, the second-labeller discussion, and all broker and dummy-transport work until payment is proposed. Name the operator: the Chair can hold the key file, which the owner agrees not to open.

## 7. Advice to the owner

| Option | Teaches | Costs |
|---|---|---|
| Whole study | Whether one model agrees with you on about 30 chosen tickets; not savings or live false stops | Up to $60, and unreadable packets |
| **Reduced free stage** | **Whether you would have split these tickets from their text alone, which nobody has judged** | About half an hour to the first stop point, ten hours at most, $0 in study model calls |
| Neither | Nothing new; the guidance ticket proceeds anyway | Nothing |

**Run the reduced free stage and approve no money now.** If you would have split few exhausted tickets, screening text has little to find. If many controls too, exhaustion is a poor guide. If that is too much time, choose neither.

## 8. Score

Architecture consistency (25%) 5; reliability and correctness (25%) 2; requirements (20%) 3; maintainability (10%) 3; cost and feasibility (10%) 1; testability (10%) 3. **Weighted: 3.05/5.**

## 9. Unsure

- How many tickets the owner remembers.
- Whether text alone suffices. Many UNCERTAIN labels would show it does not.
- Real failure and false-flag rates; mine are illustrations assuming independent items.
- I did not read the log, prices or vendor documents, and called no model. I opened no council folder, other worktree or agent session. The owner's project memory index loads automatically here; I did not use it.
