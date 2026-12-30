---
---

# #1998: the design

## The shape

There are three layers. Each one only knows its neighbour.

1. **The checks say what to mark. They never take the picture.** `Done` (`packages/verify/src/run.ts:330`, `{ status; message; readFrom? }`) gets an optional `mark`: the targets (`{ name, ref, box? }[]`), and `says`, `expected`, `found` and `compared`, built from the numbers the check already computed. `checkValue` (`:646`) and `placeValue` (`:800`) fill it in. Nothing else does: not `doInstruction` (`:605`), not the `page` branch at `:649`, and not `look`. The loop then has one rule: **marks are written if and only if `done.mark` is set.**
2. **The loop takes the picture.** It already owns the one picture per step, at `run.ts:921–935`, after `doStep` has returned. So "the verdict is decided before any scroll" holds by construction: `seen`/`window` are called inside `doStep`, and the new method is called only after it. If `done.mark` is set (and `deps.signal` has not aborted), call `page.picture(mark.targets)`. If that fails, call the existing `page.screenshot()` and write no marks. If that fails too, the step is `broken` exactly as at `:929–933`. Without a mark, the code path is the current one, unchanged.
3. **The Page method moves, measures and shoots.** Add `picture(targets: readonly { ref: string; box?: boolean }[])` to `Page` (`packages/verify/src/ports.ts:169–216`). It returns `{ png, width, height, window: Rect, boxes: readonly (Rect | null)[] }`:
   - `boxes` lines up with `targets` by index. An entry is `null` when the target is gone, hidden or not visible in the picture.
   - `window` is the window as the check measured it, in the picture's coordinates. It is needed only for `same space … in the window`.

   Turning a plan plus a picture into the JSON is a pure function. Put it in a new `packages/verify/src/marks.ts`, beside the `Marks` type and `saysOf`, so each table row can be unit-tested without a page.

`StepOutcome` (`packages/verify/src/result.ts:15`) gets `marks?: Marks`. In `toAllure` (`packages/verify/src/allure.ts:44–56`), add `attach('marks', JSON.stringify(marks), 'application/json', 'json')` right after the screenshot, and only when `marks` is present. Use a conditional spread like the `look` one at `:50`, so a step without marks produces no new key and calls `newId()` no extra time. That is what keeps the "byte for byte" test honest. The `.json` attachment is safe: `VERIFY_NAME` already allows it (`packages/domain/src/verify-files.ts:14`), and the board only parses `*-result.json` (`apps/board/src/lib/acceptance-read.ts:117`).

## Decisions the ticket leaves to the code

- **The retry's refs.** Both loops keep the last try in `let last` (`run.ts:664`, `:805`) and return early on success. Put the mark on every `Done` built inside the loop, so whichever one is returned carries its own try's refs.
  - **Trap:** `ok` is one shared constant (`run.ts:331`), returned from `:687`, `:758`, `:787`, `:856` and `:872`. **Never attach a mark by mutating it.** Return `{ ...ok, mark }`, or a test will see one step's marks on another.
- **Names in `boxes`.**
  - `check`: `step.description`.
  - `align` / `space`: `step.a` and `step.b`. For the window case there is one target, `step.a`.
  - `count =`: each element's `snapshotLine` (`run.ts:362`), falling back to the ref. Sort the deduplicated refs by the index of their line in the snapshot, not by the model's order (`found` at `:686`). Cap the targets at 50 before calling `picture`, not after, so a count of hundreds costs 50 measurements. `found` keeps `found.length`.
- **`found`.**
  - Value check: the value the check compared, `actual` (`:786`). For a state, the declared value (`:750`). For a provenance failure, `read.value` (the model's reading), with the box on `read.ref`.
  - Failures before anything was read (no answer, `not found`, a ref not in the snapshot, the same element twice): no targets and `found: null`. Count's "none found" is `"0"` only on the path where the model answered.
  - A check whose ref is `url` (`:731`) has no mark. That is the address case.
- **`expected` with its operator.** For `=` it is the bare value. Otherwise it is the operator in words, then the value quoted: `!=` reads *not*, and `contains`, `does not contain` and `matches` are kept as they are. The `CheckOp`s are in `packages/verify/src/cases.ts:11`. For a count, `expected` is `step.expected`.
- **`says`.** Built by code in `marks.ts` from the step and the numbers. Never reuse the red from `alignRed`/`spaceRed` (`packages/verify/src/align.ts:60`, `:72`): those are messages, and the ticket keeps messages unchanged. Round numbers the way `shown` does (`align.ts:26`). Move `shown` into an export rather than copying it.
  - `align`: `by = |x − y|`, and the direction comes from the sign of `x − y`.
  - `space`: `first`/`second` are `one`/`two` from `spaceRed`. To get them without changing the verdict, add a small pure `spaceOf(axis, a, within)` in `align.ts`. `spaceRed` calls it and `placeValue` reads it, so the comparison stays a single source.
  - When nothing was measured, `says` names what was not found.
- **`within`.**
  - For the window: `picture.window`.
  - For a container: the container's own box in the picture, which is `boxes[1]`. It is measured with `box: true`, as the check measured it at `run.ts:859`.
  - If that box is `null`, `within` is `null` and `first`/`second` still stand.
- **A hidden element in `align`/`space`** (`hiddenRed`, `run.ts:846`, `:864`): it is still a target, and `picture` answers `null` for it.

## The Playwright side (`packages/verify/src/playwright.ts`, beside `screenshot` at `:531`)

1. **Resolve each ref** with `locate(ref)` (`:430`) and a short timeout. A ref that has gone must answer `null` quickly, not wait for Playwright's default locator timeout.
2. **In one `page.evaluate`:**
   - Record `scrollX`/`scrollY`, and the `scrollLeft`/`scrollTop` of every scrollable ancestor of every target.
   - If every present target is wholly inside the window and inside each scrolling ancestor's clip, scroll nothing. That is the "menu stays open" rule.
   - Otherwise call `scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })` on each target that is not wholly visible. **`behavior: 'instant'` is required.** A page with `scroll-behavior: smooth` otherwise animates, and both the measurements and the picture land mid-scroll. The restore needs the same.
   - If the targets still do not all fit in the window, set `fullPage`.
3. **Measure** each target with the same `seenOf(loc, box)` (`:114`) and the same `box` flag the check used, so a container's box matches what was compared.
   - Treat a target as not visible, and answer `null`, when its rectangle has no intersection with the clip of its scrolling ancestors or, for a window picture, with the window.
   - Clamp a box to the picture's bounds.
   - For `fullPage`, add `scrollX`/`scrollY`, because Chromium's full-page capture is in document coordinates.
4. **Take the picture** with `page.screenshot({ fullPage })`. Get `width`/`height` from the PNG's IHDR (bytes 16–23) divided by `devicePixelRatio`. That is the picture itself, not a guess from `clientWidth`, which leaves out the scrollbar (`:484`).
5. **Restore** every recorded position in `Effect.ensuring`. That way a screenshot that throws still puts the page back before the runner's plain `page.screenshot()` fallback runs.

No new `async` function and no `Effect.run*`: everything goes through `pw(...)`. The ratchet baseline does not move.

## Tests

- **Fake Pages.** Each of the four fake `Page`s the ticket lists answers `picture`. The `run.test.ts` fake (`packages/verify/unit/run.test.ts:89–99`) should log `picture <refs>` into the same `log` that already records `seen …`, and take its boxes from the existing `places`. The test "the verdict is decided before any scroll" then asserts that every `seen`/`window` entry comes before `picture`. Make the fake's `picture` able to fail, so the fallback can be tested.
- **The table rows.** Test them in `marks.ts`, without the runner.
- **The real-Chromium test.** It goes under `packages/verify/integration/`, next to `static-page.test.ts`. It is written and not run. Nothing in the `build` step can verify the 1 px box, the whole-page picture or the restored scroll before the merge.
  - The unit claims that stand in for it: the ordering test, the fallback test, and the `marks.ts` arithmetic for `fullPage` offsets and clamping, tested with fixed numbers.
