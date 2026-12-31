# `verify:`

| | |
|---|---|
| **Does** | Runs the ticket's acceptance cases in a named environment after the `run:` checks, so a change that builds and passes its tests but does not do what the ticket's use cases say is refused. |
| **Write it at** | `build` — the last action there. |
| **Needs** | `verify: <name>`, the name of an environment under the recipe's own `verify.environments`. |
| **Refuses** | An environment name the recipe does not declare, any step but `build`, and a recipe that still writes `verify.cases`. |
| **Watch out** | A broken environment goes to a person and buys no round. A red is judged per line only where the recipe declares a judge. |

A change can build, pass its tests and still not do what the ticket's use cases say. This action starts the project's
environment, runs the cases in a browser, and refuses the change when one does not hold.

## What it does

**The cases** are `<ticket folder>/cases.md` beside `cases.steps.json` (`packages/actions/src/verify-action.ts:14`, `packages/verify/src/translation.ts:20`), written by the acceptance agent. A model only finds each step's element; code compares the value (`packages/recipe/src/recipe.ts:1552-1553`).

**A red** is `acceptance-red`. Where the recipe declares a judge it rules each red line; where none, the red is treated as `red` and buys a fix round (`packages/domain/src/failure/respond.ts:975-976`). The causes are on [`judge.md`](judge.md). Two reruns differ: a red the port's second run did not repeat passes only when `cases.md` is not in the diff, and a diff that cannot be read is red (`packages/conductor/src/flaky-port.ts:49`); the judge's `flaky` cause is one more `build` run, once an attempt (`packages/conductor/src/proposed-route.ts:108`).

**A blocked line** is one the judge rules `tooling`: neither passed nor failed. The ticket lands, the PR says *acceptance passed with lines blocked by tooling* (`packages/domain/src/pr-description.ts:87`), and nothing is filed: the task page and PR say *line N was not checked* with the failing seed named, or *This is a fault in Lingtai, not in your code* for a translation or runner failure, the latter with a **Report it to Lingtai** link that sends nothing until the person submits it (`packages/domain/src/blocked-line.ts:145`, `packages/domain/src/pr-description.ts:112`). A seed that does not take is a red line; a `given:` shell is sandboxed regardless. **Evidence** is kept in `runs/<project>/<runId>/verify/` for thirty days (`packages/domain/src/verify-files.ts:7`), then removed by reconcile (`packages/daemon/src/reconcile.ts:1076`). **An environment failure** (it would not start, Chromium is missing) is not a red: the pass waits for a person and buys no round. The day's lock (spend ceiling, usage limit, pause) is asked before each run; cases that meet it stop and the ticket goes back to the queue.

## Where it may be declared

`build` only, after the `run:` checks, so a red `npm test` saves the cases' cost. It runs on the host: `setup`, `start` and `reset` are the project's own code and run outside the sandbox, as a `run:` does. `sandbox.required: true` promises only that no *agent* runs unsandboxed (`packages/recipe/src/recipe.ts:1559`).

With no cases, a `brief` ticket passes with the agent's reason; anything else is red, as are cases that do not parse. A `brief` ticket still red after its fix rounds lands with *acceptance not passed* (`packages/domain/src/failure/respond.ts:922`, route `land-not-passed`, `packages/domain/src/attempt-next.ts:150`).

**A change to Lingtai's own acceptance runner** (`VERIFICATION_PATH`, `packages/actions/src/verification-path.ts:20`) passes with *acceptance skipped: this change is the verification path* (`packages/domain/src/pr-description.ts:89`), because the running daemon's older copy would be judging the new one; its unit tests are the check. Elsewhere it applies only to a diff touching those same paths, and a diff that cannot be read runs the cases as before (`verify-action.ts:235`).



## Parameters

| field | type | required | what it means |
|---|---|---|---|
| `name` | string | yes | How every verdict, waiver and reading addresses this action. |
| `verify` | string | yes | The environment's name, a key of the recipe's `verify.environments`. |

## Examples

```yaml
# After the checks. From the LocalLibrary recipe, doc/milestone/0.17.0/acceptance-zh.md:466.
build:
  - name: test
    run: npm test
  - name: acceptance
    verify: web
```

```yaml
# Express LocalLibrary. No reset: demo.js starts an in-memory MongoDB that empties when the app restarts.
verify:
  environments:
    web:
      runs-on: local
      run: ai
      ports:
        web: free
      setup: npm ci
      start: npm run demo
      env:
        PORT: "{port:web}"
      ready: http://127.0.0.1:{port:web}/catalog
```

```yaml
# Django LocalLibrary, doc/milestone/0.17.0/acceptance-zh.md:74-84. The database lives in {run:dir}.
verify:
  environments:
    web:
      runs-on: local
      run: ai
      ports:
        web: free
      setup: python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
      env:
        DATABASE_URL: "sqlite:///{run:dir}/db.sqlite3"
      start: .venv/bin/python manage.py migrate && .venv/bin/python manage.py runserver 127.0.0.1:{port:web}
      reset: .venv/bin/python manage.py flush --no-input
      ready: http://127.0.0.1:{port:web}/catalog/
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

A recipe that still writes `verify.cases` is refused too (`packages/recipe/src/resolve.ts:635-636`; see
[upgrading to 0.17](../upgrading-to-0.17.md)):

> > *verify.cases: the cases are `cases.md` in the ticket's folder, which a `ticket:` action at `design` names (`ticket: tickets/{{issue}}`, and that is the default where none is written) — remove `verify.cases` (0132 §1)*

## Related

- [`run`](run.md) — the checks it follows, and why the cases are not one.
- [`acceptance`](acceptance.md) — writes the cases this one runs, at `implement` beside the implementer.
- [`judge`](judge.md) — rules each red line as the code's, the cases', the tooling's or a flake.
- [`plugins/index.md`](index.md) — the sixteen, and which step each serves.
