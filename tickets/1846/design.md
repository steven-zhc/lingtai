## Shape: #1846

### `settle` becomes an exported function over a small structural page
Today `settle` is private to `playwright.ts`. It takes a whole `PwPage` (`packages/verify/src/playwright.ts:78-88`). The adapter object `adapt` builds is the only thing that calls it, and a unit test cannot reach that object without Chromium. The unit tests the ticket asks for need a fake page with no browser behind it. So:

- **Export `settle`** from `playwright.ts`. Type its argument structurally: `waitForTimeout(ms)`, `ariaSnapshot()`, and `busy(): Promise<number>`. `adapt` passes the real page with `busy` written as `() => page.locator('[aria-busy="true"]').count()`.
- **Put the new tests in `packages/verify/unit/`**, either a new `settle.test.ts` or inside `shown.test.ts`. That file already imports from `../src/playwright.ts` (`shown.test.ts:3`), which shows the module loads in the unit project: `playwright-core` is imported as a type only, and *"loaded lazily inside an Effect"* (`playwright.ts:1-3`).
- **The fake's `waitForTimeout` returns at once.** No wall clock means these are unit tests under 0060 §1, and they prove the 40-try bound by counting calls, not by waiting 10 s.
- **"The step reads the page after it"** is proved at the `settle` level. The fake writes every `ariaSnapshot`/`busy` call to a log, and the test asserts that `settle` resolved only after the last busy read returned 0. `run.test.ts`'s `fakePage` fakes `Page` as a whole (`run.test.ts:35-60`), including `goto`/`act`, so it never reaches `settle` and is the wrong place for this test.

Do not wrap `settle` in another wait, and do not add a loop in `act`. The loop at `:81` is still the only wait.

### The loop
- Keep `for (let i = 0; i < 40; i++)` and the 250 ms `waitForTimeout`.
- Call `busy()` only when `now !== '' && now === last`. That keeps a page that is already still at two snapshots plus one count. A busy page keeps `last = now` and goes round again, so when the skeleton clears and the aria tree stays the same, the next try settles.
- **A busy count that throws** (mid-navigation, a detached frame) counts as "not settled this try". That matches how a failed snapshot is treated today (`Effect.orElseSucceed(() => '')` at `:84`, where `''` never matches). A read that fails is never taken as "not busy".
- Remember why the last try did not settle: either busy, with the count, or changing. At the bound, fail with `PageError` using that reason, e.g. `the page never settled in 10 s: 2 elements still aria-busy` or `the page never settled in 10 s: its content kept changing`. Both start with "the page never settled", and the tests match that phrase.

### An `open` that never settles is `failed`, not `broken`, and that needs a marker
`open` maps every `goto` error to `broken` (`run.ts:438-443`, `return Effect.succeed(broken(e.message))`). Since `goto` ends in `settle` (`playwright.ts:130`), an unsettled page on `Open /` would read *broken*. The ticket says the step *fails*, and a page under test that never settles is a finding about the page, not about the environment. Both outcomes halt the use case (`run.ts:650-655`), but `broken` beats `failed` for the use case's status (`result.ts:46-48`) and is reported as an environment problem. So:

- Give `PageError` an optional `unsettled?: true` (`ports.ts:15`).
- In the `open` case, check it before the `broken` mapping and return `fail(e.message)`.
- `do:` and `tab` already map `act` errors to `fail` (`run.ts:470-472`, `:498-500`), so they need nothing.
- Add one `run.test.ts` case: `fakePage({ gotoFails })` gets a way to fail with `unsettled`, and the `open` step comes out `failed`.

The ticket names `PageError`, so this is a field, not a new error class. A class would widen every `Page` method's error type (`ports.ts:133-160`).

### `look:` and `checkValue` are unchanged
`look:` reads after the previous action's settle. `checkValue`'s re-read stays (`run.ts:487-491`).

### UC4 and its entries
Replace UC4 in `tickets/1821/cases.md` with the ticket's rewrite. Delete the `given: ticket` line. The rewrite passes on any board because:

- *Switch to the tab the page opened* needs no model. `asksForOpenedTab` matches it (`run.ts:43-45`) and `doInstruction` runs `tab` directly (`run.ts:469-473`).
- `/report` is the first result for "report". `{ label: 'report', href: '/report' }` is a page entry (`apps/board/src/lib/search.ts:78`), and `Pages` is the first group (`search.ts:17`, `GROUPS = ['Pages', 'Projects', …]`).

Two UC4 sentences already have entries, under the same text: `do: Press ControlOrMeta+K.` and `do: Switch to the tab the page opened.` (`tickets/1821/cases.steps.json`). Append entries for the four new ones:

| sentence | step |
|---|---|
| `Open /.` | `do: open /` |
| `do: Type "report" into the search field.` | `do: type "report" into the search field` |
| `do: Press ControlOrMeta+Enter in the search field.` | `do: press ControlOrMeta+Enter in the search field` |
| `Check that the address of this tab contains "/report".` | `check: the address of this tab contains "/report"` |

These follow the forms already in the file, e.g. `check: the address of this tab does not contain "about:blank"`.

**Compute each `hash` by calling `sentenceHash`** (`translation.ts:142`). Do not hash the text by hand. It hashes `normalSentence(body)`, not the raw text. Write the file in `writeSteps`'s layout (`translation.ts:181`). Leave the old UC4 entries in place.

The integration test goes in `packages/verify/integration/`: it reads both files, resolves UC4, and asserts no step is `untranslated`. Nothing checks it before the merge. Before the merge, the stand-in is a unit test in `translation.test.ts`: for each new sentence, written as a string literal, `entryStep` parses the step text. That catches a step in the wrong grammar. It does not catch a hash that does not match the committed sentence. Only the integration test catches that.

### The risk this exposes, and what settles it
Today a region that never resolves within 10 s passes silently. After this change it fails, and the board has skeletons that depend on things outside the board:

- the Queued column asks GitHub on render (`queued-stream.tsx:349`, `:363`);
- `standing.tsx:2100`, `:2148` wrap GitHub reads in `Gh … fallback={<Skeleton …/>}`;
- the footer's `asking` state (`footer-fetched.tsx:41`);
- the ticket page's place line renders `pendingAfter="tickets"` with `aria-busy="true"` until its `Deferred` resolves (`p/[project]/ticket/[n]/layout.tsx:246`, `place-line.tsx:142`).

On an acceptance board with no GitHub reach, whether these resolve to an error or stay pending past 10 s is a question about what happens at run time, and nothing here can answer it. The signal is in the first acceptance run after the daemon restarts onto this change: an `open` step on an unrelated ticket whose step `message` begins *the page never settled … still aria-busy*. That is the honest result the ticket asks for, so do not exempt any region. If it happens, the fix is a board ticket that resolves that region, not a change to `settle`.

### Checks
Run `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `pnpm test`. The `settle` tests cover the three cases the ticket asks for:

- busy, then clear;
- still busy at the bound, and changing at the bound;
- still and not busy, settling after two snapshots with one `busy` call.

The `open`-step mapping test goes beside them. `packages/verify` is run by the daemon, so `lingtai restart` after the change lands.
