The shape is settled by the ticket except for six points, and each one is decided below. None of them needs a person's answer.

**1. The 500 buttons: the ticket wins, and the style page is changed in the same commit.** The style page's table gives the 500 row *Copy lingtai doctor* and **Try again** (`doc/design/the-board-style.md:146`). The ticket asks for **Reload** and *Copy details*, and its *Done when* tests *Copy details*. Build the ticket's version. In this change, edit line 146 to `| a page that threw | warning triangle | *error · 500* | *Copy details* | **Reload** |` so the page and its spec agree. This is a design doc and not an ADR, so an edit is right and no superseding file is needed.

The ticket names no secondary button for the 404. Use the style page's *Add a repository* (`the-board-style.md:145`) as a link to `/setup`, with **All projects** as the primary.

**2. Make `ErrorPage` take its buttons as props, and draw the bar with the existing `Bar`.**
- `ErrorPage` lives in `src/app/error-page.tsx`. It takes the case (`404 | 500 | 503`), the title, the explanation, a `primary` and a `secondary` node, the longer help, and the facts line.
- It imports nothing but React. That way `not-found.tsx` (a server file) and `error.tsx` (a client file) can both render it.
- The copy buttons and the 30 s timer belong to `error.tsx`, not to `ErrorPage`.
- `client-graph.test.ts:7-16` is the unit-level stand-in for the post-merge Next build, *"the only thing that really sees a server-only import inside a client graph"*. It checks the new client file automatically.

For the bar in `error.tsx`, the ticket says a client component *"cannot render the server `Bar`"*. In fact `bar.tsx` is not a server file: *"Pure, with no import but React and `next/link`, as `footer.tsx` is: the footer is in a `"use client"` graph and this stays importable the same way"* (`apps/board/src/app/bar.tsx:5-6`). So the minimal bar is `<Bar project={fromPath}>` with no `actions` and no `pause`. That is *Lingtai / <project>*, with no health dot and no menus, as the style page asks (`the-board-style.md:117-120`).

`fromPath` is the decoded first segment after `/p/` in `usePathname()`. If it does not decode, it is `undefined`, the same rule as `decodeName` in `p/[project]/layout.tsx:20-26`.

If `client-graph.test.ts` goes red on that import, fall back to a local line of two `Link`s. Do not drop the bar.

The 404 draws the same `Bar`, server-side. The style page says *"A not-found page (404) draws the bar as every page does"* (`the-board-style.md:117`), and `not-found.tsx` today draws none (`not-found.tsx:20-40`).

**3. Take the board's commit from the build, not from the route.**
- `apps/release/src/build.ts:94` already sets `LINGTAI_BUILD_ID: commit(root)`. That value is the full `HEAD`, or `'dev'` outside a checkout (`build.ts:226-229`). It is used only for `generateBuildId` (`apps/board/next.config.ts`, last lines).
- Add `env: { LINGTAI_BOARD_COMMIT: process.env['LINGTAI_BUILD_ID'] ?? 'dev' }` to `next.config.ts`. Next inlines it into the client bundle, and `error.tsx` shows its first 7 characters (`board 688f592`).
- Reason: the facts line still carries the commit when the route itself cannot be reached, which is the dying-process case in the ticket's Edges. A commit that came back in the route's answer would be missing exactly then.
- Under vitest the variable is unset, so the test asserts `board dev` or stubs `process.env`.

**4. The new route and its answer.** Add `src/app/api/log/route.ts`, following the shape of `api/footer/route.ts:1-8`:
- `export const dynamic = 'force-dynamic'`.
- `GET` calls `readRegistered()` once (`src/lib/locks.ts:52-61`) and answers `200 {readable: true}` on success, or `200 {readable: false}` on failure.
- Always 200. The client then reads only "fetch rejected or not ok" as *cannot tell* (500 variant), never as *unreadable*. Only an explicit `{readable:false}` gives the 503.

This adds no IO function of its own. `apps/board` is not in `effect-ratchet.baseline.json` (stated in the ticket), and `async function GET` matches the footer route.

**5. `proxy.ts`: widen the matcher, keep the old 404, and set the header on the request, not the response.**
- Today line 14 returns 404 for any matched path that carries `?project=` (`proxy.ts:14`). With `/p/:path*` in the matcher, `/p/x/…?project=y` would start answering 404. So guard that line with `pathname === '/' || pathname === '/landed' || pathname === '/backlog'`.
- Pass the pathname with `NextResponse.next({ request: { headers } })`, cloning `request.headers` and setting e.g. `x-lingtai-path`. A header on the *response* is not visible to `headers()` in the page.
- Keep the `/` redirect branch (`proxy.ts:15-17`) as it is.
- Two tests will go red and must be changed, not deleted: `apps/board/unit/no-old-routes.test.ts:39` pins `config.matcher` to exactly `['/', '/landed', '/backlog']`, and `:38`'s name says the old routes are not in the matcher. Add cases there:
  - `/p/x?project=y` is not 404;
  - `/p/x/t/1` passes through with the header set on the forwarded request (read it from the `x-middleware-request-x-lingtai-path` response header that `NextResponse.next({request})` writes).

**6. Choose the 404's title from the registry, not from the address alone.** `app/not-found.tsx` is the only not-found boundary, so it also catches the ticket page's and recipe page's own `notFound()` (`p/[project]/recipe/page.tsx:433`) for projects that exist. The rule:
- Take `name` from the header's `/p/<seg>`.
- If there is no header or no `/p/` segment → *Nothing at this address*.
- If the registry read succeeds and `name` is registered → *Nothing at this address*. The object wording belongs to #1574, and "No project called <a project that exists>" would be false.
- Otherwise → *No project called <name>*.
- A failed registry read keeps the sentence *the list of projects could not be read* (`not-found.tsx:3-4`, *"A failed read is a sentence here and never a throw"*) and still uses the name. That follows the ticket's Edges; the resulting misstatement is limited to a known project's object 404 while the log is down.
- Keep `await connection()` (`not-found.tsx:13-15`): without it the page is prerendered with the build's registry.

**`error.tsx`'s state machine**
- States: `asking` → `broke` (500) or `unreadable` (503).
- Ask the route once per mounted error, in an effect keyed on `error.digest`, with `fetch('/api/log', { cache: 'no-store' })` and a request-id guard like `footer-fetched.tsx:19-27`.
- While `asking`, render the 500 layout with buttons disabled rather than a blank page.
- In `unreadable`, use one `setTimeout(30_000)` and re-arm it only after each answer comes back, never a `setInterval`. That way two asks are never in flight in one tab. Clear it on unmount.
- On `{readable:true}`, call `startTransition(() => { router.refresh(); reset() })`. If the page throws again, the boundary remounts with a new `error`, and the effect asks once more. The same thing happens when a person presses **Try again**.
- Address is `location.pathname + location.search`. Time is captured once at mount, as ISO. `digest` is `error.digest ?? 'none'`.
- *Copy details* copies the four lines through `navigator.clipboard.writeText`. A rejected copy is said in place and never thrown, because a throw inside the boundary escapes to the root.

**"No page pays" without the integration half.** The ticket offers a test that renders a normal page and asserts the route was not called. A source test is cheaper and catches regressions as well: scan `src/` the way `client-graph.test.ts` does and assert that the string `/api/log` occurs in `app/error.tsx` and nowhere else, and never in `proxy.ts` or any `layout.tsx`.

**Visual check.** The 1440 px light and dark check is the only place where the proxy header is seen to reach `headers()` on a real request, so it needs a person on the production build. Nothing in `pnpm test` proves the header gets through Next's request pipeline, and `pnpm test:integration` does not cover it either.

**Tests to add:**
- `not-found.test.tsx`: mock `next/headers` and `@/lib/locks.ts`, covering the four title and list cases from point 6.
- `error-boundary.test.tsx`: stub `fetch`, use fake timers, and cover readable → 500 with facts and copy; unreadable → 503, then one more fetch at 30 s and none before it; and fetch rejected → 500.
- `error-page.test.tsx`: the parts and the `<details>` collapsed by default.

`button-css.test.ts` stays as it is.
