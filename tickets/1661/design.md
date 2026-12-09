# #1661: design note for the `doc/zh/` translation layer

## Where it goes

Five places. Nothing else moves.

1. **`apps/site/src/lib/docs.ts`**
   - Add the blob function, the front-matter reader and `translationOf`.
   - Add the `doc/zh/` skip in `unpublished()` (`docs.ts:396-409`).
   - Add the empty-slug fallback in `headingsOf` (`docs.ts:659-666`).
   - Change the `doc-images` import from `./doc-images` to `./doc-images.ts` (`docs.ts:5`). Without that, `node scripts/zh-status.ts` cannot import this module, because Node's type stripping does not resolve a path with no extension. The site already imports with `.ts` (`apps/site/src/lib/books.ts:4`: `import { repoRoot } from './docs.ts'`), and `allowImportingTsExtensions` is on in the base tsconfig. So this is safe.
2. **`apps/site/src/app/docs/doc-page.tsx`**: `DocPage` (`doc-page.tsx:58-100`) picks the body and the notice. `docMetadata` (`:165-177`) uses the translation's title when one is served.
3. **`apps/site/src/app/chrome.tsx`**: `LangNotice` (`chrome.tsx:109-131`) gets a third `kind: 'behind'`.
4. **`apps/site/src/lib/lang.ts`**: add a `behind` key to both dictionaries. The type is `{ [K in keyof typeof en]: string }` (`lang.ts:85`), so the English side needs the key too.
5. **New files**: `scripts/zh-status.ts`, `doc/zh/README.md`, and `"docs:zh": "node scripts/zh-status.ts"` in `package.json` beside `docs:cli` (`package.json:24`).

## Decision 1: a translation is rendered as if it sat at its English path

`Document` resolves every link and image against its `source` prop. Links go through `resolveHref(source, …)` (`document.tsx:231`). Images compute `path.posix.join(path.posix.dirname(source), written)` (`document.tsx:241`).

**`DocPage` keeps passing the English file as `source`, even when the body is the Chinese one.** That one choice delivers the ticket's *a translation never needs `../`*: `img/x.svg` in `doc/zh/tutorial.md` resolves to `img/x.svg`, `docImageSrc` serves the same figure, and `concepts.md` resolves to the English chapter. Pass `zh/tutorial.md` instead and every image becomes `zh/img/x.svg`, which falls through to GitHub (`docs.ts:524`).

The "Rendered from" line (`doc-page.tsx:102-108`) is the exception: on a served translation it names `doc/zh/<file>`, because that is the file a fix goes to.

Links already reach `/zh/docs/…`. The `a` component wraps every href in `localise(lang, …)` (`document.tsx:231`). `localise` prefixes anything under `/docs/` (`lang.ts:167`). `/zh/docs/` builds exactly the English slug list (`(zh)/zh/docs/[...slug]/page.tsx:14`, `docStaticParams`). And `resolveHref` only returns `/docs/<slug>/` for a file in `published`, which `DocPage` fills from `servable()` (`doc-page.tsx:59,100`).

The ticket wants `resolveHref` itself to answer `/zh/docs/<slug>/`, so give it a fourth parameter, `lang: Lang = 'en'`, and have it call `localise(lang, …)` on its own `/docs/…` return. `Document`'s `a` then drops its own `localise`. Images and GitHub links come back unchanged because `localise` leaves them alone. `docImageSrc` keeps calling it with the default.

Do **not** teach `resolveHref` to strip a `zh/` prefix off `from`. Then there are two ways to say "Chinese", and someone will one day pass both.

## Decision 2: the logic is pure, and the reader is injected

The Done-when asks for *a temporary fixture root rather than the real `doc/`*. CLAUDE.md, citing 0060 §1, says *"A temporary directory is still the filesystem"*. That would make the test integration, which nobody can run before the merge. Both are satisfied without a temp dir:

- **`gitBlob(bytes: Uint8Array): string`**
  - Computes `createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes)`. The length is `bytes.length`, never a string's `.length`.
  - The English file is read with `readFile(path)` and **no encoding**, so the hash covers the Buffer.
  - There is no `.gitattributes` in the repository, so the checked-out bytes are the committed bytes. A machine with `core.autocrlf=true` would break that, and nothing in the build can see it. Say so in `doc/zh/README.md`.
  - Test vectors, computed with `git hash-object --stdin` (vitest has no git, so the expected hash is written into the test):
    - `hello\n` → `ce013625030ba8dba906f756967f9e9ca394464a`
    - `# a\r\nb\r\n` → `c9042dfd951e74e7340f320d4d12ff89ce550ab7`
    - `\xEF\xBB\xBF# a\n` → `63beb6c245359337310161b2614f51c04114b4da`
- **`readTranslation(file: string, zhText: string | null): Translation`** is pure. It returns one of:
  - `{ state: 'missing' }`
  - `{ state: 'malformed', reason }`
  - `{ source, blob, body, title }`, where `body` has the front matter **removed**.

  The rules:
  - Strip a leading BOM from the Chinese text, accept `\r?\n`, and expect `---` / `source: doc/<file>` / `blob: <40 lower-case hex>` / `---`.
  - A `source:` that is not `doc/<file>` is malformed. So is a blob that is not `/^[0-9a-f]{40}$/`.
  - The front matter must come off before rendering, not only before parsing. Rendered raw, `blob: …` followed by `---` is a setext `h2` in CommonMark. It would also shift the line numbers that `Document` uses to match heading ids (`document.tsx:176-179`). `headingsOf` and `ReactMarkdown` must both get the stripped body.
- **`translationOf(file, read = (p) => readFile(path.join(docRoot, p)))`** is the thin async wrapper.
  - It refuses a `file` that resolves outside `doc/`, using the same guard as `fileOf` (`docs.ts:429-432`).
  - It reads both files and returns the parsed translation plus `state: 'current' | 'behind'`, from `gitBlob(english) === blob`.
  - Its unit tests inject an in-memory `read` that maps a path to bytes. That is the "fixture root". It is not filesystem IO, so it stays in `apps/site/unit/`.
  - A read that throws, other than ENOENT on the Chinese file, is `malformed` with the error's message. It is never `missing`.

The page states from the Done-when are tested by moving the choice into a small pure helper, `pageBodyOf(english, translation, bilingual)`. It returns `{ body, title, notice }`. `DocPage` calls it, and the unit tests assert all three states on it. Rendering the server component in a test is not needed.

## Decision 3: what `DocPage` does on `/zh/`

```
lang === 'zh' && isBilingual(slug):
  current          → Chinese body, no LangNotice
  behind           → Chinese body, LangNotice kind 'behind'
                     (英文原文在本译文之后有更新，以英文版为准 + EnglishLink to /docs/<slug>/)
  missing|malformed→ English body, LangNotice kind 'pending'   (today's line, doc-page.tsx:94-98)
not bilingual       → unchanged ('english-only'); a doc/zh file for it is ignored
```

`malformed` deliberately renders exactly like `missing`. The ticket says *never a page with no notice and a guessed state*, and the reason goes to `pnpm docs:zh`, not to the reader.

The English route never reads `doc/zh/`, so an English build cannot fail on a translation. The comment at `doc-page.tsx:93` (*"that one is where it becomes a translation"*) is replaced.

## `unpublished()` and headings

- **Skip `doc/zh/`.** In the `walk` (`docs.ts:399-406`), skip the whole `zh` directory at the top level (`dir === '' && entry.name === 'zh'`). Do it before descending, not by filtering results. `doc/zh/README.md` would otherwise be listed too, because only the root `README.md` is excluded (`docs.ts:404`).
- **Headings that slugify to nothing.** `slugify` keeps `\p{L}\p{N}\p{M}` (`docs.ts:607`), so a Han heading already gives a non-empty id. A heading that is only punctuation or emoji gives `''`, and today that renders `id=""` with an anchor `#`. In `headingsOf`, use `section` as the base when `slugify` returns `''`, and let the existing `seen` de-duplication number it: `section`, `section-1`, and so on. This changes the English pages only where they are broken today. Links to English anchors from a Chinese page are not rewritten.

## `scripts/zh-status.ts`

- **The list.** Take `published()` filtered to `isBilingual(slugOf(f))` (`docs.ts:105-108`), plus every `.md` under `doc/zh/`.
- **The output.** Print one line per file, sorted: `current`, `behind`, `missing`, `malformed <reason>` or `orphaned`.
  - `orphaned` means a `doc/zh/<file>` whose English file does not exist or is not bilingual.
  - `doc/zh/README.md` is not a translation and is skipped by name.
  - For `behind`, also print the recorded and current blob, so a translation ticket's reviewer can see how far behind it is.
- **The exit code.** Always 0. No `process.exit(1)` anywhere, and an error reading one file is that file's `malformed` line, not a crash.

The script is the IO edge, so `Effect.run*` / top-level `await` belongs there. The functions in `docs.ts` stay as plain `async`, like their neighbours: `docs.ts` already uses `async function` throughout (`:363`, `:374`, `:396`, `:437`). Whether `effect-ratchet.test.ts` counts `apps/site` is the first thing to check. If it does, write `translationOf` as an `Effect.tryPromise` and keep the baseline where it is (CLAUDE.md: *"Never raise a number in `effect-ratchet.baseline.json`"*).

## `doc/zh/README.md`

One paragraph and the term table from the ticket:

- the front-matter block, verbatim;
- the blob is `git hash-object doc/<file>` taken at the moment of translating;
- `pnpm docs:zh` lists every translation as current, behind, missing, malformed or orphaned;
- English is the source and changes first;
- relative paths are written exactly as on the English page;
- code terms in backticks are never translated.

It is not a page. The `zh/` skip in `unpublished()` covers it, and no section takes it.

## No test fails because a translation is behind

No unit test may read the real `doc/zh/`. The `isBilingual`, `unpublished` and page tests that already read the real `doc/` (`apps/site/unit/docs.test.ts:131-244`) must not gain an assertion about a translation's state. A test that compares a committed translation's blob is exactly the red gate 0112 §22 forbids. The Done-when tests use injected bytes only.

## What cannot be checked before the merge

That `next build` accepts `./doc-images.ts` and renders a `/zh/docs/` page with a translation is `apps/release/integration/build.test.ts`'s job, which runs only after the merge. Two unit-level claims stand in for it:

- `books.ts:4` already imports with `.ts` under the same Next build;
- `pageBodyOf` and `resolveHref(…, 'zh')` are pinned by unit tests.

`pnpm typecheck` and `HOME=/nonexistent pnpm test` remain the bar.
