---
ticket: 1913
title: going further uses the LocalLibrary for the init options, a hold and a
  check that refuses
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 5.8048
  estimated: 0
  unpriced: 2
files:
  - apps/site/unit/docs.test.ts
  - doc/img/pass.svg
  - doc/img/recipe.svg
  - doc/img/waiting.svg
  - doc/tutorial-more.md
  - tickets/1913/cases.md
  - tickets/1913/cases.steps.json
  - tickets/1913/design.md
landed: 2026-12-22
domain:
  - Tutorial page (tutorial-more)
  - LocalLibrary checkout (locallibrary-local)
  - Attempt lifecycle (nine steps and router)
  - Recipe diagram
  - Pass diagram
  - Waiting-on-you diagram
  - Failing acceptance ticket
  - Hold and refusal sections
  - Task page (run log)
  - Docs test suite
summary: The tutorial's continuation page (doc/tutorial-more.md) now follows the
  reader's LocalLibrary checkout (locallibrary-local, the Local + Team way)
  instead of Chapter Garden, and it describes nine steps with a router. The
  deliberately failing ticket is now a fixed ticket that the project's own check
  refuses at implement, not build, and the three diagrams were redrawn for the
  LocalLibrary. The docs test pins the new wording.
---

# #1913 going further uses the LocalLibrary for the init options, a hold and a check that refuses

- [design.md](design.md)
- [cases.md](cases.md)
