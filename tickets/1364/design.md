> **History.** Board addresses in this note (`/task/<id>`, `/pr/…`, `/recipe/…`, `?project=`) are the ones that existed when it was written; they no longer resolve. The current forms are in [1502.md](../1502/design.md).

The move itself is what the ticket says: in `src/app/pr/[project]/page.tsx:82` and `src/app/pr/[project]/[n]/page.tsx:103`, cut `<FooterFetched />` and paste it as the first line after `</main>`. It stays inside `<Follow>`. Nothing else in either file changes. The one decision the ticket leaves open is where the test goes and what form it takes.

**Put the test in `apps/board/unit/footer-fetched.test.tsx`, not in `pr-page.test.tsx`.** That file already has a `describe('where the footer is mounted')` block (`footer-fetched.test.tsx:44-62`). Its `mounted` list names four files: `task/[id]/layout.tsx`, `report/page.tsx`, `backlog/page.tsx` and `recipe/[project]/page.tsx`. Its test reads each file's source and checks it `toContain('<FooterFetched')`. Make these changes there:

- Add `'app/pr/[project]/page.tsx'` and `'app/pr/[project]/[n]/page.tsx'` to `mounted`. Today neither file is on that list, which is part of why the misplacement went unnoticed.
- Change the assertion so it checks the order, not just that the footer is present: `expect(read(file)).toMatch(/<\/main>\s*<FooterFetched \/>/)`. Run it against all six files, not only the two PR pages. The four pages that are right today will pass it, and if any page later moves the footer inside `<main>`, the test goes red.
- The test title currently says "ends in <FooterFetched". Rename it to describe the new rule, e.g. `'%s mounts <FooterFetched /> after </main>, never inside it'`.

Do not render the pages in the test. Both PR pages are async server components that await `onBoardProjects`, `readProjectLocks`, `placeViewsOf` and `pauseSlot` (`pr/[project]/page.tsx:55-71`). Rendering them would mean mocking all of those, and that would hit the filesystem or the store, which puts it in the integration half (0060 §1). The existing block reads source text with `readFileSync` against `src/`, and that is the pattern to follow. `pr-page.test.tsx` renders `PrDetail` and `prPage` only (`pr-page.test.tsx:13-14`). It never renders the route files, so it is the wrong home for this test.

When you check your change, look for these traps:

- `oxfmt` may reflow the JSX, but it keeps `</main>` and `<FooterFetched />` on adjacent lines. That is why the regex allows any whitespace between them and nothing else.
- Neither PR page passes props to the footer, so the self-closing `<FooterFetched />` in the regex matches all six files as they are written now. Confirm this with `grep -n FooterFetched` across the six files before relying on it.

No CSS changes, no ADR, and no ratchet movement: the change adds no `async` function and no `Effect.run*` call. The check by eye on `/p/lingtai/pr` is the only proof that the footer actually sits at the window's bottom. The unit test pins only the element order, as the ticket's Edges section intends.
