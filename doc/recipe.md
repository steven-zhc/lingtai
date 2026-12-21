# Recipe

*Reading and changing your recipe*

A project's **recipe** is the one place that says what an attempt does: which
agent writes the change, what checks it, and whether a person approves before it
lands.

## Where it is

`$LINGTAI_HOME/<project>/recipe.yml`, and `LINGTAI_HOME` defaults to
`~/.lingtai`, so a project called `locallibrary` has
`~/.lingtai/locallibrary/recipe.yml`.

It is **outside your repository**, so a change to it never appears in a diff. Only
the [sandbox](safety.md) keeps an agent from editing it, and the excerpt below
has no `sandbox:` block, so its agents could. **Nothing writes the file
from the log**: if it is missing, attempts stop until you put one back.

## What a choice becomes

An attempt is nine steps and a router: `claim`, `admit`, `prepared`, `design`,
`implement`, `build`, `review`, `merge`, `end`, with `proposed` beside them,
where the line is left for a person or a judge. What runs at a step is written
under `steps:`, keyed by the step's name.

| You chose | Where it is written | Step it acts at |
|---|---|---|
| Solo or team, and which branches | `mode`, `branch.main`, `branch.personal` | `admit` cuts from the landing branch, `merge` lands on it |
| Whose tickets are taken | `take` under `source.assignee` | `claim` |
| Which agent, and how much it may spend | `agent:` on the `implement` entry; `runtime.limits` | `implement` |
| How a worktree is made ready | `steps.prepared` | `prepared` |
| Keep the design (optional) | `ticket:` | `design` |
| Write the acceptance cases (optional) | `acceptance:` | `implement` |
| What must pass before review | `steps.build` | `build` |
| Check the cases (optional) | `verify:`, last | `build` |
| Who reads the diff cold | `steps.review` | `review` |
| Whether a person approves a landing | `steps.proposed` | `proposed` |
| Judge a red (optional) | `judge:` with `when: acceptance-red` | `proposed` |

The three keys 0.17 adds are optional; [acceptance](acceptance.md) says how they
work and [upgrading](upgrading-to-0.17.md) what changed. A recipe from 0.16 still
needs one edit if it names `file:`, which 0.17 refuses: see
[change `file:` to `ticket:`](upgrading-to-0.17.md#3-change-file-to-ticket).

`mode` is `solo` or `team`, and a recipe that names none is solo; [team.md](team.md)
says what team changes.

## An excerpt

This is the recipe of MDN's
[Express LocalLibrary](https://github.com/mdn/express-locallibrary-tutorial) as
it ran for 0.17.0's acceptance, trimmed to the keys discussed here. It is a whole
recipe:

```yaml
version: 2

mode: team

branch:
  main: main
  personal: lingtai-base

repo:
  remote: ~/src/express-locallibrary-tutorial

env:
  plantAt: .env.local

runtime:
  agent: claude-code

steps:
  prepared:
    - name: install
      run: npm ci
  design:
    - name: shape it
      agent: claude-code
      prompt: ''
    - name: keep the note
      ticket: tickets/{{issue}}
  implement:
    - name: write the change
      agent: claude-code
      prompt: ''
    - name: cases
      acceptance: claude-code
  build:
    - name: test
      run: npm test
    - name: acceptance
      verify: web
  review:
    - name: review
      agent: claude-code
      prompt: ''
  proposed:
    - name: each red acceptance line is the code's, the cases', the tooling's or a flake
      judge: claude-code
      model: claude-sonnet-5-5
      when: acceptance-red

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

source:
  tickets: db
  kinds:
    - bug
    - feature
    - documentation
```

To switch the implementer, change the `agent:` on the `implement` entry; it wins
over `runtime.agent`.

A key you leave out, like `runtime.limits` here, takes its default;
`lingtai doctor` prints each value. See [the reference](reference.md).

## Declared, or the default

A step you do not write is not skipped. `[]` and leaving the key out mean the
same thing, and a step with nothing declared runs its built-in default:

| Step | When nothing is declared |
|---|---|
| `claim` | the queue takes a ticket |
| `admit` | cuts the branch and worktree from the landing branch |
| `implement` | one agent, on `runtime.agent` |
| `merge` | lands the branch on the landing branch |
| `prepared`, `design`, `build`, `review`, `end` | nothing runs |
| `proposed` | a red build goes back for a fix, and a moved base is merged in and checked again, unasked; findings, a conflict and a request for input wait for a person. Otherwise it lands unattended |

- **Writing anything at a step replaces its default.** A `run:` under `merge:`
  also means the landing is no longer there.
- **`merge: []` does not stop landing.** What holds an attempt for a person is a
  `human:` at `proposed:`, the step before the landing.

## Make one change: add a hold

Say your recipe has no `human:` at `proposed:` and you want to approve each
landing. Add one entry there:

```yaml
  proposed:
    - name: approve before landing
      human: Land this?
```

Then ask [`lingtai doctor`](cli.md) whether the file still resolves:

```sh
lingtai doctor
```

The project's row reads `✓ recipe: locallibrary`, followed by a short hash of
the resolved recipe. A different hash confirms the edit was read; it
does not prove a landing is held.

The mistake to expect is putting the same `human:` under `merge:`. Doctor
refuses it, in the same row:

```text
✗     recipe: locallibrary
      …/locallibrary/recipe.yml is not valid: steps.merge.0: the "ask first"
      action is a "human" at the "merge" step, and `human:` does not implement
      `merge` — it serves `proposed`: `merge` may not reach a person, …
```

`human:` serves `proposed` and nothing else. A running daemon reads the file at
the next attempt, so an edit applies without a restart, both ways.

### Using your own repository?

Setup suggests install and build commands for the stack at the repository root:
Node, Python, Go, Java or Rust. A Python project with `requirements.txt` and no
`uv.lock` or `poetry.lock` gets `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt`
as its install, and with `manage.py` at the root also `.venv/bin/python manage.py test` as its build.

## Triage

`triage:` names the agent that reads a hold no rule can answer, such as a ticket
that is too big. Setup writes it for a new project, unless the implement agent
cannot triage (copilot, antigravity) and claude-code is not signed in: then there
is no `triage:`, setup says so, and every hold waits for you until you add one.
Delete the block to turn triage off. Recipes that already exist are
never given one.

## Every other key

[Plugins](plugins/index.md) has every key and where it may be written; `sandbox:`
is not a plugin, see [safety](safety.md). Lingtai's own recipe, which names this
repository's tickets and habits and is not a template, is
[`examples/lingtai-recipe.yml`](examples/lingtai-recipe.yml).
