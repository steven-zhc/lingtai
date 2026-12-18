---
seeds: [lib, project]
---

# #1851: where each `LINGTAI_*` name is set

## Where the names are read and set

There are three kinds of reader, and each needs its own treatment.

1. **`e2e/env/init.ts` and `e2e/env/reset.ts` start no process.** They read `process.env.LINGTAI_HOME` (`init.ts:5`, `reset.ts:8`) and only use it as a path. Rename the read to `E2E_HOME` and say the new name in the refusal message. Nothing gets set. Keep the guard inline: `reset.ts:17` says *"this script runs without the workspace's packages, as `e2e:init` does"*. A helper imported from `e2e/seeds/lib/seeds.ts` would load `@lingtai/conductor` and `@lingtai/project` (`seeds.ts:8-20`) into these scripts.

2. **`e2e/env/start.ts` spawns the processes that read the names.** Today it gives neither child an `env:` (`start.ts:17-23`), so both inherit everything. Give each spawn an explicit `env`, built by one pure function in a sibling module such as `e2e/env/child-env.ts`. That function takes the source environment and returns either a refusal or the environment for the children:
   - `LINGTAI_HOME` is set to `E2E_HOME`. This always overwrites an inherited value.
   - `LINGTAI_BOARD_PORT` and `LINGTAI_BOARD_HOST` are set from `E2E_BOARD_PORT` and `E2E_BOARD_HOST` when those are set. When they are not set, **delete** any inherited `LINGTAI_BOARD_*` from the child's environment. The board then falls back to the run home's `config.yml`, which `init.ts:16` writes with no `board:` key, and so to the defaults. An operator's own exported port must never decide where the e2e board binds.
   - Everything else passes through unchanged.

   The function goes in its own module because `start.ts` spawns at module scope, so importing `start.ts` from a test would start a board. A relative `.ts` import works under `node e2e/env/start.ts`, the same way the seeds import `../lib/*.ts`.

   Only `E2E_HOME` refuses when unset. The ticket's watch-out guards the home and nothing else. Today's recipe always declares the port, so making it required would add a refusal nobody asked for.

3. **The seeds start no child process, and that is the decision the ticket leaves implicit.** The ticket says the seed lib passes the names "to each CLI they spawn", but no seed spawns `lingtai`. `main()` loads the store in the same process (`e2e/seeds/lib/main.ts:75`, `await import('@lingtai/event-store')`). The comment at `main.ts:1-2` explains why the order matters: *"LINGTAI_HOME is checked first, and only then is the store loaded, because loading it opens the log under LINGTAI_HOME (unset, it falls back to the operator's own ~/.lingtai)"*. The store finds its home through `packages/env`: `stateDir` reads `from['LINGTAI_HOME'] ?? join(from['HOME'] ?? homedir(), '.lingtai')` (`packages/env/src/index.ts:1285`), and `machineFilePath` uses the same name (`:107`).

   So the seed lib has to set the name **on its own process**:
   - `homeOf` (`seeds.ts:265`) reads `env.E2E_HOME` and refuses by that name.
   - `main()` then assigns `process.env.LINGTAI_HOME = home` after the check and before the dynamic import at `:75`. This also unconditionally overwrites an inherited value.
   - `begin()` (`main.ts:49-59`) loads no store. It only needs `homeOf`.
   - `taken.ts` goes through `main()` (`lib/taken.ts:13`), so `taken-if:` is covered by the same path.

   The seeds never touch the board, so they set only `LINGTAI_HOME`. Do not add port or host reads that nothing uses.

   **The risk in this ordering:** `seeds.ts` imports `@lingtai/conductor/ticket` and `@lingtai/project` statically, so those load before the assignment. Today that is harmless because the inherited `LINGTAI_HOME` already equals the home. After this change it is safe only if no module reads `LINGTAI_HOME` when it loads. A grep for module-scope `stateDir` or `process.env` reads in `packages/event-store/src`, `packages/project/src` and `packages/conductor/src/ticket.ts` found none. Re-check this if the import list changes. The proof would be a seed run's `ProjectRegistered` event in `{E2E_HOME}/lingtai.db` and none in `~/.lingtai/lingtai.db`, and that only shows up in an acceptance run, not in `pnpm test`.

## What stands in for the integration check

`pnpm test:integration` and an acceptance run are out of reach inside a pass. These unit tests (`e2e/unit/` is in the unit project, `vitest.config.ts:79`) carry the claims instead:

- **`homeOf`** (`e2e/unit/seeds.test.ts:239-242`, rewritten):
  - `{}` is refused.
  - `{ E2E_HOME: '' }` is refused.
  - `{ E2E_HOME: '/t/home' }` returns `/t/home`.
  - **`{ LINGTAI_HOME: '/t/home' }` alone is refused.** This case is the watch-out, written as a test.
- **The child-env function**, which needs no spawn:
  - It refuses without `E2E_HOME`.
  - An inherited `LINGTAI_HOME: '/real'` comes back overwritten with `E2E_HOME`.
  - With `E2E_BOARD_PORT` unset, an inherited `LINGTAI_BOARD_PORT` is absent from the result.
  - An unrelated name such as `PATH` passes through unchanged.

None of these tests reads `$HOME`. `HOME=/nonexistent pnpm test` stays green.

Nothing at unit level covers the order inside `main()` (assignment before the store loads). Treat it as a review point: the assignment sits on the line directly before `:75`, and the `main.ts:1-2` comment is rewritten to name both names and say why the assignment has to come first.

## Prose that says the old name

- `e2e/seeds/project/SEED.md:13`: `LINGTAI_HOME` becomes `E2E_HOME`. The other three `SEED.md` files and every `taken-if:` line say neither name (`attempt/SEED.md:30`, `pr-history/SEED.md:21`, `project/SEED.md:17`, `ticket/SEED.md:22`), so they stay as they are.
- These doc comments name the old variable and should say `E2E_HOME`: `seeds.ts:29`, `seeds.ts:261`, `main.ts:62` and the `start.ts:4` header.
- `doc/design/zh/acceptance-guide.md:161-162` shows the recipe with the three `LINGTAI_*` keys. Its line `:175` says *"`LINGTAI_HOME` 作为**键**没问题"* ("`LINGTAI_HOME` is fine as a key"), and #1843 made that false. Change the example to the `E2E_*` keys and replace that sentence with the rule: the environment declares `E2E_*`, and the scripts set `LINGTAI_*` on what they start. Also update `:176`, which says `e2e:reset` requires `LINGTAI_HOME`.
- Leave `doc/design/zh/e2e-acceptance.md:215-246` alone. It is the design history from before #1644 and already uses names that no longer exist (`{tmp}`, `BOARD_PORT`).

## ADRs

Nothing here contradicts an accepted ADR. This change brings Lingtai's own environment into line with 0127 §15 rather than making an exception to it.
