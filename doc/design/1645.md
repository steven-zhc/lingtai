# #1645 — design

## Where it goes

- **`e2e/` becomes a workspace package, `@lingtai/e2e`.** Add `e2e` to `pnpm-workspace.yaml` and give the package a `package.json` with a `typecheck` script, plus a `tsconfig.json` that extends `tsconfig.base.json`. Without this nothing resolves. The seed is spawned as `sh -c '<abs path> "$@"' sh <name> <json>` (`apps/cli/src/verify.ts:62-66`), which makes it a bare executable. There is no `node_modules/@lingtai` at the root, and the workspace today is only `packages/*` and `apps/*` (`pnpm-workspace.yaml:1-3`). That gap is why 022 copied its seed into `apps/board` before running it (`doc/experiments/022/env.sh:9`: `cp … seed.ts "$TREE/apps/board/e2e-seed.ts"`). Being a package is also what puts `e2e/` under `pnpm typecheck` (`pnpm -r --if-present typecheck`, `package.json:15`). The lockfile changes with it.
- **Widen the unit project's include** in `vitest.config.ts:72` to add `'e2e/unit/**/*.test.ts'`. Today it is `'{apps,packages}/*/unit/**/*.test.ts?(x)'`, so a test under `e2e/` would never run, and the Done-when's `pnpm test` would pass without having asserted anything about it.
- **Files:**
  - `e2e/env/seed/seeds.ts`: the named seeds. Each is `(args, store: EventStore) => Effect<void, Error>`, with the store passed in.
  - `e2e/env/seed/index.ts`: the entry. Starts with `#!/usr/bin/env node` and is committed with mode 755, because the recipe says the seed "must be executable" (`doc/reference.md:342`).
  - `e2e/env/init.ts`: behind a root script, `"e2e:init": "node e2e/env/init.ts"`.
  - `e2e/unit/`.
  - `e2e/example.md`, `e2e/tickets/1547.md`.
  - The `verify:` example in `doc/reference.md` §*where a script runs*. Today that section has only the key table (`doc/reference.md:336-351`) and no block.

## The decision the ticket leaves open: what "through the record functions" means for #1547's history

The record functions are in **`@lingtai/project`** (`packages/project/src/pr.ts`), not in `@lingtai/domain`. Two facts there decide the shape.

1. **A record function that refuses answers `false` and writes nothing.** It does not fail. `recordPrMerged` and `recordPrInProgress` return the transition's `appended` (`pr.ts:797-803`, `pr.ts:459-475`), and `closeAndHandBack` returns `false` when the transition is `null` (`pr.ts:822-823`). So **every call in a seed must turn `false` (or a `refused` answer) into a failure**, naming the seed, the call and the PR number. The process then exits non-zero, and verify reports it as `SeedFailed` (`verify.ts:83`). Otherwise a seed that hit a guard exits 0, and the script goes red on the page for a reason it cannot see.
2. **022's chain, ported call for call, is refused at the close.** `closedTransition` requires a host number: `if (!isOpen(state) || state.status === 'requested' || state.host === null) return null`. Its comment says *"Only the code host can say so, so a PR with no host number cannot be"* (`packages/domain/src/pr.ts:1318-1324`). 022 never opened the PR on a host. The seed therefore has to walk the path the conductor walks. For each PR `n`, in number order:

   1. **A landed ticket joins the draft:** `landTicketEffect(ticketStream(p, issue), { mergeCommit, base: 'lingtai-base', draft: { project: p } }, store)`, exported as `@lingtai/conductor/ticket` (`packages/conductor/package.json:8`). It writes `TicketLanded` and `draftBatchFor`'s batch in one `appendAll` (`packages/conductor/src/ticket/commands.ts:908-918`, *"With `draft`, the landing also joins the draft (ADR 0131 §1)"*). This is preferred over writing `draftBatchFor`'s batches alone. That function says its batches are *"not an append: the caller writes them with the ticket's own"* (`pr.ts:233-235`), so writing them without a landing would be 022's mistake again, one level down. The ticket's stream holds only `TicketLanded`: no discovery and no title, so the draft lists it as `#<issue>` (`pr.ts:927`, *"`#<issue>` where it has none"*). Give the frozen tickets in step 3 the same `#<issue>` titles so the two places agree. No use case in #1547 reads a ticket's own page, and `e2e/example.md` must say so: a script that needs a ticket's lifecycle needs a new seed.
   2. `requestPrSubmit(p, 'team', 'github', 'human:seed', store)` must answer `requested` (`pr.ts:381`).
   3. `recordPrInProgress(p, n, { branch, main, frozenSha, prBranch, tickets }, store)` must answer `true` (`pr.ts:459`). It is accepted only from `requested` (`domain/src/pr.ts:906`).
   4. `recordPrDraftOpened(p, n, { number: n, nodeId, url, found: 'opened' }, store)` must answer `true` (`pr.ts:558`). It gives the PR its host number (`ProjectPrHosted`, `pr.ts:571`).
   5. Then either `recordPrMerged(p, n, { how: 'host', headSha, mergeSha }, store)` or `recordPrClosed(p, n, { headSha }, store)`. The close hands the tickets back to the next draft in the same `appendAll` (`pr.ts:812-834`). That hand-back is the *"back in the draft"* line UC1 checks, and it is exactly what 022's raw append left out.

   Project registration goes through `registerProject(p, { owner: null, base: 'main', configHash: 'seed', fromSha: 'seed' }, { store })` (`packages/project/src/commands.ts:127`). Like 022 (`seed.ts:30-35`), it also writes `{LINGTAI_HOME}/<project>/recipe.yml` with `mode: team`. Writing that file is not an event, and no record function covers it.

   If a guard I have not read refuses one of these steps on the board's page path (for example, `mergedTransition` needing a step `PrInProgress` has not yet recorded), the fix is to add the record call the conductor would make before it. Never fall back to an append. The unit test below is where that shows up.

Seed names are for what they make (ticket, Edges): `project` and `prHistory { project, merged?: number[], closed?: number[] }`, as in 022, so `e2e/tickets/1547.md` keeps 022's `given:` lines unchanged (`doc/experiments/022/1547.md:4,15`).

## The entry and the home

- **`index.ts` checks `LINGTAI_HOME` before it loads the store.** The store is imported dynamically, after the check. If the variable is unset, the home resolves to `join(HOME, '.lingtai')` (`packages/env/src/index.ts:1285`), which is the operator's own log. Exit 2 with *"LINGTAI_HOME is not set; the seed never writes ~/.lingtai"*. Put the decision in a pure exported function (`homeOf(env): string | Refusal`) so a unit test can hold it. Spawning the entry from a test would be an OS process and belong to the integration half (0060 §1, `vitest.config.ts:7-12`).
- **An unknown name** exits 2 with `no seed named X; have project, prHistory`. Take that list from `Object.keys` of the seeds table, the same way 022 did (`seed.ts:73-77`), so `e2e/example.md`'s list and the refusal cannot disagree. A unit test pins that the two lists are equal.
- **`Effect.runPromise` runs once**, at the bottom of `index.ts`, the host's edge (0101 §6). `e2e` is not on the ratchet's package list (`packages/domain/unit/effect-ratchet.test.ts:38-51`), and no line should be added for it. The seeds are Effects anyway.
- **`e2e:init`** refuses without `LINGTAI_HOME` for the same reason. It also refuses if `{LINGTAI_HOME}/config.yml` already exists, so a stray run never overwrites a real home. Otherwise it writes `database:\n  store: sqlite\n`, which is all 022's home was (`doc/experiments/022/env.sh:8`).

## The environment block (`doc/reference.md` and `e2e/example.md`)

- `env`:
  - `LINGTAI_HOME: '{tmp}/home'`
  - `LINGTAI_BOARD_PORT: '{port}'`
  - `LINGTAI_BOARD_HOST: 127.0.0.1`
  - `NEXT_TELEMETRY_DISABLED: '1'`

  Each key starts with `LINGTAI_` and is a one-off value, which is allowed. A value that reads `$LINGTAI_*` would be refused (`doc/reference.md:347-348`).
- `setup: pnpm e2e:init`
- `start: pnpm --filter @lingtai/board dev`, as in `env.sh:14`.
- `ready: http://127.0.0.1:{port}/`
- `seed: e2e/env/seed/index.ts`. The seed process gets the declared `env` (`verify.ts:223`, `processEnv`), so it sees the same `LINGTAI_HOME`.
- **`timeout: 180s`, not the default `120s`.** The board's first start on a fresh tree took 61 s (022, *Result*), and an attempt's worktree has no `.next`. The default leaves too little room.

## Edges, decided

- **Two runs at once:** each gets its own `{tmp}` and `{port}` (`doc/reference.md:345`), and so its own home. Nothing is shared.
- **A seed run twice on one project in a script:** the second `requestPrSubmit` is refused `nothing-landed` or `open-pr`, and the seed fails by name. That is intended. Seeds are not idempotent, and each use case seeds its own project, as 022's did.
- **A seed that dies halfway** leaves a partial log in a throwaway home that is removed with `{tmp}`. Nothing needs repairing.
- **The daemon is not started**, so the projections stand still. The PR page folds streams directly (022 finding 8: *"it needs no projection rebuild"*). `e2e/example.md` says that a page reading `task_view` will not see a seed, and that such a use case has to say so in its `given:`.

## What can be checked inside the pass

`lingtai verify run e2e/tickets/1547.md --env web` needs `next dev`, Playwright and `claude -p`. It is the operator's check by hand, so nothing in the pass can run it. The unit-level claim that stands in for it, in `e2e/unit/seeds.test.ts`, runs against `createMemoryEventStore()` from `@lingtai/event-store/memory`:

- `prHistory { project: 'demo', merged: [1], closed: [2] }` succeeds.
- `listPrs` then reads PR 1 `merged` and PR 2 `closed`.
- `readDraft` holds PR 2's ticket, handed back.

That last line is the one 022's seed got wrong. If any guard on the chain refuses, this test is what goes red. The SQLite store itself is touched only by the integration half, which nobody runs inside a ticket.

`pnpm lint` scans the whole repository, so `e2e/**/*.ts` comes under `.oxlintrc.json`'s `typescript/await-thenable`. Writing the seeds as Effects is what keeps that rule from firing.
