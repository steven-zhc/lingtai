# Context, version 1 (frozen for all proposers)

Code is cited at commit `edc5e24075b11b7a4523d710a7fc2aa0f143163d`, the published
tip of `steven-zhc/studio` on 2026-12-30. Lines are `path:line` at that commit.
The event log and the meeting folder exist only on the Chair's machine, so the
figures below are the only log evidence a proposer has. `seq` numbers are from
this log and prove what happened; they are not durable citations.

Everything here is a **fact** the Chair read, unless marked otherwise.

## 1. What has been built since the issue was written

- **A split exists.** 0118 §12 and 0108 §6: triage may answer `TicketTooBig` with
  a plan, and the system then splits the ticket with no person approving it
  (#1262, closed 2026-11-19). At most 8 children, each with body, kind, the
  parent's `Done when` items it covers, and the chain between them.
- **Once per root ticket.** `BOUNDS.ticketSplits: 1`
  (`packages/domain/src/failure/respond.ts:593`). A child is never split. A parent
  that is too big again goes to a person.
- **Where a split can start today.** Only from a wait's triage. `actionFor`
  maps the cause at `respond.ts:1094-1097`. The writer
  (`packages/conductor/src/split-ticket.ts:221`) refuses unless the ticket is
  `blocked` on that `waitId`, so a ticket nobody has claimed has no path to it.
- **An oversized diff stops before a reviewer is paid** (0108 §14), measured
  against `runtime.budget.diff`, 400,000 characters in the live recipe. Since
  #1727 (2026-12-09) pure renames and the unchanged part of long lines take no room.
- **A run that meets its turn or wall limit** goes to triage, which answers
  `Unfinished` or `TicketTooBig` (0108 §12, #1260).

## 2. Where a check could sit

- The steps are a closed set in a fixed order: `claim`, `admit`, `prepared`,
  `design`, `implement`, `build`, `review`, `merge`, `end`, plus the router
  `proposed` (0103 §1). Only `admit`, `design` and `implement` can ask (0103).
- The queue is computed on each look and stored nowhere:
  `selectRunnableEffect` (`packages/conductor/src/queue.ts`) subtracts the log's
  states from what GitHub offers. Order is kind, then number.
- The body is fetched once, just before the claim is appended
  (`packages/conductor/src/conduct.ts:3661`), and recorded on `TicketClaimed`
  (0109 §1). A claim is one attempt. The queue's listing carries no body (0109 §1).
- `admit` accepts only what a plugin's own `at` allows (0103 §11). This
  repository declares `admit: []`.
- **This repository's recipe runs a design agent** (`claude-opus-5-5`) on every
  ticket after `prepared` and before `implement`. It reads the body and the code.
  Its action can end `Drafted` or `Asked`, among others
  (`packages/domain/src/action.ts:277-307`). Neither carries a size.
  `design` is optional: an unconfigured one does nothing (0103 §10).
- **The queued page already shows a start estimate** (#914,
  `apps/board/src/lib/queued-estimate.ts`): a pure function over
  `ticket_report`, the median machine time of tickets landed in 30 days, null
  under 5 tickets, and a missing input draws nothing.
- `ticket_report` holds per ticket: kind, outcome, attempts, fix rounds, machine
  time, waits, cost by purpose, and the landed diff's files and lines
  (`packages/projector/src/ticket-report.ts:146`). It holds no body and no paths.
- **Sizing guidance is written down in one place and missing from another.**
  `doc/tickets.md:85-107` tells a ticket's writer to be able to say what the diff
  looks like, that "Size is the biggest lever", and to split a ticket that makes
  four decisions into four. The skill it offers to users,
  `doc/skills/write-ticket/SKILL.md`, is described there as splitting by that
  rule. This repository's own `.claude/skills/write-ticket/SKILL.md` and
  CLAUDE.md's *Opening an issue* say nothing about size.

## 3. What the log shows

Read-only queries on 2026-12-30, project `lingtai`. Log span 2026-10-20 to
2026-12-30, 120,745 events. 1330 tickets landed, 20 closed, 3 open.

### How often a ticket really was too big

| Ticket | What stopped it | What a person did |
|---|---|---|
| #892, 11-05 | `DiffTooLarge` 759,330 characters | Measurement bug, fixed by #937. Landed |
| #1118, 11-13 | `DiffTooLarge` 439,570 | Split into 2 children by a person's click. `TicketClaimed` seq 36778 to the stop at seq 36806: 24 minutes, $8.55 in all |
| #1242, 11-18 | `DiffTooLarge` 434,778, again 438,359 | Approved once, then closed and split by hand into four tickets. $16.00 |
| #1723, 12-09 | `DiffTooLarge` 976,795, again 483,238 | 1263 pure renames. Approved twice, landed. The cause is what #1727 fixed |

- Those four are every `DiffTooLarge` stop in the log.
- `TicketSplit` occurs once (seq 36819, #1118), before #1262 landed. **The
  automatic split has never run in this log.** There is no `DiffTooLarge` since 2026-12-09.
- A run that met its turn limit occurs once as a routed stop (seq 478,
  2026-10-20: 351 turns against 350).

### What tickets cost

"Cost" adds reported and estimated dollars, for analysis only.

| | median | p75 | p90 | p99 | max |
|---|---|---|---|---|---|
| October, 279 landed | $3.55 | $6.61 | $12.01 | $43.69 | $101.49 |
| November, 725 | $4.09 | $7.24 | $12.71 | $49.63 | $67.00 |
| December, 326 | $5.04 | $8.68 | $15.60 | $57.90 | $86.30 |

- The dearest tenth of tickets (by cost, all 1330) took 39% of the money and averaged 5.0 fix
  rounds. The cheapest five tenths averaged under 0.5.
- Correlation, on logs of cost and lines: cost with lines changed 0.69, cost
  with fix rounds 0.76, lines with fix rounds 0.40.
- The 135 landed tickets above 1306 changed lines averaged 2.81 fix rounds and
  0.70 waits. The rest averaged 0.97 and 0.16.
- Reported dollars by step, all passes: first `implement` $1424, later
  `implement` rounds $976, `design` $1484, judges $255. Most Codex reviews report
  no dollars. One pass's design costs $0.87 at the median, $1.57 at p90.
- A wait a person resolved stood 0.95 hours at the median and 10.1 hours at p90 (334 waits).

### Can size or cost be predicted from the body?

A back-test on the 936 landed tickets whose first claim recorded a body
(2026-11-05 on). Each of the last 636 was predicted only from tickets that had
landed before its claim. Three simple predictors: the median of the last 100 of
the same kind; a regression on kind, body length, paths named, `Done when` items
and `Edges` items; the median of the 10 tickets sharing most named paths.

| Predicting | Method | Rank correlation | Within 1.5x | Half are off by more than | Flag the top 10%: right |
|---|---|---|---|---|---|
| Cost | kind | 0.41 | 42% | 1.62x | 15 of 64 |
| Cost | regression | 0.49 | 42% | 1.60x | 18 of 63 |
| Cost | shared paths | 0.25 | 39% | 1.73x | 9 of 64 |
| Lines | kind | 0.50 | 30% | 1.95x | 13 of 68 |
| Lines | regression | 0.66 | 36% | 1.83x | 26 of 63 |
| Lines | shared paths | 0.32 | 27% | 2.12x | 18 of 64 |

"Right" means the ticket really was in the top tenth: over $14.83, or 1306 lines.
It does not mean the ticket needed a split.

**The two tickets that did need one**, scored by the regression on what had
landed before them: #1118 at the 39th percentile for lines and the 25th for cost;
#1242 at the 59th and the 36th. Both were wide mechanical `tech-debt` changes
naming 18 and 19 paths.

## 4. Limits of this evidence

- Only two genuine cases. No rate or threshold for "needs a split" can be fitted to two.
- **Selection**: these tickets were already sized by whoever wrote them. A
  repository with less careful tickets may look different. Other projects in this
  log have 1 to 8 landed tickets each, too few to say anything.
- Nobody has recorded whether a dear ticket *would have been cheaper split*. That
  is a counterfactual the log cannot answer.
- The predictors are deliberately simple. **Unknown**: how well an agent reading
  the body and the code would do. Nobody has measured it.
- The recipe changed during the period (models, limits, `concurrency`, the
  acceptance step), so cost is not one stable process.
- The regression and its features were written by the Chair for this packet.

## 5. Related issues

- #914 (closed): the queued page's start estimate.
- #891, #892 (closed): the oversize stop before review, and approving a clipped review.
- #937 (closed): the diff is measured from the merge-base.
- #1260, #1261, #1262, #1263, #1271, #1272 (closed): limit triage, the split's
  safety rules, the automatic split, the parent's last attempt, children's kind and milestone.
- #1727 (closed): renames and long lines take no room in the measured diff.
