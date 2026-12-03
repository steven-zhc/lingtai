# `acceptance:`

| | |
|---|---|
| **Does** | Has an agent write the ticket's acceptance script from its body, parses it, and commits it alone at `verify.scripts` before `implement` starts. |
| **Write it at** | `design` — beside the `agent:` that drafts, in either order. |
| **Needs** | `acceptance: <runtime>`, the agent that writes the script, and a `verify:` block in the recipe. |
| **Refuses** | A recipe with no `verify:` block, an implement-only runtime, and any step but `design`. |
| **Watch out** | It never returns a design document, so the drafter's is what `implement` is briefed with. A script a person already wrote at the path is kept and no agent runs. |

Reads the ticket's body, the recipe's `verify.example` and the `seed` path of each
`verify.environments` entry, and asks the runtime for the script as its reply. The agent does not write
in the worktree: the action parses the reply, and only a script that parses is written and committed as
`test(acceptance): the script for #<n>`, with `--only` on that one path.

## What it does

- **A script that does not parse** is sent back once, with the parser's refusals quoted, in a session of
  its own. Unparsable twice, the step does not finish (`design` may not refuse), and no round is bought.
- **A question** instead of a script ends the step `asked`, as a drafter's does.
- **A script already at the path** is read from git: the last commit that touched it. If its subject is
  `test(acceptance): the script for #<n>` it is this action's own from an earlier run, and is written again
  from the body and committed only if it changed. Any other subject is a person's, and the action passes
  with *a script was already written*, running no agent. A person's script is not parsed here; `verify`
  at `build` reports on it. A history that cannot be read does not finish: it is never taken for "absent".
- **Spend** is one `RunSpent` for the step, summing both runs when the script was redone.
- **`design` redone** runs the action again and commits only if the file changed.

**What the check is not.** Ownership is read from the commit history when the action starts and again just
before the write. A person saving the file in this worktree in the instant between that check and the
write is not excluded: no process can exclude another's write without a lock the worktree does not have,
and nothing but the attempt itself works in it.

## Where it may be declared

`design` only. After `implement` the author of the change would be writing its own test.

## Parameters

| field | type | required | what it means |
|---|---|---|---|
| `name` | string | yes | How every verdict and reading addresses this action. |
| `acceptance` | string | yes | The runtime that writes the script, the same names as `agent:`. |

## Examples

```yaml
design:
  - name: draft
    agent: claude-code
  - name: script
    acceptance: claude-code
```

## What it refuses

```yaml
build:
  - name: script
    acceptance: claude-code
```

> the recipe is refused when it resolves, before a worktree, before an agent, before any money, by a
> sentence saying a script is written from the ticket's body before any code, which is `design`.

### Declining, on a `brief` ticket

A `brief` ticket (0132 §8) may get no script. Its prompt says so, and the agent then answers with a single fence
instead of a script:

````
```no-script
why nothing here can be checked by a person in a browser
```
````

- The action passes, commits nothing, and records the reason on the `design` step's result (`declined`). `verify`
  reads it from the attempt's last `design` step, only where no script exists, and fills the reason of *Acceptance
  not passed* on the PR. A script at `verify.scripts` always wins: it means a script exists.
- On a `spec` ticket, or one whose mode is unknown, the same answer is refused like a script that does not parse:
  the agent is asked once more, and a second refusal is `AnswerUnreadable`. An empty reason is refused everywhere.
- The PR links a screenshot through the board's file route (#1650) only where `board.host` names an address
  reachable from elsewhere. Unset, `0.0.0.0`, `::`, `localhost` and any loopback address print the path as before,
  since a link to the conducting machine's own loopback is dead on the code host.

## Related

- [`verify`](verify.md) — runs the script this one writes, at `build`.
- [`agent`](agent.md) — the drafter whose document `implement` is briefed with.
- [`plugins/index.md`](index.md) — the sixteen, and which step each serves.
