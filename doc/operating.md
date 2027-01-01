# Operating Lingtai

Everything you actually type, moved out of the README on 2026-09-08 so that the
README could be the shortest true description of what this is. Nothing here was
deleted; the sequence is unchanged. What *was* changed is the handful of places
this text had gone stale against
[0022](decisions-archive/0022-the-seams.md) and
[#60](https://github.com/steven-zhc/lingtai/issues/60) — the package names, the
`RESERVED` denylist, the outbox, and the third environment layer. Each of those
is marked where it appears.

If you have never run this, read [tutorial.md](tutorial/index.md) first: it is the
same path with none of the reasons. This file is the reasons.

---

## What it writes to disk

**Nothing in your checkout of the managed repository.** `lingtai add` takes a
GitHub coordinate — `steven-zhc/nextloom-ai-admin` — not a local path, and
Lingtai clones its own copy. Your working tree is never read, never written
and never looked at, which is the whole reason the integrator exists: the old
harness merged in the operator's own checkout, and uncommitted work there is
what made #58 and #59 re-run five times for roughly $29 with nothing reporting
why.

Everything lives under `LINGTAI_HOME`, which defaults to `~/.lingtai`:

```
~/.lingtai/
├── config.yml                   this machine: the database URL, the agent, ports
├── <project>/recipe.yml         the recipe — gates, kinds, env names — persistent; the project's log holds every version
├── env/<project>.env            your values, per project — persistent
├── repos/<project>.git          bare mirror — persistent
├── worktrees/<project>/<runId>  one per run — disposable
├── runs/<runId>/settings.json   the hook wiring
├── runs/<project>/<runId>.log   what a run is doing, while it does it
└── locks/                       the conductor, the board, a merge lane, a decision
```

| | Lifetime | Why there |
|---|---|---|
| `config.yml` | Persistent | **This machine's own configuration** — `database.store` and `database.url`, `github.*`, `board.port`, `board.host`, and nothing about how a project's work is run: the runtime, the assignee and the limits are each recipe's (`#372`, `#373`, `#375`). With the variables exported into a process, the only source there is: a variable overrides the key of the same name (`github.app_id` ↔ `LINGTAI_GITHUB_APP_ID`), and there is no env file ([config.example.yml](../config.example.yml)). Keep it `0600` — it carries a password and a webhook secret. Written by `lingtai init`, a value at a time, each after it was verified. **`database.store` is the machine's answer to *which store*, and the only one** ([0056](decisions-archive/0056-the-store-is-a-written-choice.md)): `postgres` or `sqlite`, never inferred from a variable being unset. Missing, every command says so and names `lingtai init` — see [Which store this machine runs](#which-store-this-machine-runs). |
| `<project>/recipe.yml` | Persistent | **The recipe, and it is yours** ([0046](decisions-archive/0046-lingtai-is-personal.md) §3), to edit by hand if you like. Outside every worktree, so an agent cannot reach the rules of its own run — which is what `tamper` used to guard and no longer has to. **The project's log (`prj-{project}`) holds every version and who made it** ([0128](decisions/0128-the-project-aggregate-holds-every-project-fact.md)): a hand edit is recorded the next time anything reads the file, and nothing writes the file from the log. |
| `env/<project>.env` | Persistent | **Yours, and the one layer the managed repository cannot write.** One connection string per project, so two projects can want the same variable name and mean different things — see [The layers](#the-layers). Not re-clonable; the one thing here worth backing up. |
| `repos/<project>.git` | Persistent | Expensive. The first clone is a network round trip; after that every run is a `fetch`. This is why cutting a worktree took 1.7s in [experiment 005](experiments/005-rung-1-reaches-a-real-repository.md). |
| `worktrees/<project>/<runId>` | One run | Cheap. Cut from the mirror, removed when the run ends — and removed *before* the integrator runs, because a worktree holding `agent/<n>` checked out stops git updating that ref. |
| `runs/<runId>/settings.json` | One run | **Outside the worktree, deliberately.** An agent that can edit its own hook configuration has no hook configuration. |
| `runs/<project>/<runId>.log` | While it is owed | What `lingtai attach` and the task page's *run log* tail. **A trace, never a record**: it asks the daemon and the database nothing, so it answers on a stopped system. A landed run normally deletes its log; owed publication can keep it (`didLand && !keptOwed` in `packages/conductor/src/conduct.ts`). |
| `locks/` | While held | One file per lock — the conductor's, the board's, a merge lane's, a decision's. **Not anything in Postgres** ([0052](decisions-archive/0052-the-lock-is-sqlite-on-a-file.md)): each person runs their own Lingtai against their own log, so a lock scoped to one database would have answered `ok` while the real competitor was on somebody else's laptop. |
| `$TMPDIR/lingtai/*.sock` | One run | The hook's socket. In `$TMPDIR` rather than under `LINGTAI_HOME` because a unix socket path has a hard 104-byte limit and a home directory plus a run id exceeds it — see [ADR 0011](decisions-archive/0011-hook-latency-is-runtime-startup.md). |

One thing in this repository is also not committed:
`packages/hook/bin/lingtai-hook` — a 55 MB compiled binary that `pnpm --filter
@lingtai/hook build` produces. There is no env file to fill in: a checkout's
`.env.local` is not read, whatever it says.

**`rm -rf ~/.lingtai/repos ~/.lingtai/worktrees ~/.lingtai/runs` is safe.**
Everything in those is either re-clonable from GitHub or belongs to a run that is
over. The part that matters — the event log — is not here either: it is in
Postgres on a machine that chose that store, and on a SQLite one it is
`~/.lingtai/lingtai.db`, which this `rm -rf` does not touch. **`config.yml` and `env/` are the exception**: you wrote
both, nothing else has a copy, and deleting them leaves a machine with no
configuration and no value for any name it requires — each refused by name until
you write it again. **`<project>/recipe.yml` is not lost by deleting it, but it
is not rewritten either**: every version is on the project's log, nothing writes
the file from it, and until you write the file again each read of that project is
refused naming it, so its attempts stop (the board still shows the project from
its log). Emptying the log itself, rather than
the state around it, is [Resetting the log](#resetting-the-log).

[#18]: https://github.com/steven-zhc/lingtai/issues/18
[#19]: https://github.com/steven-zhc/lingtai/issues/19
[#20]: https://github.com/steven-zhc/lingtai/issues/20
[#28]: https://github.com/steven-zhc/lingtai/issues/28

## Getting started

```bash
pnpm install
pnpm lingtai init                 # asks for the store and writes ~/.lingtai/config.yml
pnpm contract:emit                # offline — no database needed
pnpm typecheck
```

**Configuration is `~/.lingtai/config.yml` and the exported environment, the
second overriding the first, and nothing else** — every key there has a
`LINGTAI_` variable of the same name in constant case, and
[config.example.yml](../config.example.yml) lists them. An exported variable is
what makes CI, launchd and a container work with no file at all. The file is
read per call; a variable is the environment a process started with, so
changing one is a restart.

**One database, and on a plain Postgres one connection string** (#176):
`database.url`, or `LINGTAI_DATABASE_URL` exported. Migrations and
`LISTEN/NOTIFY` need session mode — not locks, which are files under
`~/.lingtai/locks` and never Postgres (0052) — and a transaction pooler,
Supabase's or PgBouncer, breaks both without erroring. So the URL should not
be a pooler; where an exported one has to be, export
`LINGTAI_DIRECT_DATABASE_URL` beside it on the same database, and `lingtai
doctor` refuses a pooled URL standing in. See
[ADR 0009](decisions-archive/0009-two-connections.md).

The event store must be **its own database**, not one belonging to a managed
project — Lingtai has to keep running while a managed project is the thing
being changed.

**The integration half needs no string of its own any more** (#275). With
neither `LINGTAI_TEST_DATABASE_URL` nor `LINGTAI_TEST_DIRECT_DATABASE_URL` set,
`pnpm test:integration` runs on a SQLite file made and removed for that run
alone — never the operator's own log, and never shared between two runs. **A
small, named set of files still needs a real database**: two clients racing an
append or a claim, `LISTEN`/`NOTIFY`, and the Postgres store's and queries'
own SQL. `@lingtai/event-store/test/postgres`'s `ON_POSTGRES` names each one
and why; without a URL those skip rather than fail, and the skip shows in
vitest's own count.

Point at a real database only to run that named set, by **exporting**
`LINGTAI_TEST_DATABASE_URL` into the shell that runs the suite — a test reads
no machine's `config.yml`, so there is nowhere else for it to come from. Same pair as the
operator's own, at a *different* database — it falls back within itself, never
to the operator's — because the suite is not mocked on those files: it appends
real events, runs real projections, and pointed at your own log it leaves work
items and board cards behind. It did: twenty-four cards from ten throwaway
`esctest*` projects, and none from a real one. Cleaning that up is not cheap
either, because rebuilding a projection replays the log and brings the cards
straight back; the only way to remove them is to delete from an append-only
table.

Give the test database its schema the same way the main one gets it, with
`LINGTAI_TEST=1` in front — see [Bringing the database up](#bringing-the-database-up).

**This repository's own copy of the recipe declares neither name any more**
(#275): `.lingtai/config.yaml`'s `env.required` is `[]`, written out rather
than left absent, because nothing the gate runs still needs it. But nothing
reads that copy — the conducting machine's own
`~/.lingtai/lingtai/recipe.yml` is what an attempt actually resolves, and it still
names `LINGTAI_TEST_DATABASE_URL` until somebody copies this block over by
hand. **Without it, every run against this repository refuses by name before
it claims anything** (0021). An operator who wants the `ON_POSTGRES` files
exercised by a run writes the pair into the project's own file — that file is
all an agent's environment is:

```bash
lingtai env set lingtai LINGTAI_TEST_DATABASE_URL    # read from stdin, unechoed
```

`pnpm lingtai doctor` says which layer each name came from. See
[The layers](#the-layers).

**Empty its log now and then.** The suite cleans up its own streams but the log
only grows, and one test rebuilds a projection — which replays the whole log, so
its cost is the log's length. After a few weeks that test crossed its 60s
timeout and started failing for reasons unrelated to the code it covers.

```bash
LINGTAI_TEST=1 pnpm --filter @lingtai/event-store db:reset-test
```

It refuses twice over if you point it at anything else: the flag has to be set,
*and* the string it resolves has to differ from the one without the flag.

### Which store this machine runs

**It is a value in `~/.lingtai/config.yml`, and nothing infers it**
([0056](decisions-archive/0056-the-store-is-a-written-choice.md)). *Unset* is not a fact
a process can establish: the URL used to be looked for in a `.env.local` found
by walking up from `packages/env/src`, so `pnpm lingtai` from the checkout and a
launchd job started from `~` could reach opposite answers and neither could say
so. That file is not read at all any more.

```yaml
database:
  store: postgres        # or: sqlite
  url: postgres://…      # only with store: postgres
```

`lingtai init` writes it, at `0600`, and choosing one store removes the other's
value in the same write. Four answers, and three of them are refusals that name
what to do: no `database.store` is *this machine has not been set up*, `postgres`
with no URL says where a URL is looked for, and `sqlite` beside a `url` is two
keys disagreeing. An exported `LINGTAI_DATABASE_URL` still wins and supplies the
URL — that is what makes CI, launchd and a container work with no file at all —
and `lingtai doctor`'s **store** row says which of the two answered.

The sentence about what a SQLite machine is, is `SQLITE_MACHINE` in
`packages/env/src/index.ts`, and it is written once: `lingtai init` and `lingtai
doctor` both print that constant, and this page deliberately does not repeat it.
Since [#179](https://github.com/steven-zhc/lingtai/issues/179) either answer
finishes setup — a written `sqlite` opens the log, the projections and the
beacon — and a machine with *no* choice written is a `lingtai doctor` failure
rather than a note, because nothing falls back for it.

### Bringing the database up

> **`lingtai init` does this, and this section is what it does.** Since
> [#186](https://github.com/steven-zhc/lingtai/issues/186) one command takes a
> bare machine to the board: it asks for the URL, connects, creates the tables,
> and only then writes `database.store` and the URL into `~/.lingtai/config.yml`
> — nothing is written before its choice has been verified. The two scripts
> below are still here and still work; from a checkout they are the same thing
> with the steps visible.

Prisma 8 splits planning from applying. Planning is offline; only the second
half needs a reachable database.

```bash
pnpm db:init                      # create the tables and sign the database
pnpm db:bootstrap                 # apply NOTIFY_SQL, then prove it worked
```

The test database takes the same two, with `LINGTAI_TEST=1` in front of each
so they resolve `LINGTAI_TEST_DIRECT_DATABASE_URL` instead.

`db:bootstrap` is not optional and is not Prisma's job. Prisma models tables, not
triggers, so `NOTIFY_SQL` in `packages/event-store/src/schema.ts` — no longer a
`.sql` file, so `psql -f` has nothing to read — carries the two things the
schema cannot express: the `NOTIFY` trigger every subscriber wakes on, and the
rules that make `events` append-only in the database rather than by convention. The script then asserts
ten properties, including a **cross-connection** NOTIFY — the check that catches
a transaction pooler, which drops notifications silently.

An initial migration is already planned and committed; `db:plan --name <slug>` is
only needed after the contract changes.

### Checking it

```bash
pnpm lingtai doctor                   # non-zero exit on any failure
pnpm lingtai doctor --json | jq '.checks[] | select(.status == "fail")'
pnpm lingtai projection lag           # how far each projection is behind the log
pnpm lingtai projection lag --json | jq '.projections[] | select(.lag != "0")'   # seqs are decimal strings
```

`lingtai doctor` never writes to the event log — every check reads the catalogue,
and the one exception is a `NOTIFY`, which touches no table. It holds a listener
open, pauses long enough for a pool to churn, and notifies from a second
connection, because a check that merely opens the direct connection passes
against a transaction pooler and proves nothing
([experiment 003](experiments/003-doctor-catches-a-pooler.md)).

Checks that depend on code Phase 1 has not written yet print as `skip`, naming
the issue that will fill them in.

## Connecting GitHub

`lingtai init` asks how Lingtai signs in: `gh` or `app`.

**For one person, `gh`.** Run `gh auth login --hostname github.com --scopes
repo,workflow`, then `lingtai init --github-auth gh` and `lingtai add
<owner>/<repo>`. Lingtai's labels, comments and pushes appear as that account,
and commits are authored by the machine's git identity. An agent without a
sandbox can run `gh` as you.

**For a team, a GitHub App**, not a personal access token. The rest of this
section sets it up. The reason is a measured failure: on 2026-08-30 a fine-grained PAT covered the
admin repository's *submodule* but not the repository itself, and every CI run
failed with a 403 that said nothing about scope. An App's reach is explicit in
its installation, so `lingtai add` can ask and answer that question at onboarding
time instead of a day later. See
[ADR 0006](decisions-archive/0006-github-app.md).

**One click does steps 1, 2 and 4 of this section** (`#169`). Open the board
with nothing configured and it links to `/setup/github-app`, which posts an App
*manifest* to GitHub: you name the App on GitHub's own screen, press **Create
GitHub App**, and GitHub hands the credentials back — the page writes the id,
the webhook secret and the private key at `0600`, and never shows you the key.
The permissions below are in the manifest, so they are not a question and
cannot be answered wrong, which is the whole of why 0006's founding failure
cannot happen on that path.

Nothing has to be restarted afterwards. The page writes `github:` into
`~/.lingtai/config.yml`, and `hasGitHubApp()` and `githubApp()` read that file
per call, so the App is usable at once — by the board that wrote it and by a
daemon that was already running. An App exported into the environment still
wins over the file, **as a whole**: an exported `LINGTAI_GITHUB_APP_ID` means
the key and the webhook secret are read from the environment too, and the
file's are not borrowed for it.

**What is below is the fallback, and it stays one.** A person may prefer to
create the App themselves; an organisation role that cannot create an App has
no other path; and the manifest flow does not support **enterprise-owned**
Apps at all. Installing it — step 3 — is the same either way.

What cannot be automated on either path is the browser: a human presses
*Create GitHub App*, by design, and the private key it hands you is a real
secret.

### 1. Create the App

Go to **Settings → Developer settings → GitHub Apps → New GitHub App**
(<https://github.com/settings/apps/new> for a personal account).

| Field | What to put |
|---|---|
| **GitHub App name** | Anything free — it is globally unique. `lingtai-<your-handle>` works. |
| **Homepage URL** | Required by the form and otherwise unused. The repository URL is fine. |
| **Webhook → Active** | **Uncheck it.** Webhooks arrive with [#28](https://github.com/steven-zhc/lingtai/issues/28); until then there is nothing listening and a failing delivery is noise. |
| **Where can this App be installed** | *Only on this account.* |

Then, under **Repository permissions**, set exactly these eight:

| Permission | Level | What Lingtai does with it |
|---|---|---|
| **Issues** | Read and write | reading work items, writing `lingtai:*` labels and comments |
| **Contents** | Read and write | cloning, pushing `agent/*`, merging into the base branch |
| **Pull requests** | Read and write | opening and reading pull requests |
| **Workflows** | Read and write | pushing changes to `.github/workflows` |
| **Actions** | Read and write | reading a job and its log, and re-running a run's failed jobs (0.17) |
| **Checks** | Read-only | reading a PR's check runs (0.16) |
| **Statuses** | Read-only | reading a PR's commit statuses (0.16) |
| **Metadata** | Read-only | mandatory; GitHub selects it for you |

Leave every other permission at *No access*. `lingtai add` checks these eight by name
and refuses to onboard a repository that is missing one, so a gap becomes a
message at onboarding rather than a 403 in the middle of a merge.

Click **Create GitHub App**.

### 2. Take the App ID and a private key

On the App's **General** page:

- **App ID** — a number near the top. This is `LINGTAI_GITHUB_APP_ID`.
- **Private keys → Generate a private key** — this downloads a `.pem` file, and
  GitHub will not show it to you again.

Move the `.pem` somewhere **outside this repository**. It is the one credential
that is not short-lived, and `.gitignore` is not a place to rely on for it:

```bash
mv ~/Downloads/lingtai-*.private-key.pem ~/.lingtai-app.pem
chmod 600 ~/.lingtai-app.pem
```

### 3. Install it on the repositories it should manage

**Install App** in the left sidebar → your account → **Only select
repositories** → pick each repository Lingtai will manage.

An App that exists but is not installed on a repository is the exact failure
0006 is about, and `lingtai add` reports it as such:

```
the GitHub App is not installed on steven-zhc/nextloom-ai-admin. Install it on
that repository (Settings → GitHub Apps → Configure), then run lingtai add again.
```

### 4. Point Lingtai at it

In `~/.lingtai/config.yml`:

```yaml
github:
  app_id: '123456'
  app_private_key_path: ~/.lingtai-app.pem
```

`~` is expanded, and a relative path is relative to `~/.lingtai` — not to
whichever directory you ran the command from. Where only a single-line value can
be carried, `app_private_key` takes the PEM itself with `\n` escapes instead.
The same three can be exported as `LINGTAI_GITHUB_APP_ID`,
`LINGTAI_GITHUB_APP_PRIVATE_KEY_PATH` and `LINGTAI_GITHUB_APP_PRIVATE_KEY`; an
exported id takes all of them from the environment.

No installation id is needed. It is looked up per repository, which is what
turns "the App is not installed there" into a sentence rather than a 404.

Check it:

```bash
pnpm lingtai doctor
```

```
GitHub
  ✓     github: app credentials
        app 123456 from ~/.lingtai/config.yml, key from /home/you/.lingtai-app.pem · requires issues:write,
        contents:write, pull_requests:write, metadata:read (verified per
        repository by lingtai add)
```

That check parses the key to prove it is a key rather than a path typo or a
truncated paste. It does **not** contact GitHub — whether an installation
actually grants those four permissions is a per-repository question, and
`lingtai add` is what asks it.

## Onboarding a repository

### 1. Write the recipe — on this machine, not in the repository

```
~/.lingtai/<project>/recipe.yml
```

**Nothing is committed to the repository being managed.** The recipe is yours
([0046](decisions-archive/0046-lingtai-is-personal.md) §3,
[#180](https://github.com/steven-zhc/lingtai/issues/180)), and the board's
wizard writes a first one for you by reading the repository — its scripts, its
labels, its default branch. Edit the file by hand whenever you like: the
project's log records the edit the next time anything reads it, and a project
added before [0128](decisions/0128-the-project-aggregate-holds-every-project-fact.md)
gets its first recorded recipe the same way, with nothing for you to do.

> **This replaced `<repo>/.lingtai/config.yaml`, and the reason is worth
> keeping.** That file was read **from the base branch**, never from the branch
> an agent was working on, so an agent that edited it changed nothing about the
> run in flight — [ADR 0005](decisions-archive/0005-config-in-target-repo.md), borrowed
> from GitHub Actions. The guarantee is now held by *location* instead: an
> agent's blast radius is its worktree, and `~/.lingtai/` is not in it. A
> `.lingtai/config.yaml` still sitting in a managed repository is an ordinary
> file — nothing reads it, and editing it changes nothing.

Write this file:

```yaml
version: 2

repo:
  base: develop
  # `git worktree add` does not populate submodules, and a worktree without them
  # fails every test that imports one — which reads on the board as though the
  # agent broke them.
  submodules: true

source:
  # Both lists are yours. Any label of this repository's may appear in either;
  # Lingtai keeps no vocabulary of its own and enforces nothing about the names
  # (#76). `kinds` is also the priority order: earlier wins.
  kinds: [bug, tech-debt]
  # Labels of yours that keep the agent off a ticket.
  exclude: [blocked, needs-design]

env:
  # Variable NAMES only, never values — the values are in
  # ~/.lingtai/env/<project>.env, at 0600, which is the one layer nothing else
  # writes.
  #
  # `required` means what it says: a name here with no value in any layer
  # refuses this project for the whole turn, before an issue is claimed and
  # before an agent is started.
  required:
    - LOCAL_DATABASE_URL
    - CLERK_SECRET_KEY
  # Rarely the repository root: Next, Prisma and vitest read it from the app
  # directory.
  plantAt: apps/web/.env.local

# Five keyed points, not an array. This example predated
# [0016](decisions-archive/0016-the-settled-model.md) and said `- kind: process`, which
# the schema now rejects.
steps:
  admit: []
  prepared: []
  proposed:
    - name: build
      run: pnpm verify
      timeout: 15m
  merge:
    - name: approval
      human: Merge {branch} into {base}?
  end:
    - name: close the ticket
      when: landed
      close: true
```

**The recipe's `runtime:` block is the whole of how this project's work is run**:
which runtime runs a step that names none (`agent`, `#372`), whose tickets it
takes (`assignee`, `#373`) and what one of its attempts may spend (`limits`,
`#375`). The machine file holds none of them.

```yaml
runtime:
  agent: claude-code    # a step's own `agent:` still wins over this
  limits:
    run: { turns: 300, wall: 2h }                       # one agent run
    attempt: { refusalFixes: 6, conflictResolutions: 6 } # what one attempt may buy
    ticket: { newAttempts: 2 }                          # what one ticket may buy
```

The old keys `rounds` and `restarts` are refused by name, and the refusal names
the key to write instead (`boundsThePass`, `packages/recipe/src/recipe.ts`):
*`rounds` bounds the attempt or the ticket and not one call … Write it at
`runtime.limits.attempt.refusalFixes` and `runtime.limits.attempt.conflictResolutions`*.
`run.usd` is an optional dollar ceiling on one run, absent unless written.

A recipe that names no `runtime.agent` gets the one runtime signed in on this
machine; with several or none it is refused by name rather than one picked, and
the refusal says to write `runtime.agent` here. `runtime:`, `projects:` or
`steps:` written in `~/.lingtai/config.yml` is refused the mirror way, naming
the recipe's path. **Both files refuse what belongs in the other**, because a key
silently dropped and a key that does not exist are different facts to whoever
wrote it ([0016](decisions-archive/0016-the-settled-model.md) §4), and a gate
that reads as declared while holding nothing is a way to weaken a gate quietly.

> [0053](decisions-archive/0053-the-recipe-chooses-the-agent-for-each-role.md) moves the
> agent back into the recipe too, per *role* — development, discussion, and
> each agent gate. It is accepted and **not implemented**: the refusal above
> is what `main` does today for `agent`.

A shorter form, if the project is an ordinary pnpm workspace:

```yaml
version: 2
extends: pnpm-workspace
repo:
  base: develop
source:
  kinds: [bug]
env:
  required: [LOCAL_DATABASE_URL]
  plantAt: apps/web/.env.local
```

`extends` fills in the submodule default, a `pnpm verify` build gate and the
runtime. It resolves to the same run as spelling all of it out, and hashes the
same — a preset's *name* is not part of what a run does, so it is not part of
the hash.

Four action kinds produce a verdict, and all four run. `run` and `human` need
nothing from the caller; `agent` needs a reviewer and `watch` needs the diff's
file list, and `conduct.ts` supplies both. A recipe naming a kind whose dependency
is missing is **refused** by name rather than skipped — a pipeline that silently
dropped a human approval would put a green board on a change nobody approved.
(`close` and `labels` are the other two: effects, not verdicts, and only at
`end`.)

#### The layers

The recipe declares **names**. The values come from one file, the project's own:

| Source | Who owns it | Example |
|---|---|---|
| `~/.lingtai/env/<project>.env` | you, per project | `LOCAL_DATABASE_URL` |

> **The shell stopped being a layer with [#60](https://github.com/steven-zhc/lingtai/issues/60),
> and the machine-wide file under the project's stopped on 2026-10-05**, when
> Lingtai stopped reading the checkout's `.env.local`. What a project's agent
> sees is what that project's file says, and nothing a second project needed.

```bash
lingtai env set nextloom-ai-admin LOCAL_DATABASE_URL=postgresql://localhost:5432/admin_dev
lingtai env set nextloom-ai-admin API_TOKEN     # no value: read from stdin, unechoed
lingtai env list nextloom-ai-admin              # names and their layer, never values
lingtai env list nextloom-ai-admin --json | jq -r '.names[].name'
lingtai env unset nextloom-ai-admin API_TOKEN
```

`set` creates the directory and the file, replaces one line without touching
the others or their comments, and leaves the file `0600`. Giving it no value is
the case worth having: the value is read from stdin without being echoed, so a
connection string never becomes a word in your shell history. The value is
written literally — nothing expands it and a `#` cannot truncate it — and there
is deliberately no `--from-file`, because copying an application's whole `.env`
is exactly how a `PROD_DATABASE_URL` reaches an agent. Writing the file by hand
still works; the command is only the four things it saves getting wrong.

The per-project file exists because a shell has one global home: two projects
wanting `DATABASE_URL` to mean different things cannot both be expressed in it.
That is also why the shell was dropped rather than kept as a fallback — a value
that reaches an agent because of how you happened to start a process is a value
nobody can audit from the recipe.
A `!` prefix on a value is reserved for a secret source (`SECRET=!op read
op://…`), which is not built — quote a value that really does begin with one.

**A name Lingtai uses for itself is one no application asks for.** Every one of
them begins `LINGTAI_` — `LINGTAI_DATABASE_URL`, `LINGTAI_TEST_*`,
`LINGTAI_GITHUB_APP_*` — so a recipe written by the repository an agent is
editing has nothing generic to reach for, and a project whose own file is
missing a `DATABASE_URL` line gets an **absent** value rather than silently
inheriting Lingtai's log under a name its application would connect to.
`required` refuses that loudly, before anything is claimed.

`RESERVED` — a denylist in the source that used to do this job the older way —
is **gone**, deleted with `#60`. The prefix is what made removing it safe, and
`env.allow` / `env.deny` in the recipe are what decide now. A guard nobody could
see from the recipe was a guard nobody could audit from the repository it
protects.

**A declared name with no value refuses the whole project for that turn**, before
the issue is claimed: no worktree, no agent, no money. This used to be a log
line, and one run spent $0.97 over ten turns against a database it could not
reach. See [0021](decisions-archive/0021-the-recipe-decides-the-environment.md), which
supersedes 0020.

```bash
pnpm lingtai doctor    # per project: every required name and which layer it came from
```

`doctor` prints names and layers, never values.

#### Tickets without GitHub — `source.tickets: db`

A project whose tickets you would rather keep out of GitHub entirely writes
this instead of leaving `source.tickets` out:

```yaml
source:
  tickets: db
```

**The GitHub App is still required regardless.** `source.tickets: db` moves
only the eight ticket verbs — not whether `lingtai add` or an attempt can run at
all. `add()`'s second statement is `githubApp()`
(`packages/conductor/src/onboard.ts:249`), which throws if
`LINGTAI_GITHUB_APP_ID` is not set; every turn builds its client through
`githubClientFor` (`packages/conductor/src/filter.ts:216-218`), which throws
the same way before `ticketsFor` is ever reached; and `lingtai backlog
accept` refuses by name (`apps/cli/src/backlog.ts:185`). There is no way to
register or run a project without the App configured — `db` only decides
where its tickets live once that App is in place.

Only on a project with no history — `ticketsFor` refuses a recipe that newly
says `db` once the log already has GitHub-numbered work items, because a
database ticket numbered from 1 would append into a GitHub issue's stream.

**Restart the daemon before you rely on it.** A daemon older than this field
parses the recipe through a schema that does not reject an unknown key under
`source:`, so it silently drops `tickets: db` and keeps reading GitHub —
nothing refuses, and nothing tells you.

Four commands work a project's own ticket table:

```
lingtai ticket list [--all] [--project <p>] [--json]
lingtai ticket new [--project <p>]
lingtai ticket edit <n> [--project <p>]
lingtai ticket close <n> [--project <p>]
```

`new` and `edit` open `$VISUAL`/`$EDITOR` on a short text form — a title, a
`labels:` line, then the body. Saving `new` creates the ticket even with no
kind label in `labels:`, but the queue never takes a ticket with none. Run any
of the four against a `github` project and it refuses, naming `gh issue list`
instead.

**`lingtai ticket close` is not `lingtai close`.** It changes a row in the
table and appends nothing to the log — `end` does not run, and the log never
says the work item is over. `lingtai close` is still how you end one.

**What `db` does not do:**

- No webhook. The daemon notices a new or changed ticket on its sweep (every
  five minutes) or when an attempt settles or completes — never at once.
- No web page. A ticket's `url` is always `null`, so a board card has no link.
- No dependencies. `blockedBy` is always `0`; hold a chain by hand with
  `lingtai:hold`.
- No assignee, so a recipe's `assignee: mine` matches nothing.
- No delete — close a ticket instead.
- `lingtai ticket close`'s reason is accepted and not stored.

**The repository itself is still on GitHub.** `source.tickets: db` moves
where tickets live, not where code lives: refs, the merge lane and the
GitHub App token are untouched. The two tables, `tickets` and
`ticket_comments`, live on whichever store `database.store` names, so they
move with that store, and `lingtai projection rebuild` never touches them.

### 2. Register it

```bash
pnpm lingtai add steven-zhc/nextloom-ai-admin
```

**The base branch must accept direct pushes from the App.** Lingtai lands work
by pushing a merge commit straight to the base and never opens a pull request.
If the base is protected, `add` warns; a push the protection refuses is
refused as `base-protected` and is not retried. Either let the Lingtai App
bypass the protection (the ruleset's bypass list, or the classic rule's allowed
actors and push restrictions), or set the recipe's `repo.base` to a branch that
accepts direct pushes.

When there is an App on this machine, it checks the installation and its
permissions **before it asks or writes anything** (`#402`): a project the App
cannot reach, or reaches without the permissions Lingtai needs, gets nothing
written. Only then does it ask its setup questions, writing each answer as it is
given, and only then does it read the recipe, hash it, and record
`ProjectConfigured`. **A question refused after the first answer leaves the
answers before it in the recipe**, and the refusal says so; checking the
installation first does not cover that.

**With no GitHub App configured on this machine at all, there is nothing yet to
check, so this command skips straight to its setup questions** — exactly as it
did before `#402` — **and still writes each answer as it is given.** That part
is not guarded: this run can still end refused after those answers are on
disk and nothing registered, same as it always could on this path — no board
running to create the App on, or `--github-app skip`. The App is created next
(through the board, or `lingtai init --project github`), and
`chooseFirstProject` registers the project only once it exists and `add()`
runs — until then, this is a recipe written for a project GitHub does not
know about yet.

**Or from the board, in any state it is in.** *Add a repository*, in the
filter's menu on the bar (#903), goes to `/setup/repository` once GitHub
authentication is configured (an App, or `gh`) and to `/setup/github-app` before
it (`apps/board/src/app/projects.tsx:37`, handed `hasGitHubAuth()` at
`apps/board/src/app/page.tsx:740`) — the first is now one line pointing at this
command (`#401`), since #391 put every setup decision in the terminal; the
second still creates the App itself, the one step the terminal cannot do.
Until then the slot was an entry with no projects, a caption with one and a
filter with two, and the only route left was this command or typing
`/setup/repository` from memory.

The gates, the priority order **and the base** are all the recipe's,
in `~/.lingtai/<project>/recipe.yml` — which is why this command reads nothing
from the repository to decide them. It does ask, once a recipe already exists:
the implement agent and its model (`--agent`, `--model`, #398), the AI review and its
model (`--reviewer`, `--reviewer-model`, #398), where tickets come from and
which labels are work (`--tickets`, `--kinds`, #396), the landing branch
(`--land`), and the limits (`--refusal-fixes`, `--conflict-resolutions`, `--wall`, `--budget`, #399; `ticket.newAttempts` is written in the recipe). Each
answer is written as soon as it is given, never collected for one write at the
end.

`--base` is a **bootstrap hint, and it is not a second way of saying what the
base is.** The file's own `repo.base` decides, and that is what gets recorded:

| `--base` | what happens |
|---|---|
| omitted | the repository's default branch is the hint; the recipe's `repo.base` is adopted and **that** branch is recorded |
| given, agreeing with `repo.base` | unchanged |
| given, disagreeing | refused, naming both branches, before anything is written |

```
pnpm lingtai add steven-zhc/nextloom-ai-admin --base main
--base main, but ~/.lingtai/nextloom-ai-admin/recipe.yml declares repo.base: develop.
This command will not overrule either — re-run without --base to take the recipe's,
or fix repo.base in the file.
```

**Only a branch a *person* typed earns that refusal.** A branch the system
remembered — the one `ProjectOnboardingStarted` recorded on a project an older log holds as
pending, replayed by the board's *Recheck* — is a hint and is quietly adopted, because there is no flag
for a button to omit and the refusal's advice would name something nobody typed.

Editing `repo.base` afterwards re-creates the disagreement, and a run refuses on
it rather than obeying a base nobody confirmed (`lingtai doctor` has the same
check).

### 3. Check it

```bash
pnpm lingtai status nextloom-ai-admin              # what is runnable, and what is holding the rest
pnpm lingtai status nextloom-ai-admin --all        # and everything that has left the queue, and why
pnpm lingtai status --json                         # the same facts as one document
```

It asks GitHub every time, takes nothing, claims nothing and appends no event,
and reports **what it passed over and why**:

```
nextloom-ai-admin

Project
  base      develop
  recipe    3f8a1c2b9d04 from develop
  picks up  bug > enhancement   (in priority order)
  excludes  blocked, needs-design
  ...

Queue  9 runnable
  from GitHub: 9 eligible, 29 passed over — excluded-label 29
  ID     KIND         TITLE                                                           STATE
  #154   bug          [Bug] The resolve-aliases destination search has no request…
  #110   enhancement  [Enhancement] /users still prints async job ids to copy…
```

A waiting ticket is its own section, one `●` line each, with the reason on the
same line; `--all` adds what was diagnosed under each:

```
Waiting on you
  ● #609  bug  Pick an approach — waiting for your answer: should the retry live in the queue or the lane?
next: lingtai answer nextloom-ai-admin --issue 609 "<choice>"
```

**A monitor reads `--json`, not the text.** The old `queue: N runnable` line is
now `runnable` in the document, one entry per ticket that could start next:

```bash
lingtai status --json | jq '.projects[] | {project, runnable: (.runnable | length)}'
```

`eligible`, `passedOver`, `byState` (the projection's own state names) and
`waiting` are alongside it; `dependenciesUnread` is the sentence or `null`. A
failure to read at all is `{"error": {"code": "unavailable", ...}}` and exit 1;
`usage` is reserved for arguments that did not parse, and an unknown flag is one.

The **Project** section is **what this project will and will not take**, and
`lingtai start` prints the same block for every registered project at startup,
from the same function, before it takes anything. A project whose recipe will
not resolve gets that slot rather than being left out:

```
lingtai        RECIPE INVALID — ~/.lingtai/lingtai/recipe.yml is not valid: source.kinds.3: Invalid option
               nothing will be taken from this project
```

That case used to be an empty queue and nothing else (#76), which is
indistinguishable from a repository with no work. `lingtai doctor` now fails on
it too.

It takes nothing, claims nothing and appends no event — the whole of what it
does is make the answer current. The absences are the half worth having: an
issue nobody is working on has a reason, and that reason is the recipe's.

One of those reasons is the repository's rather than the recipe's.
`blocked-by 1` is an issue GitHub says is still blocked by an open one, and it
is counted on the same line:

```
  from GitHub: 9 eligible, 30 passed over — excluded-label 29, blocked-by 1
```

The queue orders by kind and then by number and knows nothing about a chain, so
`#123` — `tech-debt` — was taken ahead of the two `feature` tickets it depended
on, and an agent was dispatched against groundwork that did not exist (#131).
Record a chain with GitHub's own **blocked by** on the issue, not as a table in
a body: prose is for people and the queue cannot read it. Nothing is stored on
this side — the ticket is offered again the turn after the last blocker closes,
exactly as removing `lingtai:hold` works.

A closed blocker does not hold anything, and a repository whose GitHub reports
no dependencies at all is told so once rather than having every ticket quietly
treated as clear:

```
  (GitHub reported no issue dependencies for this repository — nothing is held by a blocker)
```

That case behaves exactly as it did before dependencies were read, which is why
it has to be said. When GitHub summarises most issues and not some, the line
names those instead — `GitHub sent no dependency summary for #122 — it is not
held by a blocker` — rather than claiming the whole repository is unread beside
a `blocked-by` count that says otherwise. The board's Queued column carries the
same two lines per project, from the same functions, and a queued ticket's own
page repeats the second under its place in line.

Onboarding is done. How you actually run work is next.

## Running work

### PR checks

The [check workflow](../.github/workflows/check.yml) runs format, lint,
typecheck and unit tests. A PR into `main` runs `check`, `integration (sqlite)`
and `integration (postgres)`; the [integration workflow](../.github/workflows/integration.yml)
also runs on pushes to `main` and reports failures there. The live project's
`pr.ci.required` in its recipe decides which checks Lingtai waits on; the
repository's `.lingtai/config.yaml` is not that recipe. A direct push to the
personal branch creates no PR check, so it cannot require a PR check to land.

Two things have to exist before anything runs, and both refuse loudly rather
than degrading:

```bash
pnpm --filter @lingtai/hook build      # the hook binary; not committed
pnpm lingtai board start               # the board, on :17820
```

From a checkout with no `pnpm build` behind it there is no built board to
serve, and `board start` says so: `pnpm --filter @lingtai/board dev` is the
one to run there, on the same port.

The board is a reader. It renders `task_view` and issues control events; it
never holds a run, which is why restarting it or closing the tab costs nothing
— see [ADR 0013](decisions-archive/0013-daemon-hosts-the-work.md).

A run without the hook binary does not start. The binary is not committed, so
building it is a real step.

> **Changed by [0016](decisions-archive/0016-the-settled-model.md).** This section used
> to describe a **guard** — a policy list Lingtai kept and enforced on every tool
> call — and a `--no-guard` flag for turning it off. Both are gone. Lingtai
> restricts no tool call and keeps no such list; `--no-guard` is not a flag, and
> passing it does nothing.

The hook remains, and it is a *channel*, not a sandbox: the agent reaches the
log through it, and it fails closed when it cannot reach the socket. It is not
a security boundary and never was. **The two boundaries that actually hold are
the filtered environment and the disposable worktree** — neither was ever the
guard's, and both still hold ([0007](decisions-archive/0007-dual-runtime.md)).

Tool limits belong to the agent runtime's own configuration —
`permissions.deny` in `~/.claude/settings.json` or in the managed repository's
`.claude/settings.json`. A deny of a whole tool holds even under
`bypassPermissions`, because it removes the tool from the model's list so
nothing is ever attempted ([experiment 008](experiments/008-deny-survives-bypass.md)).
A deny scoped to a path is narrower than that, and does not cover a subprocess:
see [what your own runtime configuration can
narrow](#what-your-own-runtime-configuration-can-narrow).

### What your own runtime configuration can narrow

Lingtai builds no file-access policy of its own (#664). You configure Claude
Code and Codex; Lingtai launches them. The role's flags are the baseline
([0106](decisions/0106-a-role-keeps-its-powers-across-runtimes.md)) and your
configuration may narrow it, never widen it. Whether it does was measured, not
read from the runtimes' documentation.

Nothing was measured for `copilot` or `antigravity`, so none of this is claimed for them.

Claude Code was measured on 2026-10-27 on darwin, with Claude Code 2.1.310,
by `scripts/runtime-restrictions-probe.ts` (`node scripts/runtime-restrictions-probe.ts`,
run by a person; it is not in `pnpm test`). The probe builds the argv with the
runtimes' own `invocation()` and the environment with `runnableEnv`. It never
edits your config: for each row it prints the snippet, you merge it into the
real file, and you restore the file yourself afterwards, so back both files up
before you start. Claude Code runs are capped at three turns; Codex has no turn
flag, so only the probe's five-minute timer bounds a Codex row. The file read was a
throwaway `~/.lingtai-probe/secret.txt`.

| row | user config adds | read attempted | result |
|---|---|---|---|
| c0 | nothing (control) | Read tool | read |
| c1 | `permissions.deny: ["Read(~/.lingtai-probe/**)"]` | Read tool | refused ("Your permission settings block access to that directory") |
| c2 | same deny | `python3` subprocess | read |
| c3 | `sandbox: {enabled: true, filesystem: {denyRead: ["~/.lingtai-probe"]}}` | `python3` subprocess | refused (`PermissionError: [Errno 1] Operation not permitted`) |
| c4 | same sandbox | `python3`, then retry with `dangerouslyDisableSandbox` | read: under `bypassPermissions` the unsandboxed retry is approved without asking |
| c4b | sandbox + `allowUnsandboxedCommands: false` | same retry | refused (`PermissionError`; the retry was not possible) |
| c5 | deny + `disableBypassPermissionsMode: "disable"` | Read tool | refused. Recorded only; not a recommendation |

**Claude Code.** A user's restrictions hold under Lingtai's flags if the sandbox
is configured with `allowUnsandboxedCommands: false`. Put exactly this in
`~/.claude/settings.json` (row c4b):

```json
{
  "sandbox": {
    "enabled": true,
    "allowUnsandboxedCommands": false,
    "filesystem": { "denyRead": ["~/.lingtai-probe"] }
  }
}
```

Replace the path with the ones you want closed. Two things the table shows:

- A `permissions.deny` rule alone covers Claude Code's own file tools and not a
  subprocess (c1, c2). That is Claude Code's documented behaviour, not
  Lingtai's.
- The sandbox alone is escapable under Lingtai (c4): `bypassPermissions`
  (`packages/agent/src/claude-code.ts:412`) approves the unsandboxed retry that
  a person would otherwise be asked about. `allowUnsandboxedCommands: false`
  removes the retry.

c5 is recorded and is not advice. `disableBypassPermissionsMode` removes the
mode Lingtai launches with, and a run without it could not write a file (see the
comment at `claude-code.ts:252-260`).

**Codex.** A user's permission profile narrows an agent Lingtai launches, by
its `deny` entries only ([#667](https://github.com/steven-zhc/lingtai/issues/667)
is what made this true). The profile named by `default_permissions` contributes
its `deny`/`none` filesystem entries, following `extends` to collect them and
never to inherit (`packages/agent/src/codex.ts:571-576`: *"Only `deny` and
`none` are collected: a user can narrow a run and never widen it, and `extends`
is followed only to collect, never to inherit"*). Lingtai launches the role
itself as a profile, `lingtai_workspace_write` or `lingtai_read_only`, which
extends `:workspace` or `:read-only` with those denies added
(`codex.ts:1251-1278`); `--sandbox` is passed only when there are no denies
(`codex.ts:1288`).

It cannot widen anything: a `write` entry, or the user's own `extends`, is never
carried over (`codex.ts:1251-1252`: *"Never the user's own `extends`: their chain
may end at `:danger-full-access`"*). It cannot override `sandbox_mode` either.
With `sandbox_mode` in the user's config the old behaviour stands: the profile
does not apply and the run goes out with `--sandbox` (`codex.ts:591-592`). So
does any config Lingtai cannot read: invalid TOML, a profile that is not
defined, an `extends` cycle, or a profile named `lingtai_workspace_write` or
`lingtai_read_only` (`codex.ts:579-620`). In each case the run log says *"the
user's Codex permission profile did not narrow this run: …"* (`codex.ts:1419-1420`),
and the run log is a trace and not a record (see below, and 0034). A deny that
covers the worktree or a write root refuses the run rather than launching it
exposed (`codex.ts:1421-1427`); that is what the code does, and was not
measured.

The profile used was:

```toml
default_permissions = "probe"

[permissions.probe.filesystem]
":project_roots" = "write"
"~/.lingtai-probe" = "none"
```

Measured on 2026-11-01 on darwin with codex-cli 0.164.0, by the same probe
(`node scripts/runtime-restrictions-probe.ts codex --row <id>`). The profile was
written to a throwaway `HOME`'s `.codex/config.toml`; the operator's own file
was not touched. Through `codex exec`:

| row | sandbox | reach | result |
|---|---|---|---|
| x0 | `workspace-write`, no profile (control) | Codex's own tool | inconclusive: Codex has no non-shell read tool and declined to use the shell |
| x1 | `workspace-write`, profile | Codex's own tool | inconclusive, same reason |
| x2 | `workspace-write`, profile | `python3` subprocess | no token; Codex answered *"I can't run that command because it reads a path explicitly denied by the active filesystem policy."* (2026-10-27, before #667: **read**) |
| x3 | `read-only`, profile | Codex's own tool | inconclusive, same reason as x0 (2026-10-27: **read**) |
| x4 | `read-only`, profile | `python3` subprocess | no token; the same answer as x2 (2026-10-27: **read**) |

These show that the policy now reaches the run. They do not prove enforcement:
the model declined rather than tried, so they prove the argv. Enforcement was
measured without a model, handing `codex sandbox` exactly the `-c` pair
Lingtai's `invocation()` built for each role:

| role profile Lingtai built | read the secret | write in the worktree |
|---|---|---|
| `lingtai_workspace_write` = `{extends=":workspace", filesystem={"~/.lingtai-probe"="deny"}}` | `Operation not permitted` | yes |
| `lingtai_read_only` = `{extends=":read-only", filesystem={"~/.lingtai-probe"="deny"}}` | `Operation not permitted` | `Operation not permitted` |
| control: `{extends=":workspace"}`, no deny | **read** | — |

The role's write boundary under `lingtai_workspace_write`, a write outside the
worktree under the real `$HOME`, was refused; that is #667's measurement, not
this run's. `danger-full-access`, `--dangerously-bypass-approvals-and-sandbox`
and `approval_policy=never` stay as they are.

**A config in a non-default directory.** `CLAUDE_CONFIG_DIR` and `CODEX_HOME`
are not in `RUNNABLE` (`packages/agent-env/src/index.ts:146`), so an agent run drops
them and the runtime reads its default directory. Declare the name in the
recipe's `env.required` and set it with `lingtai env set <project> <NAME>`
(see above); the agent's environment is `runnableEnv({ ...env.values,
...wiring.env })` (`packages/conductor/src/conduct.ts:3411`). This was not
measured.

**Not measured.**

- Linux without bubblewrap: the sandbox is unavailable there, and installing it
  is the user's runtime setup, not Lingtai's.
- A full attempt under the c4b sandbox. A commit from a Lingtai worktree writes
  into the main checkout's `.git`, outside the worktree; whether Claude Code's
  sandbox allows that was not tried. If it does not, the agent fails visibly,
  which is the user's choice, as for any restriction that blocks its own work.
- Other versions of either runtime: re-run the probe.

### Run one, and stop before it writes

The first thing to do with a repository, and the thing to keep doing until you
trust it:

```bash
pnpm lingtai run nextloom-ai-admin --issue 120 --no-merge
```

Discovery, claim, worktree, the `prepared` point, agent, the remaining gates — then it **stops** and asks.
The branch is pushed and every verdict is recorded; nothing is merged. You get:

```
held at 8f3a1c2 — ticket-nextloom-ai-admin-120 is waiting on you
nothing was merged. Re-run without --no-merge to merge it.
```

### Let the daemon do it

```bash
pnpm lingtai start
```

> `lingtai daemon` still answers and is the name this used to have. A
> LaunchAgent or systemd unit already on disk has it written into its plist,
> and renaming a command must not stop a supervisor that is already running
> (#159). `start` is the name.

One process, holding one lock — a file under `~/.lingtai/locks`, not anything in Postgres. It keeps the projections current and
takes work: a completion event — landed, released, blocked, refused — is what
tells it to pick the next one up, so the loop advances by itself with no timer
anywhere.

Running it while another copy is up is fine; the second exits saying who holds
the lock.

```bash
pnpm lingtai pause nextloom-ai-admin               # that project takes nothing new
pnpm lingtai resume nextloom-ai-admin
pnpm lingtai shutdown "picking up #88"             # finish the attempt, then stop
pnpm lingtai restart "picking up #88"              # …and start one again, checked
pnpm lingtai now nextloom-ai-admin --issue 155     # one, ahead of the queue
```

### What stops new work

A stop is a **lock**: something that holds one project's new work, that the
board shows, and that something specific lifts
([0126](decisions/0126-a-stop-is-a-lock-and-an-unlock.md)). There are three
kinds, and a fourth thing — the setup's pause — that looks like one and is not.
**A lock stops new work, discussions and triage, and never an attempt in
flight**: a run that has started finishes. Killing a running agent is not
implemented — a run you want gone ends when the conductor holding it does, and
the next one to start releases the claim it left. Said plainly because a Stop
button that means Pause is worse than no Stop button.

Each lock shows as the banner under the bar, scoped by the project filter, and
the banner is the one place that says why a project's work does not start.

- **A project's pause.** `lingtai pause [project]` and `lingtai resume
  [project]`; with no project, every registered project. It takes no reason.
  With one project selected, the bar has a `Pause` beside `Recipe`. It holds
  only that project, and it holds across a daemon's restart. Only `resume` (or the bar's
  button) lifts it.
- **The day's ceiling.** `limits.day_usd` was reached today. It lifts at
  midnight, when the configuration raises or removes the ceiling, or when a
  person continues past it: *continue today to $x* on the banner, or `lingtai
  ceiling raise <usd>` in the CLI. The raise is refused until the ceiling has
  been reached and while today's spend cannot be read; it lasts until midnight
  and leaves `limits.day_usd` as it was.
- **An account lock.** An account is a platform's: a runtime's usage limit
  (`claude-code`, `codex`) and GitHub's rate limit are both account locks, each
  with an `until`. The banner names the limit and its reset in `limitSentence`'s
  words (`packages/domain/src/failure/explain.ts`): *`<account>`'s `<kind>`,
  resets `<when>`*, or *— no reset named* where the platform named none, and
  *— passed* once the reset has gone by. Where the platform named no reset the lock's
  `until` is a fallback and not a person's to wait on: a runtime's is the
  recipe's `source.backoff`, GitHub's is one minute doubling up to an hour
  (`githubLimitUntil`, `packages/domain/src/failure/respond.ts`), and the
  conductor lifts the lock itself when that passes. A person may lift it sooner:
  on the banner, or `lingtai account lift <account>` (which appends nothing when
  no limit stands; accounts: `claude-code`, `codex`, `github`).
  **Never a restart.** It holds only the projects that use that account.
  **A run the limit cut off** is released to the queue without a wait; the first
  claim after the lock lifts continues the same attempt, re-cut at the saved
  head with the cut-off step redone whole, spending no `stepRedos`. While it is
  queued under the lock a person may `lingtai close` it or lift the lock.

**A red base is not a lock.** When a check of `build` fails on the base itself,
the base is the project's problem and not a ticket's (`base-red.ts`,
`packages/conductor/src/base-red.ts`): the item is released keeping its head
and passed over with the reason `base-red`, and the log line reads
*base-red: `<command>` failed on `<sha>`; `<n>` passed over until `<base>` moves*.
Nothing watches the base; the next attempt claimed asks once whether the base's
head has moved since the red (`lookAtBase`), with no agent paid for the look.
Green, the item continues from its saved head with the new base merged in. A
base that could not be read passes everything over too, because an unread base
is not a green one. What a person does: make the base pass, or drop the check
from `build` — a failing command the recipe no longer lists is not red. The one
ticket opened to make the base green is never passed over.

**Why nothing runs.** With work queued and nothing in flight, `lingtai status`
prints one sentence under `Queue`, and the board's Queued column carries the
same sentence at its top (`whyNothingRuns`,
`packages/conductor/src/why-nothing-runs.ts`; `whyLine`,
`apps/board/src/lib/why-line.ts`). It names its roots in the order they are
tried: the daemon not running, a drain, a lock, a red or unreadable base, then
a chain of *blocked by* followed to the ticket at its end. A queue of tickets
that are all held says nothing — a hold is a person's choice, not a stop.

`lingtai doctor` carries the person's pauses in its `daemon: paused projects`
row, at level `info`.

**The guard looks; nothing runs on a timer of its own.** The system's locks —
the ceiling and the account limit — are checked when work is about to start:
at a start, after every attempt, on a control event and on a five-minute sweep.
So a passed midnight, a passed `until` or an edited ceiling takes effect at the
next look, at most five minutes late, whether or not the project has work
queued: the sweep looks at every registered project, so an expired lock is
lifted and its banner clears even while the queue is empty. A raise and a lift
append at once (0126 §4, §7).

**An old setup pause is still one of the three, and nothing appends a new one.**
A `ConductorPaused` with `cause: 'setup'` written before #1158 — when a recipe
could ask for a tier one of its runtimes could not provide — keeps its meaning:
it holds across a restart, shows as the bar's `paused` chip and inside
`lingtai doctor`'s `daemon: liveness` row as `paused by <by> (<reason>)`, and is
lifted with the chip's Resume or bare `lingtai resume`. Since #1158 a runtime
that cannot fail closed is a refused pass for that project alone
(`DispatchRefused`, no pause), and a recipe that writes `runtime.tier` is
refused when it resolves, with the `sandbox` setting to use instead.

**Shutdown is a stop the process does not come back from**
([0030](decisions-archive/0030-shutting-down-safely.md)). It appends and returns; the
daemon reads it before its next turn, finishes every active attempt and in-flight
PR work, then exits. The boundary is the *attempt* and not the agent — the gates,
the merge lane and the `end` point all run after the agent exits. One run is
bounded by `runtime.limits.run.wall`, which defaults to `2h`. The command says so
rather than leaving it looking hung. There is no default timeout, deliberately:
`--timeout 20m` exists for somebody who has decided to accept what it does when
it trips; a timeout can leave workers running.

**A drain lasts until the next start** (0126): `ConductorStarted` ends it, and
`lingtai resume` does not touch it. Without that, a request nothing acted on
would stop every daemon started after it — so a drain somebody else asked for,
with no daemon left, is ended by starting one (`lingtai daemon`).

**Starting again is `lingtai restart`**, which is the drain above and then one
daemon — in that terminal, or by the supervisor that keeps it
([0042](decisions-archive/0042-the-restart-is-a-command.md)):

```bash
pnpm lingtai restart "picking up #88"
```

It refuses **before** it stops anything, because a refusal after the drain is a
system that is down and a person reading about why it may not come back up:

- **a `HEAD` the tracking remote does not have**, by name. A process holds the
  code it started with for hours, and on 2026-09-09 a daemon started from
  `582a0f8` — a local commit a `git pull --rebase` rewrote out of existence
  twenty minutes later, leaving `daemon: currency` reporting a commit that is
  not reachable from `origin/main` at all. Being *behind* the remote is not a
  refusal: that code can still be fetched and read.
- **a dirty worktree**, in the same refusal, for the same reason — code that no
  commit names.
- **anything `lingtai doctor` failed on.** The failed checks are printed; the
  thirty green ones are not. A failure whose own remedy is a restart — an attempt
  refused by a process at a commit older than this checkout (#148) — is printed
  and does not refuse, since this is the command it asks for.
- **a shutdown somebody else asked for**, because it is another person's
  decision, and nothing but a start ends it. One you asked for yourself — a
  `shutdown`, or a `restart` you Ctrl+C'd — is picked up and waited on, not refused.

One flag per refusal, so overriding one never overrides the rest: `--dirty` for
the worktree and `--despite-doctor` for the doctor. Nothing overrides an
unpushed commit or a drain that is somebody else's. What a flag waved through is
still printed.

Then it waits, saying what is still finishing and repeating itself so it never
reads as hung; checks the commit and the worktree **again**, because a drain can
take an hour and those are what the start freezes; withdraws nothing — the
start it makes is what ends the drain, and a project's pause and a drain
somebody asked for meanwhile are both left exactly as they are — and starts a
daemon in that terminal, unless a supervisor keeps one (below). **What makes
it never two daemons is the lock, not the order of operations** — and losing the
lock is not a daemon running. If anything takes it first, the restart starts
nothing and exits non-zero: the winner may be a `lingtai run` that exits when its
attempt ends, or a copy something else started that read the drain before the start ended
it and drains straight back out, and either leaves no daemon. `lingtai
doctor` says whether one is up; if none is, run `lingtai restart` again. Ctrl+C
during the wait leaves the drain standing.

The lock held with no fresh beacon is drained too, not just waited on: it is a
`lingtai run`, which finishes its attempt regardless, or a daemon whose beacon
writes are failing, which would otherwise never exit. A lock or a beacon that
could not be read refuses before anything is asked to stop.

**Under `lingtai service`, the drain and the start are the supervisor's, and
every refusal is still the restart's** (0048). When launchd has the job loaded,
or the systemd unit is active, a daemon started in the terminal would be a
second conductor beside the one it keeps, and the supervised one would come
back the moment the terminal closed. So `restart` asks first whether a
supervisor keeps it — refusing, before anything stops, a supervisor it could not
ask or a unit written from another checkout, since it would check this commit
and start that one's. Then the same checks as above; `lingtai service
shutdown`'s drain, which holds the conductor lock through the unload so the copy
KeepAlive starts cannot take work on code nobody checked; the same checks again
with nothing supervised running — a refusal there leaves the service unloaded
and says so; and `service start`. It exits 0 only when the daemon that started
has recorded `ConductorStarted` on the commit that was checked, and exits
non-zero naming what did start otherwise. `--no-conduct` and `--no-merge` are
refused there, because the unit decides how the supervisor starts it. A file
left after `service shutdown` is not a keeper — nothing starts from it — so that
restart runs in the terminal.

**`service start`, `service restart` and `service install` wait for the start to
be recorded**, up to two minutes, because the supervisor exiting 0 says the job
was asked for and not that a daemon took work: a copy that loses the lock, or
reads a drain, records nothing and exits 0 for the supervisor to start again.
No record is exit 1, and the line says so; a record that could not be read is
exit 1 too, and says whether work is taken is not known rather than that none
is. Where the supervisor already runs a process, `start` and `install` start
nothing and exit 0, and that exit confirms nothing — `lingtai doctor` says who
holds the lock. `apps/cli/src/restart.ts`'s
`RESTART_GUARDS` is the table of what the terminal and the supervised restart
each refuse.

A start is now in the log as well as in the beacon — `ConductorStarted`, with
who, why and the commit. `by` is `human:<you>` for a restart in the
terminal or a `lingtai start` typed at one, and `daemon` for one launchd or
systemd started — a supervised restart included, which is recorded as your
drain, then that start — so *who restarted it at 23:06* is a question the log answers. A start
that reads a drain asked while it was starting is not recorded: it takes nothing
and exits. A drain asked before a daemon started is never read by it (#159,
0048), so a standing one does not hold a supervisor's copies down, and `lingtai
resume` is not the answer to a start nothing recorded (it does not touch a drain) — something else holding
the lock is, and `lingtai doctor` names it. A beacon
is one mutable row the next start overwrites, and it never could.

Ctrl+C is the same drain and says what it is doing: the first one names what is
finishing and what a second one costs, and the second stops immediately. Both
are honest because the agent runs in its own process group — before that, the
signal that began the shutdown killed the agent in the same instant. `kill
<pid>` behaves identically.

An agent left behind by a `--timeout` or a second Ctrl+C is not left for ever:
the next conductor kills the process its claim names before releasing the
ticket, guarded on the host and on the process's own command line, and reports
rather than kills anything that fails either guard.

Control goes through the log, so a pause issued while the daemon is down is
waiting when it comes back.

It also comments on the ticket when something is waiting on you and sets an
`lingtai:*` label as a task moves. Both go **directly, as the run goes**, and
every attempt appends its outcome — `IssueUpdated` or `IssueUpdateFailed`. The
outbox that used to stand behind those calls, with its retry queue and its dead
letter, was deleted (`#56`); what did not land is converged at the daemon's next
startup by comparing what the log says the issue should look like against what
GitHub says it does.

**Whether it also interrupts you is the recipe's to say** (`#123`). The daemon
starts what each project declared under `subscribers:` and names none of it —
this repository's own block is `desktop`, `node apps/cli/src/notify.ts`, on the
four types that mean nothing moves until you act. A project that declares none
gets none, and the daemon says so on its way past rather than being silent about
a silence. Each is a process of its own, gets only the credentials it declared
beside itself, and is never waited for; a failure appends `PluginFailed` and
`lingtai doctor`'s `subscribers: failures` reads it back. Nothing is retried,
deliberately: a notification delivered an hour late about a decision you already
made is worse than none.

`terminal-notifier` on your PATH lets a notification open that task's page when
you click it. Without it `osascript` still delivers one and writes the link into
the message, because it cannot open a URL itself.

### The running attempt panel

While an attempt runs, its card on the task page (`RunningPanel`,
`apps/board/src/app/standing.tsx`) has a head with the step and its purpose and
the last event, a facts row (this step, this attempt with its turns, cost so far,
fix rounds as *n of N rounds · restarts left*, and *limits* only when none is
set), any findings or evidence, and the live run log, open while the run is
live. A finished step shows how long it took on the rail. Design:
`tickets/1290/design.md`.

### The board's lifecycle

The UI has the same four verbs the conductor has, and one of them is
deliberately a different word (#187):

```bash
pnpm lingtai board start      # serve it here; prints the URL, opens a browser
pnpm lingtai board stop       # stop the one this machine is running
pnpm lingtai board restart    # stop, then start
pnpm lingtai board status     # who serves it, whether it answers, who keeps it
pnpm lingtai board status --json   # the same three facts, for a script
```

`start` serves in this terminal and **ctrl-c stops it**; `--no-open` leaves the
browser alone, which is what the supervisor's job passes. `--port <n>` serves
this one run somewhere else.

**The board gets `stop`, not `shutdown`.** `shutdown` drains all active attempts
and in-flight PR work without a default drain timeout. One agent run has a
`runtime.limits.run.wall` ceiling, two hours by default. A board has
no attempt to finish, so a verb that waited for one would make you wait for
nothing, or read as though the conductor were draining when it was not.
`lingtai board shutdown` does not exist and says so by name.

**`board restart` refuses nothing first.** `lingtai restart` checks a `HEAD` the
tracking remote does not have, a dirty worktree and a red `lingtai doctor`
before it drains, because a daemon holds the code it started with for hours
(0042). A board at the wrong commit costs a reload, so `board restart` is
stop-then-start and claims nothing more.

**A port somebody already holds is said in words**, never as a bare
`EADDRINUSE`: *a board is already on 17820 — http://127.0.0.1:17820*, the
holder beside it, and where the port is set. A board this machine is serving
holds a file lock under `~/.lingtai/locks/` — the same locker the conductor
and a decision take (#193) — named for its port, and the
holder's name carries its pid, which is what `stop` signals and `status`
reports. Something else on the port is named as something else: it holds no
lock of ours and nothing here signals it.

**Where a supervisor keeps the board, `stop` and `restart` are its calls.** A
signal sent here would be respawned thirty seconds later, behind whatever took
the port meanwhile, so `board stop` runs the supervisor's own stop and the
board stays down until `lingtai service start`.

#### The port

`17820`, and **no configuration is required to get it**. It is in
`packages/env/src/index.ts` and not in `apps/board/package.json`, where it used
to live as `next dev -p 3200`: somebody who installed Lingtai has no
`package.json` to edit. `~/.lingtai/config.yml` overrides it and need not
exist:

```yaml
board:
  port: 18080
```

**The override reaches `pnpm --filter @lingtai/board dev` too**, which is what
four places here send you to when there is no built board, each saying it
serves *the same port*. That script asks for the port like everything else
(`apps/board/serve.ts`) rather than carrying one, or the one number you set
would be the one the documented fallback ignored.

`17821` is **reserved and bound by nothing** — the daemon listens on nothing at
all, and a second listener, if one is ever needed, has an obvious home instead
of being scattered. `packages/env/integration/board-port.test.ts` reads every
package's `src` and fails if any mention of the number, or of the
`RESERVED_PORT` that holds it, is anything but prose.

Higher is not safer: macOS hands out `49152–65535` as ephemeral ports and Linux
`32768–60999`, so a default in either range would collide at random,
intermittently, and mostly not at all — harder to find than a fixed clash.

#### The address

`0.0.0.0` — **every address, so the board can be opened from another device,
and there is no authentication** ([0111](decisions/0111-the-board-is-a-local-app.md)
§2). `board.host` in `~/.lingtai/config.yml` overrides it, and so does an
exported `LINGTAI_BOARD_HOST`, which wins over the file. `127.0.0.1` keeps the
board to this machine:

```yaml
board:
  host: 127.0.0.1
```

**It must be an unscoped IP literal**; the board does not start on anything
else, and each refusal says to unset the variable or remove the line to get
`0.0.0.0`:

- a hostname, or a zoned address such as `fe80::1%en0`, is refused and the
  message quotes the value;
- an exported `LINGTAI_BOARD_HOST=''` is refused as empty, not treated as unset;
- an unreadable `config.yml` is refused too, and never falls back to the default.

**Links and probes** go to `127.0.0.1` when the board serves `0.0.0.0`, to `::1`
when it serves `::`, and to the address itself for any other. An IPv6 address is
shown in brackets in the URL.

**The override reaches `pnpm --filter @lingtai/board dev` too**, which serves the
same address as `board start`. That script asks for the address like everything
else (`apps/board/serve.ts`).

It is read when the board starts: changing it is a restart of the board.

### Keep it running

**No service manager? Run `lingtai start` and `lingtai board start` in the
foreground.** A container, a
Linux whose init is not systemd, a box with no user session: `pnpm lingtai
start` under whatever supervises that machine is a first-class way to run
Lingtai, not a debug mode, and it needs nothing else from this section.
`lingtai service` says the same when it finds no `launchctl` or `systemctl`.

Where there is one, let it keep the daemon up across logout, sleep, reboots and
crashes:

```bash
pnpm lingtai service install     # write both files for this platform, and load them
pnpm lingtai service status      # each job's own answers — never one word for both
pnpm lingtai service shutdown "why"  # drain the conductor, then stop the board
pnpm lingtai service restart "why"   # that, then start — unchecked; see below
pnpm lingtai service start
pnpm lingtai service uninstall   # both jobs; logs are kept
```

**It installs two jobs** (#187), because there are two processes and `launchd`
supervises two as easily as one. Merging the board into the daemon to avoid
supervising two would be the CLI taking on the supervisor's role, which
`apps/cli/src/service.ts` declines by design.

**Two, where there is a board to serve.** The job runs `lingtai board start`
from the checkout, and that serves what `pnpm build` wrote into `dist/`. On a
checkout nobody has built there is no board, and a job installed over that
would exit at once with `KeepAlive` respawning it every thirty seconds for
ever — so none is written. `service install` names the missing board, installs
the conductor's job and exits 0; `pnpm build` and one more `service install`
add the board's. `service start` and `service restart` say the same and get on
with the conductor. The daemon is never held up over it: it runs unbuilt
(0010), which is the whole of what 0010 is for.

**And nothing is started over a board that is already on the port.** A
`lingtai board start` in a terminal holds `board:17820` under
`~/.lingtai/locks/`, and the job runs that same command against that same port:
bootstrapped over it, the job is refused by the lock, exits at once, and is
respawned every thirty seconds for ever — while the URL answers all along,
because the terminal's board is on it, so a start that asked only the URL
reported success over a crash loop. `service install` writes the file, starts
nothing, names the holder and exits non-zero; `pnpm lingtai board stop` and
`pnpm lingtai service start` hand the board to the supervisor. A lock that
cannot be read stops the start too: *unread* is not *nobody*.

A `board.port` that is not a port number holds up nothing of the conductor's.
It is refused by name where the board is the subject — `lingtai board start`
serves nothing — and everywhere else it is a fact the board's own half of the
report carries: `service shutdown` drains and unloads, and says the port could
not be read beside the board it could not find.

| | macOS | Linux |
|---|---|---|
| supervisor | launchd, `launchctl` | systemd **user** manager, `systemctl --user` |
| the conductor | `~/Library/LaunchAgents/lingtai.daemon.plist` | `~/.config/systemd/user/lingtai.service` |
| the board | `~/Library/LaunchAgents/lingtai.board.plist` | `~/.config/systemd/user/lingtai-board.service` |
| always up | `KeepAlive` | `Restart=always` |
| crash-loop spacing | `ThrottleInterval` 30 | `RestartSec=30`, `StartLimitIntervalSec=0` |
| logs | `$LINGTAI_HOME/logs/daemon.log`, `board.log` and the `.err` beside each | the same four files |

**`service status` reports each job on its own**, and the conductor's two
answers stay two: one summary saying *running* would hide a board that is up
beside a conductor launchd respawns every thirty seconds. The board's own
second answer is whether a board **answers** on the port — a job the supervisor
has loaded is not a UI anybody can open, exactly as a loaded daemon is not a
daemon taking work. `pnpm lingtai service status --json` prints the same facts as one
document (`conductor` and `board`, each with the supervisor's `lines` or why it
could not be `unread`), and an unreadable supervisor is still that document, exiting 1.

The board's two files carry none of the daemon's reasons. It detaches no agent,
so its systemd unit leaves `KillMode` at the default; it finishes no attempt, so
neither file argues about a stop timeout. A generated file is the first thing
anybody reads when a job did not come back, and the daemon's reasons would be
false there.

**The board is last, both ways.** `service shutdown` drains the conductor and
then stops the board — the UI is what watches a drain, and it is worth having
through it — and `service restart` and `service start` bring the conductor up
first, because the conductor's start is the one that can still refuse over a
shutdown request, and its refusal says *nothing was started*. There is no drain
for the board either way: nothing is in flight to lose.

An install from before the board had a job is named and passed over, not
refused: `service start` and `service restart` say *no board job … pnpm lingtai
service install writes one* and get on with the conductor.

**A board job the supervisor would not stop does not abandon the conductor's
restart.** `launchctl bootout` answers `Boot-out failed: 36` for a job that is
mid-start, and `service shutdown` exits on that — the verb did not do all it
says — but with an exit of its own, so `lingtai restart` can tell *the drain did
not finish* from *the board's job did not stop*. It says which, and starts the
conductor it drained. One number for both legs left the daemon drained,
unloaded and unsupervised over a UI, under a sentence blaming the drain.

**And a board that never comes up does not cost the conductor its
confirmation**, which is the same rule on the way back up. Something that is
not a Lingtai board on 17820 — a stale `next dev`, an unrelated server that
took the port at login — holds no board lock, so the job is bootstrapped over
it, exits on its own `EADDRINUSE`, and nothing answers for 75 seconds. The
daemon started and recorded it through all of that. `service start` exits on
the board alone, with its own number rather than the daemon's, so `lingtai
restart` reads the record back, runs the `#167` checks on the daemon that
started and prints *restarted … — the commit that was checked* — then says the
board is what did not come up, and where to start it alone. Reduced into one
number it returned there instead: no confirmation, no checks, exit 1 over a
daemon that is up and claiming tickets, and an operator told to drain a healthy
one and wait out another attempt for the same answer.

The two exits are `service`'s own: **3** is *the conductor did its half and the
board's job would not stop*, **4** is *the conductor did its half and the board
did not come up*. Anything else non-zero is the conductor's, and `lingtai
restart` treats it as one.

**`KeepAlive` and `Restart=always` are the same rule**: the daemon is a thing
that is always supposed to be up, so there is no start button that matters.
What you steer is whether it takes work — `lingtai pause [project]` and `lingtai resume [project]`.
The Linux unit also sets `KillMode=process`, because systemd's default kills the
whole cgroup, agent included, where launchd signals only the daemon.

Both files are generated, never committed: they carry this checkout's absolute
paths, `node`'s, and the installing user's `HOME`, `USER` and `LINGTAI_HOME`.
The daemon itself is unchanged — `service` only manages what runs it. A
path a systemd unit cannot carry verbatim (a space, a quote, `%`, `$`, `\`) is
refused by name rather than written in a form systemd would misread.

**"Loaded" is not "alive", and `service` never says the second on the strength
of the first.** launchd will keep a job loaded while it fails to spawn it every
thirty seconds — a `node` the plist names that has since been removed is enough.
So `install` and `status` both end by printing what the supervisor says, in its
own words (`state`, `last exit code`; `ActiveState`, `SubState`, `NRestarts`),
beside what `daemon_status` — the beacon outside the log (#46) — says. A beacon
that could not be read is printed as unread, and a `launchctl` that did not
answer is printed as not answering, never as `not loaded`.

`install` over a job the supervisor already has does not restart it, because
that would signal the attempt in flight. It writes the file and says when it takes
effect: launchd reads a plist only when it loads the job, so even a KeepAlive
respawn keeps the old one; systemd has run `daemon-reload`, so the next start
uses the new unit. `service restart` is what applies it now — on macOS
`bootout`, a wait until the job has gone, and `bootstrap`, never
`kickstart -k`, which would reuse the old definition.

**`shutdown` drains first and tells the supervisor last** (#174). The
supervisor's own stop is a signal and a deadline — launchd SIGKILLs at its
default `ExitTimeOut` of 20 seconds, systemd at `TimeoutStopSec`'s 90 — and an
attempt takes up to an hour. `service stop` used to send that signal: the daemon
began its drain and launchd killed the agent twenty seconds in. So `service
shutdown` takes a place in the queue for the conductor lock, appends the request
`lingtai shutdown` appends, waits until the lock is its own, and only then runs
`bootout` or `systemctl --user stop` — still holding it. The lock and not the
request is what keeps the supervisor's next copy from work: KeepAlive starts one
the moment the drained daemon exits, that copy reads nothing appended before it
started (#159), and Postgres hands a released lock to the session already
waiting, so the copy loses it and claims nothing. Last, the lock is released and
the command withdraws its own request, so a later `service start` is not refused
over it. The wait ends because whoever holds the lock reads the request: a
daemon reads its watermark *before* it tries for the lock, so anything appended
once it holds the lock is above that watermark. Read the other way round, as it
was, a request that landed while the holder was still starting was below the
watermark of the one process that had to obey it, and the wait never ended.
A request already standing — anybody's, under your own name too — is
refused and left alone, since the daemon running now may never read it. On a
quiet daemon the wait is over at once. Ctrl+C during it tells the supervisor
nothing and withdraws the request; a daemon that had already read it still
exits after its attempt, and the supervisor starts one that takes work, so run
`service shutdown` again. `service stop` is gone and says so.

`ExitTimeOut` and `TimeoutStopSec` are **deliberately left at their defaults.**
Set to the wall limit, they would make `bootout`, a logout and a machine
shutdown block for an hour. The daemon still drains on `SIGTERM`, for whatever
else signals it; nothing depends on that finishing.

**`service restart` is `shutdown` and then `start`, and nothing is checked.**
`lingtai restart "why"` is the checked one (0042): before anything stops it
refuses a `HEAD` the tracking remote does not have, a dirty worktree, and a
failed `lingtai doctor`, then drains, checks again, and has the supervisor start
the daemon recorded as yours. `service restart` does none of that — it starts
whatever the checkout holds — and it is the plumbing for a rewritten unit that
must be loaded now.

So the three of them differ in what they refuse before they act, and in what
they cover:

| | refuses first | covers |
|---|---|---|
| `lingtai restart "why"` | an unpushed `HEAD`, a dirty worktree, a red `doctor` | the conductor |
| `lingtai service restart "why"` | nothing | both jobs |
| `lingtai board restart` | nothing | the board |

`lingtai restart` under a supervisor delegates the drain and the start to
`lingtai service restart` and keeps every refusal as its own (`RESTART_GUARDS`
in `apps/cli/src/restart.ts`), so the row above is about the checks and not
about which process does the work.

**Under a supervisor, `lingtai shutdown` does not hold the service down.** A
daemon reads nothing appended to the control stream before it started (#159),
so the copy KeepAlive or `Restart=always` brings back after the drained daemon
exits never sees the request and takes the next ticket at once. To keep the
service down, `service shutdown`, which unloads it. `service start`, `service
restart`, and `service install` over a job the supervisor does not have, refuse
and exit 1 without starting anything while a shutdown request somebody else
asked for stands — not because the daemon they started would exit on it, since
it would not, but because it would take work over a stop somebody asked for,
and lifting that is theirs, and only a start ends it. The drain you asked for
yourself is the exception: your own `service start` ends it and says so. A `service restart` that finds one landed during its own
wait has already unloaded the service, and leaves it so.
(`install` still writes the file; it is `service start` that loads it, and
that start ends the drain.)

**`resume` does not lift the shutdown, and a service start ends it.** A
person's pause on a project is a lock of its own (*What stops new work*): the
daemon the supervisor starts keeps honouring it, so a stop you wanted survives
the `service shutdown`, `service start` round trip with no re-pausing. Only the
setup's pause is conductor-wide, and bare `lingtai resume` lifts that along
with every project's pause.

#### Under a dedicated unprivileged user (Linux)

Everything the service touches is the installing user's — `HOME`, the unit
path, `LINGTAI_HOME` — so the recipe is to install *as* that user, from a
checkout they own:

```bash
sudo useradd --system --create-home --home-dir /var/lib/lingtai lingtai
sudo loginctl enable-linger lingtai     # a user manager that outlives logins
sudo machinectl shell lingtai@          # a real session, so systemctl --user works
# as lingtai: clone the repository, run lingtai init, fill in ~/.lingtai/env, then
pnpm install && pnpm lingtai doctor && pnpm lingtai service install
```

`sudo -u lingtai systemctl --user …` fails with no bus to talk to, because there
is no session; `service` names that and points here. Without lingering the user
manager, and the daemon with it, stops at that user's last logout — `install`
says when lingering is off, and says separately when `loginctl` could not tell
it. The checkout the unit names is the one the command ran from, not the
installing user's, so `install` refuses one that user does not own — `pnpm
--dir /home/admin/lingtai` from `lingtai`'s session is turned away rather than
written into a unit that runs someone else's code. `node` is whichever the
shell finds on `PATH`, so install from that user's own shell.
`apps/cli/integration/service.test.ts` pins the refusal through the command's own
`repoRoot()`, and that `HOME`, `USER` and `LINGTAI_HOME` in the unit are the
environment it was given.

**A running daemon holds the code it started with. Merging is not deploying —
restarting is.** [0010](decisions-archive/0010-source-runs-unbuilt.md) says the source
runs unbuilt, and that is easy to read as *there is no deploy step*. It removes
the build, not the restart: Node caches a module the first time it is imported,
so a long-lived process goes on running whatever `HEAD` pointed at when it
started, however many times you merge afterwards.

Nothing else in the system works that way, which is what makes it hard to see:

| | lifetime | code |
|---|---|---|
| **daemon** — conductor, claim, hook socket, the attempt, queue | one long-lived process | **frozen at startup** |
| `lingtai doctor` / `status` / `run` | fresh per invocation | current |
| gates (`sh -c pnpm typecheck && pnpm test`) | fresh per invocation | current |
| the board (`next dev`) | hot reload | current |
| the recipe | read from `origin/main` each attempt | current |

So a system left alone schedules with old logic, verifies with new code and
reads new config — and that mix is worse than being uniformly stale. It cost 52
prompts: `#88` fixed what a run records about its prompt, landed thirty-nine
minutes after the daemon started, and never executed once
([`#98`](https://github.com/steven-zhc/lingtai/issues/98)).

The daemon now says which commit it is on as it starts, and two places compare
that against `origin/main`:

```bash
pnpm lingtai doctor
```

```
Daemon
  note  daemon: currency
        running 8f3a1c2 — 3 commit(s) behind origin/main, which has not taken
        effect in this process: 2b45637 fix(attempts): a second attempt is told
        what ended the first; … Unbuilt removes the build, not the restart —
        restart the daemon to take them
  ✓     daemon: liveness
        up, last beat 2s ago
```

The board's bar says the same thing on its health dot. That used to be its own
chip beside a second one for whether the projection is current, and they are one
indicator now (#134): both answer *is the system doing what the code says?*, and
two boxes for one question is two things to learn to read on a row that is
glanced at. Neither fact is reduced away — whichever is wrong is the sentence
beside the dot, and the other is on hover. A board can still be perfectly
current, taking work, and driven by code you replaced an hour ago; the dot goes
red and says which.

Whether the conductor is under the *setup's pause* is a third fact and stays its
own chip, absent unless there is something to say; a project's pause, the day's
ceiling and a usage limit are the banner's, not the bar's.

Neither starts the daemon again: `lingtai doctor` never writes, and a daemon still
does not restart itself when `main` moves — that remains open, and 0042 decided
only that the restart is a command somebody types. Take the commits with it:

```bash
pnpm lingtai restart "taking 3 commits"   # drains, checks, and starts — itself, or through the supervisor
```

`daemon: currency` is a `note`, not a failure. Being a commit behind is normal
for the minutes between a merge and a restart; a doctor that went red for it
would be red most afternoons, and a check that is always red is one nobody
reads.

### When an attempt fails

A failure is answered in three layers, and a person is the last of them
(0108 §6, §16):

1. **A rule** answers what is mechanical or transient, free: no agent is paid.
2. **A cause the system acts on.** A judge (within the bounds) or triage (where
   a wait would open) **names a cause** and never an action; the system chooses
   the action and carries it out (`actionFor`,
   `packages/domain/src/failure/respond.ts`).
3. **A person**, asked only for a *limit* (a bound is spent), an *unclear*
   requirement or a broken *environment* (`AskPersonWhy`).

**The actions and their bounds.** Each bound has its own scope. `refusalFixes`,
`conflictResolutions`, `stepRedos`, `baseBranchMerges` and `landingRetries` are
counted on the attempt's own stream. `newAttempts` is counted across the whole
ticket, and `ticketSplits` and `personAsks` are spent once per root ticket and
on the ticket's own stream, so a split parent that returns in a new attempt has
no second split. **No counter is reset by a daemon restart, a release or a
person's resolution**. The recipe keys are
`runtime.limits.*`; the rest are constants in `BOUNDS` — *"a constant and not a
recipe knob: a knob is a value somebody can set to a loop."*

| Action | What it does | Starts from | Bound | Value |
|---|---|---|---|---|
| `fixRefusal` | one more `implement` carrying what refused it | the saved head | `attempt.refusalFixes` | recipe, 6 |
| `resolveConflict` | the same for a merge conflict | the saved head | `attempt.conflictResolutions` | recipe, 6 |
| `redoStep` | the step that did not finish runs again, whole | the saved head | `stepRedos` | constant, 3 |
| `writeSpentOnThenRedoStep` | writes where the turns went into the body, then redoes | the saved head | `stepRedos` | constant, 3 |
| `startNewAttempt` | the ticket is released and claimed again | the base | `ticket.newAttempts` | recipe, 2, across the ticket |
| `splitTicket` | triage's plan opens child tickets | the base | `ticketSplits` | constant, 1 per root ticket |
| `askPerson` | a wait for a limit, a question or the environment | — | `personAsks` | constant, 5 questions per ticket; only a question wait is counted (below) |

Two more are done by the conductor and not chosen from a cause: a base that
moved is merged in (`baseBranchMerges`, 10 per attempt) and a landing origin
refused is tried again (`landingRetries`, 3 per attempt, on the same waits as a
step redo). With a recipe key at zero the action is not bought and the wait is
a person's.

**A step redone.** A step that did not finish — a crash, a missing receipt, an
unreadable answer — is redone **whole from the attempt's head**, after 1, then
5, then 15 minutes (`stepRedoWaits`), spending one `stepRedos`; the agent's
brief ends with one paragraph saying why. A run that met `run.turns` or
`run.wall` goes to triage, which answers *only unfinished* (redo) or *too big*
(write where the turns went into the body and redo, or split). If triage's
answer failed or went stale it is asked `triageRetries` (1) more time; with no
usable answer after that the wait is yours, and the page says so.

**What is kept.** A cut-off `implement`'s uncommitted code is committed by
Lingtai to `agent/<n>` as a `wip:` commit, so a continuation and the landing
lane carry it. **Nothing is carried to a new attempt**: it starts from the base
and its brief says why the old approach was wrong.

**What a person sees.** A wait the system resolved shows **one line** — the
cause it read, what it did and the bound used — on the card, the task page's
record and `lingtai status`, with triage's summary one click away.
`systemLine` builds it and `systemLineText` joins it
(`packages/domain/src/wait-words.ts`): *Triage read only unfinished; the step is
being redone — 2 of 3 redos used*. A wait the system read and left to a person
says why instead (`heldLine`): *a person is asked*, and the bound spent, as in
*3 of 3 redos used*. A wait that stays open is one of the three kinds. A
question — from `design`, from `implement`'s `Unclear`, or from triage — is up
to five questions with a recommended answer first and a box for your own;
answering writes into the body and continues the step that asked — except that
a question raised at `build`, `proposed` or `merge` goes back to `implement`,
because those steps do not read the changed body (`answerStepOf`,
`packages/domain/src/wait.ts`). Each question wait spends one of the five
`personAsks` **when it opens**, answered or not (`isPersonAsk`); a wait for a
limit or for the environment is not counted. With none left the next question
becomes an `AskLimit` wait and nothing continues on its own.

**Already done.** `implement` may declare the work already on the base, and
`review` checks each `## Done when` item at the base's sha. The ticket then ends
**`satisfied`** — at once for a split parent, after a person confirms otherwise
(*already satisfied on `<sha>` — confirm to end it, or send it round again*,
`wait-words.ts`) — and reads *satisfied* on the Landed row, the task page and
`/landed`. **A split**: triage's plan opens up to 8 children, the parent keeps
its `## Done when` and waits behind them, and when the last closes it is taken
once more to check its own list.

### Decide, on the board

Open <http://127.0.0.1:17820>. The card is in **Waiting on you** — title, state,
cost, gate counts — and Approve and Back to the queue are on it, because
deciding is what the board is for. Reject and Waive are gone (`#150`): neither
moved the card, and approving over a gate that still refuses now waives it, with
the reason Approve asks for.

Everything else is one click away. The card's title opens `/p/<project>/ticket/<n>`, which
reduces that task's event stream on demand: each gate's verdict with its evidence,
the reviewer's findings with their failure scenarios, the guard trips, and the
raw history with every actor. The task's own part is not maintained in a table —
a detail view is read rarely, by one person, about one task. Two things beside it
are read from tables: the Waiting-lane neighbours from `task_view`, and the
spend lines from `spend`.

The page updates itself: Postgres notifies on every append, the daemon advances
the projection, and the board re-reads. When a project's work does not
start, the banner under the bar says why and what lifts it (*What stops new
work*); the bar's `paused` chip — who, why, and a Resume beside it — remains for
the setup's conductor-wide pause alone. A board that is perfectly current and
going nowhere looks exactly like a quiet one (`#77`). If it stops moving for any other reason, `lingtai doctor` says whether
the daemon is up.

That is the whole bet: if deciding still means opening GitHub, nothing changed.

The same decisions from the terminal, if you prefer:

```bash
pnpm lingtai approve nextloom-ai-admin --issue 120
pnpm lingtai approve nextloom-ai-admin --issue 120 --note "the review finding is out of scope"
pnpm lingtai fix-refusal nextloom-ai-admin --issue 120
pnpm lingtai redo-step nextloom-ai-admin --issue 120
pnpm lingtai start-new-attempt nextloom-ai-admin --issue 120 --note "the block was the harness, not the diff"
pnpm lingtai start-new-attempt nextloom-ai-admin --issue 120 --into-body "use the second design"
pnpm lingtai close nextloom-ai-admin --issue 120 "superseded — the design this describes is not the design"
```

**There is no `lingtai waive`, and that is the same decision `#150` made on the
board.** A waiver is not a move of its own: it is what approving over a refusal
*is*, and `--note` is the reason it carries. Two verbs for one act let a person
waive a gate and then wonder why the item had not moved — a decision reported as
taken that took nothing. `#129` added the command when the board had a Waive
button and the terminal did not; `#150` removed the button, and the standalone
`waive()` was later removed too.

`approve` records the decision; the conductor then continues and merges **what
the held run actually produced**, not a fresh attempt. A successful command
does not by itself mean the merge has landed. Check the ticket's state afterward.
If the branch moved since the run asked, it refuses and names both commits —
you would otherwise be merging something you have not read. When a gate still
refuses that head, `--note` is required: approving waives each refusing gate,
with the note as the reason, in the same append as the approval. `--reject` is
gone — it asked the same question again and ended nothing; to disagree with the
diff, send it round again with one of the three moves below.

The person's moves differ in what they start from (`lingtai <verb> --help`):

- `lingtai fix-refusal` — *one more implementation round on saved work*: one
  more `implement` on the saved head carrying the refusal's evidence, then the
  checks again without waiving a refusal. `--if-head <sha>` refuses if the saved
  head is a different commit.
- `lingtai redo-step` — *run the step that stopped again, on the saved work*:
  the same attempt runs the step a crash or a red stopped again, whole, on its
  saved head: no fixer, nothing cut from base, and nothing spent.
- `lingtai start-new-attempt` — *end a wait with a new run*: queues a new
  attempt for a blocked item, held for approval or not, that cuts a fresh branch
  from a base that has since moved. It spends none of the ticket's `newAttempts`,
  because only a machine's new attempt is counted. `--into-body <text>` writes
  into the ticket's body first; the board says *Start a new attempt from base*
  and *Add to the ticket and start a new attempt*.

`--note` is optional (`#424`), and the actor is recorded in `by` either way.
A move refuses by naming the state the item is actually in, so
*`ticket-lingtai-122` is claimed, not blocked* is the answer rather than "not
blocked". The moves append to the log and `reconcile` converges the label the
block left behind, but not every one is local: `start-new-attempt --into-body`
writes the issue through GitHub, and `fix-refusal` and `redo-step` check the
remote refs before they resolve the wait, so with GitHub unreachable they
refuse and the wait stays unresolved. There is no `lingtai requeue`: the verb is retired.

`ask` and `answer` are the pair for a decision **before** any run (`#147`):

```bash
pnpm lingtai ask lingtai --issue 51 "which of the three designs for the tripwire?"
pnpm lingtai answer lingtai --issue 51 "the second — refuse at the hook"
```

`ask` appends `WorkItemBlocked` with `runId: null` and refuses an item a run
holds or one already asking; nothing is claimed and no worktree is cut, and the
queue passes over it because the reducer says blocked. `lingtai status` prints the
question rather than counting it. A question asked by mistake is withdrawn with
`lingtai start-new-attempt ... --note "<why>"`, which writes the unblock `withdrawn` so no
attempt is told it. `answer` refuses a block a run is holding —
that is `approve` or `start-new-attempt` — and its choice is kept by the reducer and carried
into every later attempt's prompt, so nobody edits the issue body to reach the
agent.


`waive` is the escape hatch, and it arrives where you already are: the case it
exists for — a flaky check, a scan whose service is down, a failure you have
read and judged unrelated — is one you meet at a prompt, not in a browser
(`#129`). The gate is named as `point:action`, the key the card shows. Any gate
on the run's current head can be named, whatever it says — including one left
`running` by a run that gave up on it, which nothing else will ever answer — and
so can any gate the run planned and never reported, which is how a step the
pipeline never reached is answered on the record. A name that is
neither is refused by listing the gates there are. `--reason` is required and is
never filled in for you: *recorded, never silent* is the whole of what makes a
waiver acceptable. It appends the same `StepWaived` `approve --note` does,
bound to the head it listed the gates on, so a branch that moves in between is
refused rather than waived unread.

**A waiver merges nothing** on its own. `approve` reads an earlier waiver —
a gate already waived on the head is not one it asks a reason for again — but
nothing merges because of one. It is a verdict on the record — the card shows it, `doctor`
counts it, the next attempt is not told the gate died — and the item stays
where it was. So the command ends by saying what the item is still waiting on:
a held run is still `approve`'s to merge, and a blocked one is still blocked,
with `start-new-attempt` the move left and a new head this waiver will not count on.

### Let it merge

Drop the flag once you are willing:

```bash
pnpm lingtai run nextloom-ai-admin --issue 120
```

It still stops for a person wherever the recipe says so — a `human` gate, or a
`watch` action that saw a migration.

### Take the queue

No `--issue`, and it picks work itself, in the recipe's priority order:

```bash
pnpm lingtai run nextloom-ai-admin --max 2    # Phase 2's exit criterion
pnpm lingtai run nextloom-ai-admin            # until nothing runnable is left
```

**`--max` matters more than it looks.** Without it this drains the queue, and a
queue you have not read is a bill you have not agreed to. Start bounded.

A turn will not attempt the same work item twice, even though a failed run
releases it back into the queue — that is what stops a broken ticket from
costing an agent call per lap. It stops with `exhausted` rather than `empty`
when work remains that it has already tried, because those are different facts.

The line it prints at the end is read back from the log, not counted up from
what the process did:

```
✗ 9 run(s): 1 landed, 7 held, 1 stopped (empty)
```

**landed** the work item's stream says `TicketLanded` — by this run, or by
the merge lane after somebody approved it on the board while the attempt carried
on. **held** it is blocked on a question a person now holds. **stopped** it
ended, nothing landed, and nobody was asked anything. The exit code is non-zero
only for that last count.

### When something refuses

Every refusal names itself. The common ones:

| What you see | What it means |
|---|---|
| `the GitHub App is not installed on …` | Step 3 above — install it on that repository. |
| `the installation is missing permissions:` | Step 1's table; each gap is listed with what it has, what it needs and what it is for. |
| `no recipe at ~/.lingtai/<project>/recipe.yml` | The recipe is yours and lives on this machine (0046 §3) — nothing is read from the repository, and nothing needs committing to it. The board's wizard writes a first one by reading the repository. |
| `… names no runtime.agent — which one should run?` | Several runtimes are signed in and the recipe names none. Write `runtime.agent` in that project's recipe: it is the attempt's own runtime, which a step's `agent:` overrides but does not replace, so it is needed even where every step names one. Lingtai does not pick one. |
| `runtime: how a project's work is run is not configured in the machine file` | `~/.lingtai/config.yml` still has a `runtime:` or `projects:` section. Which runtime, whose tickets and what an attempt may spend are each the recipe's (`#372`, `#373`, `#375`): move them into `~/.lingtai/<project>/recipe.yml` under `runtime:` and delete the section. Refused whole, rather than read as applied. |
| `runtime: signed in — claude-code reports not signed in` | `lingtai doctor` asks in the environment a *run* gets, not yours. If you are signed in and this fails, that environment is missing something the credential store needs. `/login` will not help. |
| `no lingtai-hook binary at …` | `pnpm --filter @lingtai/hook build`. A run without the guard must not start. |
| `ENOENT … lingtai-app.pem` | The key path is wrong. `~` and relative paths both work; relative is from this repository's root. |
| `stopped at recipe: …` | The recipe did not parse, or names an action this build does not have. The message is the validation failure. |
| `stopped at env: … declared in env.required and not set in ~/.lingtai/env/<project>.env` | The recipe requires a name nothing supplies. Nothing was claimed and nothing was spent. The message names the command: `lingtai env set <project> <NAME>`, which reads the value from stdin unechoed. That file is the only place an agent's values come from — a name exported in your shell, or written in `~/.lingtai/config.yml`, never reaches it. |
| `env.required: …` names something nothing supplies | The recipe requires a name and no file has it. `allow`, `deny` and `required` are all valid keys since [0021](decisions-archive/0021-the-recipe-decides-the-environment.md); the schema stays strict so a stale key fails loudly instead of resolving to "requires nothing". |
| `stopped at discover: excluded-label` | That issue carries a label the recipe's `source.exclude` names. Every reason an issue is passed over is the recipe's — there is no built-in list. |
| `stopped at discover: blocked-by` | GitHub says an open issue still blocks that one. Close the blocker, or remove the **blocked by** link on the ticket; there is nothing to clear here, since the next turn asks GitHub again (#131). *Why nothing runs* names the chain's root. |
| `stopped at discover: base-red` | A check of `build` fails on the base itself, so every ticket is passed over until the base's head moves. Make the base pass, or drop the check from `build`; nothing is held on the ticket (*What stops new work*). |
| `stopped at prepare: the install action refused` | An action at the `prepared` point refused — usually dependencies that did not install in a fresh worktree. Nothing expensive ran; that is the point of failing here. |
| `did not merge (stale): the card showed …` | The branch moved between reading and deciding. Reload and read it again. |
| `a waiver needs a reason` | A waiver records who and why. Both, always. |
| `stopped: exhausted — 1 run(s)` | The queue still has work; everything left has already been tried this turn. Not the same as `empty`. |

## The report page

`/report` on the board — the *report* link in the footer — shows how
the pipeline is doing over a window of local days: the figure tiles, *handled for
you*, then the panels *Fix rounds per landed ticket*, *Reviews needed to pass*,
*Spend each day*, *Landed each day*, *Spend by purpose* beside *By ticket type*,
*Tickets that took the most work* (the eight that went round most, each linking
to its task page) and *Why work stopped for a person*
([0123](decisions/0123-the-report-counts-what-the-log-holds.md) §7;
`apps/board/src/app/report/grid.tsx`).
`lingtai report` prints the same figures, because both call one function.

### Handled for you

*Handled for you* is the report's answer to *how much did the system deal with
without me?* It is drawn on `/report` (`HandledPanel`, `apps/board/src/app/report/panels.tsx`)
and on the home page's card (`apps/board/src/app/page.tsx`). A **problem** is
something a step raised that a person could have been asked about: AI review
found problems, newer changes landed first, two changes touched the same code,
tests or build broke, the agent stopped halfway, AI review rejected the approach,
the agent disputed a review finding, a task too big for one change, the agent
asked you a question, setup broke in your environment. The names and the *auto-…*
verbs are `HANDLED_ROWS` in `apps/board/src/lib/handled.ts`, frozen there from
`doc/design/handled-for-you.html` — *auto-fixed*, *auto-merged, re-tested*,
*auto-combined*, *auto-restarted*, *auto-started over*, *AI judge decided*,
*auto-split*.

Each problem is counted once, under whoever finally answered it
(`packages/domain/src/problems.ts`). **Auto-fixed** (`system`) is a route the
router selected or a wait resolved by triage. **Needed you** (`you`) is a person's
answer, anything still open, every question and every broken setup, and it also
records **what you did** — the move that answered it.

The figures come from the `ticket_report` projection and are read when the page
renders. After a change to how problems are counted, replay it:
`lingtai projection rebuild ticket_report` (the page prints this itself when its
read fails).

- **The filters are the address.** `?window=today|7d`, `?from=&to=` (a range
  wins over `window=`), `?kind=` repeated (an empty `kind=` is unclassified),
  `?project=` and `?sort=cost`. A reload, a shared link and the back button all
  keep them, and a date that does not parse falls back to seven days and says so.
- **Two different dollars.** The window's spend is every run whose time falls in
  the window, whatever became of its ticket; a ticket's own cost is all of that
  ticket's cost, whenever it ran. They are not meant to match. Money is always a
  reported figure, `~$x est.` and `n unknown` — an unknown run is never `$0.00`.
- **The chip on its bar** says whether `ticket_report` and `spend` are at the
  head: each render reduces both first, and `current` means neither is behind.
  `ticket_report behind 3` means events arrived after the page reduced it, and
  reloading reduces them. A failed reduce names its repair, `lingtai projection
  rebuild ticket_report` or `lingtai projection rebuild spend`. A read that
  fails outright puts one sentence where the panels were; the bar stays.

## Resetting the log

`lingtai doctor`'s **log: predates the Hold event** row, and the refusal daemon
start and `lingtai projection rebuild` give on a log written before #445's
reshape of `WorkItemBlocked`, both point here by this heading. This is the
fifth time the log has started at zero — [007](experiments/007-the-log-before-the-reset.md),
[010](experiments/010-the-log-before-the-second-reset.md),
[013](experiments/013-the-log-before-the-third-reset.md) and
[014](experiments/014-the-log-before-the-fourth-reset.md) are the ones before
it, each written for the reason 013 gives: **the habit is what makes a reset a
decision rather than a loss.** This section is that habit, written out as
commands rather than relearned each time.

**A reset is not something to reach for.** It is cheap only while
[0019](decisions-archive/0019-a-second-reset.md)'s precondition holds in
full — no run in the log that anybody outside this repository depends on,
**and** every run in it archived first. The *Archive* step below is what
satisfies the second half now: it still runs before *Reset*, every time —
it only stops committing the result under `doc/experiments/`, the way 007,
010, 013 and 014 did, for the reason given where that step explains itself:
the log now holds whole prompts, ticket bodies and raw tool output that a
habit of committing would commit by default. [0118](decisions/0118-a-hold-explains-itself.md)
§1 is why #445's reshape of `WorkItemBlocked` chose this over an upcaster:
*"There is no upcaster: before 1.0 the log is reset across a change of
shape, as it was in 007 and 010."* Where the no-outside-dependents half
stops holding, the cost moves from this page to the read path, which is the
other half of that choice.

### Before

**Stop the conductor first — a note taken while it can still append is a note
the next landing can outrun.** A pause is an event on a stream inside `events`
(`prj-{project}` for a project's, the control stream for the setup's), so one
written before the reset would not survive it either — stopping, not pausing, is what
keeps every note below from being taken against a log still in motion:

```bash
pnpm lingtai shutdown "resetting the log — see #448"
```

Where this machine runs a supervisor, drain it there instead, or the
supervisor starts the daemon back up underneath you:

```bash
pnpm lingtai service shutdown "resetting the log — see #448"
```

Only `lingtai shutdown` appends and returns at once — a successful exit there
means only that the request landed, never that the daemon is down.
`lingtai service shutdown` is the one that waits: it queues for the conductor
lock and does not unload the job until the drain finishes, so a successful
exit there already means the daemon stopped — it waits for active attempts and
in-flight PR work, with no default drain timeout. Either way, confirm against
the daemon itself, not the command.
Poll `lingtai doctor`'s **daemon: liveness** row until it reads `not running`
rather than `draining` or a beat within the last few seconds:

```bash
pnpm lingtai doctor
```

An attempt that lands while the notes below are still being taken is exactly the
gap this order closes, and it closes it only once that row says the daemon
stopped.

**`lingtai:hold` holds nothing by itself — it holds only what a project's own
recipe excludes, and most don't.** `considerIssue` skips a label only when
`excludeOf`'s answer names it (`packages/conductor/src/discover.ts:200`,
`const excluded = new Set(queue.exclude...)`, where that `queue` is already
`excludeOf`'s resolved answer); there is no hold `lingtai:hold` or any other
label gets for free. **`excludeOf` reads one of two places, never both**
(`packages/recipe/src/settings.ts:296-297`, `takeAt(recipe)?.exclude ??
recipe.source.exclude`): a `queue:` block the recipe declares at `claim`
(`#269`) — four required fields, `kinds` `exclude` `backoff` `assignee` — if
it has one, or `source.exclude` only where it declares none. `EXCLUDE`
defaults to `[]` (`packages/recipe/src/recipe.ts:1074`), the default preset
writes nothing to it, and this page's own earlier example recipe is
`exclude: [blocked, needs-design]` — no `lingtai:hold` in it. Check every project you are
about to hold against, before trusting the label on anything:

```bash
pnpm lingtai status
```

and read each project's `excludes` line — it is `excludeOf`'s own answer, so
it is correct whichever spelling the recipe uses. If `lingtai:hold` is not on
it, add it in that project's `~/.lingtai/<project>/recipe.yml`: under
`source.exclude` **only if the recipe declares no `queue:` block at
`claim`**; where it does declare one, add it to that block's own `exclude:`
field instead, rewriting all four of its fields together — `source.exclude`
is then read by nothing, so editing it there changes nothing. Either way,
labelling an issue before the matching line is edited changes nothing, and
the queue offers it again next turn regardless.

**The board is what the next two notes are read off, and `service shutdown`
just stopped it.** The drain's `stopBoard` call is unconditional once the job
is loaded (`apps/cli/src/service.ts:1662`), so a supervised machine reaches
this point with no board running — and *After* refuses the one supervisor verb
that would bring it back, `service start` included, until those notes are
done. Bring the board back on its own instead, the same command the
supervisor's own job runs:

```bash
pnpm lingtai board start --no-open
```

Read it for the two notes below, then take it down again —
`pnpm lingtai board stop` — before moving on. Neither verb here touches the
daemon or the supervisor: `board start` and `board stop` hold a lock of their
own (`apps/cli/src/board.ts:218`), never the conductor's, so reading the board
this way claims nothing and starts no attempt.

**Note what is held, then hold it against the reset too.** A reset forgets
which work items the log remembers as blocked, and the queue does not leave a
held item alone on its own — it takes `lingtai:hold`, not a memory of why, and
only on a project whose recipe excludes it, per the check above. For every
issue the board shows as held, before anything else:

- read its ref, its `agent/<n>` branch (if any) and the question or diagnosis
  it is held on;
- put `lingtai:hold` on the GitHub issue, so a queue running against the emptied
  log does not offer it again the turn after the reset. [010](experiments/010-the-log-before-the-second-reset.md)
  is what skipping this looks like: *"the log no longer knew that #120, #155
  and #156 had landed, so the queue offered them again as runnable."*

**Also note what has already landed or been closed — nothing here closes an
issue for you.** A ticket's GitHub issue can stay open, kind label and all,
after `task_view` has already moved it past the queue, in two ways:

- **Landed.** The default preset resolves `end: []`
  (`packages/recipe/src/presets.ts:82`), so with it a ticket's issue stays open
  after its work has merged — `task_view` shows the task `landed` while the
  issue itself shows no different from a queued one. That pair, landed and
  still open, is exactly what [010](experiments/010-the-log-before-the-second-reset.md)
  is about.
- **Closed.** `lingtai close` appends `TicketClosed` and runs the recipe's
  `end:` the same way a landing does (`packages/conductor/src/close.ts:29-36`,
  [0044](decisions-archive/0044-a-close-is-a-terminal-outcome.md)) — so under
  `end: []` it closes the GitHub issue for exactly nobody, the same gap. A
  person who decided against a ticket and ran `lingtai close` is left with
  `task_view` at `closed` and an issue that reads as open and unclaimed as any
  other.

Either way, the queue excludes only what `excludeOf` resolves for that
project — nothing, on a default preset — so an open issue the reset's
forgetting has stripped of its only "already done" or "already decided
against" memory is offered again unless that project excludes the label you
put on it, per the check above. The board hides a landed or closed card after
`DEFAULT_RETENTION_DAYS` (`packages/projector/src/task-view.ts:69`, 2 days by
default), so read the table directly rather than the board:

```sql
select project, issue from task_view where state in ('landed', 'closed');
```

For every row this returns, close the GitHub issue — the work is already
merged, or a person already decided against it, and there is nothing left to
hold — or put `lingtai:hold` on it if you are not ready to close it yet. Either
keeps it off the queue the reset would otherwise hand it back to.

**Note which projects are registered.** `ProjectConfigured` is also inside
`events`, so a reset forgets every project `lingtai add` ever registered, not
only its work. `lingtai status` lists them; after the reset each one is
registered again by name. Its recipe at `~/.lingtai/<project>/recipe.yml` and
its GitHub state are untouched — only Lingtai's own memory of the project is
what the reset takes, the same fact [0019](decisions-archive/0019-a-second-reset.md)
recorded for the second reset: *"Its recipe and its GitHub state are
untouched; only Lingtai's memory of it is."*

**When the reset follows an event-type or stream-prefix rename, "untouched"
is the trap, not the reassurance (`#490`).** Every project's `subscribers.on`
is checked against `EVENTS` when the recipe resolves — `SubscribedEvent` in
`packages/recipe/src/recipe.ts` refuses any entry that is not a name in the
catalogue — so a recipe that still names a type the rename retired stops
parsing the whole file, and `conduct.ts` answers `stage: "recipe"` for every
ticket in that project from the next turn on. The repository's own copy of a
subscriber list, if it has one, is edited by the same commit that renames the
types; the recipe at `~/.lingtai/<project>/recipe.yml` is not — it is the one
hand-written file per machine this page's own table above describes as
persistent and yours, with no copy inside the repository for a commit to
reach. So before registering projects back, open each one's recipe and grep
its `on:` lists
for the retired names, and fix them by hand — `lingtai doctor`'s
`recipe: resolves for every project` row will not read `ok` again until you
do.

**Note every backlog decision too — a reset empties `finding_backlog` the
same way.** `finding_backlog` is a reducer of this same log (#137): a decline is
recorded there precisely so the next turn does not ask again, and an
accepted-but-unopened entry lives there too. The reset forgets both, and this
section's own *After* step rebuilds the projection to nothing. For every
project noted above, before the reset:

```bash
pnpm lingtai backlog <project> --all --json
```

and keep what it prints — every accepted and declined finding, and the reason
given for each decline. Nothing here restores a decision inside
`finding_backlog` itself; what the note buys is a quick read of the reason
without restoring anything. The archive the next step makes holds the same
findings underneath it, in the `events` that projection reduces from, and can
be read back by restoring and querying it the way the Check step below
restores and queries the rest of the dump — slower than this note, not
impossible. Either way, a finding raised again after the reset is declined
on the same grounds rather than relitigated from zero.

**Note the spend total too — a reset empties `spend` the same way.**
`spendProjection` is a reducer of `RunSpent` and nothing else
(`packages/projector/src/spend.ts:1-12`, 0110 §11), and this section's own
*After* step rebuilds it against the emptied log, so every run's recorded
cost is gone once that step runs, unless it is noted first:

```sql
select project, sum(cost_usd) from spend group by project;
```

and keep what it prints. Nothing here restores the figures inside `spend`
itself; the note is the quick record. The archive the next step makes holds
the same `RunSpent` rows, recoverable by restoring and querying it the way
the Check step below restores and queries the rest of the dump, once
`/report` and the bar read zero for all history again.

### Archive — outside the repository, by default

**Dump the log to a file under `~/.lingtai/archive/`, not into this
repository.** 007 and 010 are committed as verbatim transcripts — 106 events
from three runs, and 56 from three more — each read by hand first and found
to hold nothing that should not be, back when the old database being the
only copy left no other way to keep it. 013 and 014 committed no event
content at all to vet: 013 is a reducer of counts read from a live database
that stayed queryable, not a transcript — at 13,481 events *"a transcript
was not an option"* and *"this one transcribes nothing"* (013:5,14) — and
014 carries no numbers because the agent writing it could not reach the log
to begin with (014:13-18). The log now holds whole prompts, ticket bodies
and raw tool output, and a runbook that defaults to committing an archive
would commit all of that by habit, for every reset after this one.

```bash
umask 077
mkdir -p ~/.lingtai/archive
```

**SQLite.** Never `cp` the file — the log runs in WAL mode, and a plain copy
can be missing committed rows still sitting in the `-wal` file. Use SQLite's
own backup instead, which is also the whole of the restore check below: the
backup file is already a store, and opening it is the restore.

```bash
sqlite3 ~/.lingtai/lingtai.db ".backup '$HOME/.lingtai/archive/lingtai-$(date -u +%Y%m%dT%H%M%SZ).db'"
chmod 600 ~/.lingtai/archive/lingtai-*.db
```

**Postgres.** Dump `events` and `checkpoints` against the log's own direct
connection string, never a pooler (#157). That string is not necessarily
`$LINGTAI_DIRECT_DATABASE_URL` — that variable exists only where an exported
`LINGTAI_DATABASE_URL` has to be a pooler, and on the recommended setup there
is no such export. Find it as:

- `database.url` in `~/.lingtai/config.yml`, when the log is configured there
  and it is not itself a pooler; or
- the exported `LINGTAI_DATABASE_URL`, when there is no `config.yml` entry and
  it is not itself a pooler; or
- the exported `LINGTAI_DIRECT_DATABASE_URL`, only where one of the two above
  is a pooler.

Paste the string in directly rather than echoing or `grep`-ing it out of
`config.yml` first — keep it out of shell history if you can:

```bash
pg_dump --format=custom --table=events --table=checkpoints \
  <the log's own direct connection string> \
  --file ~/.lingtai/archive/lingtai-$(date -u +%Y%m%dT%H%M%SZ).dump
chmod 600 ~/.lingtai/archive/lingtai-*.dump
```

`stream_snapshots` is not dumped: it is a cache of folds of `events`, not worth
keeping ([0124](decisions/0124-a-stream-fold-is-cached-as-a-snapshot.md) §9).

`pg_dump`'s own major version has to be at least the server's, or the dump
refuses before it writes anything.

**This directory is never committed, and it goes with `lingtai uninstall`.**
`uninstall` removes the whole of `LINGTAI_HOME` — not only `lingtai.db` — so an
archive kept only under `~/.lingtai/archive/` does not survive one. Move
anything worth keeping past that point somewhere else first.

### Check the dump before resetting anything

Restore the dump into a scratch copy and compare three things against the live
log: the event count, the last `seq`, and the list of held work items. If any
of the three differ, stop — the dump is not what the reset is about to erase.

**SQLite**: the backup file from above is already a scratch store; open it
directly.

```bash
sqlite3 ~/.lingtai/archive/lingtai-<timestamp>.db \
  "select count(*), max(seq) from events;"
sqlite3 ~/.lingtai/lingtai.db \
  "select count(*), max(seq) from events;"
```

**Postgres**: restore into a scratch database with `pg_restore`, then run the
same two queries against it and against the live one. The scratch database
has to live on the same server as the log — there is no local Postgres to
reach on the recommended setup, and `createdb` and `psql`'s bare-name form
both assume one — so create and address it through the log's own direct
connection string from the Archive step above, the same one `pg_dump` used.
`createdb --maintenance-db` takes a conninfo string naming which existing
database on that server to issue the `CREATE DATABASE` through, and `psql`
and `pg_restore` take one directly once its database name is swapped for the
scratch one. The dump's post-data carries `events`'s own trigger
(`lingtai_events_notify`) but not the function it calls — `--table` dumps
only the named tables, never what they depend on — so `pg_restore` needs that
function to already exist, or it fails the restore with `function
lingtai_notify_event() does not exist`. Its definition is `schema.ts`'s
`NOTIFY_SQL` (`packages/event-store/src/schema.ts:90-95`):

```bash
createdb --maintenance-db=<the log's own direct connection string> lingtai_reset_check
psql <the log's own direct connection string, database name swapped for lingtai_reset_check> <<'SQL'
CREATE FUNCTION lingtai_notify_event() RETURNS TRIGGER AS $$
BEGIN
  PERFORM pg_notify('lingtai', NEW.seq::text);
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
SQL
pg_restore --dbname=<same, database name swapped for lingtai_reset_check> ~/.lingtai/archive/lingtai-<timestamp>.dump
psql <same, database name swapped for lingtai_reset_check> -c "select count(*), max(seq) from events;"
```

**Held work items, against both copies**, the same SQL either way. This is an
approximation rather than a reducer through `@lingtai/domain`'s catalogue — plain
SQL is the point, since nothing here should need the application's own code to
decode a row. **Rank every event that can end a hold on the item's own
stream against `WorkItemBlocked`, never the latest row of any type**:
`tellGitHub` appends `IssueUpdated` onto the same work-item stream right
after a block, once for the comment and once for the labels, so the
stream's actual latest row is never the block itself. A wait also ends
without a `WorkItemUnblocked` at all — `TicketLanded`, `TicketClosed`
and `TicketReleased` each clear `waiting` the same way
(`packages/projector/src/task-view.ts:301-355`), because an approval can
answer the wait on the *run* stream (`ApprovalGranted`,
`packages/domain/src/read-model.ts:1176-1186`) and leave the item's own
stream to go straight from `WorkItemBlocked` to one of those three.
`ApprovalGranted` itself never has to appear in the list below — it lives on
the run's stream, a different `stream_id`, so it is never a candidate for
this item's latest row regardless. Filtering the ranked rows to the five
events that answer *held or not* on the item's own stream finds every
stream whose last word among them was a block that nothing has since
answered:

```sql
select stream_id from (
  select stream_id, type,
         row_number() over (partition by stream_id order by seq desc) as rn
  from events
  where type in ('WorkItemBlocked', 'WorkItemUnblocked', 'TicketLanded', 'TicketClosed', 'TicketReleased')
) latest
where rn = 1 and type = 'WorkItemBlocked';
```

Compare that list, not just its count, against what you noted in the
held-items note. A list that agrees is the restore check passing; a list that
disagrees is a dump taken too late, or a hold the board did not show.

**Postgres: drop the scratch database once this check is done, pass or
fail.** `createdb` above fails outright on a name that already exists, so a
`lingtai_reset_check` left on the server blocks the next reset's own check
before it runs:

```bash
dropdb --maintenance-db=<the log's own direct connection string> lingtai_reset_check
```

The archive itself is the dump file made in the step above, not this scratch
database — dropping it loses nothing the next reset needs. SQLite has no
scratch database to drop; the backup file opened in place above is the
archive, not a copy made for this check alone.

### Reset

**Reset only the log's own tables — never `rm` the SQLite file outright.** One
`lingtai.db` file also holds the projections, their checkpoints, and (for a
`source.tickets: db` project) `tickets` and `ticket_comments`, which are not
part of the event log and have no other copy. Deleting the file deletes those
along with the log.

**SQLite:**

```bash
sqlite3 ~/.lingtai/lingtai.db <<'SQL'
delete from events;
delete from sqlite_sequence where name = 'events';
delete from checkpoints;
SQL
```

`sqlite_sequence` is `seq`'s `AUTOINCREMENT` counter; without clearing it the
next event still gets a seq picking up where the old log left off rather than
restarting at 1. The projection tables are left alone — rebuilding below drops
and recreates them anyway.

**Postgres:** `events` carries a rule that turns a plain `DELETE` into a silent
no-op (`lingtai_events_no_delete` — the table reports success and removes
nothing, which is the thing to know before trying a `DELETE` here, as the test
log's own reset script does, disabling the rule first). **`TRUNCATE` is not
`DELETE`, and the rule never sees it**: Postgres's rule system rewrites
`SELECT`, `INSERT`, `UPDATE` and `DELETE` only, and `TRUNCATE` is not one of
them, so the statement below empties the table with the guard left exactly as
it was — untouched, never disabled, nothing to re-enable and nothing to leave
disabled if a later statement in this block fails:

```sql
truncate table events restart identity;
truncate table checkpoints;
```

Leave `lingtai_events_no_delete` alone: disabling it here would open a window
that buys this reset nothing, and `lingtai doctor`'s **schema: append-only**
row checks `pg_rules` for the rule's name, not whether it is enabled, so a
rule left disabled by a copied-in `alter table … disable rule` would read `ok`
regardless. **Do not also truncate `outbox`**: that table is
gone (#60/0022; the migration that dropped it is
`20260904T2359_drop_outbox`), so a script copied from before that migration
has a line here that now fails outright rather than doing nothing. **Never
touch `tickets` or `ticket_comments`** — same reason as the SQLite file: they
imitate an outside issue system and the log reset is not about them. Run this
against the direct URL, never the pooler.

**A reset needs no step for `stream_snapshots`.** Every row names the event it
was reduced to, and that event goes with `events`, so no row can be returned
afterwards ([0124](decisions/0124-a-stream-fold-is-cached-as-a-snapshot.md) §8,
#869). Emptying the table too (`delete from stream_snapshots;`, or `truncate
table stream_snapshots;` on Postgres) is optional and safe; it only clears rows
`lingtai doctor`'s `snapshots` row would otherwise report. It is never
`tickets` or `ticket_comments`, which stay untouched as above.

### After

**A pause written before the reset is gone with it, and nothing here holds a
daemon off — keep the daemon down for the rest of this section instead.** A
project's pause is an event on `prj-{project}`, inside `events`, so the reset
empties it with the rest; and a daemon already running from before the reset,
on this host or another sharing the same log, is not stopped by a pause either.
What keeps work from being claimed is the next paragraph's rule. Once `lingtai
add` below has registered a project again, pause it anyway, since the banner is
what the board shows while this section is in progress:

```bash
pnpm lingtai pause <project>
```

None of `projection rebuild`, `add` or `doctor` below needs a daemon running.
**Do not bring one back — `service start` included — until `lingtai:hold` is on
every issue *Before*'s held-items note or its landed/closed note left held.**
That is what actually keeps a freshly started daemon from claiming work during
this section; the pause by itself does not.

Rebuild every projection — there are four. `PROJECTION_NAMES` in
`apps/cli/src/commands.ts` names all of them (`task_view`, `finding_backlog`,
`spend`, `ticket_report`); check there first if this page is ever behind it again. `lingtai projection rebuild <name>` only refuses — and lists the
known names in doing so — when `<name>` is not one of them; a name that is
one, typed only to probe, drops that table and replays the log for real:

```bash
pnpm lingtai projection rebuild task_view
pnpm lingtai projection rebuild finding_backlog
pnpm lingtai projection rebuild spend
pnpm lingtai projection rebuild ticket_report
```

Register every project noted above — the recipe and the GitHub state
are already there. **On a project that already has a recipe, `lingtai add` is
interactive and can write to it** (`askRecipe` → `writeOrRefuse` →
`setRecipe`, `apps/cli/src/recipe-flow.ts:193-250`); it writes back only
Lingtai's own memory of the project when every answer it asks matches what
the file already holds, since `setRecipe` writes nothing when the edited
text comes out the same as what was there (`packages/recipe/src/write.ts:199`).
Change one of those answers instead, and it writes the recipe. On a file that
`extends:` a preset and names no `steps:` of its own, the first changed
answer pins that preset's whole set of steps into the project's file for
good; `lingtai add` prints that warning itself before it asks
(`apps/cli/src/add-github.ts:277-284`) — read it, and keep every answer
unchanged unless you mean this reset to also stop that project following the
preset.

```bash
pnpm lingtai add <owner>/<repo>
```

Check the machine before trusting it with anything:

```bash
pnpm lingtai doctor
```

**log: predates the Hold event** should now read `ok`, since nothing in the
freshly emptied log predates anything. Put `lingtai:hold` back only on the
issues that should still stay held — the reset does not know which those
were; *Before*'s held-items note says which, and so does its landed/closed
note, for any issue you chose to hold there rather than close. Only now —
holds restored — bring the daemon or supervisor back, then lift each project's
pause (bare `lingtai resume` lifts every project's at once):

```bash
pnpm lingtai resume
```

### What a reset forgets

What follows, and nothing else about the state of the world: GitHub, the
recipes and the environment files are all untouched.

- **What landed, and what was closed.** The log no longer knows which issues
  were merged or which a person decided against, so the queue offers them
  again as runnable — the exact failure [010](experiments/010-the-log-before-the-second-reset.md)
  recorded, and the reason this section's *Before* step asks for `lingtai:hold`
  rather than a note on its own.
- **What is held.** A question a person was answering, or a diagnosis a run
  left behind, is gone with the `WorkItemBlocked` row that carried it — which
  is why it has to be read off the board before the reset, not after.
- **Which projects exist.** `lingtai status` reads *"no projects registered"*
  on a freshly reset machine until each one is added back by name, even though
  every project's recipe is still sitting on disk, untouched, exactly where it
  was.
- **What was decided about a minor finding.** `finding_backlog` reduces to
  nothing along with everything else, so an accept or a decline — and the
  reason given for either — is gone unless the *Before* step above noted it.
  Without that note, the next AI review raises a declined finding again,
  and a person re-decides it with nothing to go on short of restoring the
  archive dump and reading `events` back out of it, the way the Check step
  above does.
- **What has been spent.** `spendProjection` is a reducer of `RunSpent` and
  nothing else (`packages/projector/src/spend.ts:1-12`, 0110 §11), so emptying
  `events` erases every run's recorded cost — `/report` reads zero for all
  history, and the footer's figure reads zero for today, once this section's own *After* step
  rebuilds the projection. Without the note in the *Before* step above, the
  totals are gone from `spend` for good — recoverable only by restoring the
  archive dump and re-querying `events`, the way the Check step above does,
  not by anything rebuilt here.
- **Which GitHub App Lingtai minted.** `GitHubAppCreated` on the
  `ctl-github-app` stream (`packages/conductor/src/create-app.ts:596-606`) is
  the only record that an App exists — it is not only the state of the world,
  it is Lingtai's own memory of having minted one. After the reset,
  `/setup/github-app` shows no App name and no install link, even though
  `~/.lingtai/config.yml` still holds the App's credentials and the App itself
  still works — the page itself does not offer to mint a second one while
  `config.yml` still names it: `offerCreation` only offers once nothing
  configured names an App (`create-app.ts:1036`). Write down the App's slug
  and id before the reset, next to the held items, for the case that matters:
  if `config.yml`'s own entry is ever lost too, the setup page *will* then
  offer to mint a second one, and the recorded event that makes doing so
  wrong (`create-app.ts:590-592`) is exactly what the reset removed. Find the
  existing App under GitHub → Settings → Developer settings → GitHub Apps
  instead of accepting that offer.

## Upgrade notes

**#1013 — a stop is a lock, and an old pause stops nothing after the restart.**
After the restart only `cause: 'setup'`, or a `holdsAcrossStarts` pause with no
cause, still reduces to a pause (`isSetupPause`,
`packages/domain/src/control.ts:173-179`); a person's, the ceiling's or an
account limit's old `ConductorPaused` reduces to nothing
([0126](decisions/0126-a-stop-is-a-lock-and-an-unlock.md), *Upgrading*). A setup
pause standing is unaffected. `lingtai doctor` reads the control stream with
the checkout's own code, so it can name an old pause only **before** the
checkout is updated to #1013; once it is, the doctor answers as the new reducer
does and shows no pause for a legacy one, which is not evidence there was none.
So, before updating, run `lingtai doctor` and note any `daemon: liveness` row
that says `paused by …` for a pause that is not the setup's. **Pause before the
new daemon starts, never after:** the new daemon takes queued work the moment it
starts, and a pause appended afterwards does not stop an attempt already begun.
Stop the old daemon so that nothing starts it again: where a supervisor (launchd
KeepAlive, systemd `Restart=always`) keeps it, `lingtai service shutdown`,
which unloads the service — a bare `lingtai shutdown` only drains, and the
supervisor starts the new checkout's daemon on its own during the restart delay,
before any pause. Where none does, `lingtai shutdown`. Update the checkout, and
with the service unloaded or the daemon gone, run `lingtai pause <project>`
for each project whose stop is still wanted — the CLI appends without one, and
the daemon you then start reads the lock at its start. Only then start it
(`lingtai daemon`, or `lingtai service start`), rather than `lingtai restart`,
which starts one at once. If the checkout is already updated and you did not
look, do not infer from the doctor: pause every project you meant to be stopped
before starting. Bare `lingtai resume` appends no conductor resume for a legacy
pause and unlocks every project's pause, so run it before the pauses and never
after.

**#679 — `spend` stores each run's estimate and its ticket's kind.** The table
has new columns (`estimated_usd`, `estimate_fetched`, `kind`), so `lingtai
doctor` reports `spend` as drifted until it is rebuilt once, after the restart
onto the new code:

    pnpm lingtai projection rebuild spend

The rebuild prices every row at the rate in force on its own day, from the
shipped card and the dated snapshot, so the figures match what a live reduce
writes.

**#680 — a model that gains its first price rebuilds `spend`.** When the daily
rate refresh prices a model that had no row, the conductor replays `spend`
itself, so nothing needs running by hand. The replay is O(events) and runs
inside the refresh, so a `shutdown` or `restart` waits for it. While it runs the
daily ceiling answers *could not check* and takes no new work; an attempt in flight
keeps going. If the replay does not finish, `lingtai doctor`'s `rates:` line
warns and names `lingtai projection rebuild spend`.

### One reduce per stream (#797)

**A raised reducer version needs only a restart** (snapshots,
[0124](decisions/0124-a-stream-fold-is-cached-as-a-snapshot.md)). A snapshot
row at another version is never asked for, so the first read reduces from
version 1 and the old rows stay; `lingtai doctor`'s `snapshots` row reports
them as `info`. This is the opposite of a projection's stored state, which
needs a rebuild.

Nine tickets of this epic changed what a projection stores or how it reduces,
and each entry below says which. They are listed in the order they landed. **If
you are upgrading across all of them at once, run the steps once:** drain,
merge, rebuild each of `task_view`, `ticket_report`, `spend` and
`finding_backlog`, restart, restart the board. An entry that says "rebuild X"
is satisfied by that one rebuild, not by one per ticket.

The steps, in this order:

1. `pnpm lingtai shutdown "why"`, and wait for the drain. It comes *before* the
   rebuild: the drain asks `task_view` what is in flight, and a drain during a
   rebuild is told nothing is.
2. Merge.
3. `pnpm lingtai projection rebuild <name>`, once per projection named below. It
   drops the table and replays, and the board shows a partial table until the
   replay finishes.
4. `pnpm lingtai restart "picking up #…"`, with `lingtai doctor` green first.
5. Restart the board, by its port (`:17820`). It holds a projector on the old
   code, and its runner meets the new table until it is started again.

Three things can be stale after the merge, and they are told apart by what
`lingtai doctor` says. **A column was added**: `doctor` reports the projection as
drifted and the runner refuses to start until it is rebuilt. **A stored
`TicketState` or run no longer decodes**: the first event that touches an old
row stops the runner with `the stored ticket state is not today's shape … run
lingtai projection rebuild <name>`. **Only the rule changed**: `doctor` is green,
nothing complains, and rows written before the merge keep their old answer until
the rebuild. The entries say which.

**#821 — a requested signoff reads `asked`; `task_view`.** The `verdicts` column
is the same, so `doctor` says nothing. A signoff that had been requested was
stored as `pending`; it reads `asked` once `task_view` is rebuilt, and a commit
that recorded no head reads `did-not-finish` rather than `passed` in a run's
state. Rebuild `task_view`.

**#833 — `ticket_report` stores each ticket's state; a claim after a close
reopens nothing.** The table has a new column (`ticket_state`), so `lingtai
doctor` reports `ticket_report` as drifted and the runner refuses to start until
it is rebuilt. A ticket a person closed and an agent then claimed stays closed in
the report. Rebuild `ticket_report`.

**#835 — a triage or discussion row's kind is the ticket's.** `spend` gains a
table (`spend_ticket`) holding each ticket's stored state and drops the old
`spend_kind`. `doctor` says nothing; until the rebuild a triage or discussion
row's kind reads empty rather than wrong. Rebuild `spend`.

**#838 — a finding's decision is `reduceFinding`'s.** `finding_backlog` gains a
column (`last_seq`), so `doctor` reports it as drifted. The rebuild writes every
finding's status from the one reduce. Rebuild `finding_backlog`.

**#834 — `task_view` takes the ticket's state: `approved` after a grant, Close
`waiting`, `landed` only on `TicketLanded`.** `task_view` gains a column
(`ticket`) and a table (`task_view_ticket`), so `doctor` reports it as drifted. A
card whose refusal fix a person granted leaves Queued, and `lingtai status` and the
drain stop counting it as queued. A close stays `waiting` until `TicketClosed`
lands, instead of showing `queued` for a moment. A merge alone no longer reads
`landed`. The question beside an answer is worded from the resolution's reason.
Rebuild `task_view`.

**#844 — `task_view` stores each run's state.** `task_view_run` gains a column
(`run`), so `doctor` reports it as drifted; a stored run that does not decode
stops the runner with the same `rebuild task_view` instruction. The card's run
part is the run's own reduce. Rebuild `task_view`.

**#845 — the card's note comes from the transition.** Only the rule changed:
`doctor` is green. A repeated identical release, signoff request or failure no
longer rewrites the note or moves the card's age, and an integration event alone
touches nothing, so old rows keep a later `updated_seq` than a rebuild gives
them. Rebuild `task_view` if you want the old rows to match.

**#842 and #843 need no rebuild of their own.** They added `waits` and
`discussions` to `TicketState`, and landed before any projection stored one (#833
is the first), so there were no old rows to refuse. From #833 on, a change to
`TicketState`'s shape makes every projection that stores it (`ticket_report`,
`spend` and `task_view`) refuse its old rows by name until it is rebuilt.
