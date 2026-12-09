## Design note: #1537, `lingtai add <a directory>` names the `--local` command

### Where it goes

All of the change goes in `addFlowEffect`, in the gap between the two-projects refusal (`apps/cli/src/add.ts:181–188`) and the line that turns the positional into `flags['github']` (`add.ts:190–192`). In order:

1. **Slug test first, as a pure test.** If `slugRepo(positional)` (`add.ts:554–559`, which catches `parseSlug`'s throw and returns `null`) is not `null`, fall through to today's code without running anything else. So `owner/repo`, a URL, and an `a/b` that is also `./a/b` all reach GitHub as now, and `exists` is never called. That is what the "never calls `exists`" test checks.
2. **Only when `slugRepo` is `null`:** `yield* world.isDirectory(…)`, with its failure recovered to `false` (`Effect.orElseSucceed(() => false)`). A failed probe then lands on the original refusal and never on the hint.
3. On `true`, call `world.error(…)` with the line the ticket gives, built as `` `${positional} is a directory — for a local project run lingtai add --local ${shellWord(positional)}` `` (`shellWord` is exported at `next-steps.ts:32`), and `return 1`. Nothing has been written yet at this point: the first write on any branch comes after this line.
4. On `false`, fall through. `githubProjectEffect` then gives the `"…" is not owner/repo` refusal as today.

Print the path exactly as the person gave it, not resolved. The shell has already expanded `~`, and a bare relative name like `comic-solo` is statted against the process's cwd, which is the same directory `--local comic-solo` would be resolved from.

### The decision the ticket does not make: `exists` is not evidence of a directory

`world.project.exists` is documented as *"Whether a path exists"* (`first-project.ts:145–146`), and its live form `pathExistsEffect` answers `true` for a regular file and, deliberately, for `EACCES` (`first-project.ts:121–124`: *"A directory that cannot be reached (EACCES on a parent) exists — it is git's to say why it cannot be read"*). Neither is evidence that the path is a directory, and the ticket says a probe that cannot look gives no hint, never a guess.

So the probe is a separate member of the add world, `isDirectory` (`AddWorld`, `add.ts`), live form `directoryExistsEffect` in `first-project.ts`: `stat` and `isDirectory()`, and **every failure — `EACCES`, `ENOENT`, `ENOTDIR` — is `false`**. `pathExistsEffect` is untouched, so every other caller of `exists` behaves as before. The member is optional; a world without it gives no hint.

### Permission denied

`lingtai add /restricted/missing` under a parent that denies traversal: `stat` fails with `EACCES`, `directoryExistsEffect` answers `false`, and the refusal is the original `is not owner/repo`. A probe that fails as an Effect is recovered to `false` the same way. The unit tests model both, with an `exists` that answers `true` for everything to show it is never consulted.

### What it touches and what it doesn't

- **The ratchet.** Nothing new is `async`, and there is no `Effect.run*`: it is a `yield*` inside the existing `Effect.fn` (`add.ts:172`), and the probe is `Effect.tryPromise`. `effect-ratchet.baseline.json` must not move.
- **`--json`.** `lingtai add` does not accept `--json` (`addOptions` has no such flag; `lingtai add . --json` answers `Unrecognized flag: --json`), and `liveAddWorld.error` only prints to stderr. The refusal goes through `world.error`, like the two-projects refusal at `add.ts:183`; there is no error document for it, and this change adds none.
- **Tests.** Only `apps/cli/unit/add.test.ts`, on fake worlds. Nothing here needs `pnpm test:integration`. The live `stat` itself is not exercised by a unit test.
- **ADRs.** None is contradicted. Refusing rather than switching to `--local` follows #394's rule that a positional means GitHub in `add`.
