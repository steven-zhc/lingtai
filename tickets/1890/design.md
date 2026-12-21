# Design note for #1890: one example-project block, remembered

## Start from attempt 1's code

Cherry-pick `ace0bf685` from `agent/1890`. Leave out `3f53e15df`: that is attempt 1's design note, and this note replaces it. The code already has the right shape, and almost all of it stays:

- **Where things go**
  - `remarkProjectTabs(source)` and `PROJECT_TABS` go in `apps/site/src/app/docs/document.tsx`.
  - `PROJECT_KEY`, `PROJECTS` and `PROJECT_SCRIPT` go in a new `apps/site/src/app/docs/project-choice.ts`.
  - `ShellTabs` in `apps/site/src/app/docs/shell-tabs.tsx` gets an optional `project` mode.
  - The inline script is rendered by `Document` just before each project block, and `adoptProject` covers a block reached by client navigation. `RootHtml` only carries `suppressHydrationWarning`.
  - The CSS rules keyed on `html[data-project]` go at the end of `apps/site/src/app/site.css`.
  - The tests go in `apps/site/unit/project-tabs.test.tsx`.
- **The plugin is its own, and `project` is not added to `BLOCKS`.**
  - `remarkBlocks` matches `<!-- site: project -->` with `MARKER` (`document.tsx:208`). It then skips it at `if (found === null || block === undefined || !BLOCKS.includes(block) || next === undefined) continue` (`:226`).
  - The closing marker cannot match `MARKER` at all, because of its `/`.
  - Adding `project` to `BLOCKS` (`:206`) would make `remarkBlocks` remove the marker and put a class on the `**Express**` paragraph.
- **The plugin runs last and on every page.**
  - Shell tabs and way tabs are limited by slug (`document.tsx:460-461`), and `panel` runs to the next heading (`:229-237`).
  - Running after all of them means a forbidden nesting is already plain structure when the plugin looks:
    - a marker that is not a top-level child sits inside a `wayPanel` or a `blockPanel`;
    - a `shellTabs` or `wayTabs` node between the markers means tabs inside the block.
  - The plugin finds every marker before it groups anything. Otherwise a way tab that swallowed only the closing marker would be reported as "no closing marker", which is the wrong name.
- **A refusal is a `throw` that names `source:line`.** The page is rendered during the static export (`next.config.ts:26`, `output: 'export'`), so the throw fails the build on that page.
- **`project-tabs` is added to `SANITIZE.attributes.div` (`document.tsx:38`).** Otherwise the sanitiser removes the class, and the `div` override (`:396`) never sees it.
- **Labels.** `**Express**` and `**Django**` are product names, written the same on English and Chinese pages. Only the legend, the small type (`Node · MongoDB` / `Python · SQLite`) and *Your choice holds on every page* change with the language, in `PROJECT_TABS` beside `WAYS` (`:107-110`). The stored values are `express` and `django` in both languages, so the choice is shared.

## Fix in attempt 1's code

1. **A block whose Django part is empty is drawn instead of refused.**
   - The order check is `if (a[0] !== 0 || (b[0] ?? 0) < 2)`. That catches an empty Express part, but `inside.slice(cut + 1)` can still be empty after `**Django**`.
   - Refuse that case too, by name, and add it to the test table beside `'an empty part'`.
   - The ticket says a block "is never drawn half", and an empty tab is half.
2. **The test that renders every published page has its own exclusion list** (`design`, `decisions*`, `experiments`).
   - Keep the test. Before the merge it is the only thing that turns a later doc ticket's malformed block red. Today only `next build` would see it, in `apps/release/integration/build.test.ts`, which runs after the merge.
   - It reads `doc/` the same way `site-blocks.test.tsx:8-9` already does inside `unit/`.
   - Its exclusion list is a second copy of what the site publishes, and that copy will drift. Prefer walking every `.md` under `doc/`. The only thing asserted is "does not throw", and only a raw top-level project marker can throw.
3. **The PR description links `doc/design/docs-project-choice.html`** (*Done when*), and says the edge below is decided on purpose.

## Decided: only a page with a project block reads the choice

The edge says *"a page with no project block: nothing is read or written."* So there is no script in `RootHtml`, and **a maintainer must not put one there**: it would read storage on `/` and on every docs page without a block. The choice is read in two places, and both belong to a block:

- **A full page load.** `Document` renders `PROJECT_SCRIPT` inline just before the page's first project block, so `data-js` and `data-project` are on `<html>` before that block's first frame, and CSS draws the chosen part. The script trusts nothing it reads: a value other than `express` or `django` becomes `express`, and the stored value is left as it is. It also listens, in the capture phase, for a click on a project radio, so the tabs switch before or without hydration; a bubbling listener would never see a click that React's root capture handler stops while it cannot yet hydrate.
- **A client navigation.** `(en)/layout.tsx` is the one root for `/` and `/docs/…` (`root.tsx:66-70`) and docs pages link with `next/link` (`doc-page.tsx:124,131`, `doctree.tsx:26`), so `<html>` stays and an inline script in the new page's markup never runs. `ShellTabs`' `useLayoutEffect` calls `adoptProject`, which does the same read, once, and only for a page that has a block.
- **The only write is the reader's own click**, in the script's listener and in `ShellTabs`' `choose`.
- **The inline script is allowed.**
  - `rich.tsx:7` says *"Never `dangerouslySetInnerHTML`"* about translated copy. The script is a module constant with no input.
  - `apps/site/public/_headers` sets no Content-Security-Policy (it has rules for `/install.sh` and `/opengraph-image` only), so nothing blocks an inline script.
- **`<html>` needs `suppressHydrationWarning`,** because the script sets `data-js` and `data-project` before React hydrates.

### Not `RememberedLang`'s pattern

Which part shows and which tab is lit both follow `html[data-project]` when scripts are on.

- **Lit tab.** The base rule `.shell-tab-list label:has(input:checked)` (`site.css:1141`) would light Express until hydration, because `ShellTabs` checks the first radio (`shell-tabs.tsx:35`, `defaultChecked={index === 0}`). Attempt 1's `html[data-js][data-project=…]` rules override it.
- **Scripts off.** `html:not([data-js])` brings back the radios' own rule.
- **Radios after hydration.** `ShellTabs` syncs them in a `useLayoutEffect` (which also runs `adoptProject` for a client navigation), so assistive technology and a reload agree with what CSS draws.

`project` panels use `.pv` and never `.shell-panel`. So the `:checked` list at `site.css:1158-1162` is not extended, and the shell tabs and way tabs stay as they are (out of scope).

## What `pnpm test` cannot see

Several behaviours only a browser shows:

- no flash of Express;
- the choice surviving a reload;
- the page with scripts off;
- the match with the mock.

Nothing in `pnpm test` runs CSS or a first paint, and the answer to attempt 1 moved the visual comparison to the first chapter that uses the block (#1905). The unit-level claims that stand in for them:

- `PROJECT_SCRIPT`, run through `new Function('document', 'localStorage', …)` against plain objects:
  - a stored `django` gives `data-project="django"`;
  - `fish`, `null` or a throwing `getItem` gives `express`;
  - `setItem` is never called.
- The server markup always carries both parts, with Express checked. That is exactly what a reader with scripts off gets.

Assert on fragments, as `tutorial-tabs.test.tsx` does. Never assert a whole page's HTML.
