# #1911 design note: Local + Team on a LocalLibrary clone

The only file this changes is `doc/tutorial/local-team.md`. It changes no seed, no code and no test. The ticket covers what the page should say. This note covers the three things the page's current structure does not: the word budget, how the two forks fit into one page, and the Django install line.

## 1. The word budget is the real constraint

The test counts prose after removing code fences, `<!-- … -->` comments, table rows and screenshots (`apps/site/unit/docs.test.ts:124-130` `proseOf`, `:398-402` `tutorialProse`). It must stay `toBeLessThan(800)` (`:138`). **The page today counts 767 by that rule**, so there are 33 words of room. On the site a `<!-- site: project -->` block shows as two tabs, but the test counts both tabs' text. That shapes everything below:

- **Put fork-specific material in code fences.** Fences are free. Prose inside a project block is paid for twice.
- **Use one project directory for both forks:** `git clone <fork> locallibrary-local`. Then `lingtai pr submit locallibrary-local`, `git -C locallibrary-local …` and `lingtai ticket list --project locallibrary-local` in Steps 2, 4 and 5 stay outside any block and are written once. That way the Django edge ("sees Django's commands; the steps are the same") is met only where the commands really differ.
- **Get words back elsewhere.** The cost callout, the Node line under *Before you start* and the Step 3 sentence about reading the result on the site all get rewritten anyway. Cut each to the minimum.

## 2. Where the project blocks go

The block's rules are in `apps/site/src/app/docs/document.tsx:241-301`:

- The markers must be at the top level of the page. They cannot sit inside a list, a `keytable` or a `cards` block (`:261-264`).
- There must be exactly one `**Express**` label and then one `**Django**` label, each with something under it (`:289-301`).
- No shell or way tabs may sit inside (`:280-288`).
- A malformed block fails the static export, and `pnpm test` does not see that. So copy the shape of `doc/tutorial/index.md:48-60` exactly.

Use three blocks, and keep everything else shared:

1. **Before you start → "This way also needs".**
   - Express: Node 24.
   - Django: Python 3.12 or later.
   - Link `index.md` here rather than restating its block. `(index.md)` is required anyway (`docs.test.ts:137`).
2. **Step 1, the clone and `init` fence.**
   - Express: `git clone https://github.com/steven-zhc/express-locallibrary-tutorial.git locallibrary-local`, then `lingtai init --local locallibrary-local`.
   - Django: the same clone and `init`, plus `--install` (see §3).
   - The keytable below the block stays shared. It keeps its four rows unchanged.
3. **Step 3, viewing the landed result in the reader's detached checkout.**
   - Express: `npm ci` then `PORT=3000 npm run demo`, then open `http://localhost:3000/catalog/books`. Name the port explicitly: the acceptance run set it the same way (`acceptance-zh.md:368`), and the fork's default port is not verified anywhere in this repo. The reader sees **Book List (7)**, because the demo data has 7 books (`acceptance-zh.md:351`).
   - Django: venv, `pip install -r requirements.txt`, `migrate`, `collectstatic --noinput`, then `runserver`, and open `http://127.0.0.1:8000/catalog/books/`. The reader sees **Book List (0)** and the no-books line. That is the "must show something on an empty database" requirement.

## 3. Django's install line goes on the command line

`init`'s defaults do not run the trial build. `packages/setup/src/project-list.ts:202` says *"the defaults never run it; --check-build yes runs it"*, and the 0.17.0 rerun saw the same thing (`acceptance-zh.md:54`). The page tells the reader to press Enter through everything else. So a Django reader following it would never see #1886's red-trial message (`apps/cli/src/setup-build.ts:301-310`). Instead they would register `manage.py test` without `collectstatic`, and the first ticket would go red at `build` with 24 `Missing staticfiles manifest entry` errors (`acceptance-zh.md:41`).

The decision: the Django fence passes the full install to `init`:

```
--install 'python3 -m venv .venv && .venv/bin/pip install -r requirements.txt && .venv/bin/python manage.py collectstatic --noinput'
```

`--install` is a documented `init` flag (`apps/cli/src/commands.ts:489`).

- Put `collectstatic` in the **install**, not in the checks. Added to the checks, it was written into the recipe after `test` and with its name cut short (`acceptance-zh.md:54`).
- Leave `--check-build` off. It adds a step and words, and nothing in the tutorial needs it.
- The resulting line contains neither `--base` nor `export LINGTAI_HOME`, which the test forbids (`docs.test.ts:145-146`).

## 4. The ticket goes in with a stdin heredoc

The fixed body contains double quotes (`"Book List (7)"`). Pass it with `--body - <<'EOF' … EOF` (`--body -` reads stdin: `apps/cli/src/ticket.ts:87`, `:741`). That keeps the title and body exactly as written with no shell escaping, and it costs no prose because it sits inside a fence. Keep `--label feature` and `--project locallibrary-local`. `ticket new` does not infer the project from the current directory (#1925, `acceptance-zh.md:822`).

## 5. Questions and extra rounds

Spend the few spare words here, in Step 3's prose, not in *If you get stuck*:

- **Rounds:** one sentence saying a review may send the work back once or twice before it lands, and that this is normal.
- **Questions:** one sentence saying that if the card goes to **Waiting on you** with a question, the reader opens it, or runs `lingtai answer locallibrary-local --issue 1`. With no `--pick`, that command takes the recommended answers (`doc/cli.md:617-620`). The full `--pick` form belongs in a fence if it appears at all.
- **#1848** (the implement agent asking for the build to run on the host) gets no line. The ticket says to mention it only if it shows, and nothing in this worktree shows it on this way.
- **The cost callout** must stop saying "$1 to $2". Both trial landings cost about $3, and those runs had acceptance turned on (`acceptance-zh.md:151`, `:492`). The tutorial does not turn acceptance on. Say "a few dollars" rather than quoting a figure the tutorial's configuration never measured.

## 6. What stays and what is left alone

- Step 5's merge text (`local-team.md:125-152`) stays word for word apart from the project name. That covers the uncommitted-changes edge.
- Do not touch `doc/zh/tutorial/local-team.md`. Its `blob:` frontmatter makes it show as *behind* on its own, and "no test fails because a translation is behind" (`doc/zh/README.md:12`).
- `doc/tutorial-more.md` still names Chapter Garden (`:8-78`). That is out of scope, so leave it.

## Checks

- **`pnpm test`** runs the way's test at `docs.test.ts:132-153`: the word count, the final *Next* heading, `(index.md)` present, and `--base` and `export LINGTAI_HOME` absent.
- **`pnpm lint`** scans `doc/`.
- **Nothing that runs in a pass checks the project-block markers.** The renderer throws only at static export (`document.tsx:246`), in the Next build, which is integration (`apps/release/integration/build.test.ts`). The stand-in is to match `index.md:48-60` byte for byte in form: a blank line after the opening marker, a bare `**Express**` line, then a bare `**Django**` line.
