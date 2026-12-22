---
ticket: 1910
title: tutorial github-solo lands a LocalLibrary ticket on the fork's main
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 2.899984
  estimated: 0
  unpriced: 2
files:
  - apps/site/unit/tutorial-tabs.test.tsx
  - doc/tutorial/github-solo.md
  - tickets/1910/design.md
landed: 2026-12-22
domain:
  - Tutorial page doc/tutorial/github-solo.md
  - GitHub + Solo way
  - LocalLibrary fork (Express and Django)
  - "Ticket: book list heading count (/catalog/books)"
  - Project block and way tabs renderer (apps/site/src/app/docs/document.tsx)
  - Docs unit tests (apps/site/unit/docs.test.ts, tutorial-tabs.test.tsx)
  - Word-count budget (tutorialProse / proseOf)
  - Screenshots tutorial-web-fork, tutorial-web-create-fork,
    tutorial-web-enable-issues, tutorial-web-new-issue
  - add trial build (setup-build.ts) and Django collectstatic step
  - Solo (lingtai answer / issue flow, Waiting on you card)
  - tickets/1910/design.md
summary: "The GitHub + Solo tutorial page (doc/tutorial/github-solo.md) was
  rewritten to replace the Chapter Garden example with a LocalLibrary fork,
  Express or Django, chosen in a project block before the terminal way. The
  reader forks it, sets up, opens the fixed ticket \"The book list's heading
  says how many books it lists\", and watches it land on main. Decisions: the
  ticket text is used word for word; project differences sit in project blocks
  at the top level of Steps 1 and 2; Django's trial build is fixed through the
  edit step by adding collectstatic; the four shared screenshots are listed in
  the PR for the operator to retake and upload with pnpm images:upload, with no
  raster images committed."
---

# #1910 tutorial github-solo lands a LocalLibrary ticket on the fork's main

- [design.md](design.md)
