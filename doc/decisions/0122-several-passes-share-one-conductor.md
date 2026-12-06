# 0122 — Several attempts, one conductor: slots per project, who runs together, one landing at a time, what a drain waits for

**Status** accepted · 2026-10-25 · amended 2026-11-13: says why nothing runs · amended 2026-11-18: a red base is a sha comparison in the queue, checked by the next attempt claimed, never by the look · amended 2026-12-06: concurrency no longer waits for a daily ceiling

One conductor may run several attempts at once. How many is `runtime.concurrency`
in a project's recipe, default 2. Tickets that cannot safely run together are
never started together, landings onto one base are taken one at a time, a drain
waits for every attempt in flight, and a daily dollar ceiling stops the taking of
new work without ever killing an attempt that is running.

**Words.** An **attempt** is one ticket's ten steps ([0103](0103-a-pass-is-ten-fixed-steps.md)).
A **look** is one turn of the conductor's loop over every project
(`pump` → `drain` → `options.pass` in `packages/daemon/src/work-loop.ts`, the property
that calls it). A **slot** is one
place an attempt may run: the pair (project, number in flight).

## Context

Everything above the lock was written for one attempt at a time:
running a second concurrently would race for the same claim.
`apps/cli/src/conduct.ts` hands every project
`max: options.max ?? 1`, `runQueue` in `packages/conductor/src/schedule.ts`
awaits each `runOnce` in turn, and the beacon names one `currentRunId`
([0102](0102-one-conductor-holds-the-lock.md) §2). The operator's decisions in
epic #341 are the inputs here: concurrency is inside one conductor, never two
conductors; everything that does not collide runs; landings are one at a time;
and the dollar ceiling lands before any N > 1.

## Decision

1. **Slots are per project, and the installation has no cap of its own.**
   `runtime.concurrency` is an integer ≥ 1 in the recipe, default 2. The
   installation runs the sum of its projects' slots; what bounds money is §5, not
   a count. A slot is (project, count in flight), so a stop that is per project
   (§7) stops one project's slots and leaves another's. The key must exist in the
   running daemon's recipe schema before it is written into a recipe (*code,
   restart, paste*, [the-plugin-body](../design/the-plugin-body.md)); Lingtai's own
   `concurrency: 2` is an operator change after that restart.

   **Looks stay one at a time. A look starts attempts into free slots and does not
   wait for them. An attempt finishing triggers another look** (completion events
   already wake the loop, `work-loop.ts`). Serial looks are what keep the claim
   race closed; the claim's expected-version append
   ([0109](0109-the-core-takes-a-ticket.md) §5) is the backstop. This replaces the
   single `running`/`again` pair in `work-loop.ts`, the `max: options.max ?? 1`
   in `apps/cli/src/conduct.ts`, and the sequential `for (;;)` in `runQueue`
   (`packages/conductor/src/schedule.ts`): each takes the free slots of its
   project and returns when they are started.

2. **Who runs together.** Order is `selectRunnable`'s (`packages/conductor/src/queue.ts`,
   called from `schedule.ts`) and does not change: kind, then issue number. A look
   fills free slots by walking that order and **skipping**, not stopping at, any
   candidate a requirement links to an attempt in flight in the same project: a
   higher ticket that is linked waits for the link to clear and a lower one that is
   not takes the slot. **What runs together is decided by requirements, never by
   which files a ticket's text names**: a ticket is one requirement, sized and
   tested on its own, and two such tickets run side by side whatever files they
   share.
   - **A blocked-by chain never runs together.** This is already so: a ticket with
     an open blocker is passed over as `blocked-by`
     (`packages/conductor/src/discover.ts`), and a blocker in flight is open until
     it lands and closes. A→B→C excludes C through B. Nothing is built for it.
   - **Two tickets that change the same file still run together.** A shared file
     is not a dependency between requirements, and nothing reads a ticket's text
     to guess one. Where the second to land meets a base that moved under it, the
     re-review on a moved base (§3, #593) and the `conflict` route answer it.
   - **A ticket whose base is red is passed over as `base-red`**
     ([0108](0108-a-refusal-buys-a-round.md) §13) while the project's last base
     result is red and the base's head has not moved from the commit it was
     recorded on. The look compares two shas and checks nothing itself: once
     the head moves, the next attempt claimed checks the base first, before an
     agent is paid, and is released again if it is still red. The one ticket
     Lingtai opened to make the base green is never passed over for it.
   - **The in-memory set of attempts in flight is subtracted first.** A ticket
     claimed a moment ago may still read `queued` in `task_view` on the next look,
     because the projection lags the claim. If both miss, the claim's version
     check refuses the second.

3. **Landings are taken one at a time per project and base, in the conductor's
   memory.** The serialising point is the `land` function `conduct.ts` builds and
   hands to `createMergeAction` (`packages/actions/src/merge-action.ts`): a second
   `land` call waits for the first to answer. It is not a file lock and
   `packages/repo/src/integrate.ts` does not change. Its statement that the lane
   holds no lock stays true of git, which is still the guarantee against a
   person's push or another machine. Serialising records an ordering, not a
   safety: two lanes at once would both compute a merge against one base, and the
   loser would be refused and rebuilt.

   **A team project's PR takes its turn in the same lane** ([0130](0130-a-project-is-solo-or-team.md)
   §6): merging `branch.main` into the PR branch, and the PR branch back into
   `branch.personal`, are landings, so they and an attempt's landing never push
   a branch at once. A lane holder is then either an attempt (`{runId, issue}`)
   or a PR (`{pr}`).

   **A later landing re-checks on the new base.** Each attempt in `integrate.ts`
   fetches the base afresh, so a landing that starts after the earlier push sees the
   new base and, whatever moved, goes back to `build` (#1210). `review` runs again
   only when the move touched files the branch changed (#593); a move on none of
   them carries the earlier review. A lost push is one recompute that ends in
   `base-moved`, never a second push of a merge nothing built.

4. **A drain waits for every attempt in flight.** `stop()` and `busy` in
   `work-loop.ts` await every attempt's promise, not one retained promise, and the
   beacon names every run in flight ([0102](0102-one-conductor-holds-the-lock.md)
   §2, §8). `apps/cli/src/restart.ts` needs no new mechanism: `waitForTheLock`
   already waits for the daemon to exit, and `facts.inFlight()` already returns a
   list. Its sentence about what a drain may spend stays one attempt's ceiling
   (`WALL_LIMIT`), because the attempts run side by side and none starts after the
   drain is asked for.

5. **The daily dollar ceiling stops taking new work and never stops an attempt in
   flight.** It is one figure in `~/.lingtai/config.yml`
   ([0117](0117-configuration-is-config-yml-and-the-environment.md), so it can
   also be exported as a `LINGTAI_` variable) and it stays installation-wide,
   because one account pays. **While none is set, the installation runs one
   attempt in all**, whatever each project's `concurrency` says: a look starts an
   attempt only when nothing is in flight in any project, so two projects with a
   free slot each do not run together. `lingtai doctor` says so: no N > 1 runs
   unbounded.
   - The day is the machine's local calendar day. Spend is the sum of today's
     `spend` rows; a row whose `costUsd` is null is priced from the rate card at
     the moment of reading, never in a reducer
     ([0110](0110-tokens-on-the-event-money-at-display.md) §5–6), and a row that
     cannot be priced is named as unknown and never counted as zero.
   - Reaching it is a lock, `DayCeilingReached`, appended by the guard
     checked before work is taken (0126 §4) and lifted at the next local midnight, by a higher or removed
     figure in the configuration, or by a person raising today's figure
     ([0126](0126-a-stop-is-a-lock-and-an-unlock.md) §2, §7). The claim reads
     the lock; it does not compute the spend.
   - A ceiling whose spend cannot be trusted to be current is not checked, and
     no work is taken.
   - **The overshoot is bounded only as far as the recipe bounds an attempt.** The
     figure is `attemptCeiling`'s (`packages/conductor/src/ceiling.ts`) times the
     slots in flight, and that product counts `implement`'s runs alone: the cold
     reviewer's and a judge's calls are outside it, and `runtime.limits.usd` is
     optional. So the daily ceiling is a bound on when new work stops being
     taken, not on the day's total; what an attempt spends after the ceiling is
     reached is whatever its own limits allow, and **Lingtai states no figure for
     it**: `attemptCeiling` is `implement`'s alone, so slots × that figure is not a
     bound. An operator who wants one adds up `runtime.limits.usd` over every
     step that dispatches (the implementation rounds, the cold reviewer, a judge)
     for one attempt, and multiplies by the slots in flight; a step with no
     `runtime.limits.usd` makes the sum unbounded. That is the price of never
     killing an attempt.

6. **Per attempt, and shared.**

   | Resource | Where | Per attempt because, or shared and safe because |
   | --- | --- | --- |
   | Worktree | `~/.lingtai/worktrees/<project>/<runId>` (`run-log.ts`) | Per attempt: named by `runId`. |
   | Branch | `agent/<issue>` | Per attempt: one issue is one attempt. |
   | Run log | `runLogPath` (`run-log.ts`) | Per attempt: `<runId>.log`. `findOrphanLogs` reads only `*.log`, so it leaves the `runs/<runId>/` directories alone. |
   | Hook socket | `socketPathFor` (`packages/agent/src/hook-config.ts`) | Per attempt: `tmpdir()/lingtai/<sha256(home, runId)[:12]>.sock`. The parent directory is shared and safe, since each name is per run and a socket is removed only by the run that made it. |
   | Agent settings | `settingsPathFor`, `<home>/runs/<runId>/settings.json` | Per attempt: under the run's own directory, as its labelled siblings are. |
   | Codex output schema | `tmpdir()/lingtai-output-schema-<runId>.json` (`codex.ts`) | Per attempt: named by `runId`. |
   | Scratch directories | `sea-build.ts`, `triage-checkout.ts`, `install.ts`, `ticket.ts`, `apps/release/src/binary.ts` | Per call: each is a `mkdtemp`. |
   | Test lock directory | `setup()` in `teardown.ts`, a `mkdtemp` | Per vitest run. The unit project has no `globalSetup`, so a unit test that took a lock would throw rather than take the operator's. |
   | Test store | a SQLite file in a directory made per vitest run by `packages/event-store/test-support/teardown.ts`, only while no `LINGTAI_TEST_DATABASE_URL` is set | Per attempt. The gate's `pnpm test` gets `PATH, HOME, TMPDIR, LANG, USER, LOGNAME` plus the project's env file, so the URL reaches an attempt only if the operator wrote it there, which is the case below. |
   | Ports | every test that binds uses `listen(0, …)` | No port is assigned to an attempt. `17820` and `18080` in `apps/cli/unit/board*.test.ts` are values handed to a fake world that starts no server. The gap is `freePort()` then bind later, in `apps/release/integration/build.test.ts` (spawn), `apps/cli/integration/board.test.ts` (a delayed `serveBoard`) and `apps/cli/integration/telegram.test.ts` (`botApi(port)` after the conductor has started): the port is free when probed and could be taken before the bind. Two runs drawing the same ephemeral port is very unlikely, and it is integration-only. Held by `packages/event-store/unit/no-fixed-port.test.ts`. |
   | `node_modules`, `.vite`, `.next` | inside the worktree | Per attempt: `node_modules` is a real directory, not a link. |
   | pnpm content store | under the operator's `HOME` | Shared. Concurrent `pnpm install` is safe by pnpm's own atomic writes, which is pnpm's claim and not proven here; it held with two `pnpm test` runs in two checkouts at once (#641). |

   **With `LINGTAI_TEST_DATABASE_URL` set the test store is shared, not per attempt:**
   `setup()` makes no directory for it, every attempt's suite writes the one Postgres
   database, and the first suite's teardown deletes every `esctest*` event and
   control stream in it, including a still-running attempt's. At N > 1 an attempt
   therefore runs its tests with no URL set, or the URL names a database of its
   own.

   A test that binds a fixed port is a defect at N > 1, and
   `packages/event-store/unit/no-fixed-port.test.ts` fails on one in either half
   of the suite.

   **Shared:** the event store, the lock, the beacon, the projector, the GitHub
   App token, the runtime's account and quota, the recipe file, and the bare
   mirror. Writes to the mirror (fetch, `worktree add`, `worktree remove`) are
   taken one at a time in the conductor, in memory like §3, because concurrent
   fetches into one repository can fail to lock a ref.

7. **Every stop that exists today is marked *per project* or *stays
   installation-wide*.** Each stop that is a lock is [0126](0126-a-stop-is-a-lock-and-an-unlock.md)'s; #675 builds them, and the removal of the missing-tier pause is 0127 §10's.

   **What fails for one project fails only for that project.** A recipe that
   cannot be read or resolved, a project stream that cannot be read, a refusal:
   each holds that project alone. No look, page or command fails for every
   project because one project's input did; it shows the others as they are
   and says, on that project, what is wrong and where to fix it (#1014). Only
   what is shared (the list below) may stop the installation.

   | Stop | Where today | Becomes | Lifted by |
   | --- | --- | --- | --- |
   | A person's pause | `CONTROL_STREAM`, `packages/domain/src/control.ts` | Per project only: `ProjectPaused` on `prj-{project}` (0126 §2) | `lingtai resume [project]`, or the board |
   | The pause over a tier the setup cannot provide (#405) | `conduct.ts` | A refused recipe, per project (0126, *A required sandbox the host cannot provide*); until the tier is removed (0127 §10) it stays installation-wide | Fixing the recipe; until then `lingtai resume` |
   | The pause after a run that never started, or met the account's limit | `packages/conductor/src/never-started.ts`, [0108](0108-a-refusal-buys-a-round.md) §11 | Per runtime: `AccountLimitReached` on `acct-{runtime}`, holding every project whose recipe uses it (0126 §2) | The guard, once `until` has passed, or a person (0126 §7) |
   | The daily ceiling | §5 | Stays installation-wide: `DayCeilingReached` (0126 §2) | Midnight, a higher figure in the configuration, or a person raising today's |
   | Shutdown and drain | [0102](0102-one-conductor-holds-the-lock.md) §8 | Stays installation-wide | The next start (0126, *Shutdown and drain*) |
   | The lock | [0102](0102-one-conductor-holds-the-lock.md) §4 | Stays installation-wide | — |
   | The loop runs one attempt at a time | `work-loop.ts` | Per project, as slots (§1) | — |
   | A refused recipe | `stage: "recipe"` in `conduct.ts` | Already per project | — |
   | A missing environment | `env` in `schedule.ts` | Already per project | — |
   | No GitHub App | `projectsForTurn` in `apps/cli/src/conduct.ts` (#355) | Stays installation-wide: one App per machine ([0114](0114-a-github-app-not-a-token.md)) | — |
   | A red base | `base-red` while the base's head is the red commit (§2, 0108 §13) | Per project | A commit on the base, checked by the next attempt claimed |

8. **When a project has work queued and nothing running, it says why.** A
   project whose queue holds a ticket that is not on hold (`lingtai:hold` and the
   other excluded labels do not count) and that has had no attempt in flight
   for longer than one look shows one sentence: why nothing runs, traced to the
   root of what holds it. *Seven tickets wait on #1111, which waits on you*;
   *main is red at `a7148c1` (`pnpm test`); three tickets wait for it*;
   *GitHub's rate limit; work resumes at 14:05*; *the day's ceiling*; *the
   daemon is not running*. A `blocked-by` chain is followed to the ticket at its
   root and that ticket's own state; a lock names itself (0126). It is computed
   from the state the queue already reads — no agent and no new event — and is
   shown at the top of the board's Queued column and under `Queue` in
   `lingtai status`, never as a new object on the bar
   ([doc/design/the-bar.md](../design/the-bar.md)); where the root is a lock,
   the line points at the banner that already carries it. A queue that holds
   only tickets on hold says nothing: that is a person's choice.

## Consequences

- Both the beacon and the work loop hold a set of runs where they held one.
  `lingtai status`, `doctor` and the board's bar read the set.
- `runtime.concurrency` holds whether or not a daily ceiling is configured
  (amended 2026-12-06). With no ceiling nothing stops the taking of new work but
  the slots themselves, so spend grows with them; the ceiling remains the way to
  bound a day.
- Two tickets that touch the same file both run, and the second to land pays a
  re-review on the new base, or a `conflict` round. That cost is chosen over
  holding a slot idle on a guess read from a ticket's text, or paying an agent to
  predict scope.

_New topic; replaces no archived ADR. The design discussion is #341 and #636._
