raw: # Run a scenario for feedback. Run a whole ability for evidence.

## 1. Problem and evidence

A developer changing click needs a short loop and a reliable answer to “Can I enable act?” Those are different decisions.

I checked HEAD `c3b2f0d2`. CLI references below are relative to `apps/cli/src/evals/`. The runner (#1995, #1996, `run.ts:4,29,87–103,138–142,174–189,268–293`) registers only layout, silently drops extra names, separates paid sets and checks labels before spending. I counted 11 ordinary and five held-out alignments, three ordinary and one held-out spacing check. Both reports say `passes` on **different commits**, each omitting the other set (`evals/layout/results/2026-12-31-{0242,0247}.md:4–9,29–32`).

One packet qualification matters. Recognized tab switches bypass the shared act prompt (`packages/verify/src/run.ts:637–651`). I assume one developer and trusted, reviewed fixtures. No event log or private trial pages were supplied. Trial scores are owner reports. Duration, act coverage and performance beyond 613 snapshot lines remain unknown. `doc/council/workflow.md` is absent at HEAD. I followed the supplied instructions and ran no eval.

## 2. Design and seven decisions

Build one ordered case list before opening a browser. Only an explicit `--full` can qualify an ability. Preserve the ordinary paid default so existing commands never unexpectedly buy held-out calls.

1. **Three levels, one scenario per case.** Derive `ability/scenario/name` from the registered eval, parsed layout kind (`align`, `space`) or labelled act verb, and existing case directory. Keep flat files and URLs (`layout.ts:62–68,249–252,272–282`). Overlapping tags complicate counts for little gain. Combine themes like repeated names by listing case IDs. Avoid moving 20 pages or guessing verbs from prose.
2. **Reserve held-out cases for final checking.** Exclude them from narrower selections, even dry. Reject direct held-out names. Retain `--held-out` only for whole-ability diagnostics. Report aggregates for held-out cases by default. If inspected for tuning, move the exposed case to ordinary and add an unseen replacement. Silent inclusion defeats the split (ADR 0134 §7).
3. **Keep diagnostics local.** Preserve answers for debugging. Committing each partial summary or rewriting the shared snapshot makes a click experiment look like release evidence.
4. **Add freshness to `--list`.** Print the changed inputs and exact rerun command. Prompt and model alone miss changes to the page, executor or grader. The existing check uses placeholder inputs (`packages/verify/src/abilities.ts:70–80,319–339`). Using HEAD would invalidate unrelated work.
5. **Grade choice and effect separately.** Export the production `asAct` parser. Compare the first answer’s ref, verb and value with labels resolved on that snapshot. Run production `runCases`. Wrap `Page.act` to record the dispatched arguments and observe the settled page before context teardown (`packages/verify/src/run.ts:263–274,650–689,1238–1242`). Require the expected dispatch, step status and a transition from a different initial state to the exact URL fragment or visible fixture output reflecting a value, key, hover or scroll event. Dry runs inject the labelled answer and check the same effect. For an absent target require null, expected refusal, zero dispatches and unchanged state. A click can succeed yet change nothing. Specify “click the title link in PR #1960” and never search descendants. If the claim requires the entire card to work, keep that separate claim.
6. **Build large static pages from board markup and inline CSS** with deterministic invented rows, repeated names and targets near the end. Extend the `from` precedent (`evals/layout/cases/bar-middle/case.json:6`). Measure actual snapshot lines during dry runs around 125, 600 and above 613. Include distinct held-out structures. Avoid redacting live exports because hidden fields can survive. Recreate real misses synthetically.
7. **Act next**, then seed parameters (`given`) before value or count. Actions unblock ordinary cases and expose the reported drop-down problem. Cover open, text and deterministic tab handling with code tests (ADR 0134 §§2,7 and Order of work). This reverses ADR 0133 §5’s seed-first ordering after layout.

## 3. Command contract

All commands below follow `pnpm evals`. Validate every selector against the catalogue, union by exact ID, deduplicate, sort and run ordinary first. Keep one ability per invocation so a verdict and budget have one owner.

| Arguments | Output and effect |
|---|---|
| `--list` | Entries, availability, use, freshness, ordinary IDs and ordinary/held-out counts like `layout/align 11/5`. Free, no browser or writes, exit 0. |
| `act`, `act/click`, `act/click/same-name-links`, `act/click act/select` | Ordinary cases at the named scopes. Print `PARTIAL`, selected/total, omissions, grades, retries, cost and local path. Exit 0 only if all selected are right. |
| `layout --held-out` | Six held-out only, same partial rules. |
| `layout --dry`, `layout/space --dry` | Prove all 20 or three ordinary cases respectively in Chromium. Print counts and errors, no persistent writes or model, exit 0 if correct. |
| `act/click --model NAME` | Ordinary comparison only, visibly mark override, same partial rules. |
| `layout --full` | Print full scope, model, both splits, grades, costs, duration, evidence paths and verdict. Exit 0 only on pass. |
| `act/clik`, no arguments, empty selection, explicit held-out ID | Name error and valid choices or remedy. Exit 2 before spending or writing. |

Reject mixed abilities, unknown flags, any individually empty selector or conflicting modes with 2. Use `--list` alone. `--full` and `--held-out` each require one bare ability and no other flags except optional `--dry` for `--held-out`. `--model` requires ordinary paid selection. Failure or incomplete exits 1, interruption 130.

Every paid run first dry-checks its entire selection. Preflight failure leaves no run files. After spending, retain incomplete records locally where possible. Store calls, grades, costs and summary under `LINGTAI_HOME/evals/<ability>/<unique-run>/`. Only completed full runs, failures included, also write `evals/<ability>/results/<run>.md` and refresh `prompt.snapshot.md` from the first ordinary prompt. Publish the summary last, atomically. No automatic commit.

## 4. Pass and staleness

Before spending on full runs require both splits and every registered scenario represented. Require the scored IDs to equal the entire catalogue, each exactly once with three finished trials, unchanged inputs and all writes successful. Grade first answers, report retry recovery separately. Reject any miss, unexpected absence, unreadable answer, wrong target, action, value or effect. Allow one layout false-alarm case across both splits combined, only if every error on it was a false alarm. Act allows zero (`score.ts:22–43`, ADR 0134 §7). Never combine partial or historic reports, even if their union covers every ID.

After review, copy the full pass’s run ID and inputs into `Ability.passed` independently of `use`. A pass is stale exactly when one of these inputs differs.

- `promptIdOf`, ordered full model names, runtime, pinned Playwright/browser revision
- digest of sorted IDs, case JSON and HTML bytes, including labels and split
- repetition count, false-alarm limit, shared snapshot revision or per-ability execution and grading revisions.

Bump revisions with semantic changes including parser, retry, measurement or action changes. Check inputs again before publishing. Ignore unrelated commits, results and timestamps. Missing baseline means never, unresolved inputs mean unknown. Include a versioned JSON header in full reports. List the latest full outcome separately. Flag a newer matching failure for review even when the recorded inputs still match. Treat old reports without headers as history. Nothing changes use automatically.

## 5. Failure tests

Use fake ports to assert zero spend on bad selectors, malformed labels or failed dry checks. Test overlap, missing trials, split-wide thresholds, retry masking, write failures, cancellation and each freshness input independently. Simulate a cap between trials and an overpriced retry. Assert incomplete, no further calls and no published result. Test simultaneous starts with distinct run IDs and atomic snapshot replacement. Exercise no-op clicks, wrong rows with identical effects, absent targets, duplicate options, blocked requests and context isolation in dry Chromium integration tests.

## 6. Landable order

1. Add pure selection and counts over layout. Expose listing and dry selection only. Pin existing whole dry behavior.
2. Separate partial and full scoring, paths, summaries and freshness before enabling paid selectors. Amend ADR 0133 §§1,5–9 for commands, synthetic data, order and records. Amend ADR 0134 §§2,7 for pass, revisions and owner control. Doctor can compare packaged inputs and mark unavailable fixture checks unknown.
3. Add native `select` to action vocabulary, schema, prompt and adapter. Require one enabled option by exact label and use `selectOption`. Reject ambiguous or unsupported controls. Today fill calls `locator.fill` (`packages/verify/src/ports.ts:163–178`, `packages/verify/src/playwright.ts:525–531`).
4. Register act with fixtures and effect checks for every model-driven verb. Leave acceptance off.

## 7. Costs, cuts and open decisions

The two saved layout runs cost $0.0302 combined. Keep one $5 ledger including retries, $0.30 reserve and stop after any call above $0.30. Count unpriced calls at $0.10 separately (`score.ts:12–20,86–110`). An expensive call can overshoot. Revisit budgets if full runs stop fitting. Manual revisions can be forgotten. Cut held-out-only diagnostics first. Owner decisions remain whether to retire that flag and whether layout should also require zero false alarms.

## 8. Fit, scale and security

Use a small CLI registry of readers and graders, Effect IO, shared verify ports and sequential execution. Listing scans files linearly. Scheduler events and database changes are N/A. Skip a plugin framework and paid CI. Serve only selected pages on loopback, reject symlinks and traversal, block external browser requests and keep labels and credentials out of prompts. Use the existing tool-free runtime (`run.ts:298–310`).
