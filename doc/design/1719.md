# Design note: #1719, the release carries `playwright-core`

## The decision that isn't in the ticket: resolve from `import.meta.url` and let the banner do the work

Don't add a SEA branch to `packages/verify/src/playwright.ts`. Write:

```ts
createRequire(import.meta.url)('playwright-core')
```

This already resolves to the right place in all three cases:

- **Checkout (vitest, tsx):** `import.meta.url` is `packages/verify/src/playwright.ts`. It resolves `packages/verify/node_modules/playwright-core`, which pnpm links once that package depends on it directly.
- **`lingtai.cjs` and the SEA:** esbuild replaces `import.meta.url` with `__import_meta_url` (`apps/release/src/build.ts:208`). The banner sets that from `__lingtai_filename`. The banner says: *"`var __lingtai_filename = require("node:sea").isSea() ? process.execPath : __filename;`"* (`build.ts:201`). So the lookup starts in `dist/` or in `~/.lingtai/versions/<v>/` and finds `node_modules/playwright-core` beside the binary.

The board already uses this pattern for the same package: `createRequire(import.meta.url).resolve('playwright-core/package.json')` (`apps/board/src/lib/trace-viewer.ts:28`).

`loadPlaywright` (`playwright.ts:86-92`) changes from `Effect.tryPromise` around `import('playwright')` to `Effect.try` around the `createRequire` call. That makes it synchronous, so the Effect ratchet's `async` count does not rise. It also means a CJS `require` loads `playwright-core`'s `"."` export, not its ESM entry. Keep the types as type-only imports:

- `type Pw = typeof import('playwright-core')`
- `import type { Browser, BrowserContext, Page } from 'playwright-core'` (today `playwright.ts:11,15`)

Leave `external: ['playwright', 'playwright-core']` at `build.ts:191` as it is. Update its comment: the CLI now ships `playwright-core` beside itself rather than leaving it out.

## The copy step mirrors `vendor.ts`

`apps/release/src/vendor.ts` already does this for srt:

- it finds a package through `createRequire`;
- a pure `checkVendor(version, files, read)` returns *"a refusal, or nothing"* (`vendor.ts:50-60`);
- `buildRelease` checks it *"before `out` is emptied, so a refusal leaves no half-built dist/"* (`build.ts:36`).

Do the same in a new `apps/release/src/playwright-core.ts`:

1. Locate the package with `createRequire(join(root, 'packages/verify/package.json')).resolve('playwright-core/package.json')`. That returns pnpm's real directory, `node_modules/.pnpm/playwright-core@1.65.2/node_modules/playwright-core` here. It contains no symlinks and no `.node` files, and its `package.json` has no `dependencies`, so a plain recursive `cpSync` into `dist/node_modules/playwright-core/` is enough. Unlike `buildBoard`, don't use `verbatimSymlinks` (`build.ts:121-124`).
2. Do the version comparison as a pure function, for example `checkPlaywrightCore(pinned, found): string | undefined`, comparing `packages/verify/package.json`'s `dependencies['playwright-core']` to the found `package.json`'s `version`.
3. Call it in `buildRelease` beside `readVendor`, before the `rmSync`. Then do the copy after `bundleCli`.

"A unit test on the copy step" in Done-when means a test of that pure function, in `apps/release/unit/playwright-core.test.ts`, shaped like `vendor.test.ts`. Under 0115 / 0060 §1, a test that copies into a temp directory is an integration test. The actual copy is proven only by `build.test.ts`, after the merge.

## What else names `playwright`

- **`packages/verify/integration/static-page.test.ts:20` and `environment.test.ts:29`:** both `await import('playwright')`, so Done-when's `rg` matches them. Once `packages/verify` stops depending on `playwright`, they would stop resolving. Change both to `playwright-core`.
- **Root `package.json:46` `playwright`: keep it.** `integration.yml:80` runs `pnpm exec playwright install --with-deps chromium`. The refusal text `INSTALL = 'pnpm exec playwright install chromium'` (`playwright.ts:95`) and doctor's hint (`apps/cli/src/doctor.ts:1483`) both name that CLI, and their wording belongs to #1721. Keep `pnpm-workspace.yaml:21-22`'s `minimumReleaseAgeExclude` entries for both packages too.
- **The board** already depends on `playwright-core@1.65.2` (`apps/board/package.json:43`) and keeps its own copy in `board/`. Two copies of one version is expected: the board tarball is separate and the CLI never reads it.

## The pack lists exist in three places, and all three move

1. `.github/workflows/release.yml:88`: add `node_modules` to `tar -czf … -C dist apps lingtai packages prompts vendor`.
2. `apps/release/integration/build.test.ts:84-92`: add `'node_modules'` to the exact listing of `dist/`.
3. `build.test.ts:213`: this is the install test's own copy of the pack (*"As `.github/workflows/release.yml` packs and sums them"*, `:205`). It packs only `lingtai packages prompts`. Add `node_modules` here.

The test Done-when asks for belongs in the third place. Run `verify run <cases> --base <url>` on the installed shim under `work`, a `mkdtemp` in `tmpdir()` (`build.test.ts:49`), with `PLAYWRIGHT_BROWSERS_PATH` pointing at an empty directory. From there, no `node_modules` above the binary can satisfy the lookup by accident. Assert that stderr does not say *"needs Playwright"* and does say *"Chromium is not installed"* (`playwright.ts`'s `chromiumRefusal`): that refusal comes only after Playwright loaded. Not `doctor`: a fresh HOME has no database, so doctor skips the `chromiumCheck` row, and a plain run prints only the detail of an `info` row, never its name. Don't run the check from `dist/` inside the checkout: walking up from there can reach the repository's own `node_modules`, and the test would pass without proving anything.

`binary.ts:4-14` lists what the installer unpacks (*"`dist/` minus `lingtai.cjs` and `package.json`"*). Add `node_modules/` to that list, and to the tree at the top of `build.ts:4-12`.

## Verification before the merge

`pnpm typecheck` and `HOME=/nonexistent pnpm test` can check:

- the pure version check;
- that `loadPlaywright` still resolves from a checkout.

Nothing in the unit suite can show that the lookup works from inside a SEA. That claim rests on the banner line cited above, and `build.test.ts` checks it on CI after the merge, as the ticket says.

## The refusal

The new wording is the ticket's *"this installation is missing node_modules/playwright-core; reinstall with lingtai upgrade"*. Put it in `playwright.ts`'s refusal (`playwright.ts:89-91`) and nowhere else. Doctor's `info` row is #1721's.

No ADR is contradicted. 0113 and the archived 0049/0050 say resources sit *beside* the binary, which is what this adds.
