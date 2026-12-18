# Recipe

*Reading and changing your recipe*

The tutorial's `lingtai init` wrote one file, the project's **recipe**. It is
the only place that says what an attempt does for this project: which agent writes
the change, what checks it, and whether a person approves before it lands.

## Where it is

`$LINGTAI_HOME/<project>/recipe.yml`, and `LINGTAI_HOME` defaults to
`~/.lingtai`, so Chapter Garden's is `~/.lingtai/chapter-garden/recipe.yml`.

It is **outside your repository**, so a change to it never appears in a diff.
Being outside the repository is not what keeps an agent from editing it; the
[sandbox](safety.md) is, and an unsandboxed agent can write any file you can,
so keep tickets from asking one to edit it. You may edit it by hand. The project's log
(`prj-{project}`) records each version Lingtai reads, and who made it; a hand
edit is recorded the next time anything reads the file, so two saves between
reads leave only the second, and text the schema refuses is recorded nowhere.
**Nothing writes the file from the log**: if it is missing, attempts stop until
you put one back.

## What a choice becomes

An attempt has ten fixed steps: `claim`, `admit`, `prepared`, `design`,
`implement`, `build`, `review`, `proposed`, `merge`, `end`. What runs at a step
is written under `steps:`, keyed by the step's name.

| You chose | Where it is written | Step it acts at |
|---|---|---|
| Solo or team, and which branches | `mode`, `branch.main`, `branch.personal` | `admit` cuts from the landing branch, `merge` lands on it |
| Whose tickets are taken | `take` under `source.assignee` | `claim` |
| Which agent, and how much it may spend | `agent:` on the `implement` entry; `runtime.limits` | `implement` |
| How a worktree is made ready | `steps.prepared` | `prepared` |
| What must pass before review | `steps.build` | `build` |
| Who reads the diff cold | `steps.review` | `review` |
| Whether a person approves a landing | `steps.proposed` | `proposed` |

`mode` is `solo` or `team`, and a recipe that names none is solo; [team.md](team.md)
says what team changes.

## An excerpt

This is the recipe `init` wrote in [Going further](tutorial-more.md), trimmed to
the keys discussed here. It is a whole recipe:

```yaml
version: 2

branch:
  main: main

repo:
  remote: git@github.com:you/chapter-garden.git

env:
  plantAt: .env.local

runtime:
  agent: claude-code

steps:
  implement:
    - name: write the change
      agent: claude-code
      prompt: ''
  review:
    - name: review
      agent: claude-code
      prompt: ''
  prepared:
    - name: install
      run: npm ci
  build:
    - name: check
      run: npm run check
    - name: build
      run: npm run build
  proposed:
    - name: hold every attempt
      human: Land this? The setup was answered 'hold'.

source:
  tickets: db
  kinds:
    - bug
    - feature
    - documentation
```

To switch the implementer, change the `agent:` on the `implement` entry. An
`agent:` written there wins; `runtime.agent` is only what the built-in implementer
uses when `implement` is empty.

`runtime.limits` is absent, and that is fine: a key you leave out takes its
default, and `lingtai doctor` prints each value with `← default` or its file. The numbers are in [the reference](reference.md).

## Declared, or the default

A step you do not write is not skipped. `[]` and leaving the key out mean the
same thing, and a step with nothing declared runs its built-in default:

| Step | When nothing is declared |
|---|---|
| `claim` | the queue takes a ticket |
| `admit` | cuts the branch and worktree from the landing branch |
| `implement` | one agent, on `runtime.agent` |
| `merge` | lands the branch on the landing branch |
| the other six | nothing runs |

- **Writing anything at a step replaces its default; it does not add to it.**
  A `run:` under `merge:` meant as an extra check also means the landing is no
  longer there.
- **`merge: []` does not stop landing.** What holds an attempt for a person is a
  `human:` at `proposed:`, the step before the landing.

So the file answers two questions. Does anything check a diff before review?
Read `steps.build`. Does a person approve a landing? Read `steps.proposed`; with
no `human:` there, an attempt that gets past review lands unattended.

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

The project's row reads `✓ recipe: chapter-garden`, followed by a short hash of
the resolved recipe. The hash changes when the file does, so a different one
confirms the edit was read. Doctor proves the file is legal, not that a landing is held; read
`steps.proposed` again.

The mistake to expect is putting the same `human:` under `merge:`. Doctor
refuses it, in the same row:

```text
✗     recipe: chapter-garden
      …/chapter-garden/recipe.yml is not valid: steps.merge.0: the "ask first"
      action is a "human" at the "merge" step, and `human:` does not implement
      `merge` — it serves `proposed`: `merge` may not reach a person, …
```

`human:` serves `proposed` and nothing else. A running daemon reads the file again
at the next attempt, so an edit applies without a restart, both ways: delete a hold
and the next attempt can land unattended.

### Using your own repository?

Setup suggests install and build commands for the stack at the repository root:
Node, Python, Go, Java or Rust. A Python project with `requirements.txt` and no
`uv.lock` or `poetry.lock` gets `python3 -m venv .venv && .venv/bin/pip install -r requirements.txt`
as its install, and with `manage.py` at the root also `.venv/bin/python manage.py test` as its build.

## Triage

`triage:` names the agent that reads a hold no rule can answer, such as a ticket
that is too big. A new project's recipe carries it: setup writes
`triage: { agent: claude-code }` when the implement agent is claude-code, and
`triage: { agent: codex, tools: full }` when it is codex, where triage runs the
Codex CLI with tools on its own login and needs no separate API key. An implement
agent that cannot triage (copilot, antigravity) gets `claude-code` if that is
signed in, and otherwise no `triage:`, which setup says in its summary. Limits are
not written; the defaults apply (40 turns, 5 minutes, $0.50 a run).

Delete the block to turn triage off; every hold then waits for you. Recipes that
already exist are never given one.

## Every other key

[Plugins](plugins/index.md) has every key and where it may be written; `sandbox:`
is not a plugin, see [safety](safety.md).

## Appendix: Lingtai's own recipe

This is the recipe Lingtai is built with: every ticket in
[steven-zhc/lingtai](https://github.com/steven-zhc/lingtai) goes through it. It
is the file on the conducting machine, `~/.lingtai/lingtai/recipe.yml`, as it
read on 2026-12-03, with one value replaced: the host of Lingtai's own
production database. The comments are the ones in the file, and they say why
each choice was made.

```yaml
# How Lingtai works on Lingtai — the file every pass reads, outside every worktree
# so no agent can edit it. An edit reaches the next pass with no restart; the
# repository's `.lingtai/config.yaml` is an inert copy that nothing reads.
version: 2

# Team since 2026-11-22 (#1331): tickets assigned to steven-zhc land on
# branch.personal and reach main through a PR (0130, 0131).
mode: team

repo:
  submodules: false

source:
  # Priority order, earliest first; `documentation` is last so a doc ticket is
  # never taken ahead of a bug.
  kinds: [ bug, tech-debt, feature, documentation ]

  # Labels that keep an issue out of the queue. An epic is a table of contents,
  # not work (#126).
  exclude:
    - blocked
    - in-progress
    - lingtai:hold
    - epic

  # How long a failed attempt keeps its ticket out of the queue.
  backoff: 1h
  assignee:
    login: steven-zhc
    take: mine

env:
  # The test database is the one name an agent needs; Lingtai's own log
  # (LINGTAI_DATABASE_URL) is never given to it.
  required:
    - LINGTAI_TEST_DATABASE_URL

  # A value naming this host is refused before the claim — it is this system's
  # own production database (#51), on top of `prod` and `production`.
  refuseHosts: [ <production database host> ]
  # Where a worktree's copy of these values is written. Lingtai itself no longer
  # reads a `.env.local`; the agent gets them in its environment as well.
  plantAt: .env.local

# Every run of an attempt — the agents and the install and build commands — runs
# inside the sandbox (ADR 0127): the worktree, the mirror, the project's cache and
# the temp directory are writable; the keys and logins are not readable; only the
# built-in hosts are reachable. The merge is Lingtai's own and runs outside it.
# Measured green on 2026-11-16 (install, fmt, lint, typecheck, 585 test files)
# once #1235 gave pnpm 11 its store in the cache.
sandbox:
  enabled: true

steps:
  admit: []

  # A fresh worktree has no node_modules.
  prepared:
    - name: install
      run: pnpm install --frozen-lockfile
      timeout: 10m
      env: []

  # Experiment 015: does a design make the implementing run smaller? The order
  # matters — `file:` keeps what the action before it made.
  design:
    - name: shape it
      agent: claude-code
      model: claude-opus-5-5
      prompt: |
        Cite `file.ts:line` for every claim about what the code does today, and
        quote the comment or the ADR that makes it. A shape argued from memory of
        this codebase is the one thing the implementing agent cannot check.

        Behaviour here is settled by the log, and you cannot read it. Where the
        shape turns on what actually happened, name the event and the field that
        would settle it rather than asserting the behaviour.

        `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `pnpm test` are what
        the `build` step runs. The integration half takes 803
        seconds and is out of reach inside a pass, so a shape whose only check is
        `pnpm test:integration` is one nothing can verify before the merge — say
        so where that is the shape, and name the unit-level claim that stands in.

        If the shape contradicts an accepted ADR, name it and say the answer is a
        superseding file rather than an edit. The decisions are append-only.
    - name: keep the note
      file: doc/design/{{issue}}.md

  # The implementing agent, on the cheaper model; the reviewer below is Codex,
  # so the review is a second opinion. `prompt: ""` adds nothing to the brief.
  implement:
    - name: write the change
      agent: claude-code
      model: claude-sonnet-5-5
      prompt: |
        Before each commit, run `pnpm fmt` and then `pnpm lint`, and commit what
        `pnpm fmt` changed. The `build` step refuses on `pnpm fmt:check` and
        `pnpm lint` before it runs the tests, and a refusal there costs a round.

  # The unit half only — the integration half runs after the merge (0060).
  # fmt and lint are their own actions so a refusal names which one, and they
  # run first because they take seconds. CI's check.yml runs both, and an agent
  # landing that skipped them turned main's CI red (2026-10-05, #376).
  build:
    - name: install
      run: CI=true pnpm install --frozen-lockfile
      timeout: 10m
      env: []
    - name: format
      run: pnpm fmt:check
      timeout: 5m
      env: []
    - name: lint
      run: pnpm lint
      timeout: 5m
      env: []
    - name: build
      run: pnpm typecheck && pnpm test
      timeout: 20m
      env: []

  # The cold reviewer: another model family than the writer's, so its blind spots
  # are not the writer's, told what this repository keeps getting wrong. Codex
  # came off once after a pass hit its quota (2026-10-21); back on 2026-10-24.
  review:
    - name: review
      agent: codex
      model: gpt-6-astra
      prompt: |
        This is an event-sourced scheduler that schedules its own development.
        Six shapes have produced real defects here. Look for them as well as the
        checklist above.

        1. **A comment that was true when it was written and is false now.**
           This repository's signature defect: it appeared six times in a single
           session. A lease duration that no longer exists; a `reconcile`
           described as running only at startup; a justification resting on
           "every merge already waits for a person" written after merges stopped
           waiting. Ask of every comment, doc line and ADR sentence near a
           behavioural change: does it still describe what the code now does?
           A stale claim is a finding, and its failure scenario is the next
           reader who believes it and acts on it.

        2. **A check that is present, reported, and not looking at the thing you
           think it is.** `#58`: the `merge` point renders as resolved and
           executes nothing. `#89`: `runtime.limits.turns` was declared in the
           recipe, carried through three layers, and handed to no runtime. Ask
           of any check the diff adds or touches: what exact input does it read,
           and is that input the thing its name claims? A check that cannot fail
           is worse than no check, because it is believed.

        3. **A guarantee that holds only because the single implementation is
           careful.** `work-loop.ts` invokes a subscriber with no `.catch` and
           depends on that subscriber never rethrowing. Ask whether the
           invariant would survive a second implementation written by somebody
           who had not read the first.

        4. **A projection that is not a pure fold.** A reducer may read the
           event and nothing else — no clock, no network, no environment.
           Anything time-dependent makes `lingtai projection rebuild` disagree
           with the live fold, and the two disagreeing silently is the failure.

        5. **A required field added to a shared type, with a hand-written
           literal missed.** `#89`'s first attempt added a field to
           `RuntimeCapabilities` and missed a literal in a package the change
           never opened. For every widened type: where else is this constructed
           by hand?

        6. **A name Lingtai reads for itself without the `LINGTAI_` prefix**
           (`#63`) — or a project's own variable wrongly given one. A project's
           file keeps its own names.

  # The router: which way a refusal goes. A red build and a failed re-verify go
  # back to the same worktree for free; findings and a moved base ask a judge.
  # A ceiling goes on in the same worktree. `needs-input` is left to a person. `tamper` is off here (doc/tamper-watch.md).
  proposed:
    - name: a red build is the agent's to fix, in the worktree it is already in
      judge: same-worktree
      when: red
    - name: a merge whose re-verify went red is the same fix on a moved base
      judge: same-worktree
      when: verify-failed
    - name: the lines or the approach
      judge: claude-code
      model: claude-sonnet-5-5
      when: findings
    - name: a base that moved under this branch
      judge: claude-code
      model: claude-sonnet-5-5
      when: conflict
    # A run stopped by a ceiling goes on in the same worktree,
    # its uncommitted work still there, each time spending a fix round; with none left it
    # is a person's. `same-worktree` never picks a restart (which starts from the
    # base and keeps nothing).
    - name: a run stopped by the ceiling goes on in the worktree it left
      judge: same-worktree
      when: budget-exhausted

  # Nothing holds before the landing; the lane is written out so an absent
  # `merge:` and `merge: []` can never be told apart by accident.
  merge:
    - name: land the branch
      merge: { strategy: merge-commit }

  end:
    - name: close the ticket
      when: landed
      close: true

    # A ticket ended by `lingtai close` closes its issue too.
    - name: close the ticket a person ended
      when: closed
      close: true

    # Landed tickets lose their arms and keep `agent/<n>`, the branch a person
    # follows from the merge commit.
    - name: sweep the arms
      refs: true
      when: landed

# Who is told, and never waited for. Desktop is for what nothing moves without.
# Telegram was removed 2026-10-31: it exited 1 within 0.1s on every event
# (49 in a day, lingtai doctor).
subscribers:
  - name: desktop
    on: [ IntegrationRefused, RunAwaitingInput, WaitStarted ]
    run: node apps/cli/src/notify.ts
    env: []

# Explain eligible waits once, without tools; each paid call is bounded.
triage:
  agent: claude-code
  limits: { turns: 100, wall: 15m, usd: 10.0 }

runtime:
  # Passes of this project in flight at once (0122 §1), with or without a daily
  # ceiling. limits.day_usd in ~/.lingtai/config.yml bounds a day's spend; with
  # none set, spend grows with this number.
  concurrency: 2
  # How much an agent is told about the attempts before it. `evidence` is sized
  # to hold one build failure's whole capture (#171).
  budget:
    evidence: 10200
    attempts: 5
    findings: 5
    diff: 400000

  # What may be spent (0108 §8): one agent run up to 350 turns and 75 minutes;
  # an attempt sends the agent back after a refusal up to 6 times and resolves
  # a conflict up to 6 times; a ticket starts over from the base up to 2 times.
  # Turns are priced per model.
  limits:
    run: { turns: 350, wall: 75m }
    attempt: { refusalFixes: 6, conflictResolutions: 6 }
    ticket: { newAttempts: 2 }

  # The pass's own runtime; a step's `agent:` overrides it.
  agent: claude-code

branch:
  main: main
  personal: steven-zhc/studio

# The agent that writes a PR's title and summary, and the CI a PR waits on
# (0131 §5–§6). `check` is the job in .github/workflows/check.yml.
pr:
  agent: claude-code
  ci:
    provider: github-actions
    required: [check, integration (sqlite), integration (postgres)]
    timeout: 60m
```

## Next

[Checks and spend](checks-and-spend.md)
