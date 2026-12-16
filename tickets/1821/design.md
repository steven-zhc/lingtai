# #1821 design note: a `do:` step may scroll, press a key, hover, or move to a tab the page opened

## Where the ticket's pointers have moved since #1820

- **`casesCheckPrompt` no longer holds the action list.**
  - It is now an alias: `export const casesCheckPrompt = translationPrompt` (`packages/actions/src/acceptance-action.ts:441`).
  - The text the model is told lives in `RULES` (`packages/verify/src/translation.ts:399-413`). Its `do:` line says "ONE action on ONE element of the page (a click, typing into a field, choosing an option)" (`translation.ts:401`). That line is the "casesCheckPrompt" the ticket means; correct it there.
  - Its off-the-page sentence, "an email, a command line, a file" (`translation.ts:412`), stays as it is. Add the upload refusal as its own rule, worded "not built yet".
- **`STEP_TABLE` has no reader.** A search of the repo finds it only at `packages/verify/src/cases.ts:121` and `packages/verify/src/index.ts:1`.
  - Since #1820 the cases agent writes plain sentences (`acceptance-action.ts:286-288`: "You do not choose how a step is run: Lingtai translates each sentence…"). So the step forms reach a model only through `RULES`.
  - Still correct `STEP_TABLE`'s row (`cases.ts:125`) as the ticket asks. But the test that actually guards the model's instructions is the one on `RULES`, so write both tests.
- **`apps/cli/assets/e2e/example.md:23`** repeats the off-the-page rule and lists no actions. Leave it alone.

## One list of actions, everything else derived from it

The four action names appear today in three places:

- `ACT_SCHEMA` (`run.ts:42`)
- `asAct` (`run.ts:153`)
- `PageAction` (`packages/verify/src/ports.ts`: `export type PageAction = 'click' | 'fill' | 'press' | 'hover'`)

Put a single `PAGE_ACTIONS` constant in `ports.ts`, with the type derived from it (`typeof PAGE_ACTIONS[number]`). Beside it, put a record mapping each action to the words used to describe it to a model.

`ports.ts` is the right home because of the import direction:
- `run.ts` imports types from `cases.ts` (`run.ts:8`).
- `translation.ts` imports `parseStep` from `cases.ts`.
- `ports.ts` imports nothing from any of them.
- Defining the list in `run.ts` would make `cases.ts` import `run.ts`, which is a cycle.

Five consumers are derived from the constant:
- `ACT_SCHEMA`'s `enum`
- `asAct`'s membership check
- `STEP_TABLE`'s `do:` row
- `RULES`' `do:` line
- `ACT_SYSTEM`, which must now say when `ref` may be null (see the next section)

The two "lists exactly" unit tests compare the words in `STEP_TABLE` and in `RULES` against `ACT_SCHEMA.properties.action.enum`. That way, adding a sixth action without its words fails the test.

`packages/actions/unit/acceptance-action.test.ts:623` uses `do: scroll to the footer` as its example of a refused line. The refusal there is scripted, so the test stays green. But after this change the example contradicts the runner, so swap it for an upload sentence.

## The actions, and which ones need an element

`page.act` becomes `act(ref: string | null, action, value)`. Today `doInstruction` turns a null ref into a failure before acting (`run.ts:448`, `if (act.ref === null) return fail(\`no element: …\`)`). After this change that failure applies only to actions that need an element.

| action | ref | value | Playwright, in `adapt` (`playwright.ts:75-83`) |
|---|---|---|---|
| `click`, `fill`, `hover` | required | as today | unchanged |
| `press` | element, or null for the page | a key or chord in Playwright syntax, `Enter` when empty (as at `playwright.ts:78`) | `locate(ref).press(v)` / `page.keyboard.press(v)`; an unknown key fails with Playwright's message through `pageError` (`playwright.ts:23`) |
| `scroll` | element, or null for the page | `up`, `down`, `left` or `right`; empty means "bring the element into view" | with a direction: scroll the element's own content (or `document.scrollingElement` for null) to its end on that side; with no direction: `scrollIntoViewIfNeeded()`; a null ref with an empty value fails the step, naming both |
| `tab` | null | empty | switch to the newest tab the case's page opened (next section) |

`ACT_SYSTEM` has to say three things, because a null ref is otherwise the model's "nothing matches" signal (`run.ts:35`):
- which actions take a null ref, and what null means for each;
- that a scroll's value is a direction;
- that `tab` takes no ref.

**The scroll case runs only if `scroll` with a direction is built.** It scrolls the Merged column, horizontally, to its end. An aria snapshot lists elements that are off-screen, so "into view" covers picking the last card. "Scroll the column to its end" needs a direction on the column itself.

**A ⌘K case must press `ControlOrMeta+K`, not `Control+K`.** The board opens search on `metaKey` alone on a Mac: `isMac ? k.metaKey === true && k.ctrlKey !== true : k.ctrlKey === true` (`apps/board/src/lib/search.ts:293`), where Mac-ness comes from `isMacNow()` (`apps/board/src/app/palette.tsx:117`). So `Control+K` opens nothing on the macOS host that runs Chromium here. Pinned `playwright-core` 1.65.2 (`packages/verify/package.json:24`) accepts `ControlOrMeta`. That is enough for the translation to work with; it is not a code change.

## The tab: kept inside the adapter, held in a unit-testable piece

Keep the runner unaware of tabs. `adapt(page)` (`playwright.ts:44`) returns one `Page`, and every method closes over that one `PwPage`. The change:

- `adapt` holds a mutable `current` and a list of the tabs opened since the last `open`. It fills the list from `page.context().on('page', …)`, attached when `adapt` runs, which is before the case's first step.
- Every method (`snapshot`, `url`, `textContent`, `act`, `screenshot`, and the `_rsc` listener in `click`) uses `current`. `check:` reads the address through `page.url()` (`run.ts:466`, `489-493`), so the ticket-link case reads the new tab's address with no change in `run.ts`.
- **`tab`** sets `current` to the newest opened tab that is not closed. It then waits for that tab's `load` state, ignoring the error the way `act` already does (`playwright.ts:81`), and runs `settle`. Two cases:
  - No opened tab is left: it fails with `no tab was opened since the last open`, the failure the ticket asks for.
  - `current` is already the newest tab: it does nothing and passes.
- **The new tab gets the opener's window size.** A Playwright popup starts at the context's viewport (`DEFAULT_VIEWPORT`, `playwright.ts:302`), not at what `setViewport` set. ADR 0132 §2 says "A size set on an `open` holds until the next `open` or the end of the case". To keep that true, the switch calls `setViewportSize` on the new tab with the opener's `viewportSize()`.
- **`goto` (an `open`) closes every opened tab and returns `current` to the case's first page** before it navigates. After an `open` the case is in one tab, as at its start. That is what "until an `open`" means, and it makes a `tab` step after an `open` fail rather than land on a tab from before it.
  - `goto` is also called for `taken-when` (`run.ts:366`). That call comes before the first `do:`, so nothing changes there.
- Tabs left open at the end of the case close with the context (`playwright.ts:314`), and the trace already covers the whole context.

**The bookkeeping goes in its own module**, e.g. `packages/verify/src/tabs.ts`. It is written against an interface no wider than `{ isClosed(): boolean; close(): Promise<void> }`, and `adapt` uses it. Two reasons:
- The rule "a tab step with no tab opened fails" is the adapter's, and the ticket forbids a browser in any unit test.
- Built inside `adapt`, it would be checked only by the integration half, which nothing runs before the merge.

Unit tests drive `tabs.ts` with plain objects: no tab, one tab, a closed newest tab, and an `open` clearing the list. The runner's tests use `fakePage` (`packages/verify/unit/run.test.ts:33`), which logs `act ${action} ${ref} ${value}` (`run.test.ts:50-51`). The ticket's "one test per new action" goes there: the model's answer leads to the logged call, including the null ref. One test adds a fake whose `act` fails with a `PageError`, and asserts the step fails with that message, as `run.ts:452` builds it.

## Edges the ticket leaves to the design

- **A popup that never commits** (the ticket's URL unreachable from the sandbox): the load wait is ignored. `current.url()` stays whatever Chromium has, `about:blank` or `chrome-error://…`, and the address `check:` fails, saying what it read. A 404 commits, so the case as decided passes.
  - Which of these happened is in the case's step result (the `check:` message) and its trace, not in `events`.
- **A redone or skipped action within a step:** `doInstruction` asks again only when no answer came, and never acts twice (`run.ts:444-446`, "a ref the model named is not"). A failed `tab` leaves `current` unchanged, so the steps after it act on the opener tab and fail there, not on a stale tab.
- **A browser that crashes between cases:** a new context per case (`playwright.ts:296-304`) means the tab list never outlives its case.
- **Two runs at once, pause, restart:** these do not apply. The state is per `adapt` call, in memory, inside one case.
- **The cost to later tickets:** none beyond the five derived consumers. A new action is one entry in `PAGE_ACTIONS` plus its words, and the two "lists exactly" tests fail until both are written.

## Not touched

- ADR 0132, which is already edited on studio (`52ec32c8c`). Its §2 row already reads "a click, a fill, a key, a hover, a scroll, or a switch to a tab the page opened" (`doc/decisions/0132-…md:63`), and "a step that uploads a file, added once a project's page needs one" is under *Not built yet* (`:418`). This shape agrees with both, so no superseding file is needed.
- Attempt 1's upload action and `apps/cli/src/upload-file.ts`.

## What can be checked before the merge

`pnpm typecheck` and `HOME=/nonexistent pnpm test` cover:
- the schema, `asAct`, the derived text, `tabs.ts`, and the runner with `fakePage`.

They do not cover:
- the Playwright calls inside `adapt`: the keyboard on the page, the scroll `evaluate`, the `context.on('page')` wiring, and the popup's viewport. Only a real browser exercises those, which means the acceptance cases at `verify` or the integration half after the merge.

Keep that code thin, one Playwright call per branch, so `tabs.ts` and the runner tests carry the logic.
