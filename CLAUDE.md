# Lingtai

An event-sourced scheduler for autonomous code agents, which runs on itself:
tickets here are worked by agents Lingtai dispatched.

**[doc/architecture.html](doc/architecture.html)** answers *which process am I
in* — four diagrams: the processes that exist, who appends to the log, who is
told when it changes, and where each piece of state lives. Read it before
changing anything that crosses a process boundary.
**[doc/the-pass.html](doc/the-pass.html)** answers the other question —
*how does one ticket get built* — the ten steps, what each word on them means,
what a person writes in the recipe, and where a ticket goes when a step will
not let it past. **It is written for somebody about to point Lingtai at a
repository**, so it carries no ADR history and no before-and-after; it
describes [0058](doc/decisions-archive/0058-lingtai-is-a-development-pipeline.md) and
[0061](doc/decisions-archive/0061-the-recipe-is-the-pipeline.md), which are accepted
and are built: **the conductor runs the ten steps since #256** —
`conduct.ts` resolves the recipe and the environment and hands the
rest to `runPass`, and `run-once.ts`'s five gate points are deleted. What is
still [the plan](doc/design/the-pipeline.md) is the rest of that document's
list, not the engine. Both drawings come from `scripts/the-pass.py`; the HTML
is generated.

[doc/README.md](doc/README.md) indexes the ADRs: **one ADR per topic, in
`doc/decisions/` from 0100, each stating the current decision and nothing about
how it got there.** A decision that changes is an edit to its topic's ADR, not a
new file beside it. The 75 ADRs written before 2026-10-01 are kept unchanged in
`doc/decisions-archive/`, and the `0061 §4`-style citations in code comments
name those archived files.

## The log settles it

Behavioural claims are settled by reading `events`, not by reasoning about the
code. A finding that cites a seq number is worth more than one that argues, and
that stays true. What a `seq` is not is a **durable citation** — that is a
GitHub issue number, never a seq ([1.0](doc/design/1.0.md)) — because the log is
a file somebody may reset. This one has been reset twice already
([007](doc/experiments/007-the-log-before-the-reset.md),
[010](doc/experiments/010-the-log-before-the-second-reset.md)), and
[0055](doc/decisions-archive/0055-two-implementations-chosen-at-init.md) §3 makes
choosing the other store start an empty one rather than carry the history over.
So: quote the seq where you are proving what happened, and cite the issue where
somebody has to follow you there later.

There are four projections — `task_view` (the board), `finding_backlog` (the
minors passing gates raised, #137), `spend` and `ticket_report` — and the way to
correct any of them is `lingtai projection rebuild <name>`: one rebuild per
projection, since each has its own table and checkpoint; replay, never a repair
by hand. Each is reduced from the log and nothing else, by its one writer, the
conductor-lock holder (0100 §13); a rebuild takes that lock and refuses while a
daemon holds it.
A snapshot (`stream_snapshots`, [0124](doc/decisions/0124-a-stream-fold-is-cached-as-a-snapshot.md))
is not a projection: it has two writers, the daemon and the board, and no
rebuild. It is a disposable cache, void on another reducer version or a missing
anchor event, so a reset needs no step for it.

## Opening an issue

An issue needs a **kind** label or the queue never sees it. The recipe's
`source.kinds` decides which — currently `bug`, `tech-debt`, `feature`,
`documentation`, in that order, which is priority order: **`documentation` is a
kind since 2026-09-22 and is last on purpose**, because the documents are the
product's front page ([design/1.0.md](doc/design/1.0.md)) and so are work
rather than tidying, but a doc ticket must never be taken ahead of a bug. That
is the conducting machine's `~/.lingtai/lingtai/recipe.yml` since #180, and
**not** `.lingtai/config.yaml`: nothing reads the repository's copy, so a label
added there and merged stays invisible, and says nothing — and that copy still
says three kinds for exactly that reason. The other labels in this repo
(`enhancement`, `question`, …) are invisible to the conductor.

Add **`lingtai:hold`** unless you mean an agent to take it now. Self-hosting runs
one unheld ticket at a time, so an unheld ticket is one you are asking the next
queue pass to claim. In team mode a ticket is also taken only once it is assigned
to `steven-zhc` (`source.assignee`, `take: mine`).

**Size it before filing.** Can you describe the diff, finish it in one attempt
and review it in one sitting? Split distinct decisions into separately checkable
tickets. For a broad mechanical change, give the expected reach in Watch out. If
you already expect to split, do it now (#1118). Order dependent tickets with
GitHub's blocked by.

**A chain goes in GitHub's own *blocked by*, never in the body.** The queue
orders by kind and then by number, so a dependent ticket of a higher-priority
kind is taken first — `#123` was, ahead of the two `feature` tickets it needed,
with the chain sitting in `#126`'s body as a table for people to read (#131).
The queue passes over anything with an open blocker and counts it as
`blocked-by`; a closed one holds nothing, and the ticket comes back on its own
the pass after the last blocker closes, with no hold to remove.

**In a team project a blocker also stops holding once it has landed on
`branch.personal`** (#1423), because a blocker closes only when its PR merges
into `main`, and a chain would otherwise never fit in one PR. When GitHub's
summary says a ticket still has open blockers, the queue reads that ticket's
blocker list (one request per blocked ticket, never per ticket) and takes it if
every blocker is closed or is this repository's and has joined a draft.
`lingtai status` then says *"its blockers #N landed on steven-zhc/studio"*,
though GitHub still marks it blocked. A blocker list that cannot be read, one
longer than a page, or a blocker in another repository still holds, and the
skip says why. So chain tickets meant for the same PR with *blocked by* as
usual; the dependent starts on a branch that has its blocker's code.

Setting one, and **the id is not the issue number**:

    # #164 is blocked by #161 — `issue_id` is the blocker's numeric `.id`,
    # and `-F` rather than `-f`: `-f` sends a string and the API answers
    # `Invalid property /issue_id: "5467364530" is not of type integer`.
    gh api repos/steven-zhc/lingtai/issues/164/dependencies/blocked_by \
      -F issue_id=$(gh api repos/steven-zhc/lingtai/issues/161 --jq .id)

    gh api repos/steven-zhc/lingtai/issues/164/dependencies/blocked_by \
      --jq '.[] | "#\(.number)  \(.title)"'          # read it back

An issue carries three identifiers and only one of them works here: `number`
(161), `id` (5466453198), and `node_id` (`I_kwDO…`, GraphQL's). The endpoint
wants `id`, and a `number` in that field either 404s or silently names a
different repository's issue.

`blockedBy` counts **open** blockers, not total (`discover.ts:155`,
`client.ts:323`) — so a chain whose groundwork has landed reads
`total_blocked_by: 2, blocked_by: 0` and runs. It arrives on the issue listing
the pass already fetches, so asking costs no extra request. **Null is not
zero**: a GitHub that says nothing about dependencies degrades to the behaviour
from before this existed rather than passing everything over.

**A ticket has two readers and they want opposite things.** The body becomes the
agent's prompt, so it is written to be worked from rather than filed — and a
person deciding what to work next reads twenty of them. **A four-row table, then
the evidence.** The table is the person's; everything under it is the agent's,
and none of it is cut to make room.

    | | |
    |---|---|
    | **Problem** | one sentence, and the failure rather than the area |
    | **Want** | what is true when this is done |
    | **Fix** | the shape of it, not the diff |
    | **Watch out** | the trap — what costs money, or fails silently, or has already been got wrong once |

`Watch out` is the row that earns the table. It holds what used to sit in the
third paragraph, where a tired reader never reached it: *this opens a second
discussion and buys a second agent*, *tail-only fixes vitest and breaks tsc*.
Leave the row out when there is no trap; never leave the trap in the prose.

**An agent that writes a `feature` ticket writes a `## Use cases` section**,
after the four-row table and before the rule. A ticket a person wrote may be
without one, and nobody sends it back for that. The section holds one `###`
heading per use case, each a sentence or two for something a person does on a
page and what they see —
written for the person reading and for the acceptance agent. At `admit`
Lingtai labels a ticket by a fixed rule (0132 §8): kind `bug`, or no
`## Use cases` section, is `brief`; anything else is `spec`. A person's label
wins, and Lingtai never removes one. `brief` costs something: red after the fix
rounds lands anyway, and the PR's body says *acceptance not passed*. The trap:
**no `given:`/`do:`/`check:`/`look:` lines in a ticket.** The acceptance agent
writes those into the script file at `implement`, beside the implementer (0132 §1, §7); a ticket that
carries them has written the script instead of the agent, and the expected
values come from whoever wrote the ticket rather than being derived from it.
Example, from #1547:

    ## Use cases

    ### A closed PR sits in the last column beside the merged one, newest first
    On a project with one merged PR and one closed without merging, the PR page's
    last column is *Merged* and holds both, the closed one first. Its pill says
    *closed*, is muted rather than red, and its card says its tickets are back in
    the draft.

    ### A closed PR's card opens its page
    Clicking the closed card opens that PR's page, which says it was closed
    without merging.

Then, under a rule, the evidence — house style as in #52, #55, #58:

- Lead with the evidence — the seq numbers, the log excerpt, the exact output.
  The seq proves it on the spot; the thing a reader follows later is an issue
  number, because the log under a seq may have been reset by then.
- Say **why it stayed hidden**, when it did. That is usually the real finding.
- Cite `file.ts:line`, and quote the comment or doc that makes the claim.
  **Every claim about the code carries one** — *X exists*, *nothing writes Y*,
  *Z is called from here* — and a claim nobody found the line for is not in the
  ticket. #629 and #637 were each written on one that was false.
- `## Edges`: what the change does where it meets what is already there. Each
  line names the case and the rule: a read that fails, a process that restarts
  or dies halfway, two passes at once (0122), a pause, drain or shutdown, a page
  that disconnects or is stale, a retry, a null or unknown value, and what it
  costs every later ticket (a test that goes red whenever an unrelated line
  moves). A case that does not apply says so. These are the findings a
  reviewer otherwise discovers one fix round at a time (#603, #637, #640).
- `## Out of scope`: what a reviewer must not hold this ticket to. A finding
  there is a backlog entry, not a refusal.
- `## Done when`, as checkboxes each of which a person or a test can check.
- `## Related`, saying what the related ticket *decided* — not just its number.

Edges and Out of scope are sections, not table rows: the task page reads the
four rows above and shows an unrecognised table as a link only (0118 §2).

## Running Lingtai on Lingtai

**This repository is a team project (`mode: team`, since 2026-11-22): tickets
assigned to `steven-zhc` land on `steven-zhc/studio` unattended, and `main` moves
only when the operator submits and merges a PR (#1363 was the first) — and that
is configuration rather than a gap.** `merge:` is `[]` — nothing is declared there, so nothing
holds. Declare a `human:` action at **`proposed:`** and the pass runs it: #58 was
fixed, and the test that pins it is `conductor/unit/conduct-a-whole-pass.test.ts`'s
*holds at a person the recipe declared before the lane, with no --no-merge
anywhere*, which asserts the merge lane is never called — it carried that claim
in `integration/run-once.test.ts` until #256 deleted the engine that file tested.
**A test that passes `--no-merge` cannot make it**: since #256 the flag is itself
an injected `human:` action, so it exercises the injected one and says nothing
about the declared one, which is how #58 stayed hidden for four days.
`--no-merge` remains the way to hold a run whose recipe asks for nothing.

**`proposed:` and not `merge:`, since #270.** A `human:` or a `watch:` written at
`merge` is refused by name when the recipe resolves — `humanPlugin.at` and
`watchPlugin.at` carry `proposed` and nothing else — because 0058 §3b gives
`merge` three ways out and the third is *anything else → `proposed`, and only
`proposed` may send it to a person*. The mechanical half: `mergePlugin` serves
`merge` now, so the landing is an action in that step's own list, and a hold
written beside it would be asked about a merge the same list had already made.
`proposed` is on the spine — every pass that got past `review` arrives there — so
a hold declared at `proposed:` is reached unprompted, one step before anything
lands. **And the lane is the last action at `merge:`**: anything written after one
is refused too (0065 §8), because a check that fails there fails about a change
already on the branch the lane lands on.

So the question to ask before a run is not *did I pass the flag* but *what do
`proposed:` and `merge:` say today*, and `lingtai add` prints the answer.

**The build is at `build:` and the cold reviewer at `review:` since 2026-09-27
(`a417908`, T5d), and `proposed:` is `[]` on purpose.** They shared `proposed:`
because it was the only step a `run:` or an `agent:` could legally be declared
at — never a judgement that they belong together. Since #256 `proposed` is the
router and not the gate, and a step whose own plugins refused has nothing to
route (`ARRIVE_AT_THE_ROUTER` does not include it): a red `pnpm test` declared
there stopped the pass for a person with **no fix round bought**, where the five
gate points bought one. At `build:` it refuses — `build` is one of
`REFUSING_STEPS` — and buys the round again.

`proposed: []` is written out rather than left absent (0064 §5), and since #274
it is **a block a person can fill rather than one they are waiting for**:
`judgePlugin.at` carries `proposed`, and the router takes the one entry whose
`when:` matches the reason the last step gave — `judgeDeclaredAt` in
`packages/conductor/src/judge.ts`, handed `recipe.steps.proposed` by
`conduct.ts`. Declare nothing and nothing changes: `red` and `verify-failed` are
answered mechanically by `BUILT_IN_FOR` as they always were, and a person is the
floor under the other three.

**Since #277 a judge may be a runtime, so `findings` is a line in the recipe
rather than a person's every time.** `judge: claude-code` at `findings` is **an
agent, paid for a judgement** — `askTheAgent` in `conduct.ts` dispatches it, it
reads the reviewer's own findings and answers *the lines* (`implement`) or *the
approach* (`claim`), and what it may spend is the rounds the workflow had already
counted: an answer the offer did not contain is refused by name, and an agent
that answered nothing reaches a person rather than going round again.
`same-worktree` is still the only **built-in**, and being synchronous is still how
that name promises it spends nothing. **A judge is pasted onto the
conducting machine's own file after a restart, never before one**: the `at` key is
a module constant the running daemon loaded at start, and a recipe naming a plugin
at a step *its* copy does not serve is refused every pass
([doc/design/the-plugin-body.md](doc/design/the-plugin-body.md) — *code, restart,
paste*).

Both are the plugins' own `at` in `packages/recipe/src/recipe.ts`, which is
where legality lives since #261 (0064 §4), and `conductor/unit/step-matrix.test.ts`
walks every step × kind cell. A recipe that moves them somewhere a plugin does
not serve is refused by name when it resolves and `conduct.ts` answers
`stage: "recipe"` for every ticket, so a daemon restarted onto one takes nothing
at all — the refusal says which step the plugin does serve.

**There is no exception, and `tamper` is not one.** What stands between an agent
and `steven-zhc/studio` here is `build` and `review` — the build and the cold
reviewer — and neither is a person; `main` moves only when the operator submits
and merges the PR. `merge: []` means nothing holds at the merge point; neither
of those two holds anything for a *person* either.

`tamper` (#31) is built, tested, and **has lost its subject**: since #180 the
recipe is `~/.lingtai/<project>/recipe.yml`, outside every worktree, so there is
no gate file in the repository for an agent to weaken (0046 §4). Before that it
was **deliberately not wired in this repository**. It watches a workspace package the conductor or the CLI loads, the
board, a `package.json`, the lockfile, the workspace file, a `tsconfig`, a
vitest config, or `.lingtai/config.yaml` itself — so that an agent cannot weaken
its own gates in one merge. Within one night of being switched on it held six
consecutive items at `proposed` with `build=passed review=passed`: every ticket
in this queue is about Lingtai's own machinery, so nearly every diff touches a
watched path and self-hosting became supervised-by-default. This repository is
choosing machine time over review time while it learns what the loop does
unattended.

The block is [doc/tamper-watch.md](doc/tamper-watch.md), and
`packages/actions/unit/tamper-watch.test.ts` reads the list *from that file* —
because the recipe does not carry it — so the capability and its list stay
correct though what they guarded has moved out of reach. **A managed repository that is not Lingtai should almost certainly have it
on**: there a watched path is rare, and a hold means something.

The board follows a bare `lingtai run` live: **each projection has one writer,
the process holding the conductor lock** (0100 §13, #860) — the daemon, or a
`lingtai run` — so there is nothing to start in a second terminal and nothing to
wait for at the end. Every other command (`approve`, `requeue`, `backlog`, …)
appends and reads; with no conductor up the projections stand still, and the lag
says so. The health dot in the bar says
whether that is actually true — it reports the projection's lag and the daemon's
beacon, not whether the socket is open, which is the distinction #64 turned on.
Green and silent is the whole of the ordinary case; when it is not, the sentence
beside it carries the fault and the command that fixes it, drawn as code (#904).
On the home page's bar, today's spend joins health in the fail colour once it
passes 80 % of the ceiling (#907,
[doc/design/the-bar.md](doc/design/the-bar.md)). A banner under the
bar carries the locks that stop a project's work — a person's pause, the day's
ceiling, a runtime's usage limit (ADR 0126). The `paused` chip appears only for
the setup's conductor-wide pause, naming who and why with a Resume on it:
being current and being stopped are independent facts, and for four days the
board only said the first (#77).

The bar answers two questions and no third — *is anything waiting on me?* and
*is the system doing what the code says?* — and carries three objects to do it:
the filter, health, the headline (#902,
[doc/design/the-bar.md](doc/design/the-bar.md)). The reading is a footer on
the pages that read the log (`/`, `/report` and every `/p/<project>/…` page;
not `/setup`): today's spend as two figures against the ceiling (reported and
estimated, never one sum), the landed count on `/` as a link to `/landed`, and
the projections' currency. **There is no `/spend` page**: spend over a window
is `/report`, and a project's recipe is `/p/<project>/recipe`.
**A chip is not free, and the row is the unit**: it reached eleven objects
because six tickets each added one true fact and none of them argued about the
row, and the rule now applies to two rows instead of one. ⌘K (#908) opens one
search over pages, projects, recipes and tickets: a key, not an object on the
bar.

A daemon is still what takes work unattended, and it is the *only* other
conductor: `lingtai run` takes the same lock the daemon does (#93) — a file under
`~/.lingtai/locks/` since #193, never Postgres, so
one conducts at a time and the second is turned away rather than racing for the
same ticket. Beside a pass already in flight,

    pnpm lingtai daemon --no-conduct

exits immediately with `another daemon holds the lock — nothing to do`. There is
nothing to start anyway: the run in flight holds the lock, and with it the
projections' one writer. Two writers on one projection are not safe — #838
delivered an event twice and #834 deadlocked before #860 made it one.

**A running daemon holds the code it started with.** 0010's *the source runs
unbuilt* removes the build, not the restart: Node caches a module at import, so
a merge into `main` reaches the CLI, the gates, the board and the recipe and
does not reach the process that is conducting. `#88` landed thirty-nine minutes
after a daemon started and never once ran, costing 52 prompts (#98). The beacon
now carries the commit the daemon started at; `lingtai doctor`'s
`daemon: currency` and the board's health dot say how far behind `origin/main`
that is — the same dot #64 put there, because *is this current* and *is it
running the code we merged* are one question to a reader (#134). Neither
restarts it, and a daemon still does not restart itself when `main` moves; what
closed is the gap between noticing and acting:

    pnpm lingtai restart "picking up #88"

**One command drains, waits and starts** (0042). It refuses first and drains
second, because a refusal after the drain is a system that is down: a `HEAD` the
tracking remote does not have is refused by name, and nothing overrides that — a
process holds its code for hours, and `582a0f8` was rebased out of existence
twenty minutes after a daemon started from it. A dirty worktree is named in the
same refusal (`--dirty`), `lingtai doctor` has to pass (`--despite-doctor`,
except for a failure whose own remedy is the restart), and a drain somebody else
asked for is theirs to lift. The commit and worktree are checked again after
the wait. Where `lingtai service` keeps the daemon, the drain and the start are
the supervisor's and every refusal is still the restart's: the same checks,
`service shutdown`'s drain holding the lock through the unload, the checks
again, and `service start` — which, like every service verb that starts a
process, exits 0 on that start only once the daemon has recorded
`ConductorStarted` (0048). Where the supervisor was already running one,
`service start` and `service install` start nothing, say so and exit 0 — and
that exit confirms nothing: the process may have lost the lock, and `lingtai
doctor` says who holds it. A terminal daemon
beside a supervised one would be two conductors taking turns.
`RESTART_GUARDS` in `apps/cli/src/restart.ts` is the table of what each path
refuses, and a test fails on a row with one side (#167). Every start that takes work appends `ConductorStarted` with who,
why and the commit, so *who restarted it at 23:06* is a question the log
answers. What makes it never two daemons is still the lock, not the ordering:
if something else takes it first the restart starts nothing and exits non-zero,
and `lingtai doctor` says whether a daemon is up.

**The drain underneath it is safe on its own** (0030). `pnpm lingtai shutdown
"why"` appends, returns, and the daemon finishes the pass in flight before it
exits — the pass, not the agent, so the gates and the merge lane run too. That
waits as long as `runtime.limits.wall`, `1h` here, and both commands say so
rather than looking hung. Ctrl+C does the same and tells you what a second one
costs; during a `restart`'s wait it leaves the drain standing, the next
`restart` by the same person picks that request up rather than refusing it, and
a drain ends at the next start, not at `lingtai resume`. An agent left behind by a
second Ctrl+C or a `--timeout` is killed by the next conductor before it
releases the claim, guarded on the host and the process's own argv.

**What a run is doing, while it does it**, is `pnpm lingtai attach <runId>`, or
the *run log* inside that attempt's row on the task page. Both are a tail of
`~/.lingtai/runs/<project>/<runId>.log` (0034) and both start at the beginning
however late you arrive. Neither asks the daemon or the database anything, so
they answer on a stopped system — and a run that landed has no log, because the
file is kept only while something is still owed an explanation. It is a trace
and never a record: what happened is `lingtai status` and the board, off
`events`.

The board's Queued column asks GitHub on render; every other column is the
fold.

**The suite is in two halves and the line is 0060 §1, not Postgres** (#225).
*A test is integration when it exercises a dependency outside the system* —
Postgres, the GitHub API, the `git` binary, any OS process, the filesystem, the
network, the real `$HOME`, the wall clock. Everything else is unit. **A
temporary directory is still the filesystem and a spawned `node` is still a
process**, however carefully the test cleans up after itself; that is where the
old `pure/` went wrong, and it is why `pure/` is now `unit/`.

There is **one root `vitest.config.ts`** with a `unit` project and an
`integration` project, and no per-package config. Each package holds `unit/`,
`integration/` or both, plus a `test/` for the shared contract suites and
fixtures that are not themselves tests.

    pnpm test               # `vitest run --project unit` — 90 files, ~1200 tests
    pnpm test:integration   # the other 76, and `pnpm test:db` is the old name
    pnpm test:all           # both projects in one run

**Nobody runs the integration half as part of doing a ticket.** It takes 803
seconds, and an agent's background task is killed at 600 — `#249` did the work,
started `pnpm test:integration`, stopped to wait for it, and was terminated with
90 turns and $8.95 spent and **no commit at all**. A `Done when` that asks for it
is a `Done when` an agent cannot reach. Ask for `pnpm test` and `pnpm typecheck`,
and commit as the work stands.

**It is not given up, it moves.** The integration half runs on a separate system
after the merge (the merge lane's landing on `steven-zhc/studio`, and the PR into
`main`) — [0060](doc/decisions-archive/0060-the-gate-runs-unit-tests.md)'s other
half, and `the-pipeline.md`'s **T11**. What a ticket must not do is wait for it.

So one check is out of reach while a change is being made rather than absent:
`apps/release/integration/build.test.ts`, the Next build, which is the only thing
that sees a server-only import reaching a `"use client"` graph — `tsc` cannot.
That one is caught after the merge instead of before it, and `#230` is what it
looks like when it is caught late.

`pnpm test` is what the `build` gate runs, so **a red there is a claim about the
diff** ([0060](doc/decisions-archive/0060-the-gate-runs-unit-tests.md)). It is one
vitest run rather than `pnpm -r`, which stopped at the first failing package and
hid every package after it (#222). `HOME=/nonexistent pnpm test` is green, and
that is the claim rather than a habit — run it that way when you have touched
what a test reaches for.

**An agent whose change turns `evals/unit/live.test.ts` red runs `pnpm evals <eval> --adopt none`, which is free, and says so in its PR** (ADR 0133 §7); adopting a run is a person's decision.

**Since #365, `.github/workflows/check.yml` is the second witness for a PR the
conductor's own `build:` gate never covers** — one a person or a Claude session
opens directly, as #364 was. It runs `pnpm typecheck` and
`HOME=/nonexistent pnpm test` on `pull_request`, on push to `main`, and on
`workflow_dispatch`; it is the unit half only, never `pnpm test:integration`,
for the same reason nobody runs that half as part of a ticket. It carries no
`LINGTAI_*` secret. **`check` is what a PR to `main` waits on**, through the recipe's
`pr.ci.required: [check]`. The merge lane lands on `steven-zhc/studio` with
`git merge --no-ff` and a push (`packages/actions/src/merge-action.ts:47`), never
a pull request, so a required check on that branch would refuse every landing the
conductor makes.

**Since #1403 the two integration legs, `integration (sqlite)` and
`integration (postgres)`, also run on PRs into `main`** (`integration.yml`); a
red PR run is a failed check on the PR and never reaches #1124, because `report`
runs for `main` alone. They join `pr.ci.required` only once the fix ticket has
merged and `main` is green — an operator's edit to the conducting recipe, owed
and not yet made — since a required check on a red `main` blocks every PR.

**Since #275 the integration half runs on a SQLite file of its own by
default, and only a named few files still assert Postgres itself** — the
projections, `LISTEN`/`NOTIFY`, two clients racing, and everything else that
only Postgres has. Which files those are is not kept in this prose:
`@lingtai/event-store/test/postgres`'s `ON_POSTGRES` names each one and why, and
`packages/event-store/unit/on-postgres.test.ts` holds that list to the code — a
file that reaches `pg`, `createDb(` or `createPostgres…(` without being listed
fails the unit half. Those files wrap themselves in
`describe.skipIf(!postgresUnderTest())`, so where no
`LINGTAI_TEST_DATABASE_URL` is set they are skipped rather than failed, and the
skip is visible in vitest's own count rather than a green that asserted
nothing (0074). A test that only *records* events gets `createMemoryEventStore()`
from `@lingtai/event-store/memory`, which is held to the same contract as the
real store — `packages/event-store/test/contract.ts` runs against both, so a
divergence is a failing test rather than a surprise.

**Neither connection string may go through a pooler** (#157), and that holds
for this system's own log too, not only the test side. The measurement is the
test side's: under `inTest`, `dbVar` sends every read to the `TEST_` pair
(`packages/env/src/index.ts:195`), so it was `LINGTAI_TEST_DATABASE_URL` that
pointed at `aws-0-us-east-1.pooler.supabase.com` for months and failed often
enough that a red gate meant nothing — `30 passed → 10 failed → 31 passed` on
one commit inside an hour, every failure a dropped connection and not an
assertion. On the direct host, `db.<project-ref>.supabase.co:5432`, the same
suite ran ten times in a row green at 480–502s. The dashboard offers the
pooler first, which is how this happens on `database.url` as much as on the
test pair; `config.example.yml` says so.

**Configuration has two sources and no third, since 2026-10-05:**
`~/.lingtai/config.yml`, and the variables exported into a process, the second
overriding the first — read through Effect's `Config` in `packages/env`, with
`github.app_id` in the file being `LINGTAI_GITHUB_APP_ID` exported, and so on
for every key ([config.example.yml](config.example.yml)). **There is no env
file.** A checkout's `.env.local` is not read, whatever it says; it made every
answer depend on the directory a process started in. The file is read per call,
so what the setup page writes there is seen at once; a variable is the
environment a process started with, so changing one is a restart. The GitHub
App is one exception to *the environment overrides name by name*: whichever
source names `app_id` answers the key and the webhook secret too
(`electGithubApp`), because an id from one and a secret from the other is a
pair nobody configured. **A test reads no machine's `config.yml`** — not this
process's under vitest, and not one handed in without a `LINGTAI_HOME` of its
own — so `LINGTAI_TEST_DATABASE_URL` comes from the shell that runs the suite
and nowhere else.

`LINGTAI_TEST_SQLITE_PATH` is what makes the default above safe: a directory
made for one run alone, by `test-support/teardown.ts`'s `setup()`, never
`~/.lingtai`'s own file. `LINGTAI_DATABASE_URL` is this system's own log, and an
agent is never given it. **Every name Lingtai reads for itself begins
`LINGTAI_`** (#63) — a project's own file keeps its own names, so `DATABASE_URL`
there is the project's application, never this one.

## New IO is an Effect, and the ratchet only goes down

**0101 §6: every backend function that does IO is an Effect**, and
`Effect.run*` runs only at a host's edge. #790 moves the code that is not yet;
`packages/domain/unit/effect-ratchet.test.ts` counts, per package, the `async`
functions and the `Effect.run*` calls still left, against
`effect-ratchet.baseline.json`.

**Never raise a number in `effect-ratchet.baseline.json`.** When the ratchet
goes red because a change added an `async` function or an `Effect.run*`, the
change is wrong, not the baseline: write the new IO as an Effect
(`Effect.gen`, `Effect.tryPromise` around a library's promise) and call it from
the Effect that needs it. A baseline only ever moves down, in the commit that
removed what it counted. From 2026-10-31 to 2026-11-05 agents raised it from
920 `async` to 937 to get their own tickets green, and the ratchet held nothing.
A run that must start a fiber of its own carries its caller's services with
`Effect.runPromiseWith(yield* Effect.context())`, which the ratchet does not
count (`packages/conductor/src/schedule.ts`). A diff that raises the baseline is
a blocking review finding.

## Images

Raster images under `doc/` (png, jpg, jpeg, gif, webp) are not committed:
`.gitignore` keeps them out. Put the file beside the document that shows it,
run `pnpm images:upload` to put it in R2, and keep a relative path in the
markdown. The site uses the local file when there is one and the R2 copy
otherwise. SVG diagrams stay in git. A ticket that adds a screenshot says the
operator uploads it.

## Commits

**Never write `close`, `closes`, `fixes` or `resolves` next to a `#number` unless
you mean to close it** — GitHub's auto-linker does not read the sentence around
it. `1a7267f`'s body said *"**This does not close #231.**"* and closed #231.
A negation, a quotation and a code fence's prose all close it just the same, so
the only way to mention the relationship is to not use the verb: write *#231 is
not done by this* or *see #231*.

One line, lower case, stating what is now true rather than what was done —
`fix(end): the point runs on every outcome, not just an inline merge`. An ADR
lands as `NNNN: <the decision, as a sentence>`. `git log` is the reference.

**A reformat is skipped by `git blame`, and git will not do that by itself.**
`.git-blame-ignore-revs` names every commit that changed layout and nothing
else — `oxfmt`'s first sweep is the one there now — and the line that makes it
take effect is run once per clone:

    git config blame.ignoreRevsFile .git-blame-ignore-revs

Without it, `git blame` on any reformatted line answers the sweep instead of the
commit that decided the line's content, which is 468 files' worth of wrong
answer. A commit earns a line in that file only when it contains nothing but
formatting, or nothing but a scripted rename of identifiers and words (the
hand edits that follow a rename are a separate commit and earn no line), and
`pnpm typecheck` and `pnpm test` were green across it; an `oxfmt`
version bump changes its output, so each bump's reformat is its own line.
