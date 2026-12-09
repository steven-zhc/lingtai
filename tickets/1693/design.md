# #1693: design note

## Where each piece goes

**One module holds the event names, and it is the test seam.** Add `apps/site/src/lib/analytics.ts`. It has:

- a typed `track(name, props)` with exactly four names: `install_command_copied`, `language_switched`, `doc_read_to_end` and `github_clicked`
- a `setSink(fn)` that sets where events go
- `startAnalytics(key, refused, load)`, which returns `null` without calling `load` when `key` is `''`, when the browser refuses tracking, or when `load` is `null`; otherwise it starts holding events and returns `load()`
- `hold()`, `clickEvent()` and `trackingRefused()`, the small pure functions the loader and the click listener are made of

`track` does nothing until a sink is set. That covers three cases: a build with no key, every test, and the moment before `posthog-js` has loaded. Once `startAnalytics` has started a load, `track` holds events (at most 50) and `setSink` hands them over in order; if `posthog-js` fails to load they are dropped. With no key nothing is held, so `track` drops. A click on a link that leaves the page before the chunk has arrived is lost: the page never waits for analytics.

The four call sites import `track` and never `posthog-js`. Only the starter component imports `posthog-js`, and only through `KEY ? () => import('posthog-js') : null`, which is a constant `null` in a build without the key. So the unit tests can check both rules the ticket asks for, with no network and no DOM:

- with the key absent, `load` is never called and nothing is held
- `CopyCommand`'s copy handler and `ReadToEnd`'s observer hand the sink the right name and properties

The site has no DOM test environment. `jsdom` and `happy-dom` are in `pnpm-lock.yaml` only as optional peers. The existing tests render with `renderToStaticMarkup` (`apps/site/unit/events.test.tsx:4`). So the tests stub the React hooks, call the component functions, and drive the handlers they build (`unit/analytics-call-sites.test.tsx`); the rest is the pure functions in `lib/analytics.ts`.

**The starter** is a `'use client'` component placed inside `<body>` in `RootHtml` (`apps/site/src/app/root.tsx:74`), with `lang` passed in. It renders `null`. In a `useEffect` it reads `process.env.LINGTAI_SITE_POSTHOG_KEY` and calls `startAnalytics`, and stops there if that returns `null`. Otherwise it imports `posthog-js` and calls `init` with:

- `api_host: '/ingest'`
- `ui_host: 'https://us.posthog.com'`
- `cookieless_mode: 'always'`
- `person_profiles: 'identified_only'`
- `respect_dnt: true`
- `capture_pageview: 'history_change'`
- `capture_pageleave: true`
- heatmaps on

`init`'s `loaded` callback calls `register({ lang })`; then the component calls `setSink`.

Check every option name against the `.d.ts` of the `posthog-js` version you install, under `node_modules/posthog-js`. Do not work from memory: `cookieless_mode` and the `capture_pageview` setting that follows history changes are both recent additions.

**Pageviews must follow history changes.** The docs move between pages with `next/link` (`apps/site/src/app/docs/doc-page.tsx:100`, `chrome.tsx`, `doctree.tsx`), which navigates on the client. A pageview sent only at `init` would miss every chapter after the first. A switch between English and Chinese is different: it crosses root layouts (`(en)/layout.tsx` and `(zh)/zh/layout.tsx`), which forces a full page load. So a `lang` registered at init stays correct for the life of the page.

**Pass the key through `env:` in `next.config.ts` as `process.env.LINGTAI_SITE_POSTHOG_KEY ?? ''`.** Next inlines `env:` values at build time, so an unset variable must become an empty string, never `undefined`. The file's header comment calls `output: 'export'` (`next.config.ts:26`) *the load-bearing line in this file* (`:4`). That line does not change.

## The four call sites

- **Copy.** Add `track('install_command_copied', {})` inside `if (ok)` in `apps/site/src/app/copy-command.tsx:41`. `CopyCommand` takes only `{ command, copy }` (`:20`). It needs no `lang` prop, because `lang` was registered at init and rides on every event.
- **Language switch.** `LangSwitch` (`apps/site/src/app/lang-switch.tsx`) carries `data-lang-switch={target}` on its `<a>`; the starter's one click listener on `document` turns it into `{ from: lang, to: target }` through `clickEvent`. Leave `href` alone: the `withChoice` comment (`:8–14`) explains why the choice must travel in the link.
- **End of a chapter.** `DocPage` is `async` (`doc-page.tsx:60`), so it cannot watch scrolling itself. Inside `<article>`, right after `<Document …/>`, it renders `<ReadToEnd key={slug} slug={slug} lang={lang} />`. That client component renders one empty sentinel element and watches it with an `IntersectionObserver`. The first time the sentinel is on screen, it sends the event and disconnects. Without `key={slug}`, a watcher could be reused or skipped when a `Link` moves to the next chapter. With it, each chapter counts as a new page load for this event.
- **GitHub.** `Bar` and `Foot` in `apps/site/src/app/chrome.tsx` are server components (no `'use client'`) and stay so: their links to `REPO` (`:75` and `:94`) are unchanged, so `unit/home-render.snap.html` stays byte-for-byte the same. The same document listener recognises an anchor whose `href` is `REPO_URL` (kept equal to `REPO`, and a test holds that) and sends `{ page: location.pathname }`. A link to a single issue does not match.

**Two of the events leave the page.** `language_switched` and `github_clicked` fire on a click that unloads the page, and they are captured with `posthog-js`'s default options: no `send_instantly` and no `sendBeacon` transport are requested, and the click is never prevented or delayed. Whether they arrive can only be settled from PostHog's data, not from this repository's log. Every switch adds `?lang=` to the URL (`lang-switch.tsx:16`), so compare the count of `language_switched` events with the count of `$pageview` events whose `$current_url` carries `?lang=`; a persistent gap is the cost of the events lost on a slow connection.

## The proxy

The proxy lives in `apps/site/functions/ingest/[[path]].ts`. Export a pure `upstreamOf(url: URL): URL`:

- `/ingest/static/*` goes to `us-assets.i.posthog.com`
- everything else under `/ingest/*` goes to `us.i.posthog.com`
- the query string is kept

`onRequest` builds a new request from that URL with the same method, body and headers, then:

- deletes the `cookie` header
- **sets `X-Forwarded-For` from `CF-Connecting-IP`**

The ticket does not mention that last step, and it is the trap in this proxy. Cookieless mode counts visitors with a server-side hash that includes the IP. Without the client's IP, PostHog sees Cloudflare's address instead. Every visitor coming through the same edge then collapses into one visitor per day, and every country reads as Cloudflare's. The page still looks fine. After the deploy, check the spread of `$ip` and `$geoip_country_code` on incoming events in PostHog. Whether PostHog keeps those IPs at all is a project setting, not code.

If the upstream request throws, `onRequest` answers `502` and never retries.

**Typing and checks:**

- Type the handler with the standard `Request` and `Response` from the site's `DOM` lib (`apps/site/tsconfig.json:4`), as `(context: { request: Request }) => Promise<Response>`.
- Do not add `@cloudflare/workers-types`.
- Import nothing. Wrangler bundles this file on its own, without the site's `@/` paths.
- `tsconfig.json`'s `include` (`:9`) does not list `functions`, so `pnpm typecheck` would never see the file. Add `"functions"` to it.
- The unit test imports `upstreamOf` from the bracketed path. That works: the `unit` project's include is `{apps,packages}/*/unit/**/*.test.ts?(x)` (`vitest.config.ts`), and it does not care where the imported file lives.
- The Effect ratchet does not reach this file, because `apps/site` is not in `PACKAGES` (`packages/domain/unit/effect-ratchet.test.ts:38–50`). An `async` handler here moves no baseline.

With a `functions/` directory present, Pages sends only the function's own path, `/ingest/*`, to the function. Static files, `public/_headers` and `public/_redirects` are served as before.

## The two deploys

- **`.github/workflows/deploy-site.yml`**
  - Give the build step `env: LINGTAI_SITE_POSTHOG_KEY: ${{ vars.LINGTAI_SITE_POSTHOG_KEY }}`.
  - Give the upload step `working-directory: apps/site`, and change `pages deploy apps/site/out` (`:55`) to `pages deploy out`. The `--commit-message` uses `git log`, which works from a subdirectory.
  - The header comment names two secrets and no variable (`:8–9`). Update it.
- **`scripts/deploy-site.sh`**
  - Change `out=apps/site/out` (`:40`), and `cd "$root/apps/site"` before the wrangler call (`:56`). The dirty-tree check and `pnpm --filter` stay at the root.
  - If `LINGTAI_SITE_POSTHOG_KEY` is unset, print one line to stderr and carry on. Do not stop: a hand deploy without the key is still a valid deploy.
  - Rewrite the comment at `:6`, which says *No environment is needed*, and add the key to the optional settings at `:27–32`.

Nothing before the merge can check the upload. When it works, wrangler's own output says it compiled and uploaded a Functions bundle beside the assets. After the deploy, `/ingest/decide` should answer something other than 404. Write both into the PR body as checks for the operator.

## The ADR this edits

Two lines in `doc/decisions/0112-the-site-projects-the-repository.md` stop being true:

- §1: *The site is `output: "export"`, with no server behind it.* A Pages Function is a server, even though it only passes bytes along.
- §11 says the script *deploys `apps/site/out`* from the root.

This repository keeps one ADR per topic in `doc/decisions/` and edits it in place (`CLAUDE.md`). So the answer is an **edit to 0112** in the same PR, not a superseding file. The §1 edit says:

- the export stays an export
- the only server-side code is a stateless forwarder under `functions/ingest/`, which reads no log and holds no credential
- the page never depends on it

The §11 edit names the working directory. The archived `doc/decisions-archive/0035-the-site-is-a-projection.md` §1 makes the same no-server claim (`:36–38`). Leave it untouched, because archived ADRs are never edited.

## What stands in for checks nobody can run

The only test that runs Next's build is `apps/release/integration/build.test.ts`, in the integration half, which is out of reach here. These unit-level checks stand in for it:

- `startAnalytics('', …)` never calls `load` and holds nothing
- `CopyCommand` and `ReadToEnd` hand the sink their names and properties, and `clickEvent` names the other two
- `upstreamOf` maps `/ingest/static/x.js`, `/ingest/e/?ip=1` and `/ingest/decide?v=3` correctly
- `home-render.snap.html` is unchanged

**Also run `pnpm --filter @lingtai/site build` once without the key**, then grep `apps/site/out/**/*.html` for `posthog`; there should be no hits. Read the matching Done-when line as a claim about the pages only. A `posthog-js` chunk may still sit under `out/_next/static/chunks/`, because Next analyses `import()` at build time. While the key is empty, nothing loads that chunk and no request is made.
