# `acceptance:`

| | |
|---|---|
| **Does** | Has an agent write the ticket's acceptance cases from its body, parses them, and commits them alone at `verify.cases` before `implement` starts. |
| **Write it at** | `design` — beside the `agent:` that drafts, in either order. The two run side by side. |
| **Needs** | `acceptance: <runtime>`, the agent that writes the cases, and a `verify:` block in the recipe. |
| **Refuses** | A recipe with no `verify:` block, an implement-only runtime, and any step but `design`. |
| **Watch out** | It never returns a design document, so the drafter's is what `implement` is briefed with. Cases a person already wrote at the path are kept and no agent runs. |

Reads the ticket's body, the recipe's `verify.example` and the frontmatter of every `SEED.md` under
`verify.seeds`, and asks the runtime for the cases as its reply (`packages/actions/src/acceptance-action.ts:362-378`).
It is not shown the design, an implementation or a browser. The agent does not write in the worktree: the action
parses the reply, and only cases that parse are written and committed as `test(acceptance): the cases for #<n>`
(`packages/conductor/src/keep-port.ts:68`), with `--only` on that one path.

The cases are a Markdown file, one `## ` heading per use case, each line a step that begins `given:`, `do:`,
`check:` or `look:`. **A case that needs state before it starts begins with `given: <seed> <sentence>`**: it chooses
one of the project's seeds by name and says in a sentence what state this case needs; a case that needs none has no
`given:` (`acceptance-action.ts:114-138`). The grammar, the seed directory and what a seed is are in the
[reference](../reference.md#where-acceptance-cases-run--verify-the-recipes).

## What it does

- **Cases that do not parse** are sent back once, with the parser's refusals quoted, in a session of its own.
  Unparsable twice, the step does not finish (`design` may not refuse), and no round is bought. A `given:` that names
  a seed the project does not have is one of the refusals, and the reply lists the seeds there are
  (`acceptance-action.ts:226-250`).
- **A question** instead of cases ends the step `asked`, as a drafter's does.
- **Cases already at the path** are read from git: the last commit that touched it. If its subject is
  `test(acceptance): the cases for #<n>` it is this action's own from an earlier run, and is written again from the
  body and committed only if it changed. Any other subject is a person's, and the action passes with *cases were
  already written*, running no agent (`acceptance-action.ts:346-359`). A person's cases are not parsed here; `verify`
  at `build` reports on them. A history that cannot be read does not finish: it is never taken for "absent".
- **Spend** is one `RunSpent` for the step, summing both runs when the cases were redone.
- **`design` redone** runs the action again and commits only if the file changed.
- **It runs beside the other agents at `design`.** Neither it nor a drafter writes in the worktree or commits, so
  they run in parallel and Lingtai commits their answers afterwards in the order they are declared
  (`acceptance-action.ts:512-515`, 0132 §7). If one fails, `design` fails and is redone whole, every agent in it
  again.

**What the check is not.** Ownership is read from the commit history when the action starts and again just
before the write. A person saving the file in this worktree in the instant between that check and the
write is not excluded: no process can exclude another's write without a lock the worktree does not have,
and nothing but the attempt itself works in it.

## When no seed fits

An agent that is asked for a case whose state no seed makes does not invent a seed's name and does not leave the
case out. It answers with one fence instead of cases (`acceptance-action.ts:204-220`):

````
```missing-seed
the state a case needs and no seed makes
```
````

- On a `spec` ticket the step does not finish: `design` stops for a person, and the board says *missing test data*
  with the state. The remedy is a seed — `lingtai verify seed new "<the state>"`, then `lingtai verify seed merge
  <name>` — and then `lingtai requeue #<n>`, since the answer is redone in a worktree that has the seed
  (`acceptance-action.ts:221-224`).
- On a `brief` ticket it is the same as declining, below, with the missing state as the reason.
- An empty fence is refused, like cases that do not parse.

## Where it may be declared

`design` only. After `implement` the author of the change would be writing its own test.

## Parameters

| field | type | required | what it means |
|---|---|---|---|
| `name` | string | yes | How every verdict and reading addresses this action. |
| `acceptance` | string | yes | The runtime that writes the cases, the same names as `agent:`. |

## Examples

```yaml
design:
  - name: draft
    agent: claude-code
  - name: cases
    acceptance: claude-code
```

## What it refuses

```yaml
build:
  - name: cases
    acceptance: claude-code
```

> the recipe is refused when it resolves, before a worktree, before an agent, before any money, by a
> sentence saying the cases are written from the ticket's body before any code, which is `design`.

### Declining, on a `brief` ticket

A `brief` ticket (0132 §8) may get no cases. Its prompt says so, and the agent then answers with a single fence
instead of the cases:

````
```no-cases
why nothing here can be checked by a person in a browser
```
````

- The action passes, commits nothing, and records the reason on the `design` step's result (`declined`). `verify`
  reads it from the attempt's last `design` step, only where no cases file exists, and fills the reason of *Acceptance
  not passed* on the PR (`packages/actions/src/verify-action.ts:247-263`). Cases at `verify.cases` always win: they
  mean cases exist.
- On a `spec` ticket, or one whose mode is unknown, the same answer is refused like cases that do not parse:
  the agent is asked once more, and a second refusal is `AnswerUnreadable`. An empty reason is refused everywhere
  (`acceptance-action.ts:296-300`).
- The PR links a screenshot through the board's file route (#1650) only where `board.host` names an address
  reachable from elsewhere. Unset, `0.0.0.0`, `::`, `localhost` and any loopback address print the path as before,
  since a link to the conducting machine's own loopback is dead on the code host.

## Related

- [`verify`](verify.md) — runs the cases this one writes, at `build`.
- [`agent`](agent.md) — the drafter whose document `implement` is briefed with.
- [`plugins/index.md`](index.md) — the sixteen, and which step each serves.
