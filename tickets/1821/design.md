---
(no seeds)
---

Ignore the block above. This ticket changes no seed, so the note has no frontmatter. The note follows.

# #1821: the shape

## What the agents are told now is `RULES`, not `STEP_TABLE`

#1820 already landed on this branch (`d7ad00c1d`), so two locations the ticket gives are stale:

- `casesCheckPrompt` is now just an alias: `export const casesCheckPrompt = translationPrompt` (`packages/actions/src/acceptance-action.ts:441`). The text the form check and `lingtai verify run` both send is `RULES` (`packages/verify/src/translation.ts:399`). Its `do:` line is ``- `do: <instruction>`: ONE action on ONE element of the page (a click, typing into a field, choosing an option).`` (`translation.ts:401`). Its refusal line is `A sentence about something off the page (an email, a command line, a file) cannot be a step` (`translation.ts:414`). Make the edit there. `acceptance-action.ts` needs no change.
- No prompt reads `STEP_TABLE` (`packages/verify/src/cases.ts:121`) any more. Its only reference is the re-export at `packages/verify/src/index.ts:1`. Its doc comment still says it is *"what the cases check (#1713) holds every step to"* (`cases.ts:118`). It still says `Not a key chord, scroll, hover, second tab, upload` (`cases.ts:125`).

So the drift the ticket warns about has two copies, not one. Fix both from a single source.

## One list of actions, in `ports.ts`

Today the actions are written out in three places:
- the type: `export type PageAction = 'click' | 'fill' | 'press' | 'hover'` (`packages/verify/src/ports.ts:111`)
- the schema: `action: { enum: ['click', 'fill', 'press', 'hover'] }` (`packages/verify/src/run.ts:43`)
- the hand-written guard in `asAct` (`run.ts:159`)

Change it to this:

- `ports.ts` exports `PAGE_ACTIONS = ['click', 'fill', 'press', 'hover', 'scroll', 'tab'] as const`. `PageAction` becomes `(typeof PAGE_ACTIONS)[number]`.
- `ports.ts` also exports `ACTION_WORDS: Record<PageAction, string>`, the phrase each action shows to a model. Suggested phrases:
  - press: *a key or key chord in Playwright's names (`Enter`, `ControlOrMeta+K`)*
  - scroll: *a scroll, to an element or of the page*
  - tab: *moving to a tab the page opened*

  Because it is a `Record`, `tsc` refuses a new action that has no words.
- The `ACT_SCHEMA` enum is `[...PAGE_ACTIONS]`, and `asAct` checks `PAGE_ACTIONS.includes(action)`.
- `STEP_TABLE`'s `do:` row and `RULES`'s `do:` line are both rendered from `ACTION_WORDS`, in `PAGE_ACTIONS` order. `translation.ts` and `cases.ts` already sit beside `ports.ts` in `@lingtai/verify`, so the import stays inside the package.
- An upload is refused in prose, not by an enum entry. Add one sentence to both texts: *uploading a file is not built yet: refuse the line, and say so*. That matches ADR 0132 *Not built yet*: *"a step that uploads a file, added once a project's page needs one"* (`doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md:447`). Leave `a file` in `translation.ts:414`'s off-the-page list, so a file on disk is still refused as off the page.

Leave ADR 0132 alone. Its §2 row already reads *"a click, a fill, a key, a hover, a scroll, or a switch to a tab the page opened"* (`0132…md:63`), so the change agrees with it.

## `ref: null` now means something for two actions

Today `doInstruction` treats a null ref as a failure: `if (act.ref === null) return fail(`no element: ${act.reason}`)` (`run.ts:453`). The two new actions need a null ref:

- **`tab`** never names an element, so its ref is always null. A non-null ref is ignored.
- **`scroll`** with a null ref scrolls the page. With a ref, it scrolls that element into view.

For `click`, `fill`, `press` and `hover`, a null ref still fails with `no element: …`, as today. Only a non-null ref goes through the `inSnapshot` check (`run.ts:454`).

Make these edits:

- **`ACT_SYSTEM`** (`run.ts:34-37`): tell the model this, and keep *"If no element on the page matches the instruction, answer ref null and say why"* for the four element actions.
- **`Page.act`'s signature** becomes `act(ref: string | null, action, value)` (`ports.ts:127`).
- **The failure message** is `${act.action} on ${act.ref}` today (`run.ts:455`). A null ref would read `on null`, so drop the `on …` part when the ref is null.

**Risk you accept here:** when the model cannot find the element in "scroll the Merged column to its end", it can answer null and scroll the page, and that step passes. The case's next `look:` or `check:` is what catches it. Say this in the `ACT_SYSTEM` wording, not in code.

**Choose scroll-into-view, not a scroll inside the element.** The decided scroll case is *"after scrolling to its end, its last card is visible."* An AI-mode aria snapshot (`playwright.ts:112`) lists elements that are off screen, so the model can name the last card. Playwright's `scrollIntoViewIfNeeded` scrolls every scrolling ancestor, including the column that overflows. That is a single call with no direction to choose.

For a page scroll, `value` is `up` or anything else, which means down. The page scrolls by one window height using `window.scrollBy`, called from `page.evaluate`.

## The tab lives in the adapter, chosen per call, with no listener

`adapt(page)` closes over one Playwright page (`packages/verify/src/playwright.ts:90`). `useCase` builds one adapter per case, each from its own new context (`playwright.ts:347-350`), and closes that context at the case's end (`playwright.ts:355-359`). So "until the case's end" needs no code: the adapter and its state die together.

Give the adapter a mutable `current` that starts as the case's first page. Every method reads `current`: `snapshot`, `url`, `shown`, `act`, `screenshot`, `setViewport` and `settle`.

- **`tab`**: take `page.context().pages()`, which lists open pages in the order they were created. Drop the first page and take the last one left.
  - If there is none, fail with a `PageError` such as `no tab was opened by the page`. That gives the decided *"a step that names a tab when none opened fails, saying so."*
  - Otherwise set `current` to that page, wait for its `load`, then `settle` it.
- **`goto`** (an `open`) sets `current` back to the first page, then navigates. That is the ticket's *"until an `open`"*.
- **Do not build `context.on('page')`, and do not carry a click over into the new tab automatically.** The answer of 2026-12-16 says *"Only a tab step moves to the new tab … the automatic carry-over is not built."* A click that opens a tab leaves `current` where it was, so the case's next step still reads the old page until a `tab` step.
- Put the choice in a pure exported function, for example `newestOpened(pages, first)`, so a unit test can check it. `shown.test.ts` already imports `shownOf` from `playwright.ts` the same way (`packages/verify/unit/shown.test.ts:3`).

Known limit, to write in the comment: a tab the page opens gets the context's size (`DEFAULT_VIEWPORT`, `playwright.ts:347`), not the size an earlier `open … at` gave the first page. No decided case needs a sized tab.

A key chord needs no code. `press` already passes `value` to Playwright (`playwright.ts:125`), and an unknown key comes back as Playwright's own error through `run.ts:455`. `ControlOrMeta` is supported by the pinned version (`playwright-core` `1.65.2`, `packages/verify/package.json:24`).

## Edges the ticket leaves open

- **Retry.** A `do:` is asked again only when the model gave no answer (`run.ts:448`). A `tab` or `scroll` that failed is not retried, the same as a click today.
- **A stale tab.** A tab that closes itself after the switch makes the next `snapshot` fail. That is `broken`, as `run.ts:439` already does for any snapshot failure. Do not fall back to the first page.
- **Two runs at once.** Each case has its own context (`playwright.ts:347`), so tab state cannot leak between cases.
- **The cost to later tickets.** The next action is one entry in `PAGE_ACTIONS` plus one in `ACTION_WORDS`. `tsc` and the new unit test reject anything less.
- **The effect ratchet.** Write every new Playwright call through `pw(() => …)` inside `Effect.gen`, as the adapter already does. Add no `async` function.

## What can be checked before the merge, and what cannot

Only a real browser exercises the adapter's half (`current`, `scrollIntoViewIfNeeded`, `context().pages()`): the acceptance run or the integration half. Neither can run inside a pass. The unit-level claims that stand in for it:

- **`run.test.ts`, with its `fakePage`** (`packages/verify/unit/run.test.ts:34`), whose `act` logs `act ${action} ${ref} ${value}` (`run.test.ts:52`). Cover:
  - one test per new action, asserting the logged call, such as `act scroll e2 ` and `act tab null `;
  - a null ref on `click` still fails `no element`;
  - a `tab` whose fake `act` fails with a `PageError` fails the step with that message.
- **`newestOpened`'s own unit test:**
  - none opened gives null;
  - two opened gives the later one;
  - a closed one is not counted.
- **The drift tests:**
  - `STEP_TABLE`'s `do:` row and `RULES`'s `do:` line each contain every `ACTION_WORDS` phrase for `ACT_SCHEMA`'s enum, and no other action word;
  - both contain the upload refusal;
  - neither contains `hover` in a refusal.

  Put these beside the existing `RULES` assertion (`packages/verify/unit/translation.test.ts:382`).

Gates: `pnpm typecheck` and `HOME=/nonexistent pnpm test`.
