> **History.** Board addresses in this note (`/task/<id>`, `/pr/…`, `/recipe/…`, `?project=`) are the ones that existed when it was written; they no longer resolve. The current forms are in [1502.md](../1502/design.md).

The new code goes in four places: a pure `src/lib/remember.ts`, `src/proxy.ts`, one small client link, and a choice hook in `palette.tsx`. Three things the ticket does not say decide the shape: the click sites live in server components, the palette has a test that limits what it may import, and the menu and place line lead to the same link.

**Where the code goes**

- **`apps/board/src/lib/remember.ts`**: plain functions with no `next/*`, `node:` or `@lingtai/*` value import. It holds `homeRedirect`, `projectCookie`, `rememberProject` (`document.cookie = projectCookie(choice)`) and the cookie name. Client files will import it, so it has to pass `unit/client-graph.test.ts`. That test's own header says it is *"the unit-half stand-in"* for the Next build, which runs only after the merge. Keep it free of server imports even though nothing before the merge would catch one.
- **`apps/board/src/proxy.ts`**: it goes beside `src/instrumentation.ts`, which confirms the board uses the `src/` layout. It reads `request.nextUrl.searchParams` and `request.cookies.get('lingtai-project')?.value`, calls `homeRedirect`, and returns `NextResponse.redirect(new URL(target, request.url), 307)` or `NextResponse.next()`.
  - Write it as a **synchronous** function. Nothing in it waits, and an `async` here would be one more count in `effect-ratchet.baseline.json`.
  - Build the target from `nextUrl.searchParams`, not from the raw URL string, so Next's internal RSC parameters do not end up in the address bar. A unit test cannot show this; the production-build check in *Done when* is what covers it.
- **Who decodes the cookie**: `homeRedirect` takes the value already decoded. Next's `RequestCookies` decodes it, and `projectCookie` encodes with `encodeURIComponent`, so the two halves match.
  - The pure test cannot see the Next half. If you want the space-in-a-name round trip pinned, build a `RequestCookies` from `next/server` over a `Headers` that carries `projectCookie('a b')`'s value. That needs no IO, so it stays a unit test.
  - If Next ever hands over a value it could not decode, `homeRedirect` treats anything other than a non-empty string as absent.

**The click sites are server components, so the write needs a client link**

`projects.tsx` and `place-line.tsx` have no `'use client'`. `place-line.tsx:4-6` says it is *"Pure, with no import but React and `next/link` … it stays out of every `"use client"` graph."* A server component cannot pass an `onClick`.

Add one client component, `src/app/project-link.tsx` (`'use client'`). It renders `next/link`'s `Link` with every prop passed through, plus `choice: string | undefined`, and its `onClick` calls `rememberProject(choice)`. Use it in place of `Link` at:

- `projects.tsx:79`: *all projects*, `choice={undefined}`, `href="/?project="`.
- `projects.tsx:84-87`: each row, `choice={p}`.
- `place-line.tsx`'s `View`, for the `tickets` view only. Give `PlaceView` an optional `choose?: { project: string | undefined }`, set by `viewsFor` on both `tickets` branches (`:40` with `href: '/?project='`, and `:42`). `View` then renders `ProjectLink` when `choose` is set and a plain `Link` otherwise.
  - Both branches count as choices: from `/recipe/x`, `Tickets` is a person picking `x`.
  - `PRs` and `Recipe` are left alone.

Importing a client component into `place-line.tsx` does not break its rule: the rule is about what the file pulls into a client graph, and `project-link.tsx` pulls in nothing server-side.

Do **not** catch the choice in `FilterMenu` by reading the `href` of the clicked `<a>` (`filter-menu.tsx:31-33` already listens there to close the menu). That handler also sees the menu's *add a repository* row and the streamed rows, and it would turn an href back into a choice, which is the kind of inference the two failed attempts were built on. The choice is a prop.

`G T` is covered without extra work: `palette.tsx:167-170` finds `[data-go="t"]` and calls `el.click()`, which runs `ProjectLink`'s `onClick`. Keep `data-go` on the element `ProjectLink` renders.

**⌘K**

The write goes in `palette.tsx`'s `go` (`:229-236`), not in `search.ts`. `search.ts` builds the index and is pure, and `Entry` already carries `group`. Change `onPick` (`:273`) and the keyboard path (`:259`, `go(fx.go, fx.newTab)`) so that when the picked entry's `group === 'Projects'`, `rememberProject(<that project>)` runs before `router.push` or `window.open`.

- Opening it in a new tab is still a person opening a project, so it writes too.
- Give `Entry` an optional `project?: string`, set at `search.ts:120-125`, rather than parsing it back out of `href`. Check that `fx` from the key handler still carries the entry.
- The `Pages` entry `{ label: 'board', href: '/' }` (`search.ts:69`) **stays a bare `/`**. It is the "take me home" link, so it should land on the remembered project, and it writes nothing.

**A test that goes red unless you change it**: `unit/palette.test.tsx:144` holds `palette.tsx` to one `@/` import (`expect(from).toBe('@/lib/search')`), and `palette.tsx:8` says *"This file imports types, `./skeleton` and `@/lib/search` only."* Widen both to allow `@/lib/remember` as well, and add `'../src/lib/remember.ts'` to the `it.each` at `:147` (*"has no value import of the server"*). Do not get around the check with a relative import.

**`page.tsx`**

Normalise once, where the parameter is read (`page.tsx:1181`): `const param = (await searchParams).project || undefined`. Everything downstream already handles `undefined`:

- `startReads(param)` (`:737-738`)
- `projectKey = param ?? ''` (`:1196`). `/?project=` keeps the key a bare `/` had, so no new skeleton flash.
- the `param !== undefined` branch of the place line (`:1259`)
- `selectedProject` (`board.ts:2015-2016`)

**What the unit tests stand in for**

The rule "a refresh never writes" has no unit test of its own. What stands in for it:

- `homeRedirect` returns `null` whenever `project` is present.
- The proxy file contains no `cookies.set` and no `Set-Cookie`. A one-line source-text assertion in the `homeRedirect` test file is enough.
- `rememberProject` is called only from `project-link.tsx` and `palette.tsx`. A `grep`-style test over `src/` naming those two files would also record the cost to later tickets, if you want it written down.

The two-tab behaviour is checked only by the person in *Done when*. Neither half of the suite runs a browser.
