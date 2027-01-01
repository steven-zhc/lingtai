<!-- ctx_5d40cb76bdc9, claude claude-opus-5-6, final review of version 13, verbatim -->

# Final review: reliability (can a result mislead?)

I read code and ADRs and ran nothing. Examples use 20 cases (60 runs), tolerance 0.

## Blocking

**1. Row 3 ("live met the standard, new did not") compares different case sets.** The standard covers a whole run, but only 80% of cases must be shared. Ordinary workflow: a real miss becomes case 21 and the prompt is fixed.
- Live, tested on the old 20: 60/60, "met".
- New: 60/60 on those, 2/3 on case 21. Shared 20/21, so comparable.
- Result: a hard "not recommended", though live might score 0/3 on case 21.

*Fix:* compute rows 3 and 4 on shared cases, under today's `tolerance`. Wrong unshared cases go to the agent as "live was never tested on these".

**2. A stale `live` gives a wrong recommendation, and the result does not say so.** A (50/60) is `live`. B (60/60) was deployed without updating it. Candidate C scores 53/60. Against A that is +3, so the agent may say upgrade; against B, row 3 refuses. The design admits forgetting is possible, but its only guard is a `--list` warning, which also fires for every edited candidate. Agents' prompt changes land here too (`d33aa872c`, from `agent/1963`, changed `paramsPrompt`).

*Fix:* a free unit test: `live` is `null`, `'unmeasured'`, or a finished full run whose prompt hash matches the code. An unmeasured prompt change sets `'unmeasured'`; no run is forced. `--full` prints live's model beside production's.

## Non-blocking (tickets can settle these)

- **Row 1:** "nothing to compare" literally catches every first deployment. Add "when `live` is not `null`".
- **Row 4:** "a tenth" has no denominator or boundary. Use `(old − new) / old`, and say whether 60→54 counts.
- **One flake lowers the bar.** Live 60/60 refuses any wrong case; live 59/60 lets 54/60 (−8.5%) reach the agent, which may prefer it as cheaper. If neither meets the standard and new has fewer right runs, refuse.
- **Retrying until it passes.** At 99% per run, 60/60 happens 55% of the time, and at least once in three attempts 91%. Show earlier full runs of the same hash and model above the advice.
- **Service errors.** One timeout voids the run, and a model that always hangs is never "wrong". Repeat that run once; a second timeout fails `answer`.
- **Missing prices.** Codex always returns `costUsd: null` (`packages/agent/src/codex.ts:24`), so its cost never compares, and 17 cases × 3 × $0.10 = $5.10 cannot finish. Price from tokens before the first Codex eval.
- **Deleted cases.** Deleting 10 of 20 still gives 100% shared. Require 80% of both runs.
- **Refactoring.** For `seed-params` the risk is the retry loop (`seed-loop.ts:312-351`), not the text. First commit a test recording every call for good, misfit, conflict and double-conflict answers; the refactoring may not edit it.
- **Hash.** Layout's covers only the two-element form (`abilities.ts:226`), not "in the window". `samples` must reach every branch.
- **Two records.** `ABILITIES.passed`, `use` and `falseAlarms` overlap `live` and `tolerance`. Derive one from the other.
- **Held-out cases** wear out with each `--full`; the history line above shows it.

The summary agent's failure rules and restricted input are sound.

## Cut

The command-line case section: it is not being built.

## False as stated

- The 60→53 example never reaches row 4: at default tolerance, row 3 already refused it.
- Chinese file names do not all match: `doc/decisions/zh/0133-an-agent-tries-its-work-through-the-conductor.md` is an unrelated draft numbered 0133.

## Questions

**(a)** Yes, once both blocking rules are corrected.
**(b)** Editing 0133 and 0134 with no new ADR is right. The list omits 0133's title, Status and Consequences, `doc/README.md:120-121`, `doc/glossary.md:93-106`, and the zh/0133 collision.

## Scores

| Area | Score | Reason |
|---|---|---|
| Architecture | 4 | Runs production code; code counts, agent weighs |
| Reliability | 3 | Two wrong-result paths, cheap to fix |
| Requirements | 4 | Covers what was settled; Codex cost missing |
| Maintainability | 4 | One entry file; duplicate ability records |
| Cost | 4 | Capped; unpriced runtimes break it |
| Testability | 4 | Good fakes; refactoring test too narrow |

Weighted: **3.75**

**Recommendation: accept with changes** (the two blocking fixes).
