# #2001: design note

**Line numbers have moved since the ticket was written.** `placeValue` is at `packages/verify/src/run.ts:908`. The `style` skip is at `run.ts:619`. The screenshot block is at `run.ts:1092-1114`. The rerun code is at `packages/actions/src/verify-action.ts:518-565`. `passed` is at `verify-action.ts:637`. `rowOf` is at `apps/board/src/lib/acceptance-view.ts:494`. **#2004 has already landed.** `Page.unstyled()` is declared in `packages/verify/src/ports.ts:197`, built in `packages/verify/src/playwright.ts:461`, and nothing calls it. Its doc says: *"one from another server first, then the page's order; null when none … Fails when the page closes or navigates while it is asked."* Because external stylesheets come first, a result with `own: true` means every stylesheet that failed is the application's own.

## 1. One field, one name, the whole way through

Add `notTested?: string` (the reason) to `Done` (`run.ts:344`), `StepOutcome` (`packages/verify/src/result.ts:18`) and `VerifyStepRead` (`verify-action.ts:41`). Copy it the same way `readFrom` is copied today:

- **Runner:** `run.ts:1123` spreads it into the step.
- **Allure:** `toAllure` writes it as the parameter `{ name: 'not tested', value: reason }`, next to `read from` (`packages/verify/src/allure.ts:66-69`).
- **Action:** `readOf` (`apps/cli/src/verify-machine.ts:80`) copies it. `readOf` is built from the in-memory `UseCaseOutcome` (`verify-machine.ts:383` calls `toAllure(outcome, …)` on the same object), so the action never reads the Allure file back. The parameter only exists for the board.
- **Board:** the board reads the Allure file. Add `notTested: param(s.parameters, 'not tested')` to `AcceptanceStep`, next to `readFrom` at `acceptance-view.ts:289`.

The reason text is the `message`, and the field holds the same string. Every reader decides by whether the field is present, never by the words. Old results have no parameter, so they still draw as *not reached*.

## 2. Runner: ask once, before the tries loop

In `placeValue`, call `page.unstyled()` once, **before** `for (let tries = 1; …)` (`run.ts:924`), not once per try. That keeps the cost the ticket names: one read per layout step.

- **The call fails** (`PageError`): ignore it and run as today. The ticket's edge says *"the step runs, and says what it says today"*.
- **`{ own: false }`:** return `{ status: 'skipped', message: m, notTested: m }`, where `m` is `cannot be tested: the stylesheet <url> did not load`. Return before any `snapshot()` or `ask`.
- **`{ own: true }`:** run the check as today. Wrap only the final `failed` result: append `; the page's own stylesheet <url> did not load` to its message. Keep it on one line so the board's `gotLine` and the multi-line message reading in `readEvidenceOfRed` (`packages/domain/src/verify-evidence.ts:239-241`) see nothing new. `passed` and `broken` results stay as they are.

**The loop is the non-obvious part** (`run.ts:1092`). Today the whole screenshot block is guarded by `if (done.status !== 'skipped')`. A screenshot that fails sets `final = { status: 'broken', … }`, as the comment says: *"The screenshot is evidence the step owes: without it the step is broken, whatever it did."* Change the guard to `done.status !== 'skipped' || done.notTested !== undefined`. Inside the block, when `done.notTested` is set and the plain screenshot fails, keep `final = done` (still `skipped`) and append `(screenshot failed: …)` to the message, never to `notTested`. That `final` is not `broken`, so it does not set `halted` (`run.ts:1132-1137`), and the next step runs. No `mark` is set on an untested `Done`, so the screenshot is the plain window.

`statusOf` (`result.ts:56`) needs no change: a `skipped` step already leaves the use case `passed`.

## 3. Action: a red followed by *not tested* stands

Put the check between `if (redSecond.length > 0)` and the flaky question (`verify-action.ts:542-548`).

Match lines by place, never by title. `splitOf` already uses that rule (`verify-action.ts:296`: *"Keyed by the use case's place in the run, never its title"*). For each `r` in `redFirst`, take each step `r.steps[k]` with status `failed`. Take the use case at the same index in `second.useCases` (a red entry carries its `index`; `caseKeysOf` hashes words without position, so identical twins share a key and a key lookup would find the first twin), only if its key equals `r.caseKey`, and look at its `steps[k]`. If **any** such step has `notTested`, return the first run's red without calling `deps.flaky`. Use the same shape as the branch where the flaky answer refused (`verify-action.ts:549-562`):

```
red, then not tested on the rerun: <step>: <reason>
The first run:
<evidenceOfRed(path, redFirst, false, false, spec.environment)>
```

Land it with `first.useCases` and `hitsOfBoth`. **This does not change `evidenceOfRed`.** `readEvidenceOfRed` only picks up lines that match `HEAD` (`verify-evidence.ts:200`, `:231-233`), so a header line in front is ignored, and that is already true for the `red then green` header. The decision covers the whole action: one red line that is untested on the rerun makes the whole verdict red, even if every other red line came back green.

## 4. The evidence of a pass

Only `passed()` (`verify-action.ts:641`) changes:

- Under each use case's `passed …` line, add one line per step that has `notTested`: `not tested  <step.name>: <notTested>`.
- Count the steps whose `name` starts with `check:` across all use cases. If at least one exists and every one of them has `notTested`, put `nothing could be tested` before the line with `${path}`.

`blockedPass` and `notPassed` are not touched. A blocked line is rewritten as `{ ...st, status: 'skipped' }` (`verify-action.ts:325`) and never carries `notTested`, so the two never mix.

## 5. Board

In `rowOf` (`acceptance-view.ts:494`), branch on `s.notTested`, not on `s.status === 'skipped'`. An untested step is not `notReached`:

- `frame`: `image` if there is a screenshot, otherwise `no-screenshot`.
- `href`: the screenshot.
- `note`: the reason.
- `red`: false.

`open.pill` is typed `'passed' | 'failed'` (`acceptance-view.ts:465`), and today it would say `failed` for this step. Widen it to `'passed' | 'failed' | 'not tested'` and draw `not tested` in the muted colour wherever the lightbox draws the pill.

In `useCaseOf`, change `folded: pill === 'green' && earlierRed === null` (`acceptance-view.ts:559`) so it is also false when any row came from a step with `notTested`. For example, `rowOf` could carry a `notTested: boolean` on the page variant.

In a run that is red and shown from the first execution, the untested line is just one more row. Nothing else changes, as the edge asks.

## Tests that stand in

Everything above can be checked at unit level, with no Playwright:

- **`packages/verify/unit`:** the fake page's `unstyled` returns `{ url, own: false }`, `{ url, own: true }`, or fails. The fake model records its calls and must have none for the untested step. A fake `screenshot()` that fails leaves the step `skipped`.
- **`packages/actions/unit`:** a fake port answers red first, then the same use case with that step `skipped` and `notTested` set. `deps.flaky` is a spy that must not be called.
- **`apps/board`:** unit tests for `rowOf` and `useCaseOf`.

`unstyledOf` against a real browser is #2004's, so nothing here needs `pnpm test:integration`. Every new call in the runner is a `yield*` inside the existing `Effect.gen`, so no `async` function and no `Effect.run*` is added, and the ratchet does not move.

## ADR

This follows ADR 0134 §2 (`doc/decisions/0134-cases-are-built-from-a-list-of-abilities.md:116-121`): *"A page whose stylesheet did not load from another server is not checked for how it looks. Layout, order, style and appearance on it are *cannot be tested*, naming the stylesheet, and not a failure … A stylesheet of the application's own is different … the page is checked as it stands, and what is wrong is red."* Nothing here contradicts it, so no ADR file is needed.
