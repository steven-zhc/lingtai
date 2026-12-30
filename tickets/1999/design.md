I have enough for the note. It covers four decisions the ticket leaves open:

- the board keeps its own reader of the marks file;
- the lightbox is indexed by row;
- labels are HTML laid over the SVG;
- the seed's round `2-1` grows a fourth use case.

---
seeds: [attempt]
---

# #1999 — shape

## 1. The board reads the marks file itself, and checks it

`@lingtai/verify` is not a board dependency: `apps/board/package.json` has no `verify` entry, and nothing under `apps/board/src` imports it. Its root also brings in `playwright-core` and `effect`. So the board does not import `Marks`. It declares its own `StepMarks` in `acceptance-view.ts`, copying `packages/verify/src/marks.ts:35-51` field for field (`picture`, `says`, `expected`, `found`, `boxes[]`, `compared` as `align {edge, by}` or `space {axis, first, second, within: Rect|null}`). `acceptance-view.ts` is the right home because its header says it "imports nothing server-side, so `evidence.tsx` (`'use client'`) can import its types" (`acceptance-view.ts:2-4`).

Next to the type goes a pure `marksOf(text: string | null): StepMarks | null`. It returns `null` in three cases:
- the text does not parse;
- the shape is wrong;
- a box is not within `0 ≤ left < right ≤ width`, `0 ≤ top < bottom ≤ height`.

The writer already clamps every box to the picture (`placeIn`, `marks.ts:169-181`), so a box outside it means the file is broken. **The whole file is set aside, and the sentence goes with it.** A file kept with its sentence but no boxes would look like *element not found* (sentence, no button). That would make a broken file say something false.

To stop the copy drifting from the writer, add one board unit test that builds a file with verify's own `marksOf` (relative import `../../../packages/verify/src/marks.ts`, as `use-cases.test.ts:4-6` already does for `e2e/`) and checks that the board's parse accepts it. `marks.ts` imports `align.ts` (value import of `shown`) and types from `cases.ts` and `ports.ts`. `ports.ts` takes `Data` from `effect`, which is fine under vitest. That test file is not `'use client'`, so `client-graph.test.ts` never walks it.

## 2. Where the file comes in: the read, not `parseResult`

Two parts of the writer's format matter here, both from `packages/verify/src/allure.ts:31-63`:
- **Attachment names.** `marks` (`application/json`, `<id>-attachment.json`) sits beside `screenshot`. On a `do:`, two more come last: **`before`** and **`before marks`** (with a space). That is not a `marks` field inside `before`. The comment at `:57` says: *"Last, under names the readers do not take for the picture after: `screenshot` and `marks` stay the first of theirs."*
- **First wins.** `attach()` (`acceptance-view.ts:143-146`) already takes the first match by name.

Changes in `readExecution` (`acceptance-read.ts:112-122`):
- Next to the `.txt` branch at `:118`, also read names ending **`-attachment.json`** into the same `texts` map, under the same `withText` flag. The squares (#1962) read with `withText = false` (`:101`: *"the squares need statuses only"*), so they stay cheap. Test for that exact ending: `-result.json` also ends in `.json`, and `:117` already sorts those out first.
- `parseResult` keeps its `readText` parameter, which now serves JSON too. In each step it fills:
  - `marks: marksOf(readText(attach(s.attachments, 'marks')))`;
  - `before: { screenshot: hrefOf(attach(…,'before'), href), marks: marksOf(readText(attach(…,'before marks'))) } | null`.

  `before` is `null` unless both its picture and its marks are present.
- Add `marks` and `before` to `AcceptanceStep`. `casesOfEvidence` builds steps from the refusal's text (`acceptance-read.ts:155-163`), so it sets both to `null`: when the results are gone there is no file.

The trap the ticket names is here: `use-cases.test.ts:31-33` builds its fixture with its own `files` map and `readText`. When it gains `seed-uc4`, its `readText` must serve the fixture's `*-attachment.json` from disk too, or the test passes with every mark `null`. That is why the `readAcceptance` test at `:542` gets a `-attachment.json` on its fake disk.

## 3. `rowOf` carries what the lightbox opens, and the row is the index

Add one field to `StepRow`'s `page` arm (`acceptance-view.ts:355-371`):

```
open: { href: string; caption: string; pill: 'passed' | 'failed'; marks: StepMarks | null } | null
```

- With a `before`, `open` is the `before` picture with `before`'s marks. `href` stays `screenshot`, because the thumbnail and the no-JS link are still the picture after the act (#2000).
- `pill` is the step's own `status`: `passed` gives *passed*, anything else that has marks gives *failed*. The board decides nothing beyond that, and only uses it when `marks !== null`.
- A `look:` step has no marks file, so it draws as today.

Two things in the client have to change with this:
- **`use-case-row.tsx:83` finds a thumbnail's slide by `href`** (`images.findIndex((x) => x.href === r.href)`). Once a row's lightbox opens a different href than its thumbnail, that lookup is wrong. Build `images` from `rows` (`r.open`) and keep each row's index into it as you go, not by searching on href.
- `lightboxOf` (`acceptance-view.ts:515-517`) is a second copy of the same list, and it is tested (`use-cases.test.ts:229`). Change it to return `r.open`, and have `UseCaseRow` call it rather than repeating the `flatMap` at `use-case-row.tsx:46-48`. That gives one definition of what the arrow keys walk.

Keep `caption` as it is in the figcaption: it is the step's sentence and line in the style doc's third line. The new pill-and-sentence line goes above the picture only when `marks !== null`. With no marks file the lightbox stays exactly as #1961 and #1981 left it.

## 4. The drawing: geometry in SVG, words in HTML

Put a pure `MarksLayer({ marks, tone, shown })` in `use-case-row.tsx`, or in a new `'use client'` file it imports, with no imports beyond React and the types. Draw it inside `.shot` (`globals.css:3621`, `position: relative; display: inline-block; line-height: 0`), after the `<img>`, absolutely over it with `inset: 0`.

- **Geometry**: `<svg viewBox="0 0 {picture.width} {picture.height}" preserveAspectRatio="none">`. The viewBox comes from `marks.picture`, never from the image's measured natural size. That keeps the layer pure and testable with `renderToStaticMarkup`, as `lightbox.test.tsx:11` does. The `<img>` scales without distortion under `max-width`/`max-height` (`globals.css:3619`), so its box has the picture's ratio and `none` lines up.
  - Every stroke gets `vector-effect="non-scaling-stroke"`, so the 2px stays 2px however small the picture is drawn.
  - Each shape is drawn twice: white underneath at 4px, then `--fail`/`--pass` at 2px. That is the style's *2px white edge* (`the-board-style.md:221-223`).
- **Labels are not SVG `<text>`**: text in viewBox units shrinks with the picture. Make them HTML spans in the same wrapper, placed at `left: x / width * 100%`, `top: y / height * 100%`, so the font stays at its CSS size at any scale. That is the ticket's *readable at the size shown*.
- **What to draw**: follow the table at `the-board-style.md:225-232`:
  - `align`: a box per element, a dashed line along `compared.edge` on each, and a label `by` px;
  - `space`: the element's box, and `first` and `second` on their two sides of `within`;
  - a value: a box, and a label with `expected` / `found`;
  - several boxes: numbered 1…n in file order. With more than ten, numbers only and no names.

  The board does no arithmetic on the values beyond placing them. Labels print `says`, `by`, `first` and `second` exactly as written. If `within` is `null`, draw the box without the two distances.
- **Hide or show**: `shown` is a prop. Write the toggle as a pure exported `nextShown(shown) → !shown` plus a button label `shown ? 'Hide marks' : 'Show marks'`. The button appears only when `marks.boxes.length > 0`. The unit tests render the layer both ways and call that function (the Done when's "the function that goes from one to the other"). Reset `shown` to `true` when the open index changes.

Do not draw the zoom on differences under 8 px (`the-board-style.md:234-235`) or move labels off their element (`:236`): both are #2000. A label may overlap its element until then.

## 5. The seed: `attempt` only

`seeds: [attempt]` covers `e2e/seeds/attempt/fixture/` (a new `seed-uc4-result.json`, the PNGs it names, and the `*-attachment.json` marks files) and `SEED.md`.

- Write the marks files in the writer's exact format (`allure.ts:50, 61-62`), including a `before` plus `before marks` pair on the passed `do:`. Each PNG must have the width and height its file's `picture` says: the layer trusts that number (§4).
- **`--rounds yes` changes too, and SEED.md has to say so.** Round `2-1` is the `results` fixture with `fixture-rounds/2-1` laid over it (`results.ts:57-58`, `sourcesOf`). So *Marks* appears in `2-1` under its own title and nowhere in `0-1` or `1-1`. Its squares read hollow, hollow, red. The paragraph at `SEED.md`'s "So the use cases read: …" lists three cases and gets that fourth line.
- `filesOf` (`results.ts:61`) lists the directory, so `taken-if:` picks up the new files without changes, as the ticket says.
- `VERIFY_NAME` (`packages/domain/src/verify-files.ts:14`, `/^[A-Za-z0-9_-]+\.(png|zip|json)$/`) already admits the new names, so `parseResult`'s `href` returns a route for the `before` PNG with no change to the domain.

## 6. Edges, decided

- **Many boxes**: `MARK_CAP = 50` (`marks.ts:11`) bounds the list, so there is no paging.
- **The run is still writing**: a marks file that is missing or half-written is `null`. Unlike a result file, it is not listed in `unreadable` (`acceptance-read.ts:133-136`): a step without marks is a step as it was before #1998, not a fault to report.
- **No marks file**: `open.marks === null`. No pill line, no layer, no button.
- **Checks**:
  - `client-graph.test.ts` is the before-merge witness for the client graph. It only walks value imports (its header: *"`import type` is erased"*), so the type in §1 must reach `use-case-row.tsx` as `import type`.
  - No part of this shape needs `pnpm test:integration`.
  - A real-browser render of the layer is the operator's look at 1440 px, not a test.
