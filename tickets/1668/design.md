The change goes in eight new files under `doc/zh/plugins/`, one per English page. Nothing else in the repository changes. I checked the build tools and tests against the ticket, and none of them stops you translating everything the ticket says to translate.

**`pnpm docs:zh` already finds files in subfolders, and the plugin pages are already on the bilingual list.**
- `scripts/zh-status.ts:29` goes down into subfolders: `if (entry.isDirectory()) found.push(...(await zhFiles(rel)))`.
- `apps/site/src/lib/docs.ts:109` puts the plugin pages on the list: `slug === 'plugins' || slug.startsWith('plugins/')`.
- `doc/plugins/index.md` becomes the slug `plugins` (`docs.ts:424-426`, `slugOf`), and its translation is `doc/zh/plugins/index.md`.
- In the front matter, `source:` is `doc/plugins/<name>.md`, and `blob:` is `git hash-object` of that file at the moment you translate it (`doc/zh/README.md`).

**The plugin-page test reads only the English files, so translating the headings and the TL;DR labels is safe.**
- `packages/recipe/unit/plugin-pages.test.ts:28` fixes the folder it reads: `` const pluginDoc = `${root}doc/plugins/` ``. Every `readFile`/`readdir` in that file uses this path (`:49`, `:78`, `:142`, `:159`, `:203`).
- Its checks on the English files therefore never see `doc/zh/`:
  - `## The fourteen` is found by heading text (`:50`).
  - Each page's `##` sections must match `_template.md` (`:143`).
  - There is a line budget (`:161`).
  - The TL;DR table must open with `| **Does** |` (`:164`).
- So in the translations:
  - Translate `## The fourteen`, the template's section headings, and the TL;DR's first-column labels (`Does`, `write it at`, `needs`, `refuses`, `watch out`). They are prose, not code.
  - Keep the `key` column of the index table as written: `` [`run`](run.md) `` and the rest are code.
  - A translation may run past the English line budget. That budget is for English only (0112 §14, as the ticket says).
- Nothing new is tested, so `pnpm typecheck` and `HOME=/nonexistent pnpm test` should give the same result as they do without the change.

**Links: none of the eight pages has an image, and only one link has an anchor.** A grep for `![…](…)` and `](…#…)` across the eight English files found one link with an anchor and no image:
- The one link is `doc/plugins/agent.md:53`, `](../../doc/reference.md#prompt-placeholder--6)`. Copy it byte for byte.
- `reference.md` is not on the bilingual list (`docs.ts:107-110`), so the anchor points at the English page and stays valid.
- `index.md`'s links `../writing-a-plugin.md`, `../reference.md` and `_template.md` are copied as written too. A translation is resolved "as if it sat at its English path" (`doc/zh/README.md`).
- Don't translate the file name in `_template.md`'s link. It is a page that stays English-only, and it is out of scope.

**Order of work:** translate all eight, then hash each English file and write its `blob:`, then run `pnpm docs:zh`.
- All eight must say `current`.
- If one says `behind`, its English file changed during the work (this branch merges `steven-zhc/studio`). Translate the change and take the hash again.
- Before committing, also check that no line says `orphaned`, which would mean a misspelled path under `doc/zh/plugins/`.
