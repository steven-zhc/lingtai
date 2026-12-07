# `verify:`

| | |
|---|---|
| **Does** | Runs the ticket's acceptance cases in a named environment after the `run:` checks, so a change that builds and passes its tests but does not do what the ticket's use cases say is refused. |
| **Write it at** | `build` — the last action there. |
| **Needs** | `verify: <name>`, the name of an environment under the recipe's own `verify.environments`. |
| **Refuses** | A name the recipe does not declare, any step but `build`, and `sandbox.required: true`. |
| **Watch out** | A broken environment is **not** a red: it goes to a person and buys no round. A pause or the day's ceiling met mid-run is neither: the ticket is requeued. Cases that are red on the base are normal, so they are never a `run:`. |

Reads the cases the ticket's agent wrote at `design`, starts the environment, has a model do each
use case's steps in a browser, and reads the verdict back from the results the run left.
Green passes. Red is a refusal like a failing `pnpm test`: it buys a fix round, and the
fixer's brief quotes each failed step with the cases' line, the model's reason and the
screenshot's path. The cases are the ticket's and are not the fixer's to change; a step the
fixer believes is wrong is answered with `Disputed`, naming its line.

## What it does

`makeVerifyAction` in `packages/actions/src/verify-action.ts` reads the cases at `verify.cases` for this ticket
from the worktree (the path the attempt's own recipe named, so a recipe edited mid-attempt does not move it,
`verify-action.ts:219-229`), parses them, and hands them to the conductor's port. The port starts the environment
(`setup`, `start`, every `ready`), runs each use case, and stops the environment whatever happened.

**Between use cases the data goes back to what `setup` left.** The environment's `reset` runs before every case
but the first; with none, the environment is stopped and started again. A `reset` that fails falls back to that
restart and the log says so. **`clean`** runs when an environment instance stops. The keys are in the
[reference](../reference.md#where-acceptance-cases-run--verify-the-recipes).

**A `given: <seed> <sentence>` line is run before the case's first `do:`.** The seed is a directory under
`verify.seeds` whose `SEED.md` says how to make a kind of state. The model named by `verify.seedModel` (Haiku by
default) reads that body and the sentence and proposes shell commands one at a time; the shell is Lingtai's, in a
sandbox that writes only `{run:dir}` and reaches only the ports the environment declared, and it stops at done, 20
turns, the environment's `timeout` or $0.50 (`packages/verify/src/seed-loop.ts:1-14`,
`apps/cli/src/seed-shell.ts:1-10`). A seed that signs in leaves its cookies at `{run:dir}/cookies.txt` and they are
loaded into the browser first. Whether the seed **took** is the body's last line: `taken-if: <command>` (exit 0),
or `taken-when: <what a page shows>` (checked in the browser), else the model's `done` with a last command that
exited 0 (`packages/verify/src/seeds.ts:90-101`). **A seed that does not take is red and buys a fix round**, not an
environment failure: the seed was tried on the branch it came from, and on this branch only the code has changed.
The not-taken message points at `seeds.log`, which the fix round reads (`seed-loop.ts:69-71`); a change under `verify.seeds` is `AgentFailed` for `implement`, as a change to the cases is (0132 §7).

A red result runs the whole port once
more, in a fresh environment, before it refuses; red twice refuses. Red then green is
[0108](../decisions-archive/0108-a-refusal-buys-a-round.md) §17's: it passes **only when no red use
case's cases are in this diff and each is already named flaky in the backlog**, and then with one
minor finding per use case. A ticket's own cases are always in its diff, so a red the second run did
not repeat is still red, and the first run's evidence is the fixer's brief. A read that cannot be made
is red.

The conductor's host supplies the machine (`RunOnceOptions.verify`, `apps/cli/src/verify-machine.ts`)
and the action's reads (the cases from the worktree, the ticket's `lingtai:brief` label, the diff and
the backlog). A host that supplies none refuses a declared `verify:` by name.

**It never throws and never says `did-not-finish`.** A failure that is not a judged red —
the environment would not start, a restart failed, a fixed port was held, Chromium is missing, the cases could
not be read, a model did not answer — is an *environment failure*: the step ends with `EnvironmentFailed`, the
pass waits for a person with nothing offered, and no round is bought. An abort ends the
action without a verdict, and the pass redoes it.

Each model call is appended as its own `RunSpent`, `for: Acceptance`, naming the use case and
line, **the moment the call is answered** — a daemon killed in a later call has already
recorded the ones that finished, and the report counts them as an action's: work at round 0,
answering after. The day's lock (the spend ceiling, a usage limit, a pause) is asked before
each run and before each call: cases that meet it stop there, unfinished, and that is **not** an
environment failure — nothing was judged and no round is bought, so the action ends `never-ran` and
the ticket goes back to the queue, to be taken again once the lock lifts. It is marked as the
project's own, so **no account is locked for it**: a pause or the ceiling stops this project and no
other, and resuming or raising the ceiling is all that is needed. (A usage limit is the account's and
already stands as its own lock.) A `given:` seed's shell is a process group of its
own, recorded for a restart to kill as `setup` and `start` are.

## Where it may be declared

`build` only. The checks there refuse and buy a round again; nothing else does what this
needs. The pipeline stops at the first action that does not pass, so **write it after the
`run:` checks**: a red `pnpm test` then saves the cases' cost.

It runs outside the sandbox: the sandbox never allows local binding, so a sandboxed process
cannot start or reach a server on localhost. Under `sandbox.required: true` the recipe is
refused, because `setup` and `start` are the project's own code. (A `given:` line's shell is sandboxed
separately, by Lingtai, whatever the recipe says.)

When the ticket has no cases: a `brief` ticket passes with *no acceptance cases*, and the reason the
acceptance agent gave at `design` fills *Acceptance not passed* on the PR; anything else is red with *no cases
were written*. Cases that do not parse are red, quoting the parser
(`verify-action.ts:244-281`). A `brief` ticket whose cases are red after its last fix round lands anyway, and the PR
says *acceptance not passed* (`verify-action.ts:231-242`).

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
      run: ai
      ports:
        app: free
      setup: pnpm db:create
      reset: pnpm db:reset
      start: pnpm dev --port {port:app}
      ready: http://localhost:{port:app}/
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

- [`run`](run.md) — the checks it follows, and why the cases are not one.
- [`acceptance`](acceptance.md) — writes the cases this one runs, at `design`.
- [`judge`](judge.md) — answers a red; an environment failure is never offered to one.
- [`plugins/index.md`](index.md) — the sixteen, and which step each serves.
