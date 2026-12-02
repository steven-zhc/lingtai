# `verify:`

| | |
|---|---|
| **Does** | Runs the ticket's acceptance script in a named environment after the `run:` checks, so a change that builds and passes its tests but does not do what the ticket's use cases say is refused. |
| **Write it at** | `build` — the last action there. |
| **Needs** | `verify: <name>`, the name of an environment under the recipe's own `verify.environments`. |
| **Refuses** | A name the recipe does not declare, any step but `build`, and `sandbox.required: true`. |
| **Watch out** | A broken environment is **not** a red: it goes to a person and buys no round. A pause or the day's ceiling met mid-run is neither: the ticket is requeued. A script that is red on the base is normal, so it is never a `run:`. |

Reads the script the ticket's agent wrote, starts the environment, has a model do each
use case's steps in a browser, and reads the verdict back from the results the run left.
Green passes. Red is a refusal like a failing `pnpm test`: it buys a fix round, and the
fixer's brief quotes each failed step with the script's line, the model's reason and the
screenshot's path. The script is the ticket's and is not the fixer's to change; a step the
fixer believes is wrong is answered with `Disputed`, naming its line.

## What it does

`makeVerifyAction` in `packages/actions/src/verify-action.ts` reads the script at
`verify.scripts` for this ticket from the worktree, parses it, and hands it to the
conductor's port, which starts the environment (`setup`, `start`, `ready`, `seed`), runs the
script, and stops the environment whatever happened. A red result runs the whole port once
more, in a fresh environment, before it refuses; red twice refuses. Red then green is
[0108](../decisions-archive/0108-a-refusal-buys-a-round.md) §17's: it passes **only when no red use
case's script is in this diff and each is already named flaky in the backlog**, and then with one
minor finding per use case. A ticket's own script is always in its diff, so a red the second run did
not repeat is still red, and the first run's evidence is the fixer's brief. A read that cannot be made
is red.

The conductor's host supplies the machine (`RunOnceOptions.verify`, `apps/cli/src/verify-machine.ts`)
and the action's reads (the script from the worktree, the ticket's `lingtai:brief` label, the diff and
the backlog). A host that supplies none refuses a declared `verify:` by name.

**It never throws and never says `did-not-finish`.** A failure that is not a judged red —
the environment would not start, Chromium is missing, the script could not be read, a model
did not answer — is an *environment failure*: the step ends with `EnvironmentFailed`, the
pass waits for a person with nothing offered, and no round is bought. An abort ends the
action without a verdict, and the pass redoes it.

Each model call is appended as its own `RunSpent`, `for: Acceptance`, naming the use case and
line, **the moment the call is answered** — a daemon killed in a later call has already
recorded the ones that finished, and the report counts them as an action's: work at round 0,
answering after. The day's lock (the spend ceiling, a usage limit, a pause) is asked before
each run and before each call: a script that meets it stops there, unfinished, and that is **not** an
environment failure — nothing was judged and no round is bought, so the action ends `never-ran` and
the ticket goes back to the queue, to be taken again once the lock lifts. It is marked as the
project's own, so **no account is locked for it**: a pause or the ceiling stops this project and no
other, and resuming or raising the ceiling is all that is needed. (A usage limit is the account's and
already stands as its own lock.) A `given:` seed is a process group of its
own, recorded for a restart to kill as `setup` and `start` are.

## Where it may be declared

`build` only. The checks there refuse and buy a round again; nothing else does what this
needs. The pipeline stops at the first action that does not pass, so **write it after the
`run:` checks**: a red `pnpm test` then saves the script's cost.

It runs outside the sandbox: the sandbox never allows local binding, so a sandboxed process
cannot start or reach a server on localhost. Under `sandbox.required: true` the recipe is
refused, because `setup` and `start` are the project's own code.

When the ticket has no script: a `brief` ticket passes with *no acceptance script*; anything
else is red with *no script was written*. A script that does not parse is red, quoting the
parser.

## Parameters

| field | type | required | what it means |
|---|---|---|---|
| `name` | string | yes | How every verdict, waiver and reading addresses this action. |
| `verify` | string | yes | The environment's name, a key of the recipe's `verify.environments`. |

## Examples

```yaml
# After the checks, once the project declares an environment called web.
build:
  - name: test
    run: pnpm test
  - name: acceptance
    verify: web
```

```yaml
# The block it names: setup and start are the project's own commands.
verify:
  environments:
    web:
      runs-on: local
      start: pnpm dev --port {port}
      ready: http://localhost:{port}/
      run: ai
```

## What it refuses

```yaml
build:
  - name: acceptance
    verify: staging
```

> the recipe is refused when it resolves, before a worktree, before an agent, before any money:
>
> > *steps.build's "acceptance" names `verify: staging` — but the recipe declares only `web` under `verify.environments`*

## Related

- [`run`](run.md) — the checks it follows, and why a script is not one of them.
- [`judge`](judge.md) — answers a red; an environment failure is never offered to one.
- [`plugins/index.md`](index.md) — the fifteen, and which step each serves.
