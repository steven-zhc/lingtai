Subject: Commit with fixes to adoption, grading, comparison and status

**Recommendation — commit with the fixes below.**

## Must fix before commit

Mirror 0133 edits in Chinese.

- **0134 §2** contradicts human adoption. Replace “One that asks a model is turned on once its eval advises adopting it (0133 §7).” with “A person may enable a model-backed entry regardless of the advice or without a run (0133 §7).” Replace “After a prompt changes” through “model is now another.” with “Keep `use`. Remove `passed` and move `falseAlarms` to `evals/adopt.ts`. After changing a recorded prompt, use `pnpm evals <eval> --adopt` or `pnpm evals <eval> --adopt none`. Warn before running if live and production models differ. On model change, remind the operator to update the recipe.” See `packages/verify/src/abilities.ts:61–67`.
- **0133 §7** replace “A run is compared with that one and no other.” with “Advice always compares against live when present. Parts and `--against` compare without a summary agent or advice. Only finished runs serve as baselines.” After “80% of each.” insert “This threshold governs advice. Diagnostic comparisons need one unchanged case. Match by case and fixture hash. Apply today’s tolerances to both sides. Divide lost correct repetitions by live correct repetitions on shared cases. Exclude summary costs.” Otherwise a one-case comparison fails against 20 cases.
- **§§3–4** replace “unless `--model` names another” with “with only a compatible model override allowed. Hash rendered branch samples, response schema and recipe additions”. In §1 change “a prompt has changed” to “a prompt or its input formatting has changed”.
- **§6** replace “There is no total.” with “There is no total. Every item must pass for a correct repetition. Require a nonempty reason before every result, score or recommendation. Any grading-rule change bumps the version. Retry grader failure once, then interrupt.” Replace “4 passes” with “the grader specifies its pass threshold (for example, ≥4)”. Allow aggregate grading by replacing “Each item is graded in one way only, which is settled when the eval is written.” with “One grader per eval may combine several judgments.”
- **§7** replace “It has no tools” through “case’s name.” with “The tool-free summary agent (`claude-sonnet-5-6` in `evals/summary.ts`) receives only computed comparisons, item results and reasons, cost and time. For held-out cases send only counts and failed items.”
- **§9** replace “the commit; and the advice” with “commit and dirty status, case hashes, grader kind/version, live snapshot and comparison ID, timing, priced and unpriced usage, and advice. Hash oversized inputs and answers, keeping originals local. Omit personal paths and session IDs”.
- **Status** replace “without parts, saved JSON” with “without scenario/case selection, consolidated result JSON” (`apps/cli/src/evals/run.ts:139,262`). In 0134 and `doc/README.md:121`, “not built” → “partly built”, “Until a part of this is built” → “Where this remains unbuilt” (`abilities.ts:108–116`, `packages/verify/src/run.ts:1047–1059`).
- **`doc/glossary.md:95` and 0133 opening** replace “cases whose right answer is known” with “cases with human-approved success criteria”. In the glossary replace “one prompt” with “a prompt and model”. In Context replace “ships with a green suite” with “can ship with a green suite” (`packages/conductor/unit/judge-agent.test.ts:239`).
- **0134 §7** replace “A prompt is changed until the ordinary cases pass” with “A prompt may be tuned on ordinary cases”. In 0133 §8 replace “Each case runs three times.” with “Complete all three repetitions even when ordinary cases miss the standard. A budget stop interrupts the run.”

## Worth fixing

- ADR §9 should include held-out totals, item counts, exclusions, every branch example and the one-case chance warning. Record extra cost, variance and two commits. The sample’s missing logo is “not found”, outside layout’s tolerance (0134 §7, `layout.ts:211–215`). Correct “达到标准” to “未达到标准”.
- Put strict schemas, scenario validation, file fixtures, browser dry checks, CLI defaults, history, multi-eval execution, UTC collisions and failure recovery in `evals/README.md`. Ticket the 16/4 migration, legacy reports, retry-proof measurement capture, rule and injection tests, formatting and Vitest discovery (0115 §2). Move rollout order to tickets. Put rubric examples and schema-order tests in `grading.md`.

## Checked and right

Patch applied outside the worktree at `ddfa1ae1c`. Five hashes match. Links resolve. Both versions agree across §§1–10, sequencing and consequences. English alone specifies return types. Use “text or prompt parts” since `agent-action.ts:804` declares `PromptPart[]`. Other cited code locations check out. The seed constraint is verifiable (`e2e/seeds/attempt/SEED.md:5`). No log here verifies the incident date. No further current conflicts found. ADR 0115 §1 permits reading repository files in unit tests. No eval ran.

