---
name: write-ticket
description: Use when writing, editing or judging a GitHub issue for this repository.
---

# Writing a ticket

Read the issue and the relevant code before making claims. Every code claim
needs a `file.ts:line` you checked. For observed behavior, quote an event `seq`
and cite a GitHub issue as the durable reference.

## Before filing

- Size the change so its diff fits one attempt and one review. Split distinct
  decisions into separate, checkable tickets. Name the reach of a broad mechanical
  change under *Watch out*.
- Give the issue one kind label: `bug`, `tech-debt`, `feature` or `documentation`.
  The resolved live recipe chooses kind priority and assignee rules. It can run
  more than one attempt at once. Add `lingtai:hold` until an agent should take it.
- Put dependencies in GitHub's native *blocked by*, not in the body. An open
  blocker holds the issue; a closed blocker does not. In team mode, a blocker
  from this repository can also release it once landed on the personal branch.
  An unreadable list, an oversized list or a blocker in another repository
  still holds. Null dependency data is unknown, not zero.

The dependency API wants the blocker's numeric `.id`, not its issue number or
GraphQL `node_id`. Use `-F` for an integer, then read the list back:

    gh api repos/steven-zhc/lingtai/issues/<dependent>/dependencies/blocked_by \
      -F issue_id=$(gh api repos/steven-zhc/lingtai/issues/<blocker> --jq .id)
    gh api repos/steven-zhc/lingtai/issues/<dependent>/dependencies/blocked_by \
      --jq '.[] | "#\(.number)  \(.title)"'

## Body

Start with a compact table for a person scanning tickets. The rest is the
agent's full prompt. The board recognizes these opening rows:

    | | |
    |---|---|
    | **Problem** | The failure, not just the area. |
    | **Want** | What is true when this is done. |
    | **Fix** | The shape of the change, not a prescribed diff. |
    | **Watch out** | A trap, cost or silent failure, if there is one. |

Leave *Watch out* out if there is no trap. Put a real trap in that row so a
reader sees it. Do not add more rows: use sections for the detail.

### Use cases

An agent that writes a `feature` ticket writes `## Use cases` after the table,
before the rule. A ticket a person wrote may be without it; do not add it when
you only edit one. Give each use case a `###` heading and one or two sentences
about what a person does on a page and sees. For example:

    ## Use cases

    ### A closed PR opens from the last column
    Clicking its card opens the PR page, which says it closed without merging.

At `admit`, a `bug` or an issue without `## Use cases` becomes `brief`; other
issues become `spec`. A person's label wins. Exhausted `brief` acceptance
can land red, with *acceptance not passed* in the PR.

Do not write `given:`/`do:`/`check:`/`look:` lines in the issue. At `implement`,
the acceptance agent starts beside the implementer, derives cases from the
ticket, and commits them after the implementer's last commit.

### Evidence and finish

- Lead with the event seq, log excerpt or exact output. Explain why a failure
  stayed hidden when that matters. Every statement about code cites a line read.
- `## Edges` names each applicable boundary and its rule: failed reads,
  restarts, concurrent attempts, pauses, drains, disconnections, retries, null
  values and costs to later tickets. Say when a case does not apply.
- `## Out of scope` says what a reviewer must not hold this ticket to.
- `## Done when` uses checkboxes a person or a test can verify. Never ask for
  `pnpm test:integration`, `pnpm test:all` or `pnpm test:db` here.
- `## Related` says what each related ticket decided, not only its number.
- If the ticket adds a screenshot, say that the operator uploads it to R2.
