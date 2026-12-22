---
ticket: 1890
title: a docs page shows one block per example project, and the reader's choice
  holds on every page
kind: feature
mode: brief
attempts: 2
spend:
  reported: 5.022668
  estimated: 0
  unpriced: 3
files:
  - apps/site/src/app/docs/document.tsx
  - apps/site/src/app/docs/project-choice.ts
  - apps/site/src/app/docs/shell-tabs.tsx
  - apps/site/src/app/root.tsx
  - apps/site/src/app/site.css
  - apps/site/unit/project-tabs.test.tsx
  - tickets/1890/design.md
landed: 2026-12-21
domain:
  - project block
  - project tabs
  - project choice
  - Express project
  - Django project
  - docs page
  - shell tabs
  - way tabs
  - ShellTabs component
  - remarkProjectTabs plugin
  - lingtai.project localStorage key
  - "site: project marker"
  - docs design note
summary: "A docs page can now write its Express and Django variants once between
  `<!-- site: project -->` and `<!-- /site: project -->` markers, and the site
  draws them as one tab row, with the reader's choice stored under
  `lingtai.project` and shared across pages. The decision is that an inline
  `<head>`-level script sets `data-project` before first paint, and only a page
  with a project block reads or writes the choice; GitHub still shows both
  variants, and the marker is a separate plugin rather than an entry in the
  closed block list."
---

# #1890 a docs page shows one block per example project, and the reader's choice holds on every page

- [design.md](design.md)
