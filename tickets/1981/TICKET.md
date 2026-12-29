---
ticket: 1981
title: A step's screenshot opens in an overlay with an obvious close button, at
  127.0.0.1 as well as localhost
kind: bug
mode: brief
attempts: 1
spend:
  reported: 3.902128
  estimated: 0
  unpriced: 2
files:
  - apps/board/next.config.ts
  - apps/board/src/app/globals.css
  - apps/board/src/app/use-case-row.tsx
  - apps/board/unit/dev-origins.test.ts
  - apps/board/unit/lightbox.test.tsx
  - tickets/1981/cases.md
  - tickets/1981/cases.steps.json
  - tickets/1981/design.md
landed: 2026-12-29
domain:
  - board dev origins
  - use case row
  - lightbox overlay
  - close button
summary: The board's dev server now allows the loopback origins `127.0.0.1` and
  `[::1]` and nothing wider, so screenshots open in the overlay at either
  address. The overlay's close control is now a real labelled button inside the
  image's top-right corner, focused on open and closable by button, Escape, or
  backdrop click.
---

# #1981 A step's screenshot opens in an overlay with an obvious close button, at 127.0.0.1 as well as localhost

- [design.md](design.md)
- [cases.md](cases.md)
