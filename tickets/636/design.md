# Design note: #636, the ADR for several passes in one conductor

## Where it goes

- **A new file, `doc/decisions/0122-several-passes-share-one-conductor.md`.** This is a new topic. 0102 owns the one conductor and 0109 owns the claim, and neither is about several passes inside that one conductor. Skip 0119: `tickets/615/design.md:5` already decided to leave that gap ("nothing in the history or the docs mentions a 0119"). Copy the header and footer from 0121: `**Status** accepted · 2026-10-25`, and end with `_New topic; replaces no archived ADR. The design discussion is #341 and #636._`
- **A row in `doc/README.md`** (after 0121, line 105), status `accepted; not yet built`. `apps/site/unit/docs.test.ts:147` reads statuses out of that table, so run `pnpm test` after editing it. Pad the columns to the table's width. 5abacc4c shows the house markdown style: `_italic_` and aligned tables.
- **Three edits to accepted ADRs.** Without them those ADRs contradict 0122. Under this repo's rule ("a decision that changes is an edit to its topic's ADR", CLAUDE.md, README *Decisions*) these are edits, not superseding files. Each one cites 0122:
  - **0102 §2:** the beacon names every run in flight, not one `currentRunId`. Today it is a single column (`packages/daemon/src/store.ts:67`, `sqlite.ts:144`).
  - **0102 §4, last bullet:** *"The merge lane takes no lock, because git rejecting a second push to a ref is the guarantee"* stays true as a statement about file locks. Add that inside one conductor, landings onto one base are taken one at a time (0122).
  - **0102 §8:** "finishes the pass in flight" becomes "every pass in flight".
  - **0110 §12:** it says *"Lingtai enforces no dollar ceiling of its own — per pass, per ticket or per day."* That stops being true. Rewrite it to keep `runtime.limits.usd` as the runtime's per-call ceiling and name the daily ceiling as Lingtai's one ceiling of its own, decided in 0122.

  0102's first Consequence ("at most one conductor per machine") is untouched: #341 says *"concurrency is inside it, never two conductors."*

## The word "pass" means two things in the code. Fix that first.

In `packages/daemon/src/work-loop.ts` a "pass" is one look over every project (`pump` → `drain` → `options.pass`, lines 453–508). In 0103 and the ticket, a pass is one ticket's ten steps. The comment at work-loop.ts:35–40, *"One pass at a time … Running a second one concurrently would race for the same claim"*, is about the look.

Use **pass** for the 0103 sense only. Call the work loop's iteration **a look** and define it in the ADR's first paragraph. Then the decision reads cleanly:

**Looks stay one at a time. A look starts passes into free slots and does not wait for them. A pass finishing triggers another look** (it already does: completion events, work-loop.ts:87).

Keeping looks serial is what keeps the claim race closed. The claim's expected-version append (0109 §5) is the backstop.

## What each point decides, and the code it changes

1. **`runtime.concurrency`, default 1, an integer ≥ 1, is a recipe key, so slots are per project.**
   - Once a ceiling is set (point 5), the installation has no cap beyond the sum of each project's slots; until then it runs one pass in all. Money is bounded by point 5, not by a slot count.
   - Code today:
     - `apps/cli/src/conduct.ts:354` passes `max: options.max ?? 1` per project per look. The comment there reads *"One ticket today"*.
     - `runQueue` in `packages/conductor/src/schedule.ts:158–259` awaits each `runOnce` in a `for (;;)`.
     - The work loop's single `running`/`again` flags are at work-loop.ts:324–326.
   - State the slot as **(project, count in flight)**. #449 can then stop one project's slots without touching another's.
   - Lingtai's own `concurrency: 2` is an operator change after a restart (#341's last child). The key has to exist in the running daemon's schema before it is pasted into the recipe (*code, restart, paste*, `doc/design/the-plugin-body.md`).

2. **The selection rule.**
   - **Order is `selectRunnable`'s, unchanged.** It sorts by kind, then by issue number (`packages/conductor/src/queue.ts:101–106`). The ticket's Fix row puts `selectRunnable` in `schedule.ts`; it lives in `queue.ts:71` and is called from `schedule.ts:189`. Cite both.
   - **Fill free slots by walking that order and skipping any candidate that collides with a pass in flight in the same project.** Skip, don't stop: a higher ticket that collides waits for the collision to clear, and a lower one that doesn't collide takes the slot.
   - **Blocked-by chain:** this is already satisfied, and the ADR should say so rather than build it again. A ticket with an open blocker is passed over as `blocked-by` (`packages/conductor/src/discover.ts:153`). A blocker in flight is still open until it lands and closes. A→B→C excludes C through B.
   - **Same `Fix`-row files:** read the four-row table's `Fix` cell from the issue body.
     - A file is a backticked token containing a `/` or an extension, with any `:line` stripped.
     - Two tickets collide when any path is equal, or when a bare name matches the last segment of the other's path.
     - **No Fix row, or no file in it, means no collision.** #341 says *"everything else runs"*; no paid scope prediction.
     - Conflicts this lets through are caught by base-moved re-review (#593) and conflict waits (#589).
   - **Watch out — projection lag:** a ticket claimed a moment ago may still read `queued` in `task_view` on the next look (`queue.ts:96`). The conductor's in-memory set of passes in flight is what the next look subtracts first. The claim's version check refuses a second claim if both miss.

3. **One landing at a time, per project and base, held in the conductor's memory. Not a file lock.**
   - The serialising point is the `land` the conductor builds, at `packages/conductor/src/conduct.ts:2705`, handed to `createMergeAction` (`packages/actions/src/merge-action.ts:104–111`, via `conduct.ts:3215` and `from-recipe.ts:388`). The second landing's `land` call waits for the first to answer.
   - **`integrate.ts` does not change:**
     - Its comment at `packages/repo/src/integrate.ts:28` (*"The lane holds no lock, because git is what makes a merge safe"*) stays true. Git is still the guarantee against a person's push or another machine.
     - The re-check on the new base is already built. Each `attempt` (`integrate.ts:385`) fetches the base afresh and runs the `base-moved` overlap at `:547–560`, and the lost-push retry loop (`:663`) re-runs all of it.
     - Serialising means the later landing starts *after* the earlier push. Its fetch therefore sees the new base, and `base-moved` (#593) sends it back to `build`/`review` when the files overlap.
   - Why serialise when git is already safe: two concurrent lanes both run `verify` and the loser runs it again. The operator decided *"lands them one at a time"* (#341), and this records that as ordering, not safety.

4. **A drain waits for every pass in flight.**
   - The change is `stop()`/`busy` in work-loop.ts:304–316. Today it awaits one retained promise; it must await every pass's.
   - `apps/cli/src/restart.ts` needs no new mechanism. It already waits for the lock to be free (`waitForTheLock`, `restart.ts:1006`), and the lock frees only when the daemon exits. `facts.inFlight()` already returns `string[]` (`restart.ts:674`, `:993`).
   - Its sentence at `:997` (*"What one may spend is ${WALL_LIMIT}"*) stays one pass's ceiling, because the passes run side by side and none starts after the drain. Say that in the ADR.

5. **The daily dollar ceiling pauses taking new work and never stops a pass in flight.**
   - #341: it *"lands before any N > 1"*. Make that structural: **while no ceiling is set, the installation runs one pass in all**: a look starts a pass only when nothing is in flight in any project, whatever each project's `concurrency` says, and `lingtai doctor` says so.
   - **It stays installation-wide**, because one account pays. It lives in `~/.lingtai/config.yml` (0117 naming, so it can also be exported as a `LINGTAI_` variable).
   - The day is the machine's local calendar day.
   - Spend is the sum of today's `spend` rows. A null `costUsd` is priced from the rate card at the moment of reading, never in a fold (0110 §5–6). A row that cannot be priced is named as unknown, never counted as zero.
   - It is checked where the pause is already asked before each claim (`schedule.ts:160`, work-loop.ts:491).
   - Reaching it appends `ConductorPaused` with `until` set to the next local midnight. The reason names the figure and today's spend. Use the existing standing-down path (`packages/conductor/src/conduct.ts:844–884`, 0108 §11). It needs no `holdsAcrossStarts`, because a restarted daemon recomputes and pauses again at its first check.
   - **The overshoot has no figure Lingtai can state.** `passCeiling` (`packages/conductor/src/ceiling.ts`) multiplies `implement`'s runs alone, and the cold reviewer's and a judge's calls are outside it; `runtime.limits.usd` is optional. Say that the ceiling bounds when new work stops, not the day's total, and that an operator who wants a number sums `runtime.limits.usd` over every dispatching step for one pass and multiplies by the slots in flight. That is the price of never killing a pass.

6. **Per pass vs shared.**

   | Per pass, already | Where |
   |---|---|
   | Worktree | `~/.lingtai/worktrees/<project>/<runId>` (`packages/conductor/src/run-log.ts:41`) |
   | Branch | `agent/<issue>` |
   | Run log | `runLogPath`, `run-log.ts:56` |
   | Test store | a SQLite file in a directory made per vitest run by `packages/event-store/test-support/teardown.ts`, only while no `LINGTAI_TEST_DATABASE_URL` is set |

   - **Test store, Postgres case:** with `LINGTAI_TEST_DATABASE_URL` set, `setup()` makes no store, the suites share that database, and one suite's teardown deletes another's `esctest*` events. At N > 1 a pass runs with no URL set or with a database of its own.
   - **Ports:** none are assigned. A test that binds a fixed port is a defect at N > 1, and the resources child audits for it.
   - **Shared:**
     - the event store
     - the lock
     - the beacon
     - the projector
     - the GitHub App token
     - the runtime's account and quota
     - the recipe file
     - the bare mirror: its writes (fetch, `worktree add`/`remove`) are taken one at a time in the conductor, the same in-memory ordering as point 3, because concurrent fetches into one repository can fail to lock a ref.

7. **#449's inventory.** One table: what stops, where it is today, *per project* or *stays installation-wide*, and how a person lifts it.

   | Stop | Where today | Becomes | Lifted by |
   |---|---|---|---|
   | A person's pause | `CONTROL_STREAM`, `packages/domain/src/control.ts:18` | Per project: `ConductorPaused` gains an optional `project`; absent means installation-wide | `lingtai resume [project]` |
   | #405's tier-refused pause | `conduct.ts:859–884` | Per project | Fixing the setup, then a restart |
   | The pause after a run that never started | `packages/conductor/src/never-started.ts`, 0108 §11 | Stays installation-wide: account-wide, the 0031 §5 precedent | Itself, at `until` |
   | The daily ceiling | point 5 | Stays installation-wide | Midnight, or raising the figure |
   | Shutdown / drain | 0102 §8 | Stays installation-wide | `lingtai resume` |
   | The lock | 0102 §4 | Stays installation-wide | — |
   | *One pass at a time* | `work-loop.ts:35` | Per project, as slots | — |
   | A refused recipe | `stage: 'recipe'`, `conduct.ts:664/682/713` | Already per project | — |
   | A missing environment | `env`, `schedule.ts:118`, `:255` | Already per project | — |
   | No GitHub App | `projectsForPass`, `apps/cli/src/conduct.ts:378`, #355 | Stays installation-wide: one App per machine, 0114 | — |
   | A red base | No such check exists today | Say so; if one is added, it is per project | — |

   #449 builds these later. Record the classification, not the build.

## Checks

- Docs only.
- `pnpm fmt:check` (`package.json:17`) and `pnpm lint` (oxlint) scan TypeScript only, so they pass either way. The check that actually reads the README edit is `pnpm test`, through `apps/site/unit/docs.test.ts`.
- Nothing here needs `pnpm test:integration`.
