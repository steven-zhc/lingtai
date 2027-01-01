# 0.18.0: tickets made on the board

**Proposal.** The [discussion draft](0.18-zh.md) leaves the design open.
The [0.18.0 milestone](https://github.com/steven-zhc/lingtai/milestone/14)
includes closed issues for other work.

## The goal

A person discusses a requirement on the board, over several turns, and the
board turns the conclusion into tickets. The tickets follow what this
repository has learnt about writing them: one pass each, every claim about the
code with a `file:line`, the four-row table, Edges and Out of scope, a *Done
when* a test can check, the chain in *blocked by*.

## What already exists

- **A discussion on a ticket** ([0033](../../decisions-archive/0033-the-third-kind-of-agent.md)):
  The task page lets you discuss an existing ticket and choose *Use for the
  next attempt*, *Add to the ticket* or, when available, *Add to this decision*
  (`apps/board/src/app/discussion.tsx`, `apps/cli/src/discuss.ts`).
  This proposal starts before a ticket exists.
- **How a ticket is written here.** See [project instructions](../../../CLAUDE.md)
  and the [write-ticket procedure](../../skills/write-ticket/SKILL.md)
  for splitting, drafting, checking and confirming tickets.
- **Ticket size affects cost.** The [ticket guide](../../tickets.md) compares
  two tickets on the same setup, one costing $0.92 and the other $17.24.

## To discuss before cutting

- **Where it lives.** Should one discussion on a project page produce several
  tickets? How would it connect to the task page?
- **What the assistant may read and do.** Can it check a `file:line` against
  a known commit in the mirror? Copilot cannot guarantee a discussion without
  tools. What access should the assistant have?
- **The five questions.** Should the last turns ask up to five questions
  about decisions that change the result, with options and a recommendation?
- **Where tickets go.** GitHub issues, or local tickets (see #1226 and #1227)
  for a project without GitHub. Should each get a configured kind,
  `lingtai:hold` by default and dependencies recorded as *blocked by*?
- **Acceptance from 0.17.0.** Which use cases should the board put in the
  ticket for [acceptance](../../acceptance.md) to check?
