# #1660: design note for the `/zh/` twin pages

## The decision the ticket leaves open: the English routes move into a route group

The ticket says "`layout.tsx` sets `lang` from the route". As the app is built today, nothing can do that:

- `<html lang="en">` is in the one root layout (`src/app/layout.tsx:65`). A layout under `src/app/zh/` would nest inside it and cannot change it.
- The root layout gets no route params.
- `output: 'export'` (`next.config.ts:25`) means there are no request headers to read.
- Setting `document.documentElement.lang` from a client effect also fails: the exported HTML would still say `en`, and the "renders `<html lang="zh-CN">`" check would fail.

The only build where each exported file carries its own `lang` uses **two root layouts in two route groups**:

```
src/app/
  root.tsx               ← new: fonts, the three CSS imports, `metadata`, and
                           RootHtml({ lang, children }) — moved out of layout.tsx
  (en)/layout.tsx        ← <RootHtml lang="en">
  (en)/page.tsx          ← was app/page.tsx
  (en)/docs/…            ← was app/docs/… (page.tsx, [...slug]/, events/)
  (zh)/zh/layout.tsx     ← <RootHtml lang="zh">
  (zh)/zh/page.tsx
  (zh)/zh/docs/page.tsx, [...slug]/page.tsx, events/page.tsx
  sitemap.ts, robots.ts, opengraph-image.tsx, img/docs/[name]/route.ts   ← stay at app/
```

**`app/layout.tsx` is deleted.** Next allows several root layouts only when there is no top-level one.

- Route groups do not appear in URLs, so every English path stays where it is. This is what keeps the "byte-for-byte" promise for the URLs in `_redirects` and the sitemap.
- The language map is `{ en: 'en', zh: 'zh-CN' }`, defined in one place.
- `next/font` is called once, at module scope in `root.tsx`, and both layouts import it.
- Moving between the two root layouts is a full page load. That is fine, because the switch is a plain link.

**Keep the component bodies out of the route files** so that both trees render one implementation:

- `HomePage` (`page.tsx:64`) moves to a non-route module, e.g. `src/app/home.tsx`.
- `DocPage`'s body (`docs/[...slug]/page.tsx:96-171`), the docs index (`docs/page.tsx:33`) and `EventsPage` (`docs/events/page.tsx:17`) each become a function that takes `lang: Lang`.
- The route files become thin wrappers.
- `chrome.tsx`, `document.tsx`, `doctree.tsx` and `contents.tsx` stay where they are.

Tests that read source files by path will move with them:

- `unit/page.test.tsx:21`, `:256` (which reads `layout.tsx` and will read `root.tsx` instead)
- `unit/snapshot.test.ts:117`
- `unit/failure-paths.test.tsx:11`
- `unit/events.test.tsx:11`, `:136`

Their assertions do not change.

**Under `(zh)/zh/docs/[...slug]/page.tsx`:**

- `generateStaticParams` is the English function, imported. That makes the "returns exactly the English route's slugs" check a one-line `toEqual`.
- `export const dynamicParams = false` has to be written out as a literal in this file. Next reads segment config statically, and a re-exported value is not seen. The English file has the same line at `:58`.

## Links stay inside `/zh/`

**Use one helper, `localise(lang, href)`**, e.g. in a new `src/lib/lang.ts` next to `Lang` and the dictionaries:

- For `zh` it adds the `/zh` prefix to `/` and to anything under `/docs/`.
- It leaves everything else alone: `/doc/*.html`, `/img/docs/…`, `#…`, GitHub URLs and R2 URLs.
- `twinOf(path)` is the same helper read in the other direction.

**Every internal link goes through it:**

- the brand link `/` and the menu items (`chrome.tsx:47`, `:54`)
- the docs index links (`docs/page.tsx:53`, `:86`)
- the tree (`doctree.tsx:26`)
- the kicker and previous/next links (`[...slug]/page.tsx:120`, `:150`, `:155`)
- the `Documentation` link on the events page (`events/page.tsx:27`)
- the links in a document body

**Document-body links:** `resolveHref` (`lib/docs.ts:497-515`) returns `/docs/<slug>/`, `/docs/events/`, `/img/docs/…` and `/doc/…`. Do not change it, and do not change its tests. `Document` gets a `lang` prop, and its `a` renderer (`document.tsx:227`) applies `localise` to what `resolveHref` returns. Only the `/docs/` results change. This is how the ticket's "a Chinese reader's links never fall out of `/zh/`" holds without changing any file under `doc/`.

**Not prefixed:** the HTML drawings (`docs/page.tsx:67`, `/doc/${doc.file}`), which are out of scope and unchanged.

## Which line a `/zh/` docs page shows

Put a predicate in `lib/docs.ts`, `isBilingual(slug)`:

- true for the slug of any `BOOK` file (`lib/docs.ts:142`, which is §13's chapter list)
- true for `requirements`, `upgrading-to-0.16`, and `plugins` together with everything under it
- false for everything else

Then:

- A bilingual page shows *本页尚未翻译，以下为英文原文。* with a link to its English twin.
- Any other servable page (`cli`, `events`, `tutorial-more`, `from-symphony`, …) shows *本页只有英文版。*
- `/zh/` (the front page) shows the not-translated line.

#1661 will replace the first case with a translation. Keep it a separate branch in the code so that #1661 replaces one branch and does not have to split one apart.

**0112 §22 is not on this branch.** `fb1e7d677` is not an ancestor of `HEAD` (`git merge-base --is-ancestor` says no), so `doc/decisions/0112-the-site-projects-the-repository.md` here has no §22. The text of the list above is from `git show fb1e7d677:doc/decisions/0112-the-site-projects-the-repository.md`, lines 157-161:

> "the front page, the book (§13), and the reference pages `requirements.md`, `upgrading-to-0.16.md` and `plugins/`. The generated pages (`cli.md`, events) and the pages off the path (§19) are English only."

Do not add §22 to the ADR in this change. It lands with its own commit.

## The switch and the remembered choice

**`Bar` takes required props `lang: Lang` and `here: string | null`.** `here` is the page's English path; `null` means there is no twin and no switch is drawn. Today `Bar()` takes no props (`chrome.tsx:44`). Making both props required means every call site is a type error until it is fixed, so no page can fall back to English by default. The existing `<Bar />` renders in `page.test.tsx` and `events.test.tsx` gain props.

In practice every page React renders has a twin; the drawings under `/doc/` are copied files (`scripts/doc-assets.ts`), not React pages. The `null` case exists so that the "absent where no twin exists" check has something to test.

**The switch is a `'use client'` component, `LangSwitch`.** It renders a plain `<a href={twin}>`, which still works with JS off, and on click it writes the target language to `localStorage['lingtai.lang']` inside a `try` (storage may be disabled).

- It writes **`en` as well as `zh`**.
- If only `zh` were ever written, a reader who switched back to English would be bounced from `/` to `/zh/` forever.

**The redirect** is a second client component rendered only by `(en)/page.tsx`:

- On mount it reads the key, again inside a `try`.
- If the value is `zh`, it calls `location.replace('/zh/')`.
- `/zh/` and the docs pages never render it.

**The dictionary test** compares `Object.keys` both ways and fails with the missing key's name. Type `zh` as `{ [K in keyof typeof en]: string }` as well, so `tsc` catches the same error earlier.

**Dictionary keys** cover:

- the menu labels and notes, keyed by slug (`DOCS_MENU`, `chrome.tsx:24-34`)
- `SECTIONS`' `label`/`note` by section id (`lib/docs.ts:182+`). These are the docs index's headings and the tree's group names.
- the "Rendered from `doc/…` at build time" paragraph (`[...slug]/page.tsx:125-129`). It is the site's sentence, not the document's.
- the strings the ticket lists

Document titles and `chapterTitle`'s `n · title` stay English, because they come from the body.

## Pruning: the edge the ticket does not name

`/zh/docs/` "follows `/docs/` exactly" only if the post-build prune covers it as well. Today `scripts/prune-hidden-docs.ts:13-24` removes only from `out/docs/` and `out/doc/`. Without a change:

- the `/zh/docs/` index's 404-shaped `index.html` would stay in the export, served with a 200
- the inert `__hidden` slug (`[...slug]/page.tsx:51`) would stay too

**Fix:** loop over `['docs', 'zh/docs']` with the same `keep`.

**How it gets checked:** no unit test can see this, because the script works on the filesystem, and no integration test builds the site (`apps/release/integration/build.test.ts` only reads `site/public/install.sh`, `:227`). The person's local build in the ticket's Done when is the check. They should list `out/zh/docs/` and see the same names as in `out/docs/`.

## Sitemap and metadata

**Sitemap:**

- `sitemapPages` (`sitemap.ts:29-36`) keeps its English output unchanged. The existing tests at `unit/sitemap.test.ts:9-37` stay green as they are.
- A second step adds the `/zh` twin of each page.
- The default export puts `alternates: { languages: { en, 'zh-CN' } }` on **both** entries of each pair.
- The rule that pairs a page with its twin should be a pure function, so a unit test can cover it.

**Page metadata:**

- Each `/zh/` page's `alternates.canonical` is its own `/zh/` path. Today's canonicals are at `[...slug]/page.tsx:70`, `events/page.tsx:14` and `page.tsx:62`.
- Each page, in both languages, carries `alternates.languages` naming the pair.

## Checked only on a local build

`opengraph-image.tsx` stays at the app root. Its comment (`:8`) says "At the root, so every page inherits it". Whether it is still inherited, and what `out/404.html` looks like with no top-level layout, can only be seen in a build. No unit test can check either.

The person who opens the four pages should also check:

- `out/zh/index.html` has an `og:image` meta tag
- `out/404.html` exists

Next's default 404 page losing the site's fonts is acceptable. A missing 404 page is not.
