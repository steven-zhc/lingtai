# #1679: a `verify/` directory whose age is unknown is kept and reported

The change goes in `findOldVerifyDirsEffect` (`packages/daemon/src/reconcile.ts:1080-1137`) and in one clause of doctor's `orphansRow` (`apps/cli/src/doctor.ts:2037`). It touches nothing else.

## The walk says "unknown", and the caller decides

`newestUnder` (`reconcile.ts:1098-1116`) returns a single number today, and `0` already means "nothing there, keep" (`:1124`: `if (newest === 0 || now - newest <= VERIFY_KEEP_MS) continue`). Do not fold "unreadable" into that number. Change the return to a union, for example `{ newest: number } | { unknown: string; err: unknown }`:

- When either `fs.readdir` (`:1106`) or `fs.lstat` (`:1103`, `:1110`) fails with anything but `ENOENT`, the walk stops and returns `unknown` with the path it failed on.
- Do not keep walking after that failure. Once one entry is unknown, the newest mtime of the whole tree is unknown, and nothing found later can make it known. This is the ticket's warning: skipping just that entry is the same mistake as reading it as mtime 0.
- `absent` (`:1088-1091`) stays as it is for `dirsIn`. Inside `newestUnder`, catch the non-`ENOENT` failure locally instead of letting `Effect.fail(err)` escape.

The ticket names `readdir`. I am including `lstat` on purpose, because an `lstat` that fails `EACCES` (for example on a parent dir without `x`) leaves the age just as unknown.

`ENOTDIR` stays a failure, meaning age unknown, even though the environment check treats it as absent (`reconcile.ts:780`). The ticket says `ENOENT` and nothing else. `isEnoent` (`:137`) is what the walk already uses.

## The finding

In the loop at `:1119-1134`, an `unknown` result pushes one finding and moves on to the next run:

- `stream: runId`
- `path:` the run's `verify/` directory
- `action: 'reported'`, **in both modes**, never `options.dryRun ? 'reported' : 'removed'`. `reconcileEffect` only calls `removeOne` on `'removed'` (`:1208`: `if (f.action !== 'removed') continue`), so this is what keeps the directory on a real start.
- `actual:` begins `age unknown: <failing path> could not be read`, followed by the error message.

Do not set `once`. The doc comment on the sweep already says it relies on coming back each start: *"not being `once` — comes back on the next start from the same rule"* (`:1077`). A `once` finding would also land in doctor's `mysteries` bucket, which says "a person removes" (`doctor.ts:2048,2053`). That is wrong here: the remedy is permissions, and reconcile never `chmod`s.

This finding cannot collide with the environment check's. The integration test looks for its finding by `x.stream === STREAM`, and `STREAM` is `ticketStream(PROJECT, 1648)` (`reconcile-environments.test.ts:27,268`). The sweep's finding is keyed by the run id `r1` (`:26`). Leave `settleEnvironmentsEffect`'s `could not be read … whether an environment is still running cannot be known` sentence (`reconcile.ts:781`) as it is.

## Doctor's dry run would otherwise lie

`orphansRow` puts every non-`once` finding whose path ends in `/verify` into `expired` (`doctor.ts:2050`: `found.filter((f) => !f.once && f.path.endsWith('/verify'))`). It then prints *"acceptance results older than thirty days, which lingtai daemon removes on startup"* (`:2060`). An age-unknown finding has the same path, so without a change doctor would announce a removal that never happens. The ticket's edge says doctor *"says the same thing, removes nothing."*

Fix it like this:

1. Export the `age unknown:` prefix as a constant from `reconcile.ts`, through `packages/daemon/src/index.ts`, which already re-exports the sweep.
2. In `orphansRow`, take findings whose `actual` starts with that prefix out of `expired`.
3. Give them their own clause, for example *"N acceptance results of unknown age, kept: <path>"*.

Matching on a string here is no worse than the `endsWith('/verify')` the row already relies on. Doctor's `fetch` is already dry-run (`doctor.ts:1943`), so nothing else changes there.

## Left alone

`dirsIn` on `runs/`, `runs/<project>` and `runs/<project>/<runId>` still fails the sweep on `EACCES`. The unit test *"a runs/ that cannot be listed fails rather than finding none"* (`unit/reconcile-verify-dirs.test.ts:74-84`) asserts that, and the ticket's fix names `newestUnder` only. The env check reports the same unreadable `runs/` on its own (`reconcile.ts:785-791`).

## Tests

**Unit test.** This one is the real check, and it is in reach: in `unit/reconcile-verify-dirs.test.ts`:

- Give the fake's `Node` a `denied?: true` flag that makes `readdir` (and, in a second case, `lstat`) throw `{ code: 'EACCES' }`.
- Build a tree with `pass-old: old(31)` and a `pass-denied` whose `verify/` is 40 days old and has one denied subdirectory.
- Expect exactly two findings:
  - `pass-old` with `'removed'`;
  - `pass-denied` with `'reported'` and `actual` matching `/^age unknown: .*could not be read/`.
- Add a case where the denied directory sits deep under one older file. It pins "stop, don't skip": a walk that skipped the entry would call that run 40 days old and remove it.
- Run the same tree with `dryRun: true`: both findings come back `'reported'`.

**Integration test.** `reconcile-environments.test.ts:258-278` should then pass, because the sweep no longer throws and the environment finding is reached and appended. Only the integration run can show that (the `Reconciled` event's `findings[]` would carry both entries), and that run is out of reach in a pass. The ticket's single-file command is the check. If it cannot be run, the unit test above is the stand-in claim: a sweep given `EACCES` under `verify/` returns instead of failing.

No ADR is contradicted. 0132 §10's thirty-day rule removes only what is known to be older, and an unknown age is not that.
