# `acceptance:`

| | |
|---|---|
| **Does** | Has an agent write the ticket's acceptance cases from its body, parses them, and commits them alone at `verify.cases` once the implementer has finished. |
| **Write it at** | `implement` — beside the `agent:` that writes the change. Both start together; the cases are committed after the implementer's last commit, and only when it passed. |
| **Needs** | `acceptance: <runtime>`, the agent that writes the cases, and a `verify:` block in the recipe. |
| **Refuses** | A recipe with no `verify:` block, an implement-only runtime, and any step but `implement` (`design` is refused by name: it moved). |
| **Watch out** | It never returns a design document, so the drafter's is what `implement` is briefed with. Cases a person already wrote at the path are kept and no agent runs. |

Reads the ticket's body, the recipe's `verify.example` and the frontmatter of every `SEED.md` under
`verify.seeds`, and asks the runtime for the cases as its reply (`packages/actions/src/acceptance-action.ts:362-378`).
It is shown the design note (when `design` wrote one) and never an implementation or a browser. The agent does not write in the worktree: the action
parses the reply, and only cases that parse are written and committed as `test(acceptance): the cases for #<n>`
(`packages/conductor/src/keep-port.ts:68`), with `--only` on that one path.

The cases are a Markdown file, one `## ` heading per use case, each line a step that begins `given:`, `do:`,
`check:` or `look:`. **A case that needs state before it starts begins with `given: <seed> <sentence>`**: it chooses
one of the project's seeds by name, from each seed's name, description and params, and says in a sentence what state this
case needs. A seed makes one kind of data, so the line names the one whose data the case needs and Lingtai runs that
seed's `needs` chain first, skipping each seed already taken (see the [reference](../reference.md#how-a-given-line-runs)); a case that needs none has no
`given:` (`acceptance-action.ts:114-138`). The grammar, the seed directory and what a seed is are in the
[reference](../reference.md#where-acceptance-cases-run--verify-the-recipes).

## What it does

- **Cases that do not parse** are sent back once, with the parser's refusals quoted, in a session of its own.
  Unparsable twice, the step does not finish and no round is bought. A `given:` naming a seed the project
  does not have is one of the refusals, and the reply lists the seeds there are (`acceptance-action.ts:226-250`).
- **A question** instead of cases ends the step `asked`, as a drafter's does.
- **Cases already at the path** are read from git: the last commit that touched it. If its subject is
  `test(acceptance): the cases for #<n>` it is this action's own from an earlier run, and is written again from the
  body and committed only if it changed. Any other subject is a person's, and the action passes with *cases were
  already written*, running no agent (`acceptance-action.ts:346-359`). A person's cases are not parsed here; `verify`
  at `build` reports on them. A history that cannot be read does not finish: it is never taken for "absent".
- **A small model checks the cases before they are committed, as a best effort** (`verify.checkModel`,
  `acceptance-action.ts:105`, `:612`; 0132 §7): every step must be one the runner can do, so a `do:` asking for a key,
  a hover, a scroll, a second tab, an upload or a command line is refused with the steps named. The refusal goes back
  once; a second is an environment failure, a person's, and buys no round. **A check that times out, errors or answers
  unreadably does not block**: the cases are committed and the evidence says `check skipped: <why>` (`casesCheckOf`,
  `acceptance-action.ts:382`). A commit is not proof the runner can do every step; expect an unsupported one as a red.
- **It runs beside the implementer at `implement`.** The two start together, and the cases agent never sees the code
  (`recipe.ts:1585`, `:1823-1829`, 0132 §7). Lingtai commits the cases alone after the implementer's last commit,
  once the check passed or was skipped. **Spend** is one `RunSpent`, summing every run.
- **`do: open /path at <W>×<H>`** sets the window first (`at <W>` keeps height 720); the default is 1280×720
  (`packages/verify/src/window.ts:1`).
- **On a red `verify:` both agents run again, each on its own files.** The fixer changes the code, and a step it believes
  is wrong it answers with `Disputed`, which goes to the cases agent rather than to a person. The cases agent answers
  *the cases stand*, or *line N changes, because the ticket says …* with the quotation; a change without one is refused.
  A changed file is checked as above and committed alone as `test(acceptance): the cases for #<n>, round <k>`; a round
  where neither changed anything reaches a person (0132 §7). **The round's evidence does not carry `check skipped`**:
  a skipped check there still commits the changed cases, and the result says only that they were committed
  (`acceptance-action.ts:687`); nothing in it tells you the check did not run.

## Where it may be declared
`implement` only, beside the `agent:`. At `design` it is refused by name (`recipe.ts:1829`): it moved.

## Parameters

| field | type | required | what it means |
|---|---|---|---|
| `name` | string | yes | How every verdict and reading addresses this action. |
| `acceptance` | string | yes | The runtime that writes the cases, the same names as `agent:`. |

## Examples

```yaml
implement:
  - name: build it
    agent: claude-code
  - name: cases
    acceptance: claude-code
```

## What it refuses

Declared at `build:` (or `design:`), the recipe is refused when it resolves, before a worktree or any money, by a
sentence saying the cases are written beside the implementer, which is `implement`.

### When no seed fits

An agent asked for a case whose state no seed makes neither invents a seed's name nor leaves the case out. It
answers with one fence instead of cases (`acceptance-action.ts:204-220`):

````
```missing-seed
the state a case needs and no seed makes
```
````

- On a `spec` ticket `implement` stops for a person and the board says *missing test data* with the state. The
  remedy is a seed for a new kind of data, or a param on the seed that makes that kind when the state is a new state of data a seed already makes (`lingtai seed write "<the state>"`, then `lingtai seed merge <name>`) and
  `lingtai requeue #<n>`, since the answer is redone in a worktree that has it (`acceptance-action.ts:221-224`).
- On a `brief` ticket it is a decline, below, with the missing state as the reason. An empty fence is refused.

### Declining, on a `brief` ticket

A `brief` ticket (0132 §8) may get no cases. Its prompt says so, and the agent then answers with a single fence
instead of the cases:

````
```no-cases
why nothing here can be checked by a person in a browser
```
````

- The action passes, commits nothing, and records the reason on the step's result (`declined`). `verify`
  reads it from the attempt's last such step, only where no cases file exists, and fills the reason of *Acceptance
  not passed* on the PR (`packages/actions/src/verify-action.ts:247-263`). Cases at `verify.cases` always win: they
  mean cases exist.
- On a `spec` ticket, or one whose mode is unknown, the same answer is refused like cases that do not parse:
  the agent is asked once more, and a second refusal is `AnswerUnreadable`. An empty reason is refused everywhere
  (`acceptance-action.ts:296-300`).
- The PR links a screenshot (#1650) only where `board.host` names an address reachable from elsewhere; unset,
  `0.0.0.0`, `::`, `localhost` and loopback print the path, since a loopback link is dead on the code host.

## Related

- [`verify`](verify.md) — runs the cases this one writes, at `build`.
- [`agent`](agent.md) — the drafter whose document `implement` is briefed with.
- [`plugins/index.md`](index.md) — the sixteen, and which step each serves.
