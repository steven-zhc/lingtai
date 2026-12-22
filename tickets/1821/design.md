# #1821: the shape

## The code is already on this branch. Don't rebuild it.

`84ca4bd5f` (*verify: a do: step may scroll and move to a tab the page opened*) and `3fcd620a2` are both on `steven-zhc/studio`, so they are in this worktree. Between them they did what the ticket's **Fix** row asks for:

- **One list of actions.** It is `export const PAGE_ACTIONS = ['click', 'fill', 'press', 'hover', 'scroll', 'tab'] as const` (`packages/verify/src/ports.ts:116`). Each action's wording comes from `ACTION_WORDS`, a `Record<PageAction, string>`, so *"an action added without words does not compile"* (`ports.ts:119`).
- **The schema and the guard read that list.** `ACT_SCHEMA`'s enum is `[...PAGE_ACTIONS]` (`run.ts:52`), and `asAct` checks against the same list (`run.ts:184`).
- **Both prompts render their `do:` line from `actionList()`.** One is `STEP_TABLE` (`cases.ts:136`). The other is `RULES` (`translation.ts:477`), which is what `casesCheckPrompt` now sends since #1820 (see `tickets/1821/design.md`).
- **An upload is refused by name**, with `UPLOAD_REFUSAL`, *"Uploading a file is not built yet: refuse the line, and say so."* (`ports.ts:133`). No action was added for it.
- **The tab switch runs only from a `tab` step.** In `playwright.ts:171-176`, `act(null, 'tab')` takes `newestOpened(...)`. If no tab opened, it fails with `'no tab was opened by the page'`. Nothing called `takeOpened` exists anywhere in `packages/verify` or `apps/cli`, so no click carries a case into a new tab on its own. That matches the 2026-12-16 answer.
- **A scroll** of the page moves `window.scrollBy` by one window height, up or down (`playwright.ts:178-182`). A scroll of an element calls `scrollIntoViewIfNeeded`.
- **Attempt 1's leftovers are gone.** `apps/cli/src/upload-file.ts` does not exist.

## What's left: check the **Done when** list and fix only what fails

- **A unit test for each new action.** These exist: scroll to an element (`packages/verify/unit/run.test.ts:540`), scroll of the page (`:547`), tab (`:556`), a tab step when no tab opened (`:564`), and press and hover (`:572-576`, which presses `ControlOrMeta+K`).
- **The `do:` line lists exactly the schema's actions.** The test is `packages/verify/unit/translation.test.ts:392-405`. It covers `STEP_TABLE` and `RULES`, and it also asserts the line no longer says *not a key, hover, scroll, second tab*.
- **`pnpm typecheck`, and `pnpm test` run with `HOME=/nonexistent`.** Run both. If both are green, this ticket needs no source change. Also run `pnpm fmt:check` and `pnpm lint`, because the `build` step runs them too.

## One way the cases differ from what was decided

UC4 in `tickets/1821/cases.md:21-27` no longer opens a tab from the task page. `3fcd620a2` changed it to go through search instead: ⌘K, type "report", `ControlOrMeta+Enter`, then *Switch to the tab the page opened*, then check the address contains `/report`.

The 2026-12-16 answer said something different. The case opens the task page (`/p/demo/ticket/1`) directly, clicks the ticket link, and checks the new tab's address. That link is `<a className="tlink" href={ticket.url} target="_blank">` (`apps/board/src/app/ticket-tab.tsx:35`).

The cases file belongs to the acceptance agent, not to this note. Even so, UC4 should go back to what a person decided. Use the task page's ticket link, keep a `tab` step after the click, and check the address only. The seed's URL may answer 404, which is why the content is not checked.

The search route is not wrong as a test of the runner. What's wrong is that it replaced a decision a person made, and nobody asked them. If the task page's link turns out not to be clickable in the seeded state, raise that as a question rather than switching routes again. Seeing whether it is clickable is a run of the cases.

## Checks that can't run before the merge

`packages/verify/integration/ticket-1821-cases.test.ts` is in the integration half, the one that takes 803 seconds, so nothing can verify it inside this pass. The unit claims that stand in for it are the `run.test.ts` and `translation.test.ts` tests above. They drive the fake page and assert the calls `act` receives. What only a browser shows (Playwright's `newestOpened` and `scrollIntoViewIfNeeded`) is checked after the merge.

## ADR

ADR 0132 is already edited on studio (`52ec32c8c`) and agrees with this change. Do not touch it.
