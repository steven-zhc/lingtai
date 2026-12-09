## Shape for #1297

This only touches docs. Each edit is a single line changed in place, or a new subsection added under a heading that already exists. Three choices below aren't obvious from the ticket.

### 1. `requeue`: the CLI verb is gone, but the board still uses the function

The verb is no longer a command: `requeue` does not appear in `apps/cli/src/commands.ts`, and `COMMANDS` starts at `:42`. The board, though, still calls the function. `apps/board/src/app/actions.ts:40` has `import { approve, requeue } from '@lingtai/conductor/decide'`, and `requeueCard` is defined at `:380`.

So in `doc/reference.md:2065-2080`:
- **Rebuild the verb list and its count (`— 30`) from `COMMANDS`.** Don't just delete one word. The count was already wrong twice, as the paragraph itself admits. Check whether a unit test reads this list before you change it (`rg -n "reference.md" --glob '**/unit/**'`). If one does, the list must match `COMMANDS` exactly.
- **Rewrite the "decisions a person can take" paragraph.**
  - From the CLI the decisions are `approve`, the waiver `approve` appends (`#150`), and the moves `fix-refusal`, `redo-step` and `start-new-attempt`. `operating.md:1855-1870` already describes those moves and says *"There is no `lingtai requeue`: the verb is retired."* Link to it rather than repeating it.
  - Do **not** claim the board stopped calling `requeue`. It still does, as above. The sentence that says the board's decisions come from `@lingtai/conductor/decide` stays true.
- `Requeued` / `RequeuedRestart` in the event table stay as they are, per the ticket.

### 2. "One look" has a definition, and it lives in the site, not the board

Nothing in `apps/board` or `packages/` uses the term. Its only definition is the failure-paths lanes: `LANE_NAME = ['Rule', 'One look', 'You']` at `apps/site/src/app/failure-paths-stage.tsx:763`, with copy at `apps/site/src/app/failure-paths.tsx:46-49` (*"One quick look named the lines to change…"*) and `:66-69` (the split).

- **Glossary entry:** the middle lane between a mechanical rule and a person. It is one agent judgement that picks the next move: triage or a judge, answering lines to fix, start over, or split. Cite those two files.
- **Cross-link it to "handled for you".** A problem one look answered counts as `system`. `packages/domain/src/problems.ts:11-12` says *"`system` for a route the router selected or a wait resolved `by: 'triage'`"*.
- The **AI review** entry should point at `review:` in the recipe, and say that older text, ADRs and archived docs call it the *cold reviewer*.

### 3. "Handled for you": copy the board's wording, don't paraphrase it

`apps/board/src/lib/handled.ts:1-5` says the wording *"is frozen: change it there first"*, and "there" is `doc/design/handled-for-you.html`.

- Take the names of what went wrong (`wrong`) and the *auto-…* phrases (`did`) from `HANDLED_ROWS` (`handled.ts:25` onward) as they are written. Use a short table, or name a few rows and point to the file. A different name in `operating.md` gives the reader two terms for one thing.
- **The counting rule** is the comment at `problems.ts:1-20`. Each problem counts once, under whoever finally answered it. `system` is "auto-fixed" (or another *auto-* verb). `you` is "needed you", including anything still open, every question and every broken setup. A `you` problem also records the move that answered it (`yourMove`), which is the *what you did* column.
- **Where the figures come from:** the `ticket_report` projection, read on render (`apps/board/src/app/report/page.tsx:1-12`). When a read fails, the page itself prints the fix: `lingtai projection rebuild ticket_report`, and `spend` (`report/page.tsx:108`). Quote that.
- **Placement:** a `### Handled for you` subsection inside `## The report page` (`operating.md:1978`). It is drawn on `/report` (`HandledPanel`, `report/panels.tsx`) and on the home card (`apps/board/src/app/page.tsx:908-918`). Say both in one line. A `###` adds an anchor and renames none.

### The running panel and `/report` walk-through

- **Source.** The designs that landed are `tickets/1290/design.md` (running panel), `1289.md` and `1294.md` (report layout). Read them for the section names, then check each name against the component before writing it. Tile titles are at `report/panels.tsx:136-185`, the handled panel at `:563-824`. A design note can differ from what merged.
- **`/report` edit.** The panel list in `operating.md:1980-1985` (*"the figure tiles, refusal fixes by bucket, the review survival curve…"*) is the stale sentence. Edit it in place to today's order: one heading-like phrase and one line per section. The filters list under it (`:1987` onward) stays unless a filter changed.
- **Running panel.** It belongs where `operating.md` describes the task page's attempt row and run log (around `### The board's lifecycle`, `:1295`). Add a short paragraph there; don't add a new top-level section.

### The six "cold review" lines

Change the phrase and nothing around it. `reference.md:1156` is a single table row of about 1.5 KB. Edit only the words `a cold reviewer`, so the diff stays one line.

### Checks

- `pnpm fmt:check` is part of `build` and may cover Markdown, so run it as well as `rtk proxy pnpm lint`, `pnpm typecheck` and `HOME=/nonexistent pnpm test`.
- No integration test is involved.
