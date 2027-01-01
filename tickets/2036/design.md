Nearly everything in this change is set by the ticket. The one open choice is how `apps/site/unit/llms.test.ts` can test failure cases when there is only one real file. The rest of this note follows from that.

## Shape

There are two new files and nothing else changes.

1. **`apps/site/public/llms.txt`**, written by hand. `public/` is copied as-is into `out/`, as `apps/site/public/_headers:1-2` says: "`public/` is copied verbatim into `out/`, so this lands at the root of the deployed site". So no build step, route or `next.config.ts` change is needed. Do not add a `_headers` rule for it: that is a Cloudflare setting, and the ticket puts those out of scope.
2. **`apps/site/unit/llms.test.ts`**. The checker lives in this test file as a pure function, not in `src/`. Nothing at runtime uses it, and the ticket rules out generators. Its shape:

   ```ts
   check(bytes: Uint8Array, publicUrls: ReadonlySet<string>): string[]   // [] means valid
   ```

   The test reads the real file once with `readFileSync(new URL('../public/llms.txt', import.meta.url))`, which counts as reading the checkout's own files. It asserts `check(real, urls)` returns `[]`. Each failure condition in the ticket's Edges is then a case that changes a copy of those bytes, or the URL set, in memory and expects exactly one named error. That is how the test covers the failure conditions without writing temporary files. For "missing or unreadable input", have `check` take a read result (`bytes | undefined`) and report it, or test it with a function that throws. Do not read a path that does not exist.

## Decisions inside `check`

- **UTF-8.** Decode with `new TextDecoder('utf-8', { fatal: true })`, which throws on malformed bytes, and turn the throw into an error. To test it, put `0xff` into a copy of the real bytes.
- **Parse by line, not with a Markdown library.** Expect, in order:
  - `# Lingtai`
  - exactly one `> ` summary line
  - `## English` followed by list items
  - `## 中文` followed by list items

  Each item is `- [label](url): sentence`. The sentence after the link must contain something other than whitespace and punctuation. A blank line between blocks is allowed. Any other line is an error, so a stray link outside the lists cannot go unchecked.
- **Literal comparison.** Compare each group's URL list as the exact string array from the ticket's table, in table order, with `toEqual`. Do not trim, lowercase, resolve or strip slashes before comparing. Then check for duplicates across both groups and that every URL starts with `SITE_URL + '/'`.
- **Language placement is structural.** Every English URL's path must not start with `/zh/`. Each Chinese URL must equal `SITE_URL + localise('zh', englishPath)` for the English item in the same position (`localise` is at `apps/site/src/lib/lang.ts:174`). This is the same pairing `withTwins` builds (`apps/site/src/app/sitemap.ts:50-58`). It catches a swapped pair even when both URLs are public.
- **Only public pages.** Build the URL set as `new Set(withTwins(sitemapPages(await servable(), DOCS_PUBLIC)).map(e => SITE_URL + e.path))`. Import `sitemapPages` and `withTwins` from `@/app/sitemap`, and `SITE_URL` from `@/app/chrome` (`apps/site/src/app/chrome.tsx:9`). Do not call the default export: it runs `git` through `execFileSync` (`sitemap.ts:66-79`). `apps/site/unit/sitemap.test.ts:3-4` already imports this module into a unit test, so the imports are safe there. To test a hidden page, remove `…/docs/cli/` from a copy of the set and expect a membership error. To test an off-site URL, change the origin in a copy of the bytes.

Watch out for one trap. `DOCS_PUBLIC` is `false` (`apps/site/src/lib/docs.ts:60`), so membership depends on `PUBLIC_SLUGS` (`docs.ts:76-100`). `install`, `tutorial` and `cli` are listed there. `tutorial` is a directory, and `slugOf('tutorial/index.md')` gives `tutorial` (`docs.ts:449-451`), so its URL is `/docs/tutorial/`. `cli` is not bilingual: `isBilingual` does not list it (`docs.ts:108-121`). Its `/zh/` twin still exists, because `withTwins` pairs every page ("Every page the export holds has a twin", `sitemap.ts:46-48`). So `/zh/docs/cli/` passes the membership check. Under ADR 0112 §22, its `命令行` description should describe the task, not promise Chinese content.

## Checks

- `pnpm exec vitest run --project unit apps/site/unit/llms.test.ts`, then `HOME=/nonexistent pnpm test`: the test reads `doc/` through `servable()`.
- `pnpm fmt:check` and `pnpm lint`. Prettier does not format `.txt`, so check for a trailing newline and no CRLF line endings yourself.

Nothing here needs `pnpm test:integration`. No ADR is contradicted, and no seed under `e2e/seeds` changes.
