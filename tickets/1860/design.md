The change stays inside `act`'s `tab` branch (`packages/verify/src/playwright.ts:188-196`). What the ticket leaves open is how to tell "no tab opened" apart from "a tab opened and never loaded". It also leaves open where the wait lives so a unit test can reach it.

**1. Pull the wait out as a function over a small port, the way `settle` is.**
`settle` takes a `Settling` interface (`playwright.ts:79-83`) and not a Playwright `Page`, and `unit/settle.test.ts` tests it with a fake that imports only `{ type Settling, settle }`. Do the same here. Export something like `awaitOpened(watch: TabWatch<P>, first: P, boundMs)`, returning `Effect<P, PageError>`. `TabWatch` should carry only:
- `pages()`
- a wait for the next page with a timeout (in production, `context.waitForEvent('page', { timeout })`)
- `pendingUrl(): string | null` (see 2)

`newestOpened` (`:137`) stays as it is and gives the answer both times: first right away, then again after the wait. Inside `adapt`, `act` builds the real `TabWatch` from `page.context()` and passes it in. The unit tests in a new `unit/tab.test.ts` use a fake whose page shows up after N ms, a fake that already lists one, and a fake that never lists one. Keep the bound a parameter so the tests don't wait 15 s. Production uses a named `TAB_BOUND_MS = 15_000`, and the message is built from that same constant.

**Order matters:** start waiting for the event *before* you re-read `pages()`, or a page that commits between the two reads is missed. The quick path stays: if `newestOpened` finds a page on the first read, return it and start no wait. That covers "a tab opened by an earlier step" and "nothing extra on a fast page".

**2. "Opened but never loaded" needs a listener installed before the step, not during it.**
The ticket's reproduction shows the `page` event fires at commit (6102 ms), not when the tab is created, and with `noopener` (`apps/board/src/app/palette.tsx:240`) there is no `popup` event on the opener either. So inside the `tab` step, nothing on the context can tell "never opened" from "opened, still loading". The one early signal is the one the trace shows: a request from a second page (`page@c616…`, `/report`) about 30 ms after the ⌘Enter. That is during the *previous* step, before `tab` runs.

So `adapt(first)` (`:147`, called once per case at `:441` on the page from `context.newPage()` at `:439`) should add a `context.on('request', …)` listener when it is built. The listener records each navigation request (`req.isNavigationRequest()`) whose frame does not belong to `first` (`req.frame().page() !== first`, so an iframe of the first page is not a new tab), and drops it on `requestfinished` or `requestfailed`. It also keeps the request's page, and `pendingUrl()` skips a request whose page is closed, because a page that closes mid-navigation gets no `requestfailed`. `pendingUrl()` reads the newest one still in flight. A tab that committed and finished loading, or loaded and closed again, is not "pending".

Messages when the bound runs out:
- `pendingUrl() === null`: `no tab was opened by the page within 15 s`
- otherwise: `a tab opened (<url>) but its first load did not finish within 15 s`

The URL comes from the request, which also covers "naming its URL if Playwright has one". Wrap the frame comparison in a try. `request.frame()` on a page Playwright has not listed yet may throw rather than return a frame, and a throw counts as "not `first`". Nothing in this repo settles which happens, and no unit test can: the fake supplies `pendingUrl` directly. Say that in the commit.

The listener lives as long as the adapter, which dies with the case's context (the comment on `adapt` at `:142-145`: *"It dies with the adapter, which `useCase` builds per case"*). So there is nothing to unsubscribe. The case's next `tab` step runs after a `goto`/`open`. It must not take a stale pending URL as evidence, so clear the recorded URL when `goto` (`:168-175`) resets `page = first`.

**3. Everything after the tab is found stays as it is.**
`waitForLoadState('load')` and the `settle` that forgives `unsettled` (`:192-196`, *"a page that stays busy … is the next step's to judge"*, #1846) run unchanged on the page that was found. Two tabs still resolve to the newest, and a closed tab is still not listed, both through `newestOpened`.

**Cost to later steps.** A failing `tab` step now takes 15 s instead of failing at once. A passing step on a fast page takes no longer: either the quick path, or the event arrives as soon as the page commits. Nothing changes in `run.ts` or `ports.ts`. `PageError` already carries a free `message`.

**Checks.** Under #1858 this skips acceptance, so the three fake-context tests are the whole check. Nothing can verify the claim in 2 that the real context sees the second page's request before it lists the page, until the next acceptance run on `next dev`. The trace's `trace.network` entry is what shows the request exists, not that `request.frame()` behaves. `pnpm test`, `pnpm typecheck`, `pnpm lint`, `pnpm fmt:check`. The new IO is `Effect.tryPromise`/`pw(...)` around the Playwright promise, with no new `async` function, so the ratchet does not move.
