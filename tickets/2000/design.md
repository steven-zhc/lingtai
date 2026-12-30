## Where it goes

Most of this is three pure functions and two small edits. Two decisions are not obvious from the ticket: **how the thumbnail is placed** and **how a label is measured**. One premise in the ticket is out of date. No seed changes.

### The ticket's "listed twice" is half true today

`UseCaseRow` already reads the shared list: `const images = lightboxOfRows(rows)` (`apps/board/src/app/use-case-row.tsx:78`). `lightboxOf` is a one-line wrapper around it (`apps/board/src/lib/acceptance-view.ts:623-624`). The second list is the component's `placeOf` (`use-case-row.tsx:80-81`). It repeats `lightboxOfRows`'s filter (`acceptance-view.ts:630-631`, `r.kind === 'page' && r.href !== null && r.open !== null`) to number the rows. The comment above it says why it exists: *"a row's lightbox picture is not always its thumbnail's, so it is never found by href"*. Those two filters must agree, and nothing makes them.

The fix:
- `lightboxOfRows` returns entries tagged `{ row: number; side: 'before' | 'after' }` beside today's fields.
- A `do:` whose `before` is present gives two entries: `before`, with `before.marks`, then the step's own `href` with `marks: null`. That second entry is the *unmarked after* in the ticket.
- Every other step gives one entry, `side: 'after'`, with `s.marks`.
- The component finds a thumbnail's entry with `images.findIndex(e => e.row === i)` (the first entry for that row is `before` when there is one), and `placeOf` goes away.
- `lightboxOf` stays as the wrapper its tests import.

Today `rowOf` folds *before or else after* into one `open` (`acceptance-view.ts:515-531`). It should carry both pictures, so `lightboxOfRows` can expand them. `before` is already null unless both the picture and its marks are there (`acceptance-view.ts:282`, `shot === null || marks === null ? null : …`). That covers the *`before` missing* edge with no new branch.

**A test changes meaning.** `apps/board/unit/marks.test.tsx:89` asserts *"The thumbnail stays the picture after the act"* (`page[0]!.href` contains `uc4-do-attachment.png`). This ticket reverses that. Rewrite the test to say the thumbnail is `before`. Do not delete it. The expected list at `:81-87` also gains `uc4-do-attachment.png` (marks null) right after `uc4-before-attachment.png`.

### The thumbnail: positioned `<img>` plus an SVG of boxes, both from one fit

Put a pure `cropOf(marks, frame = { w: 160, h: 100 }, pad)` in `acceptance-view.ts`, which is already the shared pure home for client and server (its header, `:2-4`). It returns a rectangle in the picture's own pixels (`marks.picture`):
1. Take the union of the boxes plus padding.
2. Grow it to the frame's 1.6 ratio.
3. Slide it to stay inside the picture.
4. Where growing would pass the picture's edge on one axis (a box larger than the crop's shape, or boxes far apart), stop growing and clamp to the picture. Never shrink below the union.

A second pure `fitOf(crop, picture, frame)` returns everything in thumbnail CSS pixels:
- the scale, `min(160/crop.w, 100/crop.h)`. This is the *contain* rule, so nothing is cut.
- the letterbox inner rectangle, centred.
- the `<img>`'s `left/top/width/height`.

**Why not `object-position`.** `object-fit: cover` (`globals.css:3607`) is the thing that cuts a box off. `object-position` with percentages cannot letterbox.

**Why not one SVG `<image>`.** It would give up `loading="lazy"` and the `alt` on today's thumbnail (`use-case-row.tsx:138`), and a row can hold many of them.

So `.ucrow .thumb` becomes `position: relative`, with `background` set for the empty space. The `<img>` is absolutely placed from `fitOf`. Over the inner rectangle sits an `<svg viewBox={crop}>` that draws only the boxes, with no labels: reuse `MarksLayer`'s box shapes, not `drawingOf`'s labels. Its strokes are `vector-effect="non-scaling-stroke"` as in `marks-layer.tsx`, so they stay 2 px at thumbnail size.

The thumbnail stays an `<a href>`, so the row still works without JavaScript (`use-case-row.tsx:4-5`).

The done-when *"after drawn at 160 × 100, no box is cut off"* is a test on `fitOf`: map each box through the scale and offset, and assert it lies inside `[0,160]×[0,100]`.

Edges that fall out of this:
- No marks, `boxes: []` (the *missing* fixture, `marks.test.tsx:91`), or no image: `cropOf` returns null and the thumbnail is today's top-left `cover`.
- The caption under a marked thumbnail becomes `marks.says`. Where there are no marks it stays `r.caption`.

### A label's place: measured in picture pixels, given a scale

Today every label has a fixed side: `'above'` or `'right'` (`marks-layer.tsx:78, 87, 97-103, 111, 115`). The labels are HTML laid at fractions of the picture (`:167`), drawn at their CSS size and not scaled (`:5-7`: *"the words are HTML laid at the same fractions, so they stay at their CSS size"*). So *"would leave the picture or cover its element"* depends on how large the picture is drawn, and a pure function cannot know that.

Decision: `placeOf(label, box, picture, size)` is pure. `size` is the label's width and height in **picture** pixels: character count × the mono character width, plus padding, divided by `scale`.

- It tries the sides in the order `drawingOf` would have used, then the rest. The first side that keeps the label inside `picture` and off `box` wins.
- If no side fits, it returns `'under'`. The label is then drawn in a list under the picture as `"<n> <text>"`, and the box carries the number `n`.
- `Lightbox` measures `scale = img.clientWidth / picture.width` on the `<img>`'s `onLoad`, and on resize. It defaults to 1, which is roughly right at 1440 px.

The unit tests drive `placeOf` with a fixed `size` and pin no pixel of the drawing.

`'below'` is already in the `Label` type (`marks-layer.tsx:27`) but has no rule in `globals.css`. Only `.above`, `.right` and `.left` exist (`globals.css:3630-3632`). Add `.below`, and a style for the list under the picture.

### The enlarged view

Pure `zoomOf(marks)` returns a rectangle in picture pixels, or null. It is non-null only when `compared?.kind === 'align' && 0 < compared.by && compared.by < 8`.
- Along the compared axis, the rectangle holds both boxes' `compared.edge` coordinate (use `marks-layer.tsx`'s `edgeLine` logic).
- On the other axis, it is centred where the two boxes come nearest.
- It has a fixed small size, at least the difference plus about 8 px of margin either side, and is clamped inside the picture.

`Lightbox` draws it beside `.shot` as a second fixed-size `<svg viewBox={zoom}>`. Inside it are `<image href>` of the same file and the same two dashed edge lines. `<image>` is fine here, because the picture is already loaded and open.

The tests are the ticket's own: 2 px gives a rectangle, 0 and 8 give null. The data needs nothing: `apps/board/unit/fixture-uc4/uc4-align-marks-attachment.json` has `"by":6`.

### Where the code goes

- `cropOf`, `fitOf`, `zoomOf` and `placeOf` go in `acceptance-view.ts`, or a new pure `lib/` file it re-exports. Nothing server-side: `client-graph.test.ts:103` walks every `'use client'` value import.
- Drawing goes in `marks-layer.tsx` and `use-case-row.tsx`. CSS goes under `.ucrow .thumb` and `.lightbox` in `globals.css`.
- `doc/design/the-board-style.md` is not edited.

### Not covered here

- **Seeds: none.** No directory under `e2e/seeds` mentions marks. `a8fea4ad1` moved #1999's fourth use case out of the attempt seed on purpose (*"the fourth use case's fixture lives with the board's tests, not in the attempt seed"*). So acceptance has no seeded page with marks. The unit tests above, and the operator's look at the mock in light and dark, are what check the drawing.
- The four functions are unit-level, and nothing here depends on `pnpm test:integration`.
- The edges about reading the log, restarting or retrying do not apply: the page only reads.
