# Design note for #1685: make `--keep` optional on `lingtai verify run`

## The flag

Make the change the ticket names at `apps/cli/src/cli.ts:1563`: `keep: Flag.Boolean('keep').pipe(Flag.withDefault(false))`. It then matches `json`/`noColor` at `:24-25` and `startFlags` at `:1201-1203`. Leave everything else in the handler as it is.

## The decision: how a parser test reaches `verifyRun`

There is a trap here. The `verify run` handler loads `verifyRun` itself, with a dynamic import inside the handler (`cli.ts:1571`: `const { verifyRun } = yield* lift(() => import('./verify.ts'))`). Nothing in the command can be swapped for a test. A test that runs the real argv would therefore run the real `verifyRun`, which would read the script and start Chromium. It would not record what it was handed.

This file already has a way for argv tests to observe what a command receives: the `Runners` seam.
- `export interface Runners` (`cli.ts:636`) lists one entry per command whose work is injected.
- `liveRunners` (`:647`) does the dynamic import for each entry.
- `cli(argv, deps)` merges `deps` over `liveRunners` (`:1762-1769`, `runners = { ...liveRunners, ...deps }`).
- `apps/cli/unit/five-commands-cli.test.ts` drives it through `runCli` (`apps/cli/test/cli.ts`), using a `recording<T>()` runner. Its header says: *"what reaches each runner, and what a refusal says"*.

**Use that seam. Do not use `vi.mock('../src/verify.ts')`.** Concretely:

- Add `verify: (options: VerifyOptions) => Effect.Effect<number, unknown>` to `Runners`. Use `import type { VerifyOptions } from './verify.ts'` so `verify.ts` is still loaded only on demand.
- Move the dynamic import and the `verifyRun(options)` call into `liveRunners.verify`.
- Have `verifyRunCommand`'s handler build the same `VerifyOptions` object it builds today (`:1572-1580`) and pass it to `runners.verify(...)` inside `daemonHandler`. Nothing else in the handler changes.
- Add no `async` and no `Effect.run*` to `src/`. The only promise is the existing one in `test/cli.ts`, so the ratchet stays where it is.

## The test

Put the test in a new file, `apps/cli/unit/verify-run-cli.test.ts`. Copy `five-commands-cli.test.ts`'s `capture` and `recording` helpers, and set `NO_COLOR` as that file does.

- **Recorded runs:** pass `{ verify: r.run }`. Assert the whole `VerifyOptions` objects that `r.seen` received, not only `keep`. That makes the absent flags visible as `null`, and shows a mapping slip in the same test. Cover:
  - `verify run s.md --base http://x` gives `keep: false`, `env: null`, exit 0.
  - `verify run s.md --env web` gives `keep: false`.
  - `verify run s.md --env web --keep` gives `keep: true`.
  - `--keep=false` gives `keep: false`, which keeps the ticket's workaround edge true.
- **The refusal:** run `verify run /nonexistent.md --base http://x --keep` with **no** `verify` override, so the real `verifyRun` runs. Assert exit 2 and that stderr contains `--project and --keep are for --env`. This is unit-safe: the refusal at `verify.ts:397-399` returns before any IO. `readFile` is at `:410` and `environmentFromRecipe` at `:403`, both after it. `liveWorld.err` is `console.error` (`verify.ts:57`), which `capture` intercepts. The exit code comes back through `daemonHandler` → `exitWith` (`cli.ts:1189`).

`verify-env.test.ts` stays as it is. It covers `verifyRun`'s own refusals, and this new file covers the parser in front of it.

## Checks

All of this is unit level. `pnpm typecheck` and `HOME=/nonexistent pnpm test` cover it, and nothing here depends on `pnpm test:integration`.
