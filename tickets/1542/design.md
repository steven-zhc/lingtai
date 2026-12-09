# #1542: design note

## Where each piece goes

**1. The list of PR walks lives in `makePrHandlers`, and `servePr` writes to it.** The ticket says "the PR handlers record which PRs `servePr` is walking". The recording has to happen inside `servePr` and not in `serve`, for two reasons:
- `resume` reaches `servePr` through `servePendingPrs` (`pr.ts:1103`).
- `serve` sends a ticket's event to `servePendingPrs` too (`pr.ts:1447`).

The shape:
- `makePrHandlers` (`pr.ts:1424`) holds a `Map` keyed `project#n` and passes it into the ports it builds, as an optional `PrPorts` member (e.g. `walking`). It goes beside `bounded(raw, readMs)` (`pr.ts:1429`), which spreads `...ports` (`pr.ts:1139`), so the member survives.
- `servePr` adds the entry **inside** `permitOf(project).withPermits(1)` (`pr.ts:1068`) and removes it with `Effect.ensuring`. A `servePr` still queued on the permit is not walking, so it is not named.
- If the port is absent, nothing is recorded.

**2. The read is a fourth handler, `walking()`.** It returns an `Effect` of `{ project, n, step | null }[]`:
- For each entry it calls `readPr`.
- It picks the step with a helper taken out of `walkPr:883`, `steps.find((s) => !state.steps.some((r) => r.step === s.name))`. `walkPr` and `walking()` both call that one function, so the drain names the step `walkPr` will run.
- A PR still `requested` is named `at freeze`, because `freezePr` runs first (`pr.ts:1072`).
- A PR whose walk is finished (it is in `mergePrBack`, `catchUpPersonal` or `pushDescription`) gets no `at …`.
- If `readPr` fails for one entry, that entry is named with *its step could not be read*.
- If the whole Effect fails, the sentence is the ticket's own: *a PR walk is in flight; which one could not be read*.

**3. The daemon keeps its own reference to the handlers.** Today the handlers are built inline at `daemon.ts:687` (`pr: makePrHandlers(livePrPorts(...))`):
- Bind them to a `const` first, then hand them to both `makeWorkLoop` and `daemonStopping`.
- `StoppingPorts` (`daemon.ts:205-221`) gains `prWalks: () => Effect<…>`. It sits beside `inFlight` and does not replace it. `inFlight` stays `task_view`'s `held()` (`control.ts:409-411`), because the ticket's *Watch out* forbids putting PRs into `held()`.
- The work loop's `pr` option type (`work-loop.ts:316`) does not change.

**4. The stop flag is the loop's own, and the loop exposes it.** `stopped` is a closure variable that `stop()` sets (`work-loop.ts:750`). `busy` is already exposed (`work-loop.ts:680-682`):
- Add `get stopping()` next to `busy`.
- The daemon builds the `PrPorts.stopping` port as `() => loop?.stopping ?? false`. `loop` is a `let` that is assigned after the handlers are built (`daemon.ts:681`), so it is read when the port is called, not when it is wired.
- Use the loop's flag, not `daemonStopping`'s `draining` (`daemon.ts:241`). Any caller of `loop.stop()` should honour it, not only the Ctrl+C path.
- The port is a plain function, so no Effect is counted against the ratchet.

**5. `servePr` checks the flag in three places, and `walkPr` checks it once.**
- **`walkPr`:** at the top of `for (;;)`, before `readPr` (`pr.ts:875-876`).
- **`servePr`, check 1:** first thing inside the permit. A walk queued behind a stopping one then does not start with `freezePr`. That append (`PrInProgress`) is the start of a walk.
- **`servePr`, check 2:** between `serveRetry` and `walkPr`.
- **`servePr`, check 3:** after `walkPr`, before `mergePrBack` (`pr.ts:1076`). Each of the three trailing calls is owed again by `servePendingPrs`'s filter (`mergeBackOwed`, `catchUpOwed`, `descriptionOwed`, `pr.ts:1103-1108`), so skipping them loses nothing.
- **`servePendingPrs`:** no change. Each later `servePr` returns at check 1 without reading anything.

## The two sentences come from one snapshot

`stopNow` is synchronous, and the second press must not wait for a read. So:
- **First press.** `drain` reads `inFlight` and `prWalks` once (`daemon.ts:286`) and keeps both in a `let`.
- **Second press and `--timeout`.** The second press (`daemon.ts:361`) and the `--timeout` sentence (`daemon.ts:320`) are built from that snapshot by one pure function, `whatStoppingLeaves(attempts, walks)`. It returns the cost clause, and `stopNow` prints it.
- **The cost clause.** For attempts it says the agent is left running and the next conductor kills it. For PR walks it says the step is cut off, done again from its start, and *if it had started an agent, that agent is left running and nothing stops it*. With both, it says both. With neither, it is just *stopping now*.
- **The muted line.** The first-press line *press ctrl-c again …, leaving its agent orphaned* (`daemon.ts:292`) uses the same function.

`--force` is left unchanged: `daemon.ts:741` and `lingtai shutdown --force` at `daemon.ts:994`. Neither is in the ticket's list, and the `onShutdown` force path runs no drain, so it has no snapshot. That is a follow-up.

## `WALL_LIMIT` becomes `wallLimit(filters)`

**The function.** It lives in `apps/cli/src/wall-limit.ts` and returns one clause per filter:
- A filter with `ok: true` gives `attemptCeiling(filter.limits)` (`filter.ts:585`, the same call the startup block uses).
- A filter with `ok: false` carries no `limits` (`filter.ts:118-175`). It gives the defaults computed today (`wall-limit.ts:24-29`), plus *its recipe could not be read*.
- Zero filters (no project registered, or `loadProjectsEffect` failed) give today's defaults sentence.

**The comment.** The module comment (`wall-limit.ts:7-10`) has to be rewritten. It says *"Not read from a recipe"*, which the ticket overturns. The paragraph about two commands and one sentence (`wall-limit.ts:19-22`) still holds and stays.

**Where each caller gets its filters:**

| Caller | Process | Where the filters come from |
|---|---|---|
| Ctrl+C (`daemon.ts:309`) | the daemon | `filters` from `daemon.ts:529`, passed in through a new `StoppingPorts.limits: string`. No read happens at drain time |
| `lingtai shutdown` (`daemon.ts:1006`) | a CLI process | `projectFiltersEffect(yield* loadProjectsEffect())`, as doctor already does in its own process (`doctor.ts:2537`) |
| `lingtai restart` (`restart.ts:1065`) | a CLI process | the same read, added to `RestartFacts` (`restart.ts:705-735`, `liveFacts` at `:737`) |
| `lingtai service` (`service.ts:1457`) | a CLI process | the same read, beside `holding` (`service.ts:615`) |

Each of the three CLI reads:
- is an Effect;
- is recovered to the defaults sentence on failure, the way `facts.inFlight()` is recovered at `restart.ts:1060`;
- is faked in that command's tests.

`projectFiltersEffect` has no error channel (`filter.ts:511-517`), because an unreadable recipe arrives as `ok: false`. Only the projects read can fail.

**The daemon's limits are from startup.** The daemon's clause uses the recipe as it was read when the daemon started. That is the same block `describeFilters` printed, and it is what "the filters the daemon already builds" means. A recipe edited later is not re-read for this sentence.

## The ADR

ADR 0102 is in `doc/decisions/`. The repo's rule for that directory is *"A decision that changes is an edit to its topic's ADR, not a new file beside it"* (CLAUDE.md, doc/README). So this is an edit to §8 (`0102-…md:96-107`), not a superseding file, and it is the edit the ticket's *Done when* asks for.

§8's title says *"the boundary is the attempt"*. Add one bullet saying three things:
- a PR walk is in flight too;
- the drain waits for its step in flight, not the whole walk;
- a PR agent left behind by a second signal or a `--timeout` is not killed.

The ADR's header line (`:1`) can stay.

## How it is checked

Everything is checkable at the unit level. Nothing here needs `pnpm test:integration`.

**`walkPr`, `servePr` and `walking()`.** Test them against the memory store with a fake step list:
- a `stopping` port that turns true after the first `PrStepDone`;
- `walking()` read while a fake step is blocked on a `Deferred`.

**What the log should show for a stop at a boundary.** Read the PR stream in the test:
- exactly one `PrStepDone` with `step` = the first step;
- no `PrWaiting` or `PrRestart` after it;
- the stream's state still `status: 'in-progress'`;
- after a second `servePr` with `stopping` false, the next `PrStepDone` names the second step.

**`apps/cli/unit/daemon-stopping.test.ts`.** It already builds a fake loop (`:38`). Add `prWalks` and `limits` fakes there, and assert on substrings, as the ticket's *Edges* asks.

**The ratchet.** `walking()`, the `ensuring` and the new reads are Effects. Adding them adds no `async` function and no `Effect.run*`, so the ratchet baseline does not move.
