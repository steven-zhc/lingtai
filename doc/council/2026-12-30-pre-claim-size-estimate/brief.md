# Brief: estimate a ticket's size and cost before it is claimed

Meeting date 2026-12-30. Source: GitHub issue #938, open, `feature` + `epic`,
created 2026-11-06, no comments. The owner chose it for this meeting.

## The request, in the issue's words

> **Problem**: A ticket too big for one pass is found out only after the money
> is spent: the diff is too large to review, or the attempt runs out of rounds.
>
> **Want**: Before a ticket is claimed, Lingtai estimates its size and cost from
> tickets that already landed. When the estimate is clearly over a limit, it
> stops for a person with a proposal to split, instead of starting.
>
> **Fix**: To be decided.
>
> **Watch out**: An estimate that stops too often is worse than none, because
> every false stop costs a person's time.

The issue says it is held for discussion: the idea was agreed as worth doing on
2026-11-06, how it works was not. It gives two reasons: #892's late
`DiffTooLarge` stop (which it calls a measurement bug, "but the pattern
stands"), and one night where a small ticket cost $0.92 and a large one $17.24.

## Questions the issue asks to have settled

1. What is estimated (diff size, rounds, cost, wall time), and which decides a stop?
2. From what, and how is "similar" decided?
3. Who estimates: a pure statistic, or a cheap agent call?
4. When: at queue time beside the start estimate (#914), or only at claim?
5. What does a stop offer (Split, Run anyway, Edit body), and is "run anyway" remembered?
6. Thresholds: fixed in the recipe, or derived from the limits it already has?
7. How is it judged? "Measure that on the log before building the stop."

## Objective

One design decision the owner can approve or reject: what, if anything, Lingtai
should do about ticket size and cost before the implementing money is spent.

## Requirements

- Answer all seven questions, or say why one no longer applies.
- Rest on the measured history in `context.md`, not on the issue's 2026-11-06 picture.
- State the cost of false stops, and how the result is judged after it ships.
- Name what happens on missing history, an unreadable estimate, a restart, two
  passes at once, an edited body, and a person's override.

## Constraints

- `CLAUDE.md` and the current ADRs govern. A design that changes an ADR's decision names it.
- A projection is a pure fold of the log. New IO is an Effect.
- Reported dollars and estimated dollars are not shown as one sum.
- No code, ticket, ADR or configuration change comes out of this meeting.

## Non-goals

- Writing implementation tickets. Changing the review's diff budget or run limits.
- Redesigning the split that already exists, except where a design needs it.

"Leave it as it is" and "close the issue" are allowed answers if argued from evidence.
