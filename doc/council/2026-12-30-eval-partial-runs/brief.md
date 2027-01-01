# Brief: running the evals part by part

Version 1, 2026-12-30. Frozen for the independent proposals.

## Request (the owner's, translated from Chinese)

Decide how Lingtai's evals should be designed, above all how to run them in parts, by scenario. "There will be more
and more evals, and it is not possible to run them all each time. I want to run them part by part, or scenario by
scenario: only *click*, for example."

## Background, as the owner states it

- Acceptance checks in a browser whether a ticket was done right. It is off, because its results could not be trusted.
- It is being rebuilt as separate abilities (layout, act, value, count, ...). Each takes its own eval first. After it
  passes, the owner decides whether to turn it on.
- The model answers only small questions, such as which element on the page is described. Code decides right or wrong.

## The current draft (may be overturned)

Select by ability / scenario / case, where the command follows the folders:

- `pnpm evals act`, `pnpm evals act/click`, `pnpm evals act/click/same-name-links`
- `pnpm evals act/click act/select`: several at once
- `pnpm evals --list`: every ability, scenario and case count, at no cost
- A partial run's result says that it covered only a part, and does not count as a pass.
- An ability passes only when the whole of it was run, held-out cases included.
- An ability is run again only when its own prompt or model changed.

Three tickets were planned and none is open: (1) selection by ability, scenario and case, with layout's 20 cases moved
into scenario folders; (2) fix the drop-down; (3) the real act eval, `pnpm evals act`.

## Questions to answer, every one

1. Are three levels enough? Is a scenario a folder, or a tag in the case? May a case belong to several scenarios?
2. How do held-out cases work with choosing a scenario? What happens when a held-out case is named directly?
3. Is a partial run's result kept in the repository, or only printed?
4. How does one know which abilities need a new run? Should a command say so?
5. Does the act eval grade only the model's choice, or also the effect of the click or the typing?
6. How do pages of real size get into the case set without real data?
7. Which ability is next?

## Constraints

- Discussion only: no code change, no ticket, no commit. Nothing is done until the owner agrees.
- Nobody runs an eval that costs money. `--dry` is free.
- A claim about what the code does today cites file and line.
- Results are for one developer who owns this repository. Keep the design simple.

## Not in scope

Writing the code; turning any ability on; the evals of case writing or of the judge, beyond not blocking them.

## Owner's stated leaning, open to challenge

For "click the card of PR #1960", where only the title link inside the card opens anything, the owner would have the
case say which link to click, and not have the tool guess.
