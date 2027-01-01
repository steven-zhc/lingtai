# Context

Repository at `c3b2f0d2ba982dd8ddf37812555808a90f241aac`. Version 1, frozen 2026-12-31.

## What happens today

- No `## Use cases` heading, or kind `bug`, makes a ticket `brief`; anything else is `spec`; a person's label wins
  (`packages/conductor/src/labels.ts:95-120`).
- `spec`: red after the fix rounds goes to a person. `brief`: the cases agent may write no cases, and red lands anyway
  (`doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md:296-301`; `CLAUDE.md`, *Opening an issue*).
- Where the section is missing, the cases agent is told to use what "Done when" says a person can see
  (`packages/actions/src/acceptance-action.ts:299-300`).
- The design agent may stop and ask at most five questions, only where two readings would build different code
  (`packages/actions/src/agent-action.ts`, `ASKING_BLOCK`). A missing section is not itself a question there.
- An answer is written into the ticket's body (`doc/decisions/0118-a-hold-explains-itself.md:18`, `:254`).
- Acceptance is off in Lingtai's own recipe since 2026-12-29 (`LINGTAI_HOME/lingtai/recipe.yml:123-128`).
- `CLAUDE.md:143` tells a ticket's writer that a `feature` carries the section. Nothing in the pipeline refuses one without it.

## What ADR 0134 already proposes (status proposed, not built)

- `design` lists the claims for every ticket, from `## Use cases`, or from what the ticket says it wants where it has none;
  each claim quotes the ticket (§3, `:139-150`, `:181-184`).
- A doubt that changes an expected result is asked before any code; any other is assumed and shown (§4, `:248-263`).
- Where the claims cannot be listed, the ticket goes on and says *not accepted* (`:232-234`).
- It does not say whether a ticket with claims but no `## Use cases` is `spec` or `brief`.

## How common it is

Of the 40 newest `feature` issues (`gh issue list --label feature --limit 40`, 2026-12-31), 7 have the section and 33 do not.
Not known: how many of the 33 change a page.
