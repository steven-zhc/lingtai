The layout goes in one new file and the 404 page in another, and no existing file has to change. Three things are not obvious from the ticket, so it is worth a short note.

## Where it goes

**`apps/board/src/app/p/[project]/layout.tsx`** (new). It is an async server component, `({ params, children })`:

1. `const name = decodeURIComponent((await params).project)`. Every page does this itself today: `recipe/page.tsx:413` and `app/p/[project]/page.tsx:8`.
2. Read the registered names through `readRegistered()` (`lib/locks.ts:52`, *"read once however many places of one render ask"*). Map and filter them the same way the recipe page does: `projects.map((p) => p.project).filter((p): p is string => p !== null)` (`recipe/page.tsx:434`). If `name` is in that list, return `children` at once. `onBoardProjects` is not called.
3. Only when the name is not registered, call `onBoardProjects()` (`lib/board.ts:2015`, not cached). If the name is there, return `children`.
4. If it is in neither list, call `notFound()`.
5. If either read throws, return `children`.

**`apps/board/src/app/not-found.tsx`** (new, at the root). It awaits `readRegistered()` and lists each name as a link to `homePath(name)` (`lib/paths`, the one `app/p/[project]/page.tsx:9` redirects to). When there are no names it says so in one sentence. When the read throws, it says the list could not be read. That is a sentence on the 404 page, not a throw: an error thrown from the not-found boundary would replace the 404 with Next's error page. Pages and the layout throw this 404 inside one request, so the same cached read is reused. A URL that matches no route also renders this page, and that is fine.

**New unit test** `apps/board/unit/project-layout.test.tsx`. Copy the harness from `unit/task-layout-spans.test.ts:13-60`:
- Mock `react`'s `cache` with a map per render. React memoizes only inside a server render, and the comment at `:14` says so.
- Mock `next/navigation`'s `notFound` to throw `NEXT_NOT_FOUND`.
- Mock `readRegistered` and `onBoardProjects` directly with `vi.mock('../src/lib/locks.ts', …)` and `vi.mock('../src/lib/board.ts', …)`. That file shows that mocking the relative path also replaces what the `@/lib/…` import gets (`:62-63`).

The cases are the five in *Done when*. The last one asserts `onBoardProjects` was never called for `a`.

## The decision the ticket leaves implicit: keep `notFound()` outside every `try`

Next's `notFound()` works by throwing. If the "a failed read renders the children" rule is written as a `try { … if (!known) notFound() } catch { return children }`, the `catch` swallows Next's own throw. Every unknown name then renders at 200, which is the bug this ticket fixes, and nothing goes red. The ticket layout already keeps them apart for this reason (`ticket/[n]/layout.tsx:330-331`): *"the `notFound()` calls stay outside, so Next's throw is not a failed stage."*

So the shape is:
- each read sits in its own `.then(ok, () => null)` or `try`, giving `string[] | null`, where `null` means unreadable;
- a `null` returns `children`;
- `notFound()` is called once, after both reads, at the top level.

The unit test's `xxd` case only catches this mistake if the mocked `notFound` throws, as the harness above does. A mock that just records the call would pass either way.

## Smaller decisions, made

- **`/p/<name>` itself** is wrapped by the layout, because Next applies a segment's `layout.tsx` to its `page.tsx`. An unknown name's 404 is thrown by the layout, so the response is a 404 rather than a redirect to an address that 404s. Next renders a layout and its page concurrently, so the redirect may still be evaluated while the read is pending; the layout's `notFound()` is what decides the response. Say this in the commit, as the ticket asks.
- **Nested ticket pages.** `ticket/[n]/layout.tsx` sits under the new layout. Its `knowable` (`lib/task.ts:2007-2012`) reads `readProject(parsed.project)`, which is a different read from `readRegistered`, so the two checks stay independent. For an unknown name the outer layout throws not-found; Next renders segments concurrently, so `knowable` may still run while the registry read is pending, and its result is discarded. It is not a barrier. For a known name it adds nothing. A project parameter that does not decode is passed through to the children (the ticket layout's `ticketIdOf` answers it with `notFound()`, as before). `unit/task-layout-spans.test.ts` renders `TaskLayout` directly (`:65`), so it does not see the new layout, and its *one `projects.load`* assertions (`:125`) do not move.
- **No first byte waits for a second read.** The home page already asks for `readRegistered()` (`app/page.tsx:771`), and so do the PR pages (`pr/page.tsx:74`, `pr/[n]/page.tsx:110`) and the place line (`lib/place-bar.ts:34`). The layout's await is the first call to that cached promise, and theirs reuse it. The layout adds no second read and no ordering guarantee: Next renders the page beside the layout's read, not after it.
- **A refused store.** `Home` draws `NotSetUp` before any read (`app/page.tsx:1230-1231`, *"a refused store makes `loadBoard` throw the same sentence"*). With a refused store, `readRegistered` goes through `requestStore()` (`lib/locks.ts:55`) and rejects. The layout then takes its "unreadable" branch and renders `children`, so `NotSetUp` still shows. This is the ticket's failed-read case, and the throwing-`readRegistered` unit case covers it.
- **No `Effect` and no raised ratchet.** The layout is a React server component at the host's edge, like `ticket/[n]/layout.tsx`, and calls two existing functions. It adds no new IO function. If `effect-ratchet.test.ts` goes red, the layout grew a helper that should be inlined, not a reason to raise the baseline.

## Out of reach

The HTTP status is the only claim here a unit test cannot make. The unit test proves only that the layout function throws not-found for an unknown name and returns its `children` otherwise; it passes a string as `children`, so it says nothing about when Next renders the child segments. It does not prove the streamed response carries a 404. That holds today only because nothing sits between the root and this layout: `app/` has no `loading.tsx`, and the only one under `p/` is `ticket/[n]/sandbox/loading.tsx`. A `loading.tsx` added later at `app/` or `app/p/` would wrap this layout in Suspense and turn the 404 into a 200 without any unit test noticing. The `curl -w '%{http_code}'` check in *Done when* is the only thing that verifies the status, so it has to be run against `next dev`, not skipped.
