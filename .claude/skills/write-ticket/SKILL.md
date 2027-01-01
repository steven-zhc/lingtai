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
  The example recipe orders these as written: bugs before debt, features, then
  documentation. Docs are product work, but must not jump ahead of bugs.
  The live recipe's `source.kinds` sets the actual order and
  `runtime.concurrency` sets the number of attempts. In team mode
  `lingtai:pr-fix` ranks first. Within a kind, lower issue numbers run first.
  Add `lingtai:hold` until an agent should take it. Where the live recipe uses
  `take: mine`, assign the issue to its configured login.
- Put dependencies in GitHub's native *blocked by*, not in the body. An open
  blocker holds the issue; a closed blocker does not. In team mode, a blocker
  from this repository can also release it once landed on the personal branch.
  A higher-priority dependent can otherwise run before its prerequisite.
  A known open blocker whose list cannot be read, a list longer than one page,
  or a blocker in another repository still holds. Missing dependency summary
  data does not hold the issue: add `lingtai:hold` by hand until the dependency
  is readable. Null dependency data is unknown, not zero.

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
when acceptance is configured and cases are absent, the agent starts beside
the implementer and returns cases derived from the ticket. The action commits
them after the implementer's last commit.

### Evidence and finish

- Lead with the event seq, log excerpt or exact output. Explain why a failure
  stayed hidden when that matters. Put a `---` separator between the opening
  and evidence. Every statement about code cites a line read; quote a disputed comment
  or document sentence as well.
- `## Edges` names each applicable boundary and its rule: failed reads,
  restarts, concurrent attempts, pauses, drains, disconnections, retries, null
  values and costs to later tickets. Say when a case does not apply.
- `## Out of scope` says what a reviewer must not hold this ticket to. File an
  out-of-scope finding in the backlog instead of refusing the ticket for it.
- `## Done when` uses checkboxes a person or a test can verify. Never ask for
  `pnpm test:integration`, `pnpm test:all` or `pnpm test:db` here.
- `## Related` says what each related ticket decided, not only its number.
- If the ticket adds a screenshot, say that the operator uploads it to R2.
