# Design: #1626, the *Get started* chapters after the fork day

## Where it goes

- **`doc/team.md`**: rewrite it as the second day on the fork.
- **`doc/local.md`**: new file, chapter 3.
- **`doc/connect-github.md`**: delete it, and add a redirect (see below).
- **Book data, rows 2 and 3**: `apps/site/src/lib/docs.ts:142-155`; `PUBLIC_SLUGS` at `:75-95` (`'connect-github'` becomes `'local'`); and the slug comment at `:67`, whose clauses `` `team` is chapter 2, the team day on Chapter Garden (#1343) `` and `` `connect-github` is chapter 3, your own repository on GitHub (#1382) `` must change.
- **ADR 0112 §13** (`doc/decisions/0112-the-site-projects-the-repository.md:86-111`):
  - Change the table rows for chapters 2 and 3.
  - Change the sentence *"Chapters 1 and 2 use Chapter Garden, on local tickets, in one home; chapter 3 adds the reader's own repository to that home."*
  - §19's *"chapter 3 from `tutorial-more.md`"* still holds, because `local.md` takes over the old local material.
  - `docs.ts:130` says `BOOK` is *"the chapters ADR 0112 §13 lists, in that order"*, so changing `BOOK` without the ADR makes the two disagree.
  - Edit 0112 in place, not in a superseding file. This repository's rule for `doc/decisions/` (0100 and up) is *"A decision that changes is an edit to its topic's ADR, not a new file beside it"* (CLAUDE.md, *doc/README.md indexes the ADRs*).

## The old URL: delete the page, redirect it

Delete `doc/connect-github.md`. Add two lines to `apps/site/public/_redirects`, following the `the-pass` lines already there (`_redirects:7-10`):

```
/docs/connect-github/  /docs/tutorial/  301
/docs/connect-github   /docs/tutorial/  301
```

Why delete it rather than keep a stub page:
- A kept stub would still be a `.md` in `doc/`. To stay out of the book it would have to stay in `PUBLIC_SLUGS` beside the chapters, or it would show up in `unpublished()`'s list (`docs.ts:386`).
- A 301 is how this site already handles a renamed page. `_redirects:1-3`: *"The site is a static export … so Next's own redirects never run; `public/` is copied verbatim into `out/`"*.

Chapter 1 is the target because the ticket puts the sign-in lines there. Say this choice in the PR.

No unit test reads `_redirects`. Running `grep -rn _redirects apps/site/unit apps/site/src apps/release` finds nothing, and only Cloudflare reads the file. The redirect can only be checked after deploy, and the PR should say so.

## Links to fix (the deletion makes these dead)

- `doc/team.md:131`: becomes the new team.md's `Next: [A project without GitHub](local.md)`.
- `doc/tutorial-more.md:25`: *"([Connect GitHub](connect-github.md) adds one)"* should point to `tutorial.md`. Leave the rest of that page alone.
- The three knock-ons #1625 left for this ticket (commit `14ea33708` body; `tickets/1625/design.md`, *Knock-on files*):
  - `doc/team.md:5`: disappears with the rewrite.
  - `doc/requirements.md:17`: *"which is what the tutorial's Part 1 uses (`--local`)"* should name chapter 3 and link `local.md`.
  - `tickets/666/design.md:6`: a design note is a record. Leave it.
- `doc/tutorial.md:19-20`: *"With no GitHub account, you cannot follow this chapter."* #1625 left this sentence unlinked only because `local.md` did not exist yet (`tickets/1625/design.md`, *Before you start* row). Add the link and nothing else. This counts as a link fix, not a chapter-1 change. Chapter 1's prose must stay **under** 800 (`docs.test.ts:272`, strict `<`).
- `git grep -n connect-github doc apps/site/src` will still find `doc/design/{1343,1382,1396,1425,1567,1619,1625}.md`. Those are records that name the file in backticks; none is a link. Leave them and say so in the PR.

## team.md: the second day, on the fork

Chapter 1 now sets the terms; team.md must not contradict them:

- **Tickets are GitHub issues**, not `lingtai ticket new`. Use the form of the issue command at `tutorial.md:70-73`, including `--assignee @me`. Today's `team.md:29-31` uses `lingtai ticket new`, which belongs in `local.md`.
- **The branch is not `lingtai-base`.**
  - A team project's default personal branch is `<login>/<machine>` (`packages/setup/src/personal-branch.ts:2-3`). `lingtai-base` is the default only *"for a local project"* (`apps/cli/src/commands.ts:73-74`).
  - Say *your branch* and quote `lingtai pr`, as #1625 did (`tickets/1625/design.md`: *"Do not write `lingtai-base` anywhere"*).
  - Reuse chapter 1's `Next PR:` and `pr submit` blocks (`tutorial.md:107-118`) and invent no other output. Today's `PR 1: in-review — lingtai-base-pr-38c5b7e` and `PR 1: merged by git at …` blocks were measured on a local project, so they move to `local.md`.
- **The diagram.** `docs.test.ts:146-153` requires team.md to embed `img/team-flow.svg` with its *Open the diagram at full size* link. Keep that test as it is. The SVG names `lingtai-base` five times (`grep -c lingtai-base doc/img/team-flow.svg` gives 5), so on the fork it is wrong. Change those text labels and the `<title>`/`<desc>` to `&lt;you&gt;/&lt;machine&gt;` (and `…-pr-&lt;sha7&gt;`), and make the alt text in team.md say *your branch*. That edits words in an existing drawing; it is not a new figure.
- **Sections the ticket names, with their sources:**

  | Section | What it covers | Source |
  |---|---|---|
  | More tickets | Two issues, and what happens when two tickets touch the same file | today's `team.md:22-37` |
  | The Next PR | `lingtai pr`; the draft holds everything landed since the last freeze | `team.md:39-50` |
  | CI waits | The PR waits on every `pull_request` check on its head, or the PR page says there is no CI step | `connect-github.md:84-90` |
  | Check again | The board's *Check again* is `lingtai pr retry` | `apps/board/src/app/actions.ts:749`; `pr-page.ts:870,892`; `doc/cli.md:168-170` |
  | A review asks for a change | Board → *New pr-fix ticket*. The ticket is cut from the PR branch and lands on it, and the PR stays ready | `connect-github.md:92-100`; button at `apps/board/src/app/pr-detail.tsx:175` |
  | Back to the draft | `lingtai pr back`: *"closes the draft pull request on GitHub. Its tickets join the draft. Refused while a step runs."* | `doc/cli.md:176-177` |
  | Merge | On GitHub with a merge commit, never a squash; the tickets close | `connect-github.md:102-109`; the squash reason in `team.md:98-100` |

  - The `lingtai:pr-fix` label already exists by this point. `init` registers the fork through `add`'s `githubProjectEffect` (`apps/cli/src/init.ts:147`), and *"`add` therefore makes every kind the recipe names, plus `lingtai:hold` and, in team mode, `lingtai:pr-fix`"* (`apps/cli/src/add-labels.ts:4-9`). Do not tell the reader to create it.
  - Leave out the paragraph *"One personal branch belongs to one machine"* (`connect-github.md:108-109`) unless words remain. It is true, but it is not in the ticket's list.

## local.md: a project with no GitHub

Build it from the last local tutorial, `git show 14ea33708^:doc/tutorial.md`:
- `git clone` plus `lingtai init --local chapter-garden` (`:20-21`)
- `lingtai ticket new` (`:62`)
- `lingtai-base`, and `git diff main...lingtai-base` (`:97-98`)
- the second clone for preview (`:101-105`)

Then add the local submit and merge that today's team.md carries:
- `team.md:58-82`: the freeze, `PR 1: in-review`, and *"Your checkout is the remote, so … no pull request is opened anywhere"*
- `team.md:84-127`: `git merge --no-ff lingtai-base-pr-<sha7>` on `main`, no push, stay on `main`, `PR 1: merged by git …`, `lingtai ticket list`

That is the measured output that leaves team.md. Here `lingtai-base` is correct, so write it.

Link the flow to `team.md` in one line rather than drawing it again (0112 §15, *"Each fact has one home"*).

If the reader already followed chapters 1–2 in this home, this is a second project, and `lingtai pr` alone is refused (`connect-github.md:77`). Carry over that sentence with `lingtai pr <project>`.

End with `## Next` → `[How an attempt goes](concepts.md)`.

## Tests: change the rows, do not loosen them

- **`docs.test.ts:129-144`**: becomes `describe('local is chapter 3, a project without GitHub')`. Keep the same assertions: 600 ≤ prose ≤ 800, the last `##` is `Next`, contains `(concepts.md)`, does not contain `export LINGTAI_HOME` or `--base`.
- **`docs.test.ts:146-153`**: keep it, and add `toBeGreaterThanOrEqual(600)` so team.md has the floor the ticket asks for. Today it has none (`tickets/1425/design.md:27`).
- **`docs.test.ts:667`** and **`:685`**: `connect-github.md` becomes `local.md`.
- **`page.test.tsx:105-110`, `:142-143`**: `'connect-github'` becomes `'local'`, and add a `#1626` note to the comment at `:105`.
- **`books-section.test.tsx` does not read the book.** It tests the spend "books" fixture (`books-section.test.tsx:9`, `BOOKS_FILE_FIXTURE`). It has no row to change; leave it untouched and say so in the PR.

Word counts are `proseOf` (`docs.test.ts:123-127`), which strips code before counting. Aim for 700–780 on both pages.

## Checks

`pnpm lint`, `pnpm typecheck`, `HOME=/nonexistent pnpm test` and `pnpm --filter @lingtai/site build` can all be run inside the pass.

The only check that actually renders `/docs/local/` is `apps/release/integration/build.test.ts`, which runs after the merge. Locally, two checks stand in for it:
- the book test at `docs.test.ts:657-661`: the `book` section's files equal `BOOK`, so `local.md` must exist and be served;
- the site build.

No claim here needs `pnpm test:integration`.
