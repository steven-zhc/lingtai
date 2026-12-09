# #1502: the shape

> **History.** Board addresses in this note (`/task/<id>`, `/pr/…`, `/recipe/…`, `?project=`) are the ones that existed when it was written; they no longer resolve. The current forms are in [1502.md](design.md).

## The search is wider than the guard. Judge what it finds against the code

`apps/board/unit/no-old-url.test.ts:15-26` (`OLD`) is the #1501 guard for code. It is too narrow for prose. It wants a quote or a host before `/pr/` and `/recipe/` (`START`, `:11`), and prose writes a bare `` `?project=` ``, so it misses `doc/operating.md:2032` and `doc/design/the-bar.md:13`. Search `doc/` with a looser pattern, leaving out `decisions-archive/` and `experiments/`:

    /task/|[?&]project=|(^|[^a-z@.-])/(pr|recipe)/

Then drop every `packages/recipe/` hit. This is a doc search, not a test. Do not extend `no-old-url.test.ts` to `doc/`, because that would put #1501's cost (*"any later comment that writes `/task/` fails the suite"*, `tickets/1501/design.md:101`) on every design note.

What a hit maps to comes from `apps/board/src/lib/paths.ts`, not from the ticket's summary of it. Four of the mappings are easy to get wrong:

- **`/task/<id>` becomes `/p/<project>/ticket/<n>`** (`paths.ts:56`). Its `…/ticket` sub-tab is now **`…/history`** (`:62`). `/attempt/<k>` and `/sandbox` keep their names (`:65,69`).
- **`/?project=x` becomes `/p/x/ticket`, not `/p/x`** (`homePath`, `paths.ts:80-81`).
- **`/landed?project=x` becomes `/p/x/ticket/landed`** (`landedHref`, `:99`). **`/backlog?project=x` becomes `/p/x/backlog`** (`backlogPath`, `:90-91`).
- **`/pr/<p>[/<n>]` becomes `/p/<p>/pr[/<n>]`, and `/recipe/<p>` becomes `/p/<p>/recipe`** (`:84-87`). An anchor stays, as in `#sandbox` (`bar.tsx:114`: `` `${recipePath(project)}#sandbox` ``).

Some hits are **not** old board URLs and stay as they are:

- **`/report?project=`.** `/report` still reads it (`apps/board/src/lib/report.ts:130`, `project: first(params.project) || null`). `doc/operating.md:2032` is the `/report` filter list (section *Handled for you*, `:2004-2007`), so it stays. This is the same trap as the ticket's `recipe.yml`, but for `?project=`.
- **`/setup/repository/added?project=`.** `tickets/1501/design.md:86`: *"It is a setup page, not an old board URL."*
- **Route-folder paths such as `app/task/[id]/page.tsx`.** These are source files from before #1498 moved them (`1498.md:8-11`), not addresses. They stay wherever they are cited as a line of code.

## Which documents are rewritten, and which are history

**Rewrite these.** They describe the board as it is now:

- `doc/when-it-fails.md:45`
- `doc/operating.md:1813`
- `doc/design/the-bar.md:13,124,265`
  - On `:13`, the home link is now `homePath(project)` (`bar.tsx:50`). Say it goes to the project's page, not that it "carries `?project=`".
- `doc/design/the-board-style.md:95,99`
- `doc/milestone/0.14.0/0.14.md:339`
  - The sandbox mark still links to the recipe's `#sandbox` (`bar.tsx:114`). That sentence is a description of today's board, so it is rewritten.
- `doc/decisions/0101-typescript-packages-effect-unbuilt.md:149`
  - Write the routes as `MEASURED_ROUTES` names them: `/`, `/p/[project]/ticket`, `/p/[project]/ticket/[n]` and its tabs (`apps/board/src/lib/telemetry.ts:64-71`). `1498.md` already handed this line to the docs ticket: *"That is a description rather than a decision about URLs, so it goes to the docs ticket."*
- `doc/decisions/0123-the-report-counts-what-the-log-holds.md:272`
  - The Landed link now goes to the project's landed page (`/p/<project>/ticket/landed`), not to a `?project=` query.

Both ADR edits are in place. `doc/decisions/` is one ADR per topic and is edited (`CLAUDE.md`: *"A decision that changes is an edit to its topic's ADR, not a new file beside it"*). Neither edit changes the decision, so neither needs a superseding file.

**History as a whole, so nothing in it is rewritten:**

- **The numbered shape notes, `doc/design/<n>.md`.** About 78 of them have hits. Each one is the plan for one ticket, written against that day's commit, with `file:line` citations that were true then: `1161.md:16` cites `app/task/[id]/sandbox/page.tsx`, and `1498.md` and `1501.md` are about the old URLs themselves. Rewriting a URL there and leaving its line citations would make the note false both ways.
  - This is where the ticket's edge, *"rewrite only where the note describes how the board works now"*, lands for these notes: a numbered note never describes now.
  - To meet *"history sentences that say they are history"*, each numbered note with a hit gets a **History** line under its title, saying its addresses are from when it was written and linking to this note for the current forms; a reader who lands mid-file through search is not relying on the index. Where a note tells the reader to open a page (`1123.md:54`, `1364.md:16`, `981.md:68`), the address is the current one. The `design/` row of `doc/README.md:62` says the same.
- **The captured pages in `doc/design/*.html`.** These include `project-pause.html`, `what-landed.html`, `why-nothing-runs.html`, `handled-for-you.html`, `report-layout.html`, `board-navigation.html`, `queued-blocked.html`, `report-cleanup.html`, `running-attempt.html`, `satisfied-ending.html`, `smart-routing.html` and `site-home-screenshots.html`. Their hits are `href`s inside escaped `srcdoc` captures of rendered pages (for example `project-pause.html:25228`). They are pictures, so they get the same rule the ticket gives the 0.16.0 mocks: left as drawn. If one of them has a hit in its own prose rather than inside the capture, that sentence is rewritten like any living doc.
- **`doc/milestone/0.16.0/`'s mocks** (`team-mode/pr.html:10`, `team-mode/pr-detail.html:50`, and others) and `acceptance/board-nav.html`, as the ticket says.

## Generated pages: there is nothing to regenerate

`scripts/the-pass.py` no longer exists: `e409ca810` renamed the drawing to `the-attempt.py`. `doc/the-pass.html` is now a one-line refresh to `the-attempt.html`. Neither `scripts/the-attempt.py` nor its output (`the-attempt*.html`) has a hit, and neither do `architecture*.html` or `doc/cli.md` (written by `scripts/cli-doc.ts:2`). `writing-a-plugin.html` is edited by hand; its own comment at `:8-9` says *"it carries no generated drawing, so editing it here is how it is edited."* So no script is run, and the commit message says so rather than leaving the checkbox to look skipped.

## Checks

- `pnpm lint` is `oxlint` over code (`package.json:18`), and `pnpm fmt:check` covers `doc/` only through `doc/events.json` (`:17`). A Markdown or HTML edit cannot turn either one red.
- `pnpm test` is still the build's check, and `no-old-url.test.ts` reads only `apps/` and `packages/` (`:40`).
- Nothing in this change needs `pnpm test:integration`.
- The "done" check is the search above. Its only remaining hits should be in `doc/design/<n>.md`, the captured or mock HTML, `/report?project=`, `/setup/…?project=`, and route-folder file paths.
