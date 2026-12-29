# #1988: the shape

## Where it goes

- **Parse** (`packages/verify/src/cases.ts`). Add two new `Step` kinds beside `style` (`cases.ts:24`): `align` with `{ edge, a, b }`, and `space` with `{ axis: 'horizontal' | 'vertical', a, b: string | 'window' }`. In `parseCheck`, try both forms **before** `findOperator` (`cases.ts:94`). Neither form has an operator, so with no special handling they would fall through to `OPERATORS_SENTENCE` (`cases.ts:95`). Match only when the line starts with `align <edge> of ` or `same space `. Every other check keeps its old path, which is how "cases and translations that exist: unchanged" holds.
- **Rows in `STEP_TABLE`** (`cases.ts:161`). The comment there says *"A new form is a row here and a case in `parseStep`, in one change."* `parseStep` needs no new `case`, because both forms come in through `check:` → `parseCheck` (`cases.ts:199`). Add the same two lines to `RULES` (`translation.ts:494`) and to ADR 0132 §2's table (`doc/decisions/0132-…md:65`, after the `style` row). In the ADR column for who does what, write *the model names the elements' refs; code reads their rectangles and compares, 1 px*. 0132 lives in `doc/decisions/`, where *a decision that changes is an edit to its topic's ADR*, so this is an edit and not a new superseding file.
- **Everything that switches on `step.kind`** must handle the new kinds. `tsc` will name each place:
  - `stepName` (`run.ts:180`)
  - the step switch in the runner (`run.ts:521`)
  - `unanchoredNegatives` (`translation.ts:622`). **Both new kinds anchor**: they are positive, and they fail when an element is missing.
- **A pure comparison module**, e.g. `packages/verify/src/align.ts`. It takes two rectangles (or a rectangle and the window's size), the edge or axis, and the tolerance constant. It returns pass, or the red sentence with the numbers. The comparison unit tests in *Done when* live here, so they need no browser.

## The port: one new read, an Effect

Add to `Page` (`ports.ts:136`):

- `seen(ref)` → `{ left, top, right, bottom } | { hidden: true }`
- `window()` → `{ width, height }`

In `playwright.ts`, implement both the way `shown` is (`playwright.ts:309`): `pw(() => loc.evaluate(...))` with `timeout: 2000`, as `elementFacts` does (`playwright.ts:56`). That keeps the new IO an Effect, so the ratchet does not move (CLAUDE.md: *never raise a number in `effect-ratchet.baseline.json`*). Every fake `Page` in `unit/run.test.ts` and `unit/translation.test.ts` will need the two methods.

**Do not use `locator.boundingBox()`.** That is the border box, which is exactly the trap in the ticket's *Watch out*. Inside one self-contained `evaluate`, choose the rectangle a person sees:

1. **Hidden.** No layout box, `checkVisibility()` false, or width or height 0 → `{ hidden: true }`. The red names the description and the ref.
2. **Box.** Use `getBoundingClientRect()` when the element draws something itself: a computed `background-color` with alpha > 0, a `background-image` other than `none`, any side with `border-*-width` > 0, `border-*-style` other than `none`/`hidden` and a border color that is not transparent, or a replaced element (`img`, `svg`, `video`, `canvas`, `input`, `select`, `textarea`, `button`, `iframe`).
3. **Contents.** Otherwise walk the element's children and take the union of the text's line boxes (`Range.selectNode` on each visible text node) and the boxes of descendants that draw something themselves (by the same rule). An unpainted wrapper contributes only what it holds, never its own box; a `visibility: hidden` or `display: contents` descendant adds no box but its children are still walked, since one may be visible; `display: none` is skipped. Padding is left out. A link that wraps an `<img>` measures the image, and a full-width `<h1>` measures its words. If nothing is found, fall back to the box.

**`<B>` in `same space … in <B>` is always its box**, never its contents. It is the container the space is measured inside, and its own text range would enclose `<A>`, leaving no space at all. Write that in the code comment and in the ADR row.

**`the window`** is `document.documentElement.clientWidth` / `clientHeight`. Those leave out the scrollbar, where `innerWidth` includes it. Rectangles are relative to the viewport. The check does not scroll; it measures the page as it has settled.

**The scrollbar is a unit-level claim only.** Playwright's headless Chromium hides scrollbars, so no browser test shows the difference. The unit test hands the comparison a window narrower than the layout and asserts the right-hand space is measured from that width. In the code, cite `clientWidth` as the reason.

## The model call: one, naming both

Add a new system/schema pair beside `COUNT_SYSTEM` (`run.ts:84`), e.g. `PLACE_SYSTEM`. It answers `{ a: string|null, b: string|null, reason }`. When `<B>` is the window, the prompt asks for `a` only, and `b` is absent from the prompt. The prompt carries the two descriptions and the snapshot, nothing more: no edge, no axis, no screenshot.

Run it in the same loop shape as `count =` (`run.ts:604–638`). A failed try sets `last` and continues, two tries, then red:

- the model did not answer
- `a` or `b` is null → *not found: \<reason\>*
- a ref is not in the snapshot (`inSnapshot`)
- `a === b` → *the model named ref eN for both "\<A\>" and "\<B\>"*. This fails the try and is never a pass.

A hidden element fails the **step** with no retry, because it was found. A `seen` that errors fails the try, as `shown` does (`run.ts:677`).

Elements with neither text nor a name are not in the snapshot (0132 §2: *"the remedy is to give it a `title` or a label"*). An SVG logo with no title cannot be named. The red should end with that line, as the `count =` red does (`run.ts:633`).

## The red names the numbers

- **Align**: *left of "\<A\>" is 24, left of "\<B\>" is 16* (rounded to 0.5 px for display; the full value is compared). For `center` and `middle`, compare the midpoints and give both midpoints.
- **Same space**: *left 16, right 31*.

Tolerance is `<= 1` CSS px, as one exported constant. The unit tests pin 0, 1 and 2 apart: 0 and 1 pass, 2 is red. Put the `snapshotLine` of each ref under the sentence, as `failReading` already does (`run.ts:687`).

## Parsing the names: the decision the ticket leaves open

Split only outside quotes, scanning like `findOperator` (`cases.ts:40–46`) so that `"…"` is a label.

- **`align … of <A> and <B>`** needs **exactly one** unquoted ` and `. Zero or more than one is refused with the form and the remedy: *align takes two elements: align \<edge\> of \<A\> and \<B\>; quote a label that holds "and"*. Splitting at either end would silently measure the wrong pair, and since these lines are written by the translation (§7), a refusal goes back to the writer with a reason.
- **`same space left and right of <A> in <B>`** (and `above and below`) splits on the **last** unquoted ` in `. `<B>` is the container, and descriptions of `<A>` usually carry *in* themselves: the ticket's own example is *the logo in the bar*. If `<B>` matches `^(the )?(window|viewport)$` (case-insensitive), it is the window.
- An unknown edge word, a missing `<A>` or `<B>`, or anything after `<B>` is refused with the form spelled out. That gives the *malformed, refused with a reason that gives the form* test.

## Edges not in the ticket

- **Settling.** Every step reads after `goto`'s `settle` (`playwright.ts:302`). This check adds no wait of its own.
- **Retry.** Each try takes a fresh snapshot and a fresh `seen`, so a layout that changed between tries is read again rather than cached.
- **`style` stays skipped** (`run.ts:526`, *not run before #1642*). Do not reuse that path, and do not turn it on in passing.

## The integration test

Add it beside `packages/verify/integration/static-page.test.ts`. Use one static page with a logo (`<img alt="Logo">` with a left margin) and a full-width `<h1>` with `padding-left`. Case one: the `<h1>`'s text is out of line with the logo even though their boxes share a left edge, and the check is red. Case two: the text is in line while the boxes are not, and the check passes. That pair is what proves *the text's own rectangle* and not the box.

Use a stub model that returns the fixed refs from the snapshot, so the test measures and does not judge. Nothing runs this test inside the pass; the unit tests on `align.ts` and on the parser are what `pnpm test` checks.
