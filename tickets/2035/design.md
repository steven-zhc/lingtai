The ticket already gives this change's shape. These are the only points it doesn't say.

**Where it goes.** The code the ticket checked on `steven-zhc/studio` is already in this worktree. `ADVISE` is at `evals/summary.ts:39-40`. `summaryAsk` (`evals/summary.ts:150-156`) picks between the two texts with `decided ? EXPLAIN : ADVISE`. So the new sentence reaches the agent only when `decision.recommend === null`, and you don't need to change any branch or add a parameter.

**The test.** Reuse the fixtures that are already in `evals/unit/summary.test.ts`:
- `open` at `:47` is row 6 with `recommend: null`.
- `keep` at `:46` is row 3 with `recommend: 'keep'`.

Check that `summaryAsk(open, {}).prompt` contains the sentence and `summaryAsk(keep, {}).prompt` does not. That is the same pattern the schema check uses at `:59-60`. The test reads the prompt string only and calls no model, so it belongs in `unit/`.

**The documents.** Each row 6 is one cell in a Markdown table, so the added rule stays in that cell and adds no new row. Don't use a `|` in the text, or it will split the cell.
- `doc/decisions/0133-a-prompt-is-measured-by-evals.md:174` currently reads "the agent decides, weighing cost and time: as good and much cheaper is worth adopting". Extend that sentence in English.
- `doc/decisions/zh/0133-a-prompt-is-measured-by-evals.md:92` and `doc/council/2026-12-30-evals/solution.md:84` are both in Chinese. Add the ticket's Chinese wording after "便宜很多，就值得采用" and after "**差不多好，但模型便宜很多，就建议采用**" respectively.

Change ADR 0133 in place, because this is the same decision stated more fully, not a new one. `solution.md:42` and `:97` also talk about cost. They are examples and a rule for comparing cost, not the row 6 rule, so leave them as they are.

**Not a measured prompt.** The summary prompt is not one of the prompts `live.json` measures: `evals/unit/live.test.ts` doesn't mention the summary. Changing `ADVISE` therefore leaves `live.test.ts` green, and you don't need `--adopt none`. If `live.test.ts` does turn red, stop and say so rather than adopting.
