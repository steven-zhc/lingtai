## Start from attempt 1

`agent/1907` at `595f1ec` already makes this change, and only to `doc/tutorial/index.md`. Cherry-pick that one commit. Do **not** take its parent `6d4aafd`: all it does is commit the previous design note as `tickets/1907/design.md`, and that file does not belong in the tree. After the pick, check the points below and fix anything that differs.

## The block goes under the table, not inside it

There is one decision the ticket does not spell out. The two forks cannot be offered at `:41`, in the GitHub row, because #1890's block may only stand at the top level of the page. `apps/site/src/app/docs/document.tsx:259-263` throws *"a project marker inside a ${node.type}; it must stand at the top level of the page"*, and the comment at `:247` says *"Anything not well formed throws, which fails the static export by name."* A table cell counts as "inside".

So:

- **`:41`** stops naming any project. "Fork Chapter Garden" becomes "Fork the example". Keep `[GitHub + Team](github-team.md) *Recommended*` exactly as it is (`apps/site/unit/docs.test.ts:376`).
- **`:44-47`** becomes three parts:
  1. One sentence before the block: every way uses the MDN LocalLibrary (authors, books, copies), it comes in two forks, and the reader chooses once.
  2. The `<!-- site: project -->` … `<!-- /site: project -->` block.
  3. The existing closing sentence: about ten minutes, then [install](../install.md) and sign in.

## Rules the block has to follow (`document.tsx:241-300`)

- `**Express**` comes first and `**Django**` second. Each label is a paragraph on its own with something under it, and each label appears exactly once (`:293-300`).
- No shell tabs or way tabs inside the block (`:282-291`). Don't write a `**GitHub website**` / terminal pair in there.
- Each part has a link to the fork and one line on what the machine needs:
  - **Express:** Node 24 and nothing else, because `npm run demo` brings its own in-memory MongoDB and sample data.
  - **Django:** Python 3.12 or later. SQLite comes with Python, so there is no database to install.
- Leave out `collectstatic`, `npm install` and the sample-data counts. They belong to `install.md`'s appendix (#1916) and to the chapters. Link `install.md` as a page, not an anchor in it, because the appendix doesn't exist yet.
- Don't edit the tab captions `Node · MongoDB` and `Python · SQLite` (`document.tsx:125-126`). They are #1890's and are shared by every block. The one-line need in each part is where this ticket says what to install.

## Word budget

The limit is `proseOf(tutorialProse(body)) < 400` (`docs.test.ts:374`).

- `tutorialProse` removes table rows (`:356`), so the cell edit at `:41` costs nothing.
- The block's prose is counted in full.

Attempt 1 adds about 85 words to a page that was well under the limit. If you rewrite the text, keep the block to the two short paragraphs; don't move the forks into a table to get around the count.

## What checks it

- `pnpm test`:
  - `apps/site/unit/project-tabs.test.tsx:150-152` reads every page under `doc/` and renders it. That is the unit-level stand-in for the static export's throw: a malformed block fails here.
  - `docs.test.ts:372-378` covers the word count and the table, and must pass unchanged.
- `pnpm lint` (it scans `doc/`), `pnpm typecheck` and `pnpm fmt:check`.
- No cases: the answer on the ticket rules out acceptance cases.

## Left alone

- The four way pages still say Chapter Garden; that is #1909–#1912.
- The `zh` overview is handled by its twin ticket.
- `doc/img/tutorial-modes.svg` names no project.
