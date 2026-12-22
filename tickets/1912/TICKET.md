---
ticket: 1912
title: tutorial local-solo lands a LocalLibrary ticket on main by itself
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 1.550766
  estimated: 0
  unpriced: 2
files:
  - doc/tutorial/local-solo.md
  - tickets/1912/design.md
landed: 2026-12-22
domain:
  - doc/tutorial/local-solo.md
  - tickets/1912/design.md
  - LocalLibrary Express fork (steven-zhc/express-locallibrary-tutorial)
  - LocalLibrary Django fork (steven-zhc/django-locallibrary-tutorial)
  - locallibrary-solo project directory
  - "Ticket: The book list's heading says how many books it lists"
  - Recipe file ~/.lingtai/locallibrary-solo/recipe.yml
  - apps/site/unit/docs.test.ts
summary: "Rewrote doc/tutorial/local-solo.md so the Local + Solo walkthrough
  clones an Express or Django LocalLibrary fork (both into the directory
  `locallibrary-solo`) instead of Chapter Garden, uses the fixed book-list-count
  ticket, and shows the result with that fork's own command (`npm run demo` or
  `manage.py runserver`). Decision: keep the page's headings, order, and Step 2
  `switch --detach` check, put the fork-specific text in two project blocks, and
  add a Django `collectstatic` card, staying under the 800-word cap."
---

# #1912 tutorial local-solo lands a LocalLibrary ticket on main by itself

- [design.md](design.md)
