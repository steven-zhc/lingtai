## Where the change goes

The four tests that fail all live in `packages/verify/integration/`. Each one was added on this PR's branch (`git diff d14aa73 HEAD -- packages/verify` lists `align.test.ts`, `picture.test.ts` and `unstyled.test.ts` as wholly new). Each was written in a pass that could not run it; `unstyled.test.ts:2` says so outright: *"Written, not run in a pass: the integration half is out of reach there."* These are four separate causes, not one. Three are in the tests and one is in the product code.

### 1. `static-page.test.ts:119`: 5 PNGs, not 4. The test is behind the code.
The click step now keeps a picture from just before the act. See `run.ts:678`: *"The picture from just before the act (#2003): evidence never stops an act, so a failure here is no `before`."* It is attached in `allure.ts:58-61` as `attach('before', s.before.screenshot, 'image/png', 'png')`, with a `before marks` JSON beside it. In the case, `do: click the Next link` is the only act with a ref, so one extra PNG is right.
- Change the expected PNG count to 5 and add a comment naming the click's before picture.
- Leave `result.steps` at 4.
- The unit test that stands in is `unit/allure.test.ts`, which asserts the before attachments (added by `8d9c5eab4`).

### 2. `picture.test.ts:185` ("restore false … a button the click removes"): the fixture leaves an empty page.
The fixture at `picture.test.ts:186-187` is two text-free `div`s around `<button onclick="this.remove()">`. After the click the page's ARIA tree is empty. `settle` reads its snapshot with `Effect.orElseSucceed(() => '')` (`playwright.ts:262`) and only counts it as settled when `now !== '' && now === last` (`playwright.ts:263`). So an empty tree never settles, and the loop fails at `playwright.ts:276` with "kept changing". `act` calls `settle` after a click (`playwright.ts:531`).

The repository already knows about this. `unstyled.test.ts:17` says: *"A body with text: `goto` settles only on a nonempty ARIA snapshot, and a head-only page has none."*
- **Decision: fix the fixture, not `settle`.** Add text that survives the click, such as `<p>page</p>`, as `unstyled.test.ts:18` does.
- Do not change `settle`. Counting `''` as a stable read would let a page that has not rendered yet "settle" after two empty reads 250 ms apart. That is a change to what every `goto` and `act` waits for, which is outside a pr-fix.
- The misleading "kept changing" message on a page that really is empty is a backlog finding, not this ticket.
- The unit tests in `unit/settle.test.ts` do not move.

### 3. `unstyled.test.ts:120` (a 404 brought in by `@import`): the product bug.
`USES_SCRIPT` pushes `r.href` for an import rule as it is (`playwright.ts:309`, `uses.push(r.href)`). For `@import url("/missing.css")` (`unstyled.test.ts:66`), Chromium's `CSSImportRule.href` is most likely the URL as written: `/missing.css`, not resolved against anything.
- `unstyledOf` looks each use up in a map keyed by `r.first`, which is the absolute `req.url()` (`stylesheets.ts:69`, `playwright.ts:410`). A relative use is never found, which gives `null`, and that is what CI received.
- If it had matched, `originOf('/missing.css')` would be `null` (`stylesheets.ts:44-50`) and the answer would wrongly be `own: false`.
- **Fix:** in `USES_SCRIPT`, push `new URL(r.href, sheet.href || document.baseURI).href`. Each nested import then resolves against its own parent sheet; `imports` already recurses with `r.styleSheet` at `playwright.ts:310`.
- Keep `unstyledOf` as it is: it matches absolute URLs and should.
- **Settling evidence:** before changing anything, log `read.uses` from `unstyled()` (`playwright.ts:464`) on one run of this file. If it already holds the absolute URL, the cause is elsewhere: look at whether the imported request is in `styles.requests(at)` at all, i.e. whether the `request` listener (`playwright.ts:405-410`) saw it with `resourceType() === 'stylesheet'`.
- No unit test can stand in for `USES_SCRIPT`, because it is a string evaluated in the page. Optionally, add a case to `unit/unstyled.test.ts` pinning that `unstyledOf` with an absolute imported URL after its parent's URL names the import as `own: true`.

### 4. `align.test.ts:128` (the `hidden` variant only): the stub model's regex is the likely cause.
The message is `not found: …`, which `run.ts:941` produces when the model answers `a` or `b` as null. The stub picks A with `/heading "Title"/` (`align.test.ts:30`). In `hidden.html` the heading's only text sits in a `visibility:visible` span inside a `visibility:hidden` div (`align.test.ts:59-61`). Chromium probably names the heading from content without that hidden subtree, so the line reads `heading [level=1] [ref=…]` followed by a child carrying the text, and the regex finds nothing.
- The `block` and `contents` variants pass, which fits this explanation.
- **Settling evidence:** print `q.prompt` in the stub on this one case.
- **Fix:** relax the stub to take the first `heading` line whatever its name. The file's own header says *"The model is a stub that names the elements by their snapshot lines, so the test measures and does not judge."* What it measures (40 against 16) is the product behaviour from `78f1e599f`, and it should not change.
- If the snapshot shows the heading is missing altogether, the fault is in the product and not the stub. Stop and say so; do not edit around it.

## How to check it

`pnpm test:integration` as a whole (803 s) is out of reach, but these four files are not. Each file's header gives its own command, and each test has a 120 s timeout or less:

    pnpm exec vitest run --project integration packages/verify/integration/<file>.test.ts

Run all four.
- Confirm they **ran** rather than skipped: `describe.skipIf(!chromiumInstalled)` turns a missing Chromium into a green with nothing asserted, so read vitest's skipped count.
- Then run `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `pnpm test`.
- The two CI legs differ only in the store, and none of these files touches it, so there is nothing to do per leg.

## Edges

- **Retry and timing:** fix 2 removes a 10 s settle loop that could never succeed. Nothing else depends on timing.
- **Null:** fix 3 only changes what `uses` contains. `unstyledOf` still answers null when nothing failed.
- **Cost to later tickets:**
  - The PNG count in `static-page.test.ts` breaks again whenever a step gains an attachment. That is accepted; it is the test's purpose.
  - The relaxed align stub must still pick only the heading, so match on the heading role, not on any line.
- **Seeds:** no directory under `e2e/seeds` is touched.
- **ADRs:** none is contradicted.
