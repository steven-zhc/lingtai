---

# #1981: design note

Two independent changes: one in `apps/board/next.config.ts` and one in the overlay (`use-case-row.tsx` + `globals.css`). Nothing outside `apps/board`, and no seed changes. Three decisions aren't obvious from the ticket.

## 1. The IPv6 entry is `'[::1]'`, bracketed, and `'::1'` is not added

Next 16.3.3 (the installed version) compares against the hostname that WHATWG `URL` returns:

- `next/dist/server/lib/router-utils/block-cross-site-dev.js:104-105` — `parseUrl(originHeader)` … `parsedOrigin.hostname.toLowerCase()`.
- The `Referer` fallback for script loads does the same (`:55-61`, `:95`).
- `isCsrfOriginAllowed` is an exact match or a dot-split wildcard (`next/dist/server/app-render/csrf-protection.js:75-83`).
- `new URL('http://[::1]:17820').hostname` is `[::1]`, with the brackets.

So a bare `'::1'` never matches anything. The config is exactly:

```ts
allowedDevOrigins: ['127.0.0.1', '[::1]'],
```

That gives no wildcard, no `0.0.0.0`, and no `localhost` (Next already adds `localhost` and `**.localhost` itself, `block-cross-site-dev.js:78-82`). Give the entry a comment saying why: `boardReachHost` hands these two out for the two wildcards (`packages/env/src/index.ts:1026-1030`: *"Where to reach a board that listens on `host`: loopback for either wildcard"*), and Next refuses them because the board starts on `0.0.0.0` (`BOARD_HOST`, `:1016`).

**The unit test** goes in `apps/board/unit/dev-origins.test.ts`. It imports `../next.config.ts` and asserts `config.allowedDevOrigins` equals `['127.0.0.1', '[::1]']` exactly, using `toEqual` rather than `toContain`, so a later `'*'` or LAN name turns it red. The import is safe at unit level: the file imports only a `type` from `next` and reads `process.env` (`next.config.ts:1`, `:43`, `:46`).

One more case is worth pinning without a dev server: import `isCsrfOriginAllowed` from `next/dist/server/app-render/csrf-protection.js` and assert three things:

- `'[::1]'` is allowed.
- `'127.0.0.1'` is allowed.
- `'192.168.1.5'` is refused.

This is what makes the brackets a checked claim rather than a reading of Next's source. If that deep import won't typecheck, drop it and keep the exact-equality test.

The 403 itself is seen only by a real `pnpm dev`. No unit test reaches it, and neither does the integration half.

## 2. The button moves inside a wrapper around the image, and wears `.btn`

**Where it goes.** Today the button is a sibling of `<figure>` on the backdrop (`use-case-row.tsx:94`). Its only position is `position: absolute; top: 12px; right: 18px` against the viewport (`globals.css:3613`), because nothing between it and the fixed `.lightbox` is positioned.

Moving it into `<figure>` is not enough. The figure is a centred flex column (`globals.css:3610`), so it is as wide as its widest child, and a caption wider than the image would push the button off the image's corner.

Instead:

- Wrap the `<img>` alone in a `position: relative; display: inline-block` element (e.g. `.lightbox .shot`).
- Put the **same** button inside it, at `top`/`right` of about 8px. That is inside the image's corner, not hanging outside it.
- Leave `<figcaption>` outside the wrapper.

This handles two edges:

- **Large image.** The image is capped at `82vh` × `92vw` (`:3611`), so a button inside its corner is always on screen.
- **Long caption.** The button can't cover the caption because the caption isn't in the wrapper.

**How it looks.** Use `className="btn sm close"`. Reduce `.lightbox .close` to position plus a `box-shadow`, and delete its `background`, `border`, `font-size` and `color`. `button-css.test.ts` says: *"A new button rule is a new class on `.btn`, never a new look."* Its regex wouldn't catch `.lightbox .close`, because `.close` doesn't end in `btn`, so this is a decision rather than something the test enforces.

`.btn` already has a solid surface background and a `--rule-2` border (`globals.css:1013-1021`). That keeps it readable on the dark backdrop, and the shadow separates it from a white screenshot.

Keep `aria-label="close"`. The visible label can stay `×` or become `× Close`; the accessible name is what the ticket checks.

**Keyboard.** A `<button>` is already in the tab order. The dialog renders after the whole row, though, so Tab from the thumbnail goes through the rest of the page first. On open, move focus to the close button: a ref plus the existing `open !== null` effect at `use-case-row.tsx:25`.

The document-level key handler is unchanged:

- Arrows still move between images.
- Escape still closes.
- Enter or Space on the focused button closes it.

Don't add focus return to the thumbnail or a focus trap; neither is asked for.

**Backdrop.** The backdrop's `onClick` (`:87`) and the figure's `stopPropagation` (`:89`) stay. The button is now inside the figure, so its own `onClick` must still call `setOpen(null)` itself, which it already does (`:94`).

## 3. The overlay is split out so its closing is unit-testable

The unit project has no DOM: *"the root `vitest.config.ts` sets no environment and the app has no jsdom"* (`apps/board/unit/attempt.test.tsx:92`). Board component tests use `renderToStaticMarkup` (e.g. `close.test.tsx:4`). `UseCaseRow` starts with `open === null`, so static markup never contains the overlay, and nothing can click.

So, inside `use-case-row.tsx`, which keeps its React-only import graph per its header comment (`:8-9`):

- **`Lightbox({ image, onClose })`** is exported and renders the dialog. A unit test checks two things:
  - The static markup has `<button … aria-label="close" class="btn sm close">` **inside** the image wrapper and outside `figcaption`.
  - Walking the returned element tree and calling the backdrop's and the button's `onClick` calls `onClose`, and calling the figure's does not.
- **`keyAction(key)`** is exported and returns `'prev' | 'next' | 'close' | null`. The effect at `:27-31` uses it, and a unit test pins `Escape → close` and the arrows.

Together these stand in for *"the button, Escape and the backdrop each close the overlay."* The real click is the acceptance agent's to make on the board.

Don't touch the thumbnail's `<a href>` and its modified-click guard (`:61-69`). That covers the no-scripts and new-tab edges.

## Edges not in the ticket

These were decided rather than asked:

- **Stale page:** a dev board refused before the change needs a restart of `pnpm dev` and a reload. `allowedDevOrigins` is read at start (`router-server.js:207`, `development.config.allowedDevOrigins`).
- **Built board:** unaffected, since that check runs only in development.
- **Null or unknown values, failed reads, retries, concurrency, cost:** none apply.
- **Cost to later tickets:** the exact-equality config test goes red only when someone widens the list, which is the point.

The build step's four checks cover all of this. Nothing here depends on `pnpm test:integration`.
