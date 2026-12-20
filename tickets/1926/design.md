## The shape of #1926

### Decision 1: one helper that times a step, in `packages/verify`, kept off the process

The first Done-when item asks for a unit test of `startEnvironment` with a fake environment. `startEnvironment` has no seam where a fake can go:

- `setup` goes through `runStep` → `runGrouped`, which calls `spawn` (`packages/verify/src/environment.ts:403`).
- The only tests that drive `startEnvironment` itself are in `packages/verify/integration/environment.test.ts`.
- The unit tests that mention `startEnvironment` (`apps/cli/unit/seed-run.test.ts`, `verify-seed.test.ts`, `verify-machine.test.ts`, `verify-init.test.ts`) all swap in a fake through `parts.startEnvironment`.

By 0060 §1 a spawned `sh` is a process, so a test that runs a real `setup` is integration. That half takes 803 s, so it cannot be checked inside a pass.

So the line-saying goes into one small exported function in `packages/verify`. Roughly:

```
announced(what: string, run: Effect<A, E>, say: (line) => void, now: () => number): Effect<A, E>
```

- It calls `say` with the "before" line.
- It runs `run`.
- When `run` succeeds, it calls `say(`${what} done in ${elapsed}`)`.

It touches no process and no clock of its own. The unit test passes a fake `Effect` and a stepping `now`. **That test is the unit-level claim standing in for the first Done-when item.** Give the function this name or a better one.

`startEnvironment` wraps the `setup` line at `environment.ts:542` in it:
- `say` is `note` (`:505`).
- `now` is `Date.now`. `environment.ts` already reads the wall clock directly at `:654`, `:666` and `:722`.
- The "before" line is `setup: <expanded command>`. Print the expanded command, so `{run:dir}` shows as the real path, the same text `runStep` runs.

`prepare` (`apps/cli/src/seed-branch-live.ts:218-264`) uses the same helper around each `commandEffect`. Its "before" line stays the existing `$ ${a.run}` (`:242`), and its done line is `<label> done in <t>`, with `label` as at `:236`.

Optionally, the existing `packages/verify/integration/environment.test.ts` can also assert the two lines (it collects `log` at `:61`). Nothing checks that before the merge, so the green has to come from the unit test.

**Elapsed format:** do not use `formatDuration` (`packages/recipe/src/duration.ts:35`). It is for durations set in config ("Whole units only, largest that divides exactly"), so 241337 ms would print as `241337ms`. Write a local formatter:
- `12.3s` below a minute;
- `4m 01s` from a minute up.

`doctor.ts:4784`'s `seconds()` is private to the CLI, and `packages/verify` cannot import it.

### Decision 2: `prepare` gets a second channel, not a filter on the line text

Pip's output is free text, so `seed run` cannot tell `prepare`'s own lines from the install's output by a prefix. Give the signature an optional fourth parameter, `say?: (line: string) => void`. The type appears in two places:
- `apps/cli/src/seed-branch.ts:127`
- `SeedParts.prepare` at `apps/cli/src/verify-seed.ts:104`

Inside `prepare`:
- every line still goes to `log`, exactly as today;
- the `$ <command>` line and the done line **also** go to `say` when it is given.

The callers:
- **`seed run`** (`verify-seed.ts:644`) passes `log` = `envLog.push`, as today, and `say` = `world.err`. Output stays in `environment.log` only, and the two lines per action reach the terminal.
- **`verify run`** (`verify-run.ts:187`) passes `run.log` and **no `say`**. `run.log` already prints every unbracketed line (`verify.ts:373-376`), so `$ …` and the new done line show once each, and the install output stays as it is (the ticket's Watch out). Passing `say` there would print both lines twice.

### Decided edges

- **A failed or interrupted step prints no done line.** The helper says it only on success. A failure is said once, by the existing `environment failure: <step> — …` line (`verify-seed.ts:650-653`), and an interruption keeps its existing message. Add one unit test of the helper with a failing `run`: the "before" line, no done line, and the same failure comes back.
- **Seed `write` changes only in its echo.** `tryIn`'s `verifySeed` collects every `world.err` line into `lines` (`seed-branch-live.ts:281-288`). `seed-branch.ts:712` echoes them indented, so `  setup: …` and `  setup done in …` appear there.
  - The verdict reads `lines.find((l) => l.startsWith('did not take'))` (`:743`) and the refusal reads `l.includes(`the seed ${name} is refused: `)` (`:729`). The `setup: ` prefix keeps the new lines out of both.
  - `tryIn` passes `realSeedParts` and no `prepare`, so no `$` line appears there.
  - Pin it with a `seed-branch` unit test: a fake `verify` whose `lines` start with a `setup:` line still yields the same note.
- **`--here`:** `prepare` is absent there, so it is unchanged; the `setup` lines still come from `startEnvironment`.
- **Unit tests that compare `seed run`'s or `verify run`'s exact stderr:** they use fake `startEnvironment`s, so they gain lines only where the fake `prepare` now gets a `say`. Update those assertions; do not loosen them.
- **No new `async` and no `Effect.run*`:** the helper is an `Effect` combinator, so `effect-ratchet.baseline.json` does not move.
