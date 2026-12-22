# Design note for #1909: GitHub + Team on a LocalLibrary fork

## Where it goes

There are two files and no code change:

- `doc/tutorial/github-team.md`
- `apps/site/unit/docs.test.ts`

The heading list the ticket cites as `:381-405` is actually at `apps/site/unit/docs.test.ts:425-451`, in *"keeps the beginner path to init, one ticket and start"*. The line `'Step 1 — Fork Chapter Garden'` is `:442`.

- **New heading:** `Step 1 — Fork the LocalLibrary`. It names neither fork, because both readers see the same heading.
- **Same test, two new assertions:** `expect(body).not.toContain('Chapter Garden')` and `not.toContain('chapter-garden')`. The ticket's first *Done when* then becomes a test. `:478` already does the same for `recipe.md`.

Screenshots keep their file names, so no image path in the markdown changes. The operator retakes them under the same names and runs `pnpm images:upload`. Nothing under `doc/img` is committed.

## The decision that is not obvious: where the choice block may stand

The choice is #1890's `<!-- site: project -->` … `**Express**` … `**Django**` … `<!-- /site: project -->`. `doc/tutorial/index.md:48-60` uses it, and `apps/site/src/app/docs/document.tsx:241-311` draws it. That renderer refuses three placements, and each refusal fails the page:

1. **Inside a list item.** The block must stand at the top level: *"a project marker inside a ${node.type}; it must stand at the top level of the page"* (`document.tsx:263`). So none can go in the numbered GitHub-website steps.
2. **After a `**Terminal**` label in a step that has a website way.** `remarkWayTabs` collects everything from `**Terminal**` to the next heading into one `wayTabs` node (`document.tsx:151-171`: *"the GitHub website, which runs to the next heading"*). A marker there ends up nested and is refused by the same rule.
3. **Way tabs inside a project block.** These are refused as well: *"tabs inside a project block"* (`:284`, `:291`).

Steps 1 and 3 have way tabs, so neither can hold a fork-specific command in a block. The shape:

- **Step 1** opens with a project block *before* `**Terminal**`. Each side holds a single fence: `repo=express-locallibrary-tutorial` or `repo=django-locallibrary-tutorial`.
  - The Terminal commands in Steps 1–3 then use `steven-zhc/$repo` and `"$(gh api user -q .login)/$repo"`.
  - This is the page's existing shell idiom (`$(…)` at `:45`), and Steps 1–3 run in the same terminal.
  - The website way's list item links both forks in its prose. That way is not counted, so this costs no words.
- **Step 2** has no way tabs, so it carries its own block. It holds the init line, and the Django side holds the trial-build sentence (see below).
- **Step 5** ends with a short "see it" project block:
  - Both start from a clone of the fork (Step 1 cloned nothing; the PR merged on GitHub), so each side clones it first.
  - Express: `npm ci && npm run demo`, then `/catalog/books` shows *Book List (7)*.
  - Django: a venv, `pip install -r requirements.txt`, `migrate` and `runserver`, then *Book List (0)* and "no books". An empty database must still show the change, and the ticket's own text guarantees it does.
- **Step 6** uses a literal block for each fork rather than `$repo`, because by then the reader may be in another terminal.

**This is checked at unit level, so it is not left to the 803-second half.** `apps/site/unit/project-tabs.test.tsx:155` (*"draws in both languages without a refused project block"*) renders every `doc/` page that has a marker and expects no throw. `pnpm test` therefore catches a misplaced block. The Next build in `apps/release/integration/build.test.ts` is not needed for this.

## The word count is already tight

By the test's own count (`docs.test.ts:125-130` plus `tutorialProse` at `:395-400`), the page is **736 today**. The limit is under 800, so there are 63 words to spare.

- Inside a project block, prose is counted **twice**, once per fork. Only fences, `<!-- -->` comments, tables, screenshots and the website way are left out.
- So put commands in fences and keep each fork's prose to one sentence.
- The text that has to be added is the Django trial build, the question and the "more than one round" line. Pay for it by cutting the Chapter Garden description (`:7-9`), the chapter wording in Step 4 (`:159-161`) and the cg.hczhang.com paragraph (`:194-203`).

## The ticket text in the shell

The issue's text contains `` `/catalog/books` `` and apostrophes (*project's*, *catalog's*).

- Inside a double-quoted `--body "…"` (`:108`), the backticks run as command substitution.
- Single quotes break on the apostrophes.

So the Terminal way must be `--body-file - <<'EOF'` … `EOF`, with the body word for word. The title contains no `$` or backtick, so it can stay double-quoted. In the website way the title and body go in `text` fences, as they do now (`:123-134`). Also update the `lingtai pr` output block (`:177-180`) to the new title.

The issue keeps `--label feature`. It has no `## Use cases`, so it is admitted as `brief`. That matches the ticket: the tutorial does not turn acceptance on.

## Django's trial build in Step 2

On `use this setup?`, Enter runs the trial build. The setup list says so: *"it runs once you use this setup (--check-build yes)"* (`packages/setup/src/project-list.ts:204`). On Django the trial goes red, and `apps/cli/src/setup-build.ts:309` prints: *"the checks are a guess at what the project needs … A red usually means a step the project needs before its checks — its README or CONTRIBUTING says which. Edit is where to add it, before ${first}."*

- **The Django side of Step 2** says the trial goes red with `Missing staticfiles manifest entry`.
- Only the tests fail, so `setup-build.ts:411` sends **Edit** to the checks editor (no install field). The editor first asks *keep this list?* (`askKeepBuildList`, default yes), so the reader answers `no`; it then asks for commands one at a time, so the reader enters `.venv/bin/python manage.py collectstatic --noinput` first, then the test command again, then an empty answer to finish. That matches the printed "before".
- **The Express side** says the trial passes.
- **Copy the printed sentence from an actual run if you can make one.** If you can't, quote `setup-build.ts:309` and say in the PR that the step was not run.
- **One thing to check if you do run it.** `doc/milestone/0.17.0/acceptance-zh.md:54` records the recipe coming out with `test` before a truncated `collectstati…`.
  - If the recipe's `install`/`build` read back in the wrong order, file a bug.
  - Do not change the page to work around it.

## Step 4: question and rounds

Add two sentences, and one fenced command:

1. A card that stops in **Waiting on you** has a question on it. The card says why the run stopped and what you can choose.
2. Answer it with `lingtai answer <project> --issue 1 --pick 1=a`, as given at `doc/cli.md:617-625`, in a fence.
   - `<project>` is the name `init` prints, taken from the run.
   - The command takes the recommended answer if `--pick` is left off.
3. An attempt can go round more than once (a review fix, or a case rewritten), and that is normal.

This replaces the existing *Waiting on you* card under *If you get stuck* (`:210-211`) rather than sitting beside it.

The #1848 host-build line goes in only if the run log shows it. This pass cannot read the log: the evidence would be that agent's request in `~/.lingtai/runs/<project>/<runId>.log`. Leave it out unless you see it.

## Step 6 upstream

The reader forks `steven-zhc/…`, and that repository's upstream is `mdn/express-locallibrary-tutorial` or `mdn/django-locallibrary-tutorial`.

- Keep the heading, which the test pins.
- Say the change is on your fork's `main`, and that offering a change of your own to MDN is an ordinary `gh pr create --repo mdn/…`. Put that command in the per-fork block.
- Say plainly that a tutorial ticket is not one to send there.

## Before you start

Replace *Node.js 26.13.0 for Chapter Garden's own build* (`:25`) with a project block:

- Express: Node 24.
- Django: Python 3.12 or later.

## Screenshots: retake on the Express fork only

Each screenshot sits inside a website-way list item, where a block cannot stand (rule 1 above). So each one shows a single fork, and the alt text names neither. List these in the PR as **to retake and upload**, because they show the project's name:

- `tutorial-web-fork.png`
- `tutorial-web-create-fork.png`
- `tutorial-web-enable-issues.png`
- `tutorial-web-forked.png`
- `tutorial-init-done.png`
- `tutorial-web-new-issue.png`
- `tutorial-web-issue-form.png`
- `tutorial-web-issue-created.png`
- `tutorial-board.png`

`tutorial-init-claude-login.png` is Claude's authorization page and names no project, so keep it.

## Edges

- **A reader with no stored choice, and GitHub's own view.** The site opens on the first tab (`PROJECT_TABS`, `document.tsx:120-127`, Express first). GitHub shows both forks one after the other, which is the reason every block must make sense when read twice.
- **The `$repo` variable is lost.** This happens if the reader opens a new terminal between Steps 1 and 3. Step 1 says the variable is used by the next two steps; Steps 5 and 6 do not depend on it.
- **Restart, concurrency, the log:** none apply, as the ticket says.
- **The cost to later tickets:** none beyond the pinned heading. The new `not.toContain` lines go red only if the old example comes back.
