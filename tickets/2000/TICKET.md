---
ticket: 2000
title: "feat(board): a step's thumbnail is the part of the page it looked at"
kind: feature
mode: spec
attempts: 1
spend:
  reported: 2.946
  estimated: 0
  unpriced: 4
files:
  - apps/board/src/app/globals.css
  - apps/board/src/app/marks-layer.tsx
  - apps/board/src/app/use-case-row.tsx
  - apps/board/src/lib/acceptance-view.ts
  - apps/board/unit/marks-geometry.test.ts
  - apps/board/unit/marks.test.tsx
  - tickets/2000/design.md
landed: 2026-12-30
domain:
  - step thumbnail
  - step screenshot
  - marks
  - use case row
  - lightbox picture list
  - label placement
  - enlarged view
  - align check
  - acceptance view
summary: A step's thumbnail now shows the part of the picture around its marks,
  boxed, with the crop computed in the picture's own pixels and placed by CSS
  and an SVG viewBox instead of cropping the file on disk. The lightbox's
  arrow-key list is now one list built in acceptance-view.ts and tagged by row
  and before/after, so a click's thumbnail opens the before picture and the
  arrow keys go on to the unmarked after picture. Small align differences (0 <
  by < 8) get an enlarged view, and labels move to another side or under the
  picture when they would leave the picture or cover their element.
---

# #2000 feat(board): a step's thumbnail is the part of the page it looked at

- [design.md](design.md)
