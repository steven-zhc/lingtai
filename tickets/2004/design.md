# #2004: shape of the change

## Where it goes

- **`packages/verify/src/ports.ts:164`**: add `unstyled(): Effect.Effect<{ url: string; own: boolean } | null, PageError>` to the `Page` interface, next to `window()`. Write a doc comment that gives the rule in one paragraph. The other methods on this interface document themselves the same way.
- **New file, `packages/verify/src/stylesheets.ts`**: two pieces, both free of Playwright.
  - `unstyledOf(requests, uses, origin)` is the pure function the ticket asks for. It takes the requests of one document, the ordered list of addresses the document uses, and the document's origin.
  - A small **recorder** that takes plain events and hands back the requests of one document. It is keyed by an opaque page value, like `TabWatch<P>` at `playwright.ts:308`. `newestOpened` and `awaitOpened` (`playwright.ts:299`, `:322`) are the precedent: generic over `P` and tested in `unit/tab.test.ts` with no browser.
- **`adapt` (`playwright.ts:352`)** only wires Playwright events into the recorder. It also runs one `page.evaluate` that reads the addresses the document uses and its `location.origin`.
- **Unit tests**: put them in a new `packages/verify/unit/unstyled.test.ts`. The fakes add `unstyled: () => Effect.succeed(null)` at `run.test.ts:100`, `translation.test.ts:240`, `verify-machine.test.ts:41` and `verify-run-seed.test.ts:161`. Those are the `addCookies` lines in each fake.

## The decision the ticket leaves open: what "the document" is

Playwright has no document id. The main `Frame` object stays the same across navigations, so `req.frame()` cannot tell two documents of one tab apart. Each page therefore keeps a **document number**:

- **When it goes up**: when that page's main frame gets the *response* to a navigation request (`req.isNavigationRequest() && req.frame() === page.mainFrame()`). The response is the closest event Playwright gives to commit. The old document can still make requests until then. The new document cannot start a stylesheet request before then, because there is no HTML to parse yet. It goes up only for a response that replaces the document on display: a redirect hop (301, 302, 303, 307 or 308 that has a `Location`, the statuses Chromium follows; a 300 or a 3xx without a `Location` is an answer and replaces the document), a 204 or 205 and a download (`content-disposition: attachment`) leave the document and its records where they are, and a navigation that fails raises nothing.
- **Not the `request` event**: a navigation that is still loading would hide the failures of the document that is still showing.
- **Not `framenavigated`**: Playwright also fires it for `history.pushState`, and the ticket says `pushState` is not a new document. This claim is about the library, not this codebase. The integration case below settles it. Add one: a 404 stylesheet, then `pushState`, should still name the stylesheet.

Each stylesheet request is tagged with its page and that page's document number **when the `request` event arrives**. A stylesheet request has `resourceType() === 'stylesheet'`, which covers both links and `@import`s. `unstyled()` reads only records where the page is the current `page` and the number is that page's current number. This one rule covers the popup case, the before-a-navigation case, and the after-a-`tab` case. `page` is already the tab's page after `act('tab')` (`playwright.ts:428`).

### Requests that are not recorded

- **From a child frame** (`req.frame() !== page.mainFrame()`): an iframe's stylesheets are a different document.
- **When `req.frame().page()` throws**: the existing listener already tolerates this (`playwright.ts:366`: *"A frame Playwright has not listed yet may throw"*).

Both cases can only make the answer null. They never name a stylesheet the document does not use.

### Navigation and closing

`goto` clears `inFlight` (`playwright.ts:392–395`). Leave the new records alone there. The document number already separates them, and the old ones can be dropped whenever the number goes up.

If the page **navigates while `unstyled()` is being asked**:

- Read the document number before and after the `evaluate`.
- If it changed, fail with `PageError` and a message saying the page navigated while its stylesheets were being read.
- `evaluate` usually rejects anyway ("Execution context was destroyed"), and `pw` (`playwright.ts:26`) turns that into a `PageError`.

A **closed page** rejects the same way.

## Turning Playwright events into outcomes

**Handlers stay synchronous.** `effect-ratchet.baseline.json` has `"packages/verify": { "async": 0, "run": 0 }` (`packages/domain/unit/effect-ratchet.baseline.json:15`). One `async` listener, or an `await req.response()` inside `requestfinished`, turns the ratchet red. Use these events instead:

- **`response`** gives `status()` and `headers()['content-type']` synchronously.
  - A 301, 302, 303, 307 or 308 with a `Location` is a redirect hop (a 300 is not: Chromium shows it). It is not a final answer, so the request stays in flight.
- **`requestfailed`** means it failed. A 404 sends both a 404 response and `requestfailed` (the probe's first row), and either one alone is enough.
- **The address first asked for** is found by walking `req.redirectedFrom()` back to the start of the chain. Every hop is recorded under that address.

**Content type**: take the media type before any `;`, trimmed and lower-cased, and compare it with `text/css`. A missing or empty header counts as not given.

## The pure function

`unstyledOf` works like this:

1. Group the requests by the address first asked for.
2. For each address, the **last settled** outcome decides. A later success clears an earlier failure. A request with no settled outcome is still in flight, so it is not a failure.
3. Go through `uses` in order. Each use matches a request address after the `#fragment` is removed from the link's `href`.
4. Return the first one that failed and is from another server. Otherwise return the first one that failed. Otherwise return null.
5. `own` is true when `new URL(first).origin === origin`.

## Reading what the document uses

The page-side read goes through `document.styleSheets` and the `link` elements in document order:

- **Links**: take a link only when its `rel` includes `stylesheet`, `!link.disabled`, and `matchMedia(link.media || 'all').matches`. An `alternate` link counts once script has enabled it, so one whose sheet is still disabled is skipped. Read its `href`.
- **`@import`s**: go through `CSSImportRule`s depth-first, each parent before its own imports. Apply the same `media` test. Wrap the read of `cssRules` in `try`/`catch`: a sheet from another server throws a SecurityError, and its imports go unread, as the ticket says.
- **`<style>` elements**: include their `@import`s, since their sheets can always be read.
- **Missing imports**: the parent sheet of a 404 `@import` "is fine" (probe row five), so the import's rule is still there to read.

## What the unit half can check, and what only integration can

The integration half is out of reach in a pass: 803 s, and an agent is killed at 600 (#249). Two unit tests stand in for it:

- **`unstyledOf`**: every row the ticket lists, as data.
- **The recorder**, fed plain event sequences:
  - A stylesheet that failed in page A says nothing about page B.
  - A failure recorded before a main-frame navigation response says nothing after it.
  - A same-document `framenavigated` with no navigation response does not raise the document number.
  - A 204, a redirect hop or a download response does not raise it either.
  - A redirect chain is recorded under the first address.
  - Requests from a child frame are dropped.

The integration test goes in `packages/verify/integration/unstyled.test.ts`, written but not run. It uses the local `node:http` server and the `describe.skipIf(!chromiumInstalled)` pattern from `align.test.ts:46`. Each probe row is a route on that server:

- `/missing.css` answers 404.
- `/html.css` answers 200 with `text/html`.
- `/empty.css` answers 200 with an empty body.
- The dropped connection is `req.socket.destroy()`.
- `/redir.css` answers 302 to a CSS file.

For "from another server", serve a second origin from the same server on `127.0.0.1` versus `localhost`.

Beyond what the ticket lists, the integration test should cover two things:

- **The `pushState` case above.**
- **The popup's own 404.** Open a popup whose stylesheet fails, then `act(null, 'tab', '')`: `unstyled()` should name the stylesheet. That checks the "frame not listed yet" drop does not hide a popup's own failures.

## ADRs

This shape gives ADR 0134 §2 the input it describes (*"A page whose stylesheet did not load from another server is not checked for how it looks … A stylesheet of the application's own is different"*, `doc/decisions/0134-cases-are-built-from-a-list-of-abilities.md:116–121`). It does not contradict it.
