# #1721: the shape

Most of this is a text change in three places: `chromiumCheck` (`apps/cli/src/doctor.ts:1464-1492`), the `verify run` help lines (`apps/cli/src/commands.ts:851-856`), and what `pnpm docs:cli` regenerates from those lines (`doc/cli.md:453`, `doc/cli.json:521`). Two things are not obvious from the ticket.

## 1. Load Playwright before asking the installer anything

`chromiumCheck` takes no arguments today. It calls `verify.loadPlaywright` and then `verify.chromiumInstalled(pw)` (`doctor.ts:1473-1475`). To be unit-testable on fakes it needs the seam #1720 already uses for `lingtai verify install`. `verifyInstallWith(installer: ChromiumInstaller, …)` takes the installer as an argument (`apps/cli/src/verify-install.ts:10-13`). `verifyInstall` then runs `loadPlaywright` and only after that calls `verifyInstallWith(realInstaller)` (`verify-install.ts:31-33`). Do the same here:

- Split it into `chromiumRow(installer)`, which takes the fake in tests.
- `chromiumCheck()` stays the zero-argument wrapper that both call sites use (`doctor.ts:4399`, `doctor.ts:4472`).

**The order is load first, installer second, and it decides which directory the row reports.**

- `makeLoadPlaywright` is what sets `PLAYWRIGHT_BROWSERS_PATH` to `<LINGTAI_HOME>/browsers`. Its comment explains why it must come first: *"`PLAYWRIGHT_BROWSERS_PATH` is set *before* the first `require`: Playwright fixes its registry directory when the module is evaluated, so a later assignment would change nothing for the rest of the process"* (`packages/verify/src/playwright.ts:104-106`, `:114-116`).
- `realInstaller` sets nothing. It `require`s `playwright-core/lib/coreBundle` directly (`playwright.ts:165`).
- `realInstaller.where.path` just reads `process.env['PLAYWRIGHT_BROWSERS_PATH'] ?? ''` (`playwright.ts:196`).

If you ask the installer first, the row checks Playwright's default cache directory and prints an empty path. Keep the dynamic `import('@lingtai/verify/playwright')` (`doctor.ts:1473`), so a build without it still falls into the catch.

## 2. The rows

- **Installed** (`ok`): use `installer.where`. Print `where.revision` and `where.path`, and add ` (PLAYWRIGHT_BROWSERS_PATH)` when `where.exported` is true, the same way `verify-install.ts:19` does. Print the real path, never a hard-coded `~/.lingtai/browsers`. `revision` can be `'unknown'` (`playwright.ts:202`, `:205`); print it as it is rather than leaving the field out.
- **Not installed** (`info`): `fix: 'lingtai verify install'` and nothing else. `fix` is documented as *"The command that fixes it, one per line"* (`doctor.ts:235-238`).
  - The short view and `nextOf` only draw `fail` and `warn` rows (`doctor.ts:4899-4901`), so an `info` row's fix never becomes doctor's closing line. That is the right result.
  - Don't change that rule to give this row more weight.
- **No `playwright-core`** (`info`, `fix: 'lingtai upgrade'`): keep the single catch-all at `doctor.ts:1486`.
  - `PlaywrightMissing` (`playwright.ts:119-122`) and a failed `import('@lingtai/verify/playwright')` both mean an installation from before the release ticket, so both get this row.
  - `installer.installed` already turns its own errors into `false` (`playwright.ts:185`), so nothing else reaches that catch.

None of the three ever returns `fail`. Doctor never calls `install`. Also rewrite the docblock's *"Nothing downloads Chromium"* (`doctor.ts:1466`): it is false since #1720. It should say that doctor does not download; verify and `lingtai verify install` do.

## Help text

`commands.ts:851-856`:

- In exit code 2's list, *"Chromium not installed"* becomes *"Chromium could not be installed"*.
- The last two lines become the ticket's sentence.
- Then run `pnpm docs:cli` (`package.json:26`) and commit both `doc/cli.md` and `doc/cli.json`. Do not edit them by hand.

## The `rg` Done-when, and a hint that stays

`rg "playwright install" apps packages` will still find two lines:

- `playwright.ts:260`: *"A system library is missing; run: sudo npx playwright install-deps chromium"*
- its test, `packages/verify/unit/chromium-install.test.ts:103`

**Leave them.** That hint covers missing OS libraries. `lingtai verify install` only fetches the browser (`realInstaller.install`, `playwright.ts:186-194`) and installs no system packages. So the hint is not the stale advice this ticket replaces, and removing it would leave a Linux user with a broken launch and no next step.

Run the check as `rg "playwright install chromium|exec playwright" apps packages doc/cli.md doc/cli.json`, which must find nothing. Say in the PR body that `install-deps` is the one remaining match and why it stays.

## Tests

Add a new unit file beside doctor's other unit tests, with a fake `ChromiumInstaller` (installed, not installed, a `where` with `exported: true`). Pin only these:

- `status`
- `fix`
- that `detail` contains the fake's `path` and `revision`

Don't pin the sentence; the ticket's Edges asks for that.

The `playwright-core`-missing row goes through `chromiumCheck()`'s real loader, so a fake doesn't reach it. Either take the loader as a second parameter too (`Effect<unknown, PlaywrightMissing>`, defaulting to `loadPlaywright`), or test that row through that parameter. Don't make it an integration test.

Everything stays an `Effect`, with no new `async` and no `Effect.run*`, so the ratchet baseline doesn't move. Nothing in this change needs `pnpm test:integration`. `pnpm typecheck` and `HOME=/nonexistent pnpm test` cover it.
