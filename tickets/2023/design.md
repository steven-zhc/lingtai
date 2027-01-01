The ticket already gives the shape. One decision it leaves open is worth writing down:

- **What the function returns:** it returns the text from `花费：` to the end of the line, including the part after `；`, with no leading `- `. The markdown bullet belongs to the report. Today's line adds it inline at `apps/cli/src/evals/report.ts:298` (`` `- 花费：${usd(r.cost.pricedUsd)}；没有价格的调用 … ` ``), and the later screen ticket will print the same text without it.
- **What it takes:** it takes the `RunResult` alone, so it reads `r.cost` and `r.advice?.…` and nothing from `ctx`. That way the `--against` case is right without any special handling.
- **The heading's `advice`:** at `report.ts:221` the check `r.advice !== null` lets an absent field through. Change that guard to `(r.advice ?? null) !== null`. Leave the rest of that expression alone, including the `ctx.against === undefined` condition, which follows the comment on the line before it: *"`--against` never advises (ADR 0133 §8)"*.
