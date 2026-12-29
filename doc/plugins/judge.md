# `judge:`

| | |
|---|---|
| **Does** | Answers *what now* when a step refused, in place of the person the pass would otherwise stop for. |
| **Write it at** | `proposed` — and nowhere else. |
| **Needs** | `judge` (`same-worktree` \| `claude-code` \| `codex`) and `when` (no default). `model` and `limits` default to the runtime's own. |
| **Refuses** | Any step but `proposed`, an omitted or unknown `when`, `ask-or-assume`, `rounds:` or `restarts:` on it, and a `when` that is retired, answered elsewhere or the operator's. |
| **Watch out** | `claude-code` buys an agent every time that direction arrives; `same-worktree` spends nothing. One line decides what a refusal costs. |

`judge:` keeps a pass from parking with rounds unspent and nothing spending
them: a refusal at `review` with `rounds` left over waits for a person to read the
findings unless a judge answers it.

## What it does

A refused pass arrives at `proposed` carrying the reason, and `judgeDeclaredAt`
(`packages/conductor/src/judge.ts`) takes the entry whose `when:` matches; a
runtime is dispatched by `askTheAgent` (`conduct.ts`). **A judge answers *which
of these*, never *what may be spent*:** `stepsOnOffer` counts `rounds` and
`restarts` and hands over the set; an answer outside it holds the pass for a
person, and a set of one is never asked. `claude-code` (or `codex`) costs one dispatch
per arrival.

**Eighteen directions, thirteen with no built-in.** `BUILT_IN_FOR` sends `red`,
`verify-failed` and `acceptance-red` to `same-worktree`, `base-moved` to
`merge-the-base` and `already-done` to `check-the-evidence`; the rest reach a
person unless a judge is declared. **`findings` is the one worth an agent.**

## Where it may be declared

`proposed` only (`judgePlugin.at` in `packages/recipe/src/recipe.ts`). A refusal
at `build`, `review` or `merge` *travels* to `proposed`, so a `judge:` at the
refusing step would be a second router. `proposed: []` declares nothing, and the
built-in answers apply.

## Parameters

| field | type | required | what it means |
|---|---|---|---|
| `name` | string | yes | How every verdict and waiver addresses this action; the route's sentence names it, so write it as the decision it makes. |
| `judge` | `same-worktree` \| `claude-code` \| `codex` | yes | Who decides. `ask-or-assume` is not in the enum: nothing implements it. |
| `when` | `red` \| `verify-failed` \| `conflict` \| `needs-input` \| `findings` \| `setup-refused` \| `check-refused` \| `answer-unreadable` \| `fixer-disagrees` \| `merge-refused` \| `budget-exhausted` \| `base-moved` \| `sandbox-refused` \| `already-done` \| `environment` \| `acceptance-red` \| `implementer-disagrees` \| `cases-disagrees` | yes, **no default** | The direction this entry answers. Two entries for one direction: the first wins, both are on the board. |
| `model` | string | no, the runtime's own default | Which model buys the judgement; handed to the runtime unvalidated. |
| `limits` | `{ turns?, wall? }` | no, `runtime.limits` | What this call may spend; it may only narrow the ceiling. |

`model` and `limits` come from [`agent:`](agent.md)'s dispatch group. **A built-in
takes neither**, and `rounds` and `restarts` are declared nowhere here.

## Examples

```yaml
# ~/.lingtai/lingtai/recipe.yml — the paid judge for `findings` (model/limits optional)
proposed:
  - name: the lines or the approach
    judge: claude-code
    model: haiku
    limits:
      turns: 5
    when: findings
```

```yaml
# ~/.lingtai/lingtai/recipe.yml — each red acceptance line, sorted by whose it is
proposed:
  - name: each red acceptance line is the code's, the cases', the tooling's or a flake
    judge: claude-code
    when: acceptance-red
```

With no judge declared, `acceptance-red` is answered as `red` by `same-worktree`
and both agents run again. A declared judge names one cause per line:

| cause | means | what happens |
|---|---|---|
| `code` | the code is wrong | the implementer fixes it |
| `cases` | the cases are wrong | the cases agent fixes it |
| `tooling` | neither | no agent; the line is not checked and is said as blocked on the task page and PR, counts as neither passed nor failed, and the attempt goes on with it unverified |
| `flaky` | a timeout or a late answer, with nothing saying the line is wrong | the cases run once more, once per attempt |

A `tooling` answer without its evidence is refused as unreadable.

## What it refuses

```yaml
build:
  - name: the lines or the approach
    judge: claude-code
    when: findings
```

> the "the lines or the approach" action is a "judge" at the "build" step, and
> `judge:` does not implement `build` — it serves `proposed`: `proposed` is the
> only step that routes … — refused when the recipe resolves, before any money.

An omitted or misspelled `when:` gives `its "when" field is not what "judge"
accepts: Invalid option: expected one of "red"|"verify-failed"|"conflict"|"needs-input"|"findings"|"setup-refused"|"check-refused"|"answer-unreadable"|"fixer-disagrees"|"merge-refused"|"budget-exhausted"|"base-moved"|"sandbox-refused"|"already-done"|"environment"|"acceptance-red"|"implementer-disagrees"|"cases-disagrees"`;
`judge: ask-or-assume` gives the same with `"same-worktree"|"claude-code"|"codex"`.
`rounds: 5` gives `"judge" declares no "rounds" field`.

Five `when:` values are named and refused, each with its own reason:

- `nothing-produced` "is a retired reason — an implement that committed nothing
  is AgentFailed now (0108 §21), redone by rule, so no judge is asked about it".
  A 0.16 recipe that names it is refused when it resolves.
- `implementer-disagrees` and `cases-disagrees` "[are] answered by the judge
  declared at acceptance-red (0108 §25), so a recipe does not declare one for it".
- `sandbox-refused` and `environment` are the operator's to fix, "so only a
  person is ever offered it and nothing judges it".

**Not the schema's:** a runtime this machine is not signed in to is refused
before the claim by `agentRefusal` (`conduct.ts`).

## Related

- [`plugins/index.md`](index.md) — the sixteen, and which step each serves.
- [`agent.md`](agent.md) — `model` and `limits` work as they do there; also the paid reviewer a `findings` judge reads.
- [`human.md`](human.md) — holding at `proposed` for a person.
- [`reference.md`](../reference.md) — the recipe's fields and `runtime.limits`.
- [writing-a-plugin.md](../writing-a-plugin.md) — authoring one, not declaring one.
