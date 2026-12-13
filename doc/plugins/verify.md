# `verify:`

| | |
|---|---|
| **Does** | Runs the ticket's acceptance cases in a named environment after the `run:` checks, so a change that builds and passes its tests but does not do what the ticket's use cases say is refused. |
| **Write it at** | `build` — the last action there. |
| **Needs** | `verify: <name>`, the name of an environment under the recipe's own `verify.environments`. |
| **Refuses** | A name the recipe does not declare, any step but `build`, and `sandbox.required: true`. |
| **Watch out** | A broken environment is **not** a red: it goes to a person and buys no round. A pause or the day's ceiling met mid-run is neither: the ticket is requeued. Cases that are red on the base are normal, so they are never a `run:`. |

Reads the cases the acceptance agent wrote at `implement`, beside the implementer and checked by a small model,
starts the environment, has a model do each use case's steps in a browser, and reads the verdict back. Green passes. Red is a refusal like a failing `pnpm test`: it buys a fix round, and the
fixer's brief quotes each failed step with the cases' line, the model's reason and the screenshot's path. The cases
are the ticket's and are not the fixer's to change; a step the fixer believes is wrong is answered with `Disputed`,
naming its line, which goes to the cases agent (it keeps the case or changes the line quoting the ticket); both
agents run again on a red (0132 §7).

## What it does

`makeVerifyAction` (`packages/actions/src/verify-action.ts`) reads the cases at `verify.cases` for this ticket (the
path the attempt's own recipe named, so a recipe edited mid-attempt does not move it, `:219-229`), parses them, and
hands them to the conductor's port. The port starts the environment (`setup`, `start`, every `ready`), runs each use
case, and stops the environment whatever happened.

**Between use cases the data goes back to what `setup` left**: `reset` runs before every case but the first, and
with none the environment is stopped and started again. `clean` runs when an environment instance stops. The keys
are in the [reference](../reference.md#where-acceptance-cases-run--verify-the-recipes).

**A `given: <seed> <sentence>` line runs before the case's first `do:`, and it runs a chain.** A seed makes one kind of
data (`project`, `ticket`, `attempt`), its state a param, and `needs` names the seeds whose data must exist first. The
line names the lowest seed; Lingtai walks `needs` up from it and prints the chain (`chain: project → ticket → attempt`),
one call of `verify.seedModel` chooses every seed's params from the sentence, and from the top each seed's `taken-if`
runs with its params: taken, the seed is skipped, and a second `given:` for the same project does not make it again
(`packages/verify/src/seed-loop.ts:134`, `:163-176`, `:470`). For each seed that runs, the model reads
the seed's `SEED.md`, its params and the sentence and proposes shell commands one at a time, in a sandbox that writes only
`{run:dir}`; it stops at done, 20 turns, the environment's `timeout` or $0.50 (`packages/verify/src/seed-loop.ts:1-14`,
`apps/cli/src/seed-shell.ts:1-10`). Whether the seed **took** is its last line, `taken-if:` or `taken-when:`
(`packages/verify/src/seeds.ts:99-115`). **A seed that does not take is red and buys a fix round**, not an
environment failure: the seed was tried on the branch it came from, and on this branch only the code has changed.
Its message points at `seeds.log`, which the fix round reads (`seed-loop.ts:69-71`).

A red result runs the whole port once more, in a fresh environment, before it refuses; red twice refuses. Red then
green is [0108](../decisions-archive/0108-a-refusal-buys-a-round.md) §17's: it passes **when the cases file is not in
this attempt's diff**, with one minor finding per red use case; no earlier flaky record is asked for
(`packages/conductor/src/flaky-port.ts:49-71`). Cases the acceptance agent committed at `implement` are in the diff, so
a red the second run did not repeat is still red and the first run's evidence is the fixer's brief; cases a person
committed before the attempt are not, and a first-time flake there passes. A diff that cannot be read is red.

The conductor's host supplies the machine (`RunOnceOptions.verify`, `apps/cli/src/verify-machine.ts`) and the
action's reads (the cases, the ticket's `lingtai:brief` label, the diff and the backlog); a host that supplies none
refuses a declared `verify:` by name. **It never throws and never says `did-not-finish`.** A failure that is not a
judged red — the environment would not start, a restart failed, Chromium is missing, the cases could not be read, a model did not
answer — is an *environment failure*: `EnvironmentFailed`, the pass waits for a person, and no round is bought. An
abort ends the action without a verdict, and the pass redoes it.

Each model call is appended as its own `RunSpent`, `for: Acceptance`, **the moment the call is answered**, so a
daemon killed later has already recorded the ones that finished. The day's lock (the spend ceiling, a usage limit, a
pause) is asked before each run and each call: cases that meet it stop there, and that is **not** an environment
failure — nothing was judged, so the action ends `never-ran` and the ticket goes back to the queue. It is the
project's own lock, so **no account is locked for it**. A `given:` shell is a process group a restart kills, as for `setup`.

## Where it may be declared

`build` only. The checks there refuse and buy a round again; nothing else does what this
needs. The pipeline stops at the first action that does not pass, so **write it after the
`run:` checks**: a red `pnpm test` then saves the cases' cost.

It runs outside the sandbox, which never allows local binding, so under `sandbox.required: true` the recipe is
refused: `setup` and `start` are the project's own code. A `given:` shell is sandboxed by Lingtai regardless.

With no cases, a `brief` ticket passes with *no acceptance cases* and the reason the acceptance agent gave fills
*Acceptance not passed* on the PR; anything else is red with *no cases were written*. Cases that do not parse are red,
quoting the parser (`verify-action.ts:244-281`). A `brief` ticket still red after its last fix round lands anyway, and
the PR says *acceptance not passed* (`verify-action.ts:231-242`).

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
- [`acceptance`](acceptance.md) — writes the cases this one runs, at `implement` beside the implementer.
- [`judge`](judge.md) — answers a red; an environment failure is never offered to one.
- [`plugins/index.md`](index.md) — the sixteen, and which step each serves.
