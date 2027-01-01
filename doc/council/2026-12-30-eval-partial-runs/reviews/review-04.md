<!-- of version 7; codex, council-evals-r4 on Harbor, ctx_86b65b9208af -->
raw:
# Reliability review — revise

## Blocking defects

1. **The first non-browser eval already breaks one-shot `ask`.** Seed names need resolving to definitions. Production expands the sentence, includes previous givens, uses the recipe model, retries a misfit unchanged and adds feedback on a one-of conflict. The example omits context and reads an absent `input.model`. `paramsSchema` and `asParams` are private (`packages/verify/src/seed-loop.ts:125–145,185–223,306–349`). Extract the production retry logic, inject a budgeted model call and retain the first grade separately from recovery (ADR 0133 §3). Give each definition a way to prepare input and supply a valid dry answer. Seed `set/empty` constraints cannot be fed to `asParams`, which requires seed keys (`seed-loop.ts:146–157`). The act example’s `value: null` also fails `asAct`, which expects a string or omission and requires a reason (`packages/verify/src/run.ts:263–273`).

2. **A valid judge answer can disappear.** At acceptance-red the declared runtime may lack schema support. `linesIn` then needs text, offered causes and failed-line evidence. An unreadable answer triggers a fresh session with feedback (`packages/conductor/src/conduct.ts:4014,4095–4109,4156–4198`). Today's eval creates Claude and its adapter discards text (`apps/cli/src/evals/run.ts:298–310`, `apps/cli/src/verify.ts:159–170`). Let the definition choose the production runtime and consume its full outcome. Test text-only success, retry and crash separately. Grade an unreadable first answer wrong even after recovery. A runtime crash makes the eval incomplete.

3. **Keep pass rules under runner control.** Correct refs plus two failed measurements can score right on an expected failure (`packages/verify/src/run.ts:974–986`, `apps/cli/src/evals/layout.ts:201–216,266–267`). Keep the planned fix first. Capture measurement errors on each attempt before retry can obscure them. A genuinely hidden element remains a valid finding. Require complete coverage and three graded repetitions before allowing a pass. Let `passes` set only permitted tolerances. Apply layout’s one false-alarm allowance once across both partitions, only when every wrong repetition in that case is a false alarm. Test one in each partition and a mixed wrong-element case (ADR 0134 §7, `apps/cli/src/evals/score.ts:25–43`).

## Other risks and corrections

- Editing only the instructions for previous givens leaves the sample hash unchanged because `before` defaults to empty (`seed-loop.ts:189,206–219`). Hash representative branches, schemas and recipe additions, and qualify what “unchanged” means. `measured()` compares registered passes, never the latest run (`packages/verify/src/abilities.ts:318–339`). Compare history separately. Scope `--full --model` to the actual runtime/model pair, refuse incompatible overrides and label comparisons by shared coverage. If one shared ordinary case improves while six held-out cases go unrun, say “better on one shared case” and show the omissions. Zero shared cases means incomparable.
- `buildReviewPrompt` incorporates recipe text, while dispatch composes parts and supports Codex (`packages/actions/src/agent-action.ts:737–759,836,1198–1235`). `prompts/ticket.md` also needs recipe, split and redo insertions (`packages/conductor/src/conduct.ts:6046–6099`). Reuse final assembly. Rehydrate translation maps and sets locally (`packages/verify/src/translation.ts:573–581,617–631`). ADR 0133 §5 excludes a translation rollout.
- **Act** can turn a null-ref click into a page keypress. Grade the original action and value alongside effects. Distinguish page targets from absence. The dropdown example assumes selection support, but production calls `.fill()` (`packages/verify/src/run.ts:665–685`, `packages/verify/src/playwright.ts:512–528`). Defer select until supported.
- Two evals can spend $10 under v7. Retain ADR 0133 §8’s shared $5 cap across retries and count unpriced calls at $0.10 (0134 §7). Align 0133 §§3,7 with overrides and JSON.

## Cuts and order

Keep seed before act (0133 §5). It tests the abstraction cheaply without another browser fixture. Keep `input/expected` internally. Normalize the 20 existing layout files on read and preserve optional `from`, which contradicts the four-field rule (`evals/layout/cases/bar-middle/case.json:6`). Keep source labels, drop the existence test. It cannot prove which function ran. The ability entry holds rendered text, schema and model, so supply source labels for layout too (`packages/verify/src/abilities.ts:38–44,225–226`). Test dispatched requests with fakes. Filesystem checks belong in integration (CLAUDE.md:401–405).

## Scores

Architecture 3/5 (retry logic missing), reliability and correctness 2/5 (false passes), requirements 3/5 (runtime gaps), maintainability 4/5 (local definitions), cost 3/5 (cap multiplies), testability 4/5 (injectable ports). **Weighted 2.95/5.**

Static review at `c3b2f0d2b`. These are code-based counterexamples. I ran no evals and make no incident claims. `doc/council/workflow.md` was absent.
