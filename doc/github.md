# How Lingtai connects to GitHub

What the credential is, how it reaches `git`, and what the agent is not given.
[`operating.md`](operating.md) is what you *type*; this is what happens.

## `gh` for one person, an App for a team

`lingtai init` asks which: `gh` uses the GitHub CLI's login
(`gh auth login --hostname github.com --scopes repo,workflow`), so one person
creates nothing on GitHub. Lingtai's labels, comments and pushes then appear as
that account, and commits are authored by the machine's git identity, which
Lingtai does not set. There is no webhook under `gh`; the daemon's sweep finds
work. If an organisation blocks the GitHub CLI's OAuth app, `add` refuses and
names `--github-auth app`. A team uses the App, and the rest of this page is
about it.

[0114](decisions/0114-a-github-app-not-a-token.md) §8 has the decision.

### One App, and it is not a person

[0006](decisions-archive/0006-github-app.md) chose a GitHub App over a personal access
token, and the reason was a day:

> On 2026-08-30 the admin repository's CI failed on every run with a 403. The
> token was present and the secret was set; the fine-grained PAT simply covered
> the submodule repository and not the main one. **Nothing in the failure said
> so.**

A PAT can do everything Lingtai needs. What it cannot do is make *which
repositories are reachable* an explicit fact — under a PAT it is implicit in a
scope nobody can see; under an App it is the installation, which fails loudly at
install time instead of quietly at merge time.

There is a second reason, and 0006 does not state it: **Lingtai merges code
unattended.** Under a person's token every one of those merges reads, on GitHub,
as that person's act — and the whole log turns on separating *steven approved
this* from *steven's machine did this at 03:00*. See
[the gap](#identity-separation-is-half-built) below: this is currently true of
the push and not of the commit.

Permissions, as installed:

| Permission | Level | For |
|---|---|---|
| Issues | read + write | reading work items, writing `lingtai:*` labels and comments |
| Contents | read + write | cloning, pushing `agent/*`, merging into base |
| Pull requests | read + write | opening and reading pull requests |
| Workflows | read + write | pushing changes to `.github/workflows` |
| Actions | read + write | reading a job and its log, and re-running a run's failed jobs (0.17) |
| Checks | read | reading a PR's check runs (0.16) |
| Statuses | read | reading a PR's commit statuses (0.16) |
| Metadata | read | required |

The App also subscribes to the `issues` and `push` webhook events for
event-driven discovery; that is not a permission.

**Checks and statuses are new in 0.16, and every installation is asked to approve
them once — solo projects too.** The permissions list is one list, as `workflows`
was, so a project that will never open a PR still has the gap, and `lingtai add`
refuses a repository whose installation has not accepted them, naming them. An
installation can only accept what the App already asks for, so the order is: add
the two on the App's own permissions page, then accept them on the installation.
[Upgrading to 0.16](upgrading-to-0.16.md) walks through it.

**Actions is new in 0.17, and every installation is asked to approve it once —
solo projects too.** `lingtai add` refuses a repository whose installation has not
accepted it, naming it, and the order is the same: add it on the App's own
permissions page, then accept it on the installation. Under `gh` nothing changes,
because the `repo` scope already allows reading jobs and logs and re-running them;
a `GH_TOKEN` that is a fine-grained token needs Actions at read and write.

**Rate limit is not a reason.** An installation and a PAT both start at 5,000
requests an hour; the App's scales with repository and user count, and 15,000 is
an Enterprise Cloud figure. At two repositories the difference is nothing. Do
not cite it.

## The chain: one long secret, everything else an hour old

```
private key on disk            ← the only long-lived secret in the system
  │  sign a JWT as the App
  ▼
App JWT ──→ GET /repos/{owner}/{repo}/installation ──→ installation id
  │  POST /app/installations/{id}/access_tokens
  ▼
installation token             ← expires in one hour
```

## Where the App's credentials live

In `~/.lingtai/config.yml`:

```yaml
github:
  app_id: '123456'
  app_private_key_path: ~/.lingtai-app.pem
```

Where only a single-line value can be carried, `app_private_key` takes the PEM
itself instead of a path. A relative `app_private_key_path` is resolved against
`~/.lingtai`, never against the directory a command happens to run in
(`electGithubApp`, `packages/env/src/index.ts:1135`, which calls
`resolvePath(values.privateKeyPath, home)`). `webhook_secret` belongs to the
same section (`config.example.yml:61-65`).

The same three names can be exported instead, as the override — both
`LINGTAI_`-prefixed because [#63](https://github.com/steven-zhc/lingtai/issues/63)
made every name Lingtai reads for itself carry the prefix:

```bash
LINGTAI_GITHUB_APP_ID=123456
LINGTAI_GITHUB_APP_PRIVATE_KEY_PATH=~/.ssh/lingtai-agent.private-key.pem
# or, where only a single-line value can be carried:
#LINGTAI_GITHUB_APP_PRIVATE_KEY=-----BEGIN...\n...
```

`packages/env/src/index.ts:1198` recognises the un-prefixed name and says so by
name rather than reporting the variable as unset — because for a while this
document told you to write it that way.

**One source answers for the App, and it answers every name.**
`electGithubApp`'s own comment (`packages/env/src/index.ts:1113-1129`):

> The environment overrides the file — but as a whole section, never name by
> name. The id, the key and the webhook secret belong to one App, and asked one
> at a time they pair App 222's id from one source with App 111's key or secret
> from the other … So whichever source names the id is asked for the rest, and a
> name it does not carry is absent rather than borrowed.

The code is `:1130-1139`: an exported `app_id` wins outright — `:1132` returns
before the file's `github:` section is ever consulted; otherwise that section
answers, if it names one.

## What is read when

Three different facts, not one asymmetry:

- **`config.yml` is read on every call.** `githubApp()` calls
  `githubAppValues()` (`packages/env/src/index.ts:1142`), which reads the file
  afresh each time rather than once at start. `config.example.yml:12`: *"The
  file is read per call, so what the setup page writes is seen at once by a
  board and a daemon that are already running."*
- **The key file is read on every call too, whichever source named its path.**
  `readFileSync` (`packages/env/src/index.ts:1206`) sits inside `githubApp()`,
  not at module scope, so a key that appears at that path later is picked up by
  a process already running.
- **An exported variable is fixed when the process starts.** That covers the
  id, an inline key and the secret — `process.env` is read once, at import.

Combine them and there is a trap worth stating plainly. Once
`LINGTAI_GITHUB_APP_ID` is exported, the whole `github:` section of
`config.yml` is ignored, not just its `app_id` (`:1132` again) — an App that the
setup page or `lingtai init` writes into the file stays invisible to that
process until the variable is unexported and the process restarted. The
override is a source, not a name-by-name merge: expecting it to fill in only
the id and let the file answer for the key is exactly backwards.
[creating-the-app.md](design/creating-the-app.md) carries the reasoning behind
reading the file per call and guarding the write.

## `token()` is a function, and that is the point

`packages/github/src/client.ts:212`:

> A function rather than a value on purpose. An installation token lasts an hour
> and a run's wall limit is two, so a snapshot taken at the start would be
> expired by the time the integrator pushes.

A run may take two hours. The token lives one. Taking it once at the start means
it is dead at exactly the moment that must not fail — the push at the end.
Callers hold the function and resolve it per `git` invocation.

## How the token reaches `git`, and the two ways it does not

`packages/repo/src/git.ts:60`:

```ts
const basic = Buffer.from(`x-access-token:${token}`).toString("base64");
env["GIT_CONFIG_COUNT"]   = "1";
env["GIT_CONFIG_KEY_0"]   = "http.https://github.com/.extraheader";
env["GIT_CONFIG_VALUE_0"] = `AUTHORIZATION: basic ${basic}`;
```

Its own comment says why the two obvious ways were rejected:

> argv is visible in `ps`; `.git/config` outlives the run and **would be
> readable from inside the worktree by the agent itself**. The environment of a
> single child process is neither.

| | why not |
|---|---|
| in the URL — `https://x-access-token:TOKEN@github.com/…` | lands in argv, and argv is world-readable in `ps` |
| written to `.git/config` | outlives the run, **and the agent is sitting in that worktree** |
| one child process's environment | neither ✓ |

And below it:

```ts
env["GIT_TERMINAL_PROMPT"] = "0";
```

> a hung credential prompt inside a daemon is indistinguishable from a slow
> clone.

A call that carries the token also gets `-c core.hooksPath=/dev/null` ahead of
the subcommand, so no hook from the managed repository (a husky `pre-push`, a
`pre-merge-commit`) runs while the token is in that environment. The `-c` is
argv but carries no secret; a repository's own checks belong at `build:` (0060).

## The agent is given nothing

[0020](decisions-archive/0020-the-agent-environment-in-layers.md): **"A name that is not
declared never reaches the agent from `process.env`."** It names
`LINGTAI_DATABASE_URL` and the App's private key path as the two it must never
carry.

So the division is:

```
agent       edits code in the worktree and commits to its own branch. That is all.
conductor   pushes the branch, runs the gates, merges, writes labels, opens PRs.
```

The agent's prompt says *"You do not merge … pushing to the base branch or
merging a pull request is refused"*, and that sentence is not what makes it
true. **What makes it true is that the agent has no credential.**

Under `gh` the person's `gh` login is on the machine anyway, so an agent
without a sandbox can run `gh` as that person (0114 §8). Lingtai does not hand
it a token; keeping the agent from that login is the runtime's own sandbox.

## "Not installed" is not "no such repository"

`packages/github/src/app.ts:150`:

```ts
// 404 here means "no installation covers this repository", which is not the
// same as "no such repository" and reads very differently to whoever is
// trying to onboard it.
if (err.status === 404) throw new NotInstalledError(owner, repo);
```

That is 2026-08-30 written into the code: one status code, two meanings, said
apart.

## Two ways work is discovered

- **Webhook** — `issues` and `push`, received at
  `apps/board/src/app/api/webhook/route.ts`.
- **A long-interval sweep**, and it is not a backup plan bolted on.
  `packages/daemon/src/work-loop.ts:21`:

  > a webhook needs a public address and **this runs on a laptop**: it is an
  > optimisation, and **an optimisation must not be the only path**. So the loop
  > also sweeps on a long interval, and the interval is long because the sweep
  > is a fallback and not the mechanism.

Changes to the *log* need neither: Postgres `LISTEN`/`NOTIFY` carries those,
because *"polling the log would be choosing to be slow"*.

## Identity separation is half-built

**Verified, 2026-09-15.** `GIT_AUTHOR_*`, `GIT_COMMITTER_*`, `user.name` and
`--author` appear nowhere in `packages/` or `apps/`. Lingtai merges with local
`git merge` — `packages/github/src/client.ts` has no merge endpoint at all — so:

```
any merge commit Lingtai creates   ← the ~/.gitconfig of whoever runs the daemon
the push that moves the base       ← the App
```

The argument at the top of this file — that an App keeps *approved by a person*
distinct from *done by a machine* — holds for the push and **not for the commit
history**. Closing it means setting `GIT_COMMITTER_NAME` and `_EMAIL` to the
App's bot identity (`<slug>[bot]`,
`<id>+<slug>[bot]@users.noreply.github.com`) at the merge.

This is a gap, not a decision. It is small and it is not ticketed.

## A team project's PR

*0.16, for a project whose recipe says `mode: team`* ([concepts](team.md)
has the states). On GitHub:

- **A team project never pushes `main`.** Lingtai pushes your personal branch and
  a PR's own branch, `<branch.personal>-pr-<sha7>`, and nothing else.
- **The PR is opened as a draft pull request**, so the project's own
  `pull_request` workflows run on it unchanged, and is marked ready only when
  the checks the project counts have passed on its head (`pr.ci.required`, or
  every check where it names none; a neutral or skipped result passes) and the
  head is still the commit that passed. A project with no workflow on pull
  requests, or with `pr.ci.provider: none`, has no CI step: the PR is marked
  ready without CI being read, and the PR page says so. A red run waits on you: you re-run it on GitHub and check again,
  because Lingtai never re-runs a workflow.
- **What the team does there is read back.** A merged PR closes every ticket it
  held; one closed without merging gives its tickets to the draft, and its code stays on the personal branch. Lingtai finds out on the
  daemon's sweep, which reads the one open PR, and when the PR page renders.
- **Merge it with a merge commit.** The merge lane's own merges are `--no-ff`, so
  one ticket the team refuses is one `git revert`. **A squash merge still counts
  as merged, and loses that: one ticket = one `git revert` is gone, because the
  tickets are no longer separate commits on `main`.** A rebase merge is the same.
- **One personal branch is one machine's.** The conductor lock is a file on one
  machine, and a conductor that takes it releases every claim another worker
  recorded, so two machines on one log would release each other's claims, and two
  on one personal branch would push over each other. **Two people on one
  Postgres log is not supported.** A person with two machines has two personal
  branches and submits each from its own.
- **A code host that is not GitHub** (GitLab, or a local checkout) cannot open a
  PR for Lingtai: submitting pushes the frozen branch and prints the description
  for you to open by hand, and the PR goes to *In review* unfollowed. It is
  *Merged* when git finds its head on `main`. That is the design, not a fault.

## What this cannot do yet

| | |
|---|---|
| **list repositories** | only `/repos/{owner}/{repo}/installation` — *is it installed here*. There is no call to `/installation/repositories`, so nothing can offer a picker. [#168](https://github.com/steven-zhc/lingtai/issues/168) |
| **link to the page that fixes a scope** | the installation object carries `html_url`; `app.ts:37` does not capture it. `permissionGaps` already computes which scope is missing and nothing renders it. [#168](https://github.com/steven-zhc/lingtai/issues/168) |
| **create the App** | today a person follows [`operating.md`](operating.md) by hand. GitHub's manifest flow makes it one click, and pre-fills the permission table above so it cannot be filled in wrong. [creating-the-app.md](design/creating-the-app.md) |
| **know who is asking** | `actor()` is `human:${process.env.USER}` — whatever the OS says, unverifiable, meaningless across machines. [0045](decisions-archive/0045-one-team-one-conductor.md) names this as a separate epic |

## Related

- [0006](decisions-archive/0006-github-app.md) — chose the App, and priced it.
- [0020](decisions-archive/0020-the-agent-environment-in-layers.md) — the filtered
  environment, which is why the agent has no credential.
- [0045](decisions-archive/0045-one-team-one-conductor.md) — one team, one conductor;
  where authority is named as unfinished.
- [`operating.md`](operating.md) — what to type.
- [`design/creating-the-app.md`](design/creating-the-app.md) — making the App
  itself one click.
