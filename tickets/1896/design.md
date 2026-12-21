Adding the row is straightforward. The ticket doesn't decide three cells, and those are settled below.

**Where.** It is one new row in *Programs on your machine*, placed directly after the `srt` row (`doc/requirements.md:79`), the last of the table. The `srt` row is the nearest precedent: like Chromium, it is a program Lingtai pins and that only a recipe setting brings in. No other file changes. This means no change to the short "you need…" list above *Full reference*, to `doc/cli.md`, or to doctor (doctor is out of scope).

**Minimum version.** Write `Pinned by Lingtai`, the same words as the `srt` row. Do not give a revision number. The revision comes from the Playwright in the build, as the doctor `ok` detail shows: `` `Chromium ${where.revision} in ${where.path}` `` (`apps/cli/src/doctor.ts:1497`). A number on this page would go stale with every Playwright bump.

**The `lingtai doctor` column must say "reports".** Doctor's own comment explains why it never fails here: *"**Never `fail`**: `lingtai restart` refuses on a failed doctor, and a machine that never runs `verify` must not have its restarts blocked by a browser it does not use"* (`apps/cli/src/doctor.ts:1470-1471`). Doctor returns one of three results:
- `ok`, with the revision and the path.
- `info` with the fix `lingtai verify install` when Chromium is absent (`:1485-1491`).
- `info` with the fix `lingtai upgrade` when the installation has no `playwright-core` (`noPlaywrightRow`, `:1503-1508`).

That third case is the one detail the ticket doesn't mention. Give it a single clause, because a reader whose doctor says *upgrade* instead of *verify install* should find that answer on this page. The `claude` and `launchctl` rows already use "reports whether…" wording that fits.

**Why.** Say that acceptance runs its cases in this browser. Say it is downloaded into `~/.lingtai/browsers` (`doc/cli.md:466`), or wherever `PLAYWRIGHT_BROWSERS_PATH` points if that is exported (`doctor.ts:1474-1475`, `:1497`).

**Where (sources).** Cite `apps/cli/src/doctor.ts:1478` (`chromiumRow`) and `:1502` (`CHROMIUM_ROW`). Also cite the place `lingtai verify install` is defined. Find its handler by grepping `apps/cli/src` for `verify install` and cite that line. Don't link `doc/cli.md`: it is generated, and the other rows cite code.

**Checks.** The only things to verify are `pnpm lint` (which scans `doc/`), `pnpm typecheck` and `pnpm test`. No integration check is involved. Leave `doc/zh/` alone; its twin ticket follows.
