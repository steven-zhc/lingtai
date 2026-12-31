# #1992 — the shape

The ticket's own shape holds. Three facts in the worktree change how it gets built, and each is covered below: a test that goes red as soon as `Footer` imports anything, a unit suite with no DOM, and a footer on `/` that remounts when the project filter changes.

## 1. `footer.tsx` may import only React today, and a test enforces it

`apps/board/unit/footer.test.tsx:134`, *"imports only react and types"*, checks every `import` line in `footer.tsx`. The file's header gives the reason: *"Pure, with no import but React and types: #906 mounts it in a client component, and a server-only import reaching a `"use client"` graph is seen only by the Next build"* (`apps/board/src/app/footer.tsx:7-9`). Once `Footer` imports `./footer-tip.tsx`, that test is red.

**Decision:** relax that test to allow one more import, `./footer-tip.tsx`, named exactly, and change the header comment to match. Don't move the tip into a prop that each caller passes.

The guarantee still holds because of where `footer-tip.tsx` sits. It starts with `'use client'`, so `unit/client-graph.test.ts` follows its value imports ("walks **value** imports … from every `'use client'` file", `:10-15`). Its imports must stay at `react`, `next/navigation` and `@/lib/tips`. `tips.ts` imports one thing at runtime: the selectors `FILTER_SELECTOR` and `goSelector` from `@/lib/search`, which the palette already puts in the client graph. It must import no other value from there.

`unit/footer-fetched.test.tsx:33-38` forbids value imports from `@/lib/` in `footer-fetched.tsx`. That file is not edited, so the rule stays satisfied.

## 2. No DOM, so "a refresh keeps the tip" is tested as a pure function

The unit half has no DOM: *"the root `vitest.config.ts` sets no environment and the app has no jsdom"* (`apps/board/unit/attempt.test.tsx:92`). An effect never runs in a unit test, and the same file warns that a test which *"reimplemented the rule beside the rule would assert its own copy"*.

So the holding rule goes into `tips.ts` as a pure function, and the component only calls it:

- `nextTip(held: { path: string; tip: Tip | null } | null, path: string, pick: () => Tip | null)`:
  - returns `held` unchanged when `held?.path === path`;
  - otherwise returns `{ path, tip: pick() }`, where `tip` is `null` if `pick()` gives nothing.
- `FooterTip` keeps that value in `useState`. A `useEffect` keyed on `usePathname()` calls `nextTip(held, path, () => pickTip(kindOf(path), has, Math.random))`, with `has = (s) => document.querySelector(s) !== null`. It renders nothing while the held tip is `null`.

Tests:
- **"Refresh keeps the tip":** call `nextTip` twice with the same path and a `pick` that would return a different tip. Assert that the second `pick` is never called.
- **"Server markup has no tip":** `renderToStaticMarkup(<Footer …/>)` doesn't contain the text of any tip in the list. `usePathname` may not resolve outside the router; if so, mock `next/navigation` as `unit/day-reading.test.tsx:18` does.

The client tip survives a refresh only because `router.refresh()` keeps a client component's state (`footer-fetched.tsx:6`: *"`router.refresh()` keeps a client component's state"*). Nothing in the unit half can show that `FooterTip` is not remounted. The stand-in is the `nextTip` test plus that documented behaviour; the real check is an acceptance step.

## 3. Mapping a path to a page kind

`kindOf(pathname)` reads the path only. `usePathname` has no query string, so `/report` and `/report?project=x` (`bar.tsx:19-20`) are both `report`.

| Path | Kind |
|---|---|
| `/` and `/p/<project>/ticket` | `board` |
| `/p/<project>/pr`, `/p/<project>/pr/<n>`, `/p/<project>/pr/next`, `/p/<project>/recipe` | `prs` |
| `/p/<project>/ticket/<n>` and `/p/<project>/ticket/<n>/attempt/<k>` | `ticket` |
| `/p/<project>/ticket/<n>/use-cases` | `usecases` (the picture tip is on this kind only, and still gated by its condition) |
| `/report` | `report` |
| anything else | `other` |

Notes:
- **`/` and `/p/<project>/ticket` are the same page.** `homePath` gives one or the other (`src/lib/paths.ts:74-75`), and `p/[project]/ticket/page.tsx` returns `Home(...)`.
- **The ticket's table leaves some footer pages out:** `/backlog`, `/landed`, `/p/<project>/backlog` and `/p/<project>/ticket/landed`. Each mounts `FooterFetched` (e.g. `landed/page.tsx:90`, `backlog/page.tsx:151`). They are `other` and show only every-page tips. Write that rule down; don't invent tips for them.
- **Don't add a page-level `report` row for `/p/<project>/report`.** No such route exists in `src/app`.
- **`ticket/landed` must not match `ticket/<n>`.** `<n>` must be digits.
- **The ticket layout keeps its footer across tabs.** `FooterFetched` is in `ticket/[n]/layout.tsx:332`, so going from the ticket to *Use cases* changes the path without remounting. A new pick there is the effect's dependency working, not a remount.
- **Choosing another project is a path change.** The project links go to distinct paths (`/p/<project>/…`), so the footer's `usePathname` changes and the effect picks again; that is a navigation, not a refresh. The footer's `Suspense` key also holds `projectKey` (`page.tsx:1246-1254`: *"A live re-render of the same project keeps the key"*), so an append never changes the key and never changes the tip.

## 4. Tie the conditions and keys to the code that reads them

- **Share the selectors.** `.bar details.filter` and `[data-go="…"]` are written as literals in `palette.tsx:166` and `:173`. Export both from `src/lib/search.ts` (`GO_S_SELECTOR`, `goSelector('p')`, or similar). `palette.tsx` and `tips.ts` both use the exported values, so the tip and the key can't drift apart.
- **The picture condition** is `.ucrow a.thumb`: `use-case-row.tsx:71` draws `.ucrow`, and `:92` draws a thumbnail only when a step has a picture.
- **Key test:** one test, from the list, through the functions that already handle these keys:
  - `#` → `isHashKey` (`search.ts:310`)
  - `G T`, `G P`, `G S` → `goKey` (`:324`)
  - `⌘K` → `isOpenKey` (`:290`)
  - `⌘↵` → `paletteKey`'s `newTab` (`:367`)
  - `←`, `→`, `Esc` → `keyAction` (`use-case-row.tsx:18`)

  Give each tip a field naming its keys, so a tip added later with an untested key is a failing test.
- **⌘↵ gets two labels, like ⌘K.** `paletteKey` accepts Meta or Ctrl (`search.ts:367`), so write it as `k-mac ⌘↵` and `k-pc Ctrl ↵`. Add `.footer .tip .k-pc` and the `html[data-os="pc"]` pair, copying `globals.css:454-456`. Don't widen `.bar .search`.

## 5. Layout

`.footer` is a wrapping flex row with `gap: 24px`, and `.home-at` has `margin-left: auto` (`globals.css:303-304`, `:337`). Put the tip immediately before `home-at`, as the ticket says. Its `margin: 0 auto` then centres it in the free space.

The tip's line (`--fs-sm`, a 14 px svg) is shorter than the footer's one-line height of 42 px (`globals.css:315-318`). So drawing it after mount doesn't change the footer's height, and `footer-height.tsx`'s ResizeObserver measures it either way.

The `@media (max-width: 999px) { .footer .tip { display: none } }` rule is CSS, which no unit test reads. The 900-pixel use case is acceptance's to check.

## Not touched

- `FooterPending` (`footer.tsx:167`) and `FooterFetched`'s *asking* and *failed* branches (`footer-fetched.tsx:39-42`) don't render `Footer`, so they get no tip without any change.
- No ADR is contradicted. #950's *no links* (`footer.tsx:4-5`) holds, because the tip is text.
- `doc/design/the-bar.md`'s *The footer* paragraph (`:50`) gains the tip and why it never moves.
