---

# #1910 — the shape

## Where a fork's name is allowed to differ

The page needs to show Express and Django differently in only a few places: the tools in *Before you start*, the repository name in commands, Django's `collectstatic`, and the upstream in Step 5. The site's renderer limits where a project block can go, and Steps 1 and 3 run into those limits:

- A **Terminal / GitHub website** pair becomes way tabs that run "to the next heading" (`apps/site/src/app/docs/document.tsx:148-151`, `:157-159`). Anything after `**GitHub website**` in Step 1 or Step 3 sits inside a tab.
- A project marker that is not at the top level throws: *"a project marker inside a … it must stand at the top level of the page"* (`document.tsx:259-265`). Way tabs written inside a project block throw too: *"tabs inside a project block"* (`:281-291`). Both are pinned by `apps/site/unit/project-tabs.test.tsx:76-89`, including *"refuses a block swallowed by a way tab"*.

So in Steps 1 and 3 a project block can stand only **before** `**Terminal**`. It can never sit inside either way or wrap both. Build the page like this:

1. **One project block at the top of Step 1, before `**Terminal**`.** Each part gives a link to its upstream (`steven-zhc/express-locallibrary-tutorial` or `steven-zhc/django-locallibrary-tutorial`) and a one-line code block: `repo=express-locallibrary-tutorial` or `repo=django-locallibrary-tutorial`. The terminal commands in Steps 1–3 then use `steven-zhc/$repo` and `"$(gh api user -q .login)/$repo"`. Each step's terminal way stays one shared command. Step 1's GitHub-website way says "the repository you chose above". It cannot hold a block, so it cannot name the fork.
2. **Steps 2 and 5 have no way tabs**, so a project block can stand anywhere at the top level there:
   - Step 2 needs one for the Django trial build (below).
   - Step 5 needs one with each fork's literal upstream. The reader is probably in the second terminal by then, so `$repo` is gone. Upstream means MDN's repository (`mdn/express-locallibrary-tutorial`, `mdn/django-locallibrary-tutorial`), as `## Edges` says.
3. **Before you start** gets a project block for the tools: Node 24, or Python 3.12 and later. Point at the rows that already exist at `doc/install.md:114-115` instead of restating them. Remove "Node.js 26.13.0 for Chapter Garden's own build" (`github-solo.md:37`).

**The renderer check is integration-only today.** No unit test renders `github-solo.md`. `tutorial-tabs.test.tsx:92-111` renders only `github-team.md`, so a misplaced marker would fail only in the Next static export (`apps/release/integration/build.test.ts`), which is out of reach in a pass. Add a unit case beside `:92` that renders `doc/tutorial/github-solo.md` with `slug="tutorial/github-solo"`. It should assert two `way-tabs` groups (Steps 1 and 3), the expected number of `project-tabs`, and that it does not throw. That case stands in for the build.

## Word budget

The tutorial count is **749** today (`tutorialProse` then `proseOf`, `apps/site/unit/docs.test.ts:396-403`, `:122-128`), against `< 800` (`:138`). Prose inside a project block is counted **twice**, once per fork. Code blocks, tables, the GitHub-website way and screenshots are not counted.

To stay under the limit:
- Put whatever differs between forks into code blocks and tables.
- Keep the prose in each block to one short sentence.
- Pay for the new text by removing the Chapter Garden sentences: the intro at `:6-8` and the "writes the chapter" wording at `:160`.

The new text is the question paragraph and the "more than one round is normal" sentence in Step 4. Check the count with the same regexes before committing.

## Django's trial build: follow what `init` prints, not "the install line"

The ticket says to add `collectstatic` "to the install line" and also to "write the step to match what it prints". These conflict, and the code decides it: write what `init` prints.

- On Django the red comes from the **check** `.venv/bin/python manage.py test`: 24 `Missing staticfiles manifest entry` errors (`doc/milestone/0.17.0/acceptance-zh.md:41`, `:56`). The install itself passes.
- For a red check, `redTrialLines` prints *"Edit is where to add it, before ${first}"* (`apps/cli/src/setup-build.ts:305-310`).
- *Edit* returns to the **checks** question only: `const to = failedChecks.length > 0 && failedOther.length === 0 ? 'build' : 'install'` (`:405`). The loop asks again about install only when `tried.at === 'install'` (`:458-462`).

So a reader answering interactively can't reach the install line from that red. Step 2's Django part should say:
- the trial build goes red on `manage.py test`;
- press Enter for *edit*;
- answer *no* to "keep this list?" (`askKeepBuildList`, `:180-188`);
- type `.venv/bin/python manage.py collectstatic --noinput`, then `.venv/bin/python manage.py test`, then an empty line (`askBuildCommands`, `:195-214`);
- take the trial again.

Put the questions and answers in a table inside the Django part, since tables aren't counted. #1923 has landed (`bc7f4e44f`), so a typed list keeps its order. Without it, every attempt's build would be red and its fix rounds wasted (`KEEP_COST`, `:274-275`). The Express part gets one sentence: press Enter through the questions.

The trial runs on the interactive defaults: `askTrial`'s fallback is `'yes'` (`setup-build.ts:238`). *"the defaults never run it"* (`packages/setup/src/project-list.ts:202`) is the non-interactive path, which the page doesn't use. If the implementer finds `init` doesn't run the trial interactively, the Django step still applies, because the first ticket's build would go red the same way. The thing that settles what actually happened is the trial outcome `init` prints and keeps (`trialText`, `project-list.ts:193-205`): `✓`, or `✗ … — kept as written`.

## The ticket in Step 3

- Use the body word for word. It contains both `'` and `"`, so don't use `--body "…"`. Use `gh issue create -R … --label feature --title '…' --body-file - <<'EOF'` with the body as written.
- Keep the label `feature`. With no `## Use cases`, admit labels it `brief`, and acceptance stays off, which is what the ticket wants.
- The website way shows the title and description as two `text` blocks, as at `:127-140`.

## Step 4

- Keep the landing check: `main`'s latest commit is a merge of `agent/1`, and the issue is closed.
- Add the question. The card stops in **Waiting on you**, and the card's *Answer the question* resolution answers it (`RESOLUTION_LABELS`, `docs.test.ts:113-119`). `lingtai answer <project> --issue 1 --pick …` is the terminal form (`doc/cli.md:606-618`). Take `<project>` from what `init` prints. Don't guess it as `$repo`.
- Rounds: one sentence saying a review can send the work back, a case can be rewritten, and that is normal.
- #1848 (the implement agent asking to run Express's MongoDB build on the host) goes under *If you get stuck* only if it actually happens when the page is tried. The event to look for is the agent's host-build request on that attempt.

## Screenshots: same four names

`tutorial-web-fork.png`, `tutorial-web-create-fork.png`, `tutorial-web-enable-issues.png` and `tutorial-web-new-issue.png` are also used by `doc/tutorial/github-team.md` (#1909, same fork and same ticket) and by both `doc/zh/tutorial/` pages. Keep the names. One retake by the operator then serves #1909 too, and no page shows a broken image while waiting for the upload. Until it happens the R2 copies still show Chapter Garden.

- Retake on the Express fork, the default tab (`PROJECT_TABS`, `document.tsx:120-126`).
- Make the alt text name neither fork.
- The PR description lists the four files, notes they are shared with github-team and the zh pages, and says the operator retakes them and runs `pnpm images:upload`.

## Do not touch

- `doc/zh/tutorial/github-solo.md`. Its `blob: d485619…` front matter makes it *behind* on its own once the English page changes (`apps/site/src/lib/docs.ts:884-900`). Editing the blob would hide that.
- `github-team.md`, `tutorial-more.md`, and the `chapter-garden` strings in `apps/site/src/app/demo-ticket.ts` and `home-copy.ts`. These are other tickets' surfaces.

No seed changes. No ADR is involved.
