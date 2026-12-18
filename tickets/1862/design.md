---
seeds: [landing, lib]
---

# #1862 — the `landing` seed: shape

## Where it goes

- `e2e/seeds/landing/{SEED.md, make.ts, taken.ts}`. Copy `attempt/`'s layout (`attempt/make.ts:1-17`, `attempt/taken.ts`).
- The events go in `e2e/seeds/lib/attempt.ts`, next to `attemptEvents`, as a pure `landingEvents(...)`. That is why `lib` is in the frontmatter.
- The seed function goes in `lib/seeds.ts`.
- `landingArgs` (`--project`, `--ticket`) goes in `lib/args.ts`.
- `landingTaken` goes in `lib/taken.ts`.
- `HEAD` and `BASE` (`attempt.ts:17-18`) become exports. The merge rows must be about the same `onSha` the review row judged.

## What a real landing writes, and so what the seed writes

A landing is written to three streams. `packages/daemon/src/owed-landings.ts:4-5` says so: *"A landing is three appends in two places: `IntegrationAttempted`, the push and `IntegrationSucceeded` on the lane (`integrate`), then `TicketLanded` on the ticket"*. The pass's own steps are the third place. The seed writes all three:

1. **The `pass-` stream named by the claim's `runId`** (`seeds.ts:117-118`). It continues from where `attempt --until review` left it, which is a `StepStarted{proposed}` that was never ended (`attempt.ts:107-109`):
   - **`StepEnded{proposed, actions: []}`.** `proposed: []` declares nothing, so `nextOf` answers `Advance` (`attempt-next.ts:243`) and no `ProposalRouted` is written. `conduct.ts:7203-7204` says why: *"a pass that sailed through decided nothing"*.
   - **`StepStarted{merge, round: 0}`.**
   - **`StepEnded{merge}`** with one action (below), then **`RunFinished{exitCode: 0, turns: 0, durationMs: 0}`**, the attempt's receipt.
   - The action:
     - `plugin: 'merge'`. The plugin is the action's `kind` (`step-outcome.ts:85`), and the merge action's kind is `'merge'` (`merge-action.ts:113`).
     - `name: DEFAULT_ACTION.merge`, which is `'land the branch'`, imported from `@lingtai/recipe/defaults` (`defaults.ts:13-18`). This is the name `conduct.ts:5795` builds the default lane under.
     - `yields: 'merge'`, `onSha: HEAD`, and `evidence: 'merged as <first 7 of the merge commit>'` (`merge-action.ts:122`).
     - `result: { _tag: 'Completed', integration: { _tag: 'Integrated', mergeSha } }` (`action.ts:322-328`, `action.ts:83`).

   This `StepEnded` ends the *step*, not the attempt. The reducer clears `step` when the open step ends (`attempt.ts:891`) and an `Integrated` merge is the only way `nextOf` answers `Landed` (`attempt-next.ts:215-221`), but `lifecycle.status` stays `running` and `receipt` stays `null` until a `RunFinished` (`attempt.ts:659`), which is what `outcomeOf` reads (`task.ts:1807`) and what `totalsOf` counts as in flight. So the seed's last pass row is `RunFinished`.

   **It also keeps the task page from drawing a fault.** On a landed ending, a step that has a planned action and recorded nothing is drawn `never-ran` (`progress.ts:345`). The seed writes no `StepsResolved`, and the task page passes no plan once the ticket has landed (`task.ts:2296-2299` only reads the plan for `running`/`blocked`). So `merge`'s plan is its default, `[DEFAULT_ACTION.merge]` (`plannedAt`, `defaults.ts:24-28`). Leave the merge row out and the page shows the landed ticket with `merge` in the fail colour.

2. **The lane, `integrationStream(project, base)`** (`streams.ts:182`):
   - `IntegrationAttempted{ticketId, branch: 'agent/<n>', headSha: HEAD}`.
   - `IntegrationSucceeded{ticketId, branch, base, mergeCommit, draft: false}` (`events.ts:1776`, `events.ts:1792-1804`).

   **Both, or neither, and the seed writes both.** With an `IntegrationAttempted` and no terminal, `landingsInFlight` reports the ticket as pending for ever (`project/src/pr.ts:899-901`). With both, and a matching `TicketLanded.mergeCommit`, the ticket is neither in flight (`pr.ts:903`) nor owed (`owed-landings.ts`: *"Owed is `landingsInFlight`'s own test"*).

   **`draft: false`, because the ticket's Edges keep the draft out.** It is the field recovery reads to decide whether to join the draft (`events.ts:1797-1802`).

3. **The ticket stream: `landTicketEffect(ticketStream(p, n), { mergeCommit, base, draft: null })`.** Call the conductor's own function, as `prHistory` does at `seeds.ts:207-211`. `draft: null` writes the ticket's stream only (`commands.ts:922-924`).

**The ticket's *Watch out* asks what ends the attempt after `TicketLanded`. Under this recipe, nothing on the ticket stream does.**

- **No `EndActionsResolved`.** `endPlan` is whatever `resolveEndActions` gives. That is `[]` when the recipe declares no `end:` actions (`end-step.ts:113`, *"Nothing declared is not this point's business"*), and `recipeFor` (`seeds.ts:49-56`) declares none.
- **No `TicketReleased`.** Merged work is never released (`conduct.ts:2303-2305`: *"Merged work is never released, whatever the reason"*). A landed ticket keeps its claim with `ended: null` (`ticket.ts:184`).

So the ticket stream gets `TicketLanded` alone. Adding a release would itself be the *"state no real landing has"*.

The log is what settles this. On a real landed ticket in a team project with no `end:`, the stream holds no `EndActionsResolved` and no `TicketReleased` after its `TicketLanded`. The pass stream's last rows are `StepEnded{proposed}`, `StepStarted{merge}`, `StepEnded{merge}` and `RunFinished`; the merge action's `result.integration._tag` is `Integrated`. If a real stream shows a `ProposalRouted` between `proposed` and `merge` on a clean landing, copy it.

## Fixed values

- `base`: `'lingtai-base'`, which is `recipeFor`'s `branch.personal` (`seeds.ts:51`). A team landing lands on `branch.personal`.
- `mergeCommit`: a constant 40-character sha, like `BASE` and `HEAD` (for example `'2'.repeat(40)`).

## Order and atomicity

1. Read the ticket and the pass stream.
2. Refuse, or carry on.
3. Write the pass rows and the lane rows in **one `store.appendAll`**. Pass each stream's current length as its expected version: the lane's version is `0` on a fresh home, and the pass stream's is the number of rows the `attempt` seed left.
4. Call `landTicketEffect`.

This follows the conductor: the pass and the lane are recorded before `TicketLanded` (`conduct.ts:7366-7380` runs after the walk returns). A process that dies between steps 3 and 4 leaves an owed landing. That is the shape a real crash leaves, and nothing more is done about it here: seeds are not idempotent, and a rerun refuses (below).

## Refusals

Read the claim with `claimOf` (`seeds.ts:82-91`). Then:

- **The pass stream is not waiting at `proposed` with `review` accepted.** That covers anything `attempt --until review` did not make: an empty stream, an earlier `--until`, a `--red`, or a pass already past `proposed`. Refuse with `NeedsFirst`, so the exit is 2 (`main.ts:89`). The message names `attempt --until review`.
- **The ticket already reduces to `lifecycle.status === 'landed'`** (`ticket.ts:837-845`). Refuse by name with *"already landed"* (exit 1) before anything is appended.

## The `attempt` seed's `taken-if` must accept a landed attempt

The seed loop pre-checks every seed in the chain from the root down and runs any seed whose check fails (`verify/src/seed-loop.ts:545-563`). Once `landing` has run, `attemptTaken` for `--until review` fails, because it requires the last row to be `StepStarted{proposed}` (`taken.ts:73-75`). So a second line on the same environment that chains through `attempt` would run `attempt` again, and its append at version 0 fails.

Fix it in `attemptTaken`:

- An `--until` history whose ended steps start with `want.ended`, and whose remaining rows are exactly the landing's tail (`proposed` ended, `merge` begun and ended, `RunFinished`), answers *taken*. Make it say *"…; landed"*.
- Nothing else in its rules changes.

Unit-test both readings.

## `landingTaken`

Answer *taken* only when all of these hold:

- the ticket reduces to `landed` with the fixed `mergeCommit`;
- the claim's pass stream reduces to `lifecycle.status === 'finished'` (a receipt), and its last `StepEnded` is the `merge` whose integration is `Integrated`;
- the lane holds the `IntegrationSucceeded` for this ticket.

Each failed condition is one line naming what is missing, as the other checks do (`taken.ts:1-3`).

## Unit tests (`e2e/unit/seeds.test.ts`, memory store as at `:30`)

- **Through the chain.** `project` → `ticket` → `attempt --until review` → `landing`, then check:
  - `reduceTicket` gives `landed`;
  - the attempt reducer's `step` is `null`, `lifecycle.status` is `finished` with a non-null `receipt`, and `merge:land the branch` is `passed`;
  - `landingsInFlight(p, 'lingtai-base', store)` is `[]`;
  - the ticket stream's last event is `TicketLanded`, with no `TicketReleased` and no `EndActionsResolved`.
- **Refusals.** `landing` after `--until build`, and after `--red build`, refuses with `NeedsFirst` and writes nothing. A second `landing` refuses with *already landed*.
- **`taken`.** `landingTaken` is not taken before and taken after; `attemptTaken --until review` is still taken after `landing`.
- **SEED.md.** The existing *"has a SEED.md the reader accepts in each seed directory"* (`:246`) covers the new directory without a change.

The task page drawing the ticket as landed is checked by the acceptance run, not by `pnpm test`. The unit claims that stand in for it are the `landed` lifecycle (which `task.ts:2309` reads as `standing.state === 'landed'`) and the recorded merge action that keeps `progress.ts:345` from drawing `never-ran`.

## SEED.md

- `needs: [attempt]`, with params `project` and `ticket`.
- A `taken-if:` that names both params, so the loop treats it as a pre-check (`seed-loop.ts:549-551`).
- Prose, in the house style of `attempt/SEED.md`, covering:
  - what is appended, and on which three streams;
  - that no draft PR is made, which is `pr-history`'s job;
  - the two refusals and their exit codes;
  - not idempotent.
