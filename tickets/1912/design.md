# #1912 design note: `doc/tutorial/local-solo.md` on a LocalLibrary fork

## Where it goes

Change only `doc/tutorial/local-solo.md`. Keep the headings, the order and the `<!-- site: … -->` blocks as they are. Step 2 (`switch --detach`) stays before Step 3, and the `base-checked-out` card stays under *If you get stuck*. `apps/site/unit/docs.test.ts:132-160` pins both. No code, test or seed changes.

## The decision: two blocks, one directory name

The fork choice uses `<!-- site: project -->` … `<!-- /site: project -->`, as `doc/tutorial/index.md:48-60` does. Its rules are in `apps/site/src/app/docs/document.tsx:241-248`:

> "`<!-- site: project -->`, a `**Express**` part, a `**Django**` part, then `<!-- /site: project -->` … It closes explicitly because a block often sits mid-section … Anything not well formed throws, which fails the static export by name."

- **Order and markers.** Within a block, `**Express**` comes first and `**Django**` second, and each needs something under it (`document.tsx:293-300`).
- **Placement.** Each marker sits at the top level of the page, never inside a list or a card (`:261-264`).
- **More than one block.** A page may hold several: the loop at `:269-314` replaces each one in turn.

**Clone both forks into the same directory name, `locallibrary-solo`.** A project is named by its directory (`local-solo.md:50`), so every Lingtai command after the clone can be written once and is the same for both forks:

- `lingtai init --local`
- `ticket new --project`
- `ticket list`
- the `approve` card
- the recipe path `~/.lingtai/locallibrary-solo/recipe.yml`
- `git -C … switch --detach`

That leaves only two project blocks on the page:

1. **Step 1:** the clone and the fork's own setup.
2. **The result step** (today `:119-130`): what to run and what to open.

This is what keeps the page under the word cap. `proseOf(tutorialProse(body))` must stay under 800 words (`docs.test.ts:138`). Today the page counts **699** by that formula, measured here. `tutorialProse` (`docs.test.ts:398-402`) removes fenced code, comments and table rows (`^\|.*\|$`), but **not** the prose inside a project block. Prose in a block is therefore counted for both forks.

- Inside the blocks, write commands in fences and keep prose to a line or two per fork.
- Everything that is the same for both forks goes outside the blocks.
- Pay for the new paragraphs (question, rounds, Django build) by cutting Chapter Garden prose. The introduction at `:7-9` and the old ticket text both go.
- Run the unit test to check the count; do not estimate it.

## What each part says

**Intro and *Before you start*.**
- Describe LocalLibrary in one sentence and send the fork choice to the [overview](index.md).
- Replace the Node 26.13 line (`:37-38`) with a link to the install appendix rows that already name both runtimes. `doc/install.md:114-115` has "Node.js 24, with npm | … Express" and "Python 3.12 or later | … Django".

**Step 1 — Clone and set up.** Use a project block.
- **Express:** `git clone https://github.com/steven-zhc/express-locallibrary-tutorial.git locallibrary-solo`.
- **Django:** the clone, then the fork's own setup from the acceptance run (`doc/milestone/0.17.0/acceptance-zh.md`, table 1.1, rows 1.1.2-1.1.3):

  ```sh
  python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
  .venv/bin/python manage.py migrate
  .venv/bin/python manage.py collectstatic --noinput
  ```

  The `migrate` and `collectstatic` commands are what `runserver` needs at the result step.

After the block, the existing shared `lingtai init --local locallibrary-solo` and the keytable stay as they are.

**The Django build trap needs one sentence.** The page's instruction "press Enter at every other one" means the trial build never runs:
- `packages/setup/src/project-list.ts:202` prints "the defaults never run it; --check-build yes runs it".
- The 12-20 rerun noted the same: *一路回车接受默认值根本不跑试构建* ("accepting every default never runs the trial build"), `acceptance-zh.md:44`.

So on Django the checks are `manage.py test` without `collectstatic`, and the ticket's first `build` goes red. Per `acceptance-zh.md:41`, that is 24 errors of `Missing staticfiles manifest entry`.

The decision: the Django part of Step 1 tells the reader to put `collectstatic --noinput` before the test command where `init` asks for the checks. This is #1886's advice, `apps/cli/src/setup-build.ts:309`: "Edit is where to add it, before ${first}."

- Take the exact question wording from `apps/cli/src/project-askers.ts`. That file holds the trial and edit askers; see the doc comment at `:331`. Do not paraphrase from memory.
- Watch the order. The rerun found the recipe written as `test` first, then a truncated `collectstati…` (`acceptance-zh.md:44`). Tell the reader that if this happens, they fix the order in the recipe.
- Add one card under *If you get stuck* for the same red, so a reader who skipped the instruction is not lost: build red with `Missing staticfiles manifest entry` → add `collectstatic` before the test in `~/.lingtai/locallibrary-solo/recipe.yml`.

**Step 3 — Make a ticket.**
- Use `--title "The book list's heading says how many books it lists"` and `--label feature`.
- Put the ticket's paragraph in `--body` exactly as written, wrapped in single quotes. It contains double quotes ("Book List (7)").
- Do not use Express ticket #1 from `doc/one-ticket.md`.
- Keep *"Make it once"* and *`created #1`*.

**Step 4 — Start.** Add two short shared paragraphs. Both apply to both forks, so neither goes in a block.

1. **A question may come first.** The card goes to *Waiting on you* with a question. Open it and pick an answer, or run `lingtai answer locallibrary-solo --issue 1 --pick 1=a`. The verb and flag shape are `apps/cli/src/answer-questions.ts:38`: "`lingtai answer <project> --issue <n> [--pick <q>=<a> …]`".
2. **More than one round is normal.** The reviewer can send it back, and a check can be rewritten. It still lands without you.

Then:
- Replace the example status line at `:108-110` with the new title.
- Keep the `git log` and `ticket list` commands with the new project name.

**Result step** (`:119-130`). Use a project block. The commands run in the checkout, after `git switch --detach main`, so `main` stays free:
- **Express:** `npm ci`, `npm run demo`, then open `http://localhost:3000/catalog/books`. Port 3000 per the ticket (`demo.js:39`). The sample data has books, so the heading reads "Book List (N)".
- **Django:** `.venv/bin/python manage.py runserver`, then open `http://127.0.0.1:8000/catalog/books/`. The database is empty, so the heading reads **"Book List (0)"** with the no-books line. This is why the ticket says what an empty page shows; say it in one clause so the reader doesn't take 0 for a failure.
- Keep `cd locallibrary-solo` and `git switch --detach main` **outside** the block. They are shared and they are the part the test protects.

**If you get stuck.**
- Rename every `chapter-garden-solo` in the cards (`:143-149`). The `base-checked-out` and `branch.main` cards keep their wording.
- Add the Django build card described above.
- Add #1848's line only in the form the ticket allows: one card saying that on Express the implement agent may ask Lingtai to run the build on the host, and that this is expected. The ticket says "one line under *If you get stuck* only if it shows". You cannot see whether it shows from here, so write the one line.

## Edges, decided

- **Express in-memory data.** `npm run demo` restarts with fresh sample data each time, so the count is the same on every run. Name no number for Express. The ticket says "how many books the catalog holds", and the demo's count is not pinned in this repo.
- **Django `db.sqlite3`.** The database the reader made in Step 1 stays in the checkout. `git switch --detach main` leaves untracked files alone, so `runserver` finds it already migrated.
- **The question step skipped.** If the agent asks nothing, the paragraph is simply not used. Write it as *may*.
- **Chinese page** (`doc/zh/tutorial/local-solo.md`, if present): do not touch it.
- **Cost to later tickets:** none. No test asserts this page's fork prose, and the change needs no new test. The existing `it.each` and the `switch --detach` / `base-checked-out` test are the check.

## Checks

The work needs `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `pnpm test`.

- `docs.test.ts` holds the word cap and the solo strings.
- The project-block parser runs only in the site's static export, which this pass cannot reach. Before committing, check the two blocks against the rules above by reading them. In the past the export's failure has come only after the merge (see `apps/release/integration/build.test.ts` in `CLAUDE.md`).
- Confirm `grep -i "chapter.garden" doc/tutorial/local-solo.md` is empty.
