---
ticket: 1992
title: The footer shows one tip about the page the person is on
kind: feature
mode: spec
attempts: 1
spend:
  reported: 3.023191
  estimated: 0
  unpriced: 2
files:
  - apps/board/src/app/footer-tip.tsx
  - apps/board/src/app/footer.tsx
  - apps/board/src/app/globals.css
  - apps/board/src/app/palette.tsx
  - apps/board/src/lib/search.ts
  - apps/board/src/lib/tips.ts
  - apps/board/unit/card-radius.test.ts
  - apps/board/unit/footer.test.tsx
  - apps/board/unit/tips.test.tsx
  - doc/design/the-bar.md
  - tickets/1992/cases.md
  - tickets/1992/cases.steps.json
  - tickets/1992/design.md
landed: 2026-12-29
domain:
  - Footer
  - FooterTip
  - Tip
  - PageKind
  - tips (pickTip, nextTip, kindOf)
  - search keys and selectors (FILTER_SELECTOR, goSelector)
  - palette
  - the-bar design doc (The footer)
summary: The board footer now shows one tip about the page the person is on,
  between the currency and the home link, hidden under 1000px. The tip is picked
  randomly after mount from that page's tips, preferring page-specific ones
  whose key elements are present, and it never changes on refresh or on the same
  path. Tips live in a pure `tips.ts` module, and the shared key selectors are
  exported from `search.ts` so tips and keys can't drift apart.
---

# #1992 The footer shows one tip about the page the person is on

- [design.md](design.md)
- [cases.md](cases.md)
