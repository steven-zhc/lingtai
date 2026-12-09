# Design: #1625, chapter 1 as the fork flow

## The test that goes red, and must be edited in the same commit

`apps/site/unit/docs.test.ts:270-290` (*the tutorial stays a first-run path*) pins the chapter's `##` headings exactly:

```
'Before you start', 'Step 1 — Set up this machine', 'Step 2 — Open one ticket', 'Step 3 — Start', 'Next'
```

A six-step rewrite cannot keep that list, so the test changes with the chapter. Replace the array with the new headings, in the form `Step N — <title>`. Keep `'Before you start'` first and `'Next'` last. Leave every other assertion in that `it` as it is. Each one stays true in the new chapter:

- `proseOf(body) < 800`. `proseOf` (`docs.test.ts:123-127`) strips fenced code before counting. So the ticket's 600–800 words means prose words. Code blocks are free, and the output blocks from the evidence do not count against the budget. Aim for 700–780: the test is a strict `<`, and 800 itself is red.
- `body` contains `(team.md)`. The chapter still ends with `Next: [Team mode](team.md)`.
- `body` does not contain `tutorial-more.md`, `<details>`, `CHAPTER_GARDEN_DIR`, `$VISUAL` or `--land hold`.

`apps/site/unit/tutorial-tabs.test.tsx:40-45` renders the real `doc/tutorial.md` and asserts there is no `shell-tabs` and no `<details>`. So do not put a **POSIX shell / Fish** pair of code blocks in the chapter.

`apps/site/unit/page.test.tsx:105-161` reads slugs and `BOOK`, not chapter text. Nothing there changes, but run it as the ticket says.

## Where the words go

| Heading | Content |
|---|---|
| **Before you start** | Git, Node and an agent, as today. Add `gh` signed in with `--scopes repo,workflow`, quoted as `doc/connect-github.md:18` has it. Add the two edge sentences: App readers go to `github.md`, readers with no GitHub account go to the local chapter. The local chapter does not exist until #1626, so word that sentence without a link, or link `requirements.md`. Do not link a file that does not exist: the site's link resolver tests would catch a dead `.md` link. |
| **Step 1 — Fork Chapter Garden** | The two `gh` lines, and the sentence that a fork starts with Issues off. |
| **Step 2 — Set up this machine** | The install line, `lingtai init`, the agents table, and the mode question. |
| **Step 3 — Open one issue** | The `gh issue create` line, with today's title and body. |
| **Step 4 — Start** | `lingtai start`, `lingtai board`, and today's paragraph on review rounds and **Waiting on you**. |
| **Step 5 — Submit and merge your PR** | `lingtai pr`, then `lingtai pr submit` with its output block, then the merge on GitHub. One sentence on `lingtai:pr-fix`, linked to `team.md`. |
| **Step 6 — Offer it upstream** | `CONTRIBUTING.md`, the `gh pr create` line, and the squash note. |
| **Next** | Unchanged. |

### What to cut to make room

The word budget is the real constraint. Today's file is 657 words (`wc -w`) and already near the cap once code is excluded. Cut these:

- **The `--agent codex --reviewer claude-code` flag example and the `--reviewer none` sentence.** These are option reference material. The #1061 rule at `docs.test.ts:273` sends that kind of fact out of chapter 1.
- **The `team-flow.svg` diagram and its "Open the diagram at full size" link.** Its alt text names `lingtai-base`. The evidence shows the personal branch is `<login>/<project>` (`steven-zhc/foundry`), so the diagram no longer matches what the reader sees. Do not redraw it: new images are out of scope.
- **The `git clone -b lingtai-base … garden-preview` block and `img/tutorial-site.png`.** That step previews a local branch that the fork flow no longer has. Any replacement command would be one the ticket does not give. Leave the PNG file in `doc/img/`. `docs.test.ts:375-385` and `document-images.test.tsx:9` use the name as a string only, and no unit test lists `doc/img/` (`tickets/1466/design.md:7`). Removing only the reference turns nothing red.
- **The `board.host` sentence.** It is not on the first-run path.

### Images

Keep `img/tutorial-board.png` in step 4, with its three numbered callouts. *Landed*, *on your branch* and *1 not in a PR yet* are still what the card says in team mode.

Do not write `lingtai-base` anywhere. Say *your branch* and let `lingtai pr` name it. The evidence's `Next PR: 1 ticket(s) landed on steven-zhc/foundry` is the right block to quote, with the names swapped for chapter-garden.

## Decisions the ticket leaves to the writer

- **Output blocks.** Quote only the two from the evidence: `lingtai pr` and `lingtai pr submit`. Substitute `<you>/chapter-garden` for the names and change nothing else.
  - The `lingtai add` card is not quoted, because the tutorial runs `init`, not `add`.
  - Do not quote what `init` prints. The ticket gives none of it, so step 2 describes the prompt in words: pick your fork, then press Enter at the mode question for team.
- **Agents table.** Columns are **Implement agent** and **Review agent**. Add Copilot as an implement-agent-only option. The source of truth is `packages/setup/src/propose-setup.ts:134`:

  ```
  `${r.id} is offered as the implement agent only — it runs only at \`implement\`, so it cannot review or judge`
  ```

  Add one row, *Copilot and one other*, with the other agent reviewing. Copilot never appears in the Review column. Do not add a *Copilot only* row: setup's behaviour in that case is not given by the ticket.
- **Sandboxed-Claude-token paragraph.** When you write, check `git log --oneline --grep=1613`. If #1613 has not landed, `packages/setup/src/claude-token.ts:67-77` still asks for the token only when the sandbox is on and some step names `claude-code`. In that case keep today's two sentences unchanged, because they are still true. If it has landed, describe what `init` asks per that commit.
- **Step 6 wording.** The subject of every verb is *you* or *`gh`*. Use a sentence like: *This is an ordinary GitHub pull request. Lingtai does not open it and does not watch it.* Add the evidence's fact: the fork's `main` carries the change plus two merge commits (`Merge branch 'agent/N' into HEAD`, `Merge pull request #N …`), so the maintainer may squash it. Link `CONTRIBUTING.md` absolutely, as `https://github.com/steven-zhc/chapter-garden/blob/main/CONTRIBUTING.md`. That file is created in the other repository (out of scope), so the link may 404 until it exists. That is acceptable, because the site does not check external links.
- **Redoing a step.**
  - Step 1: if the reader already has a fork, `gh repo fork` reports it and does not fail. The `--enable-issues` line is still required and is safe to rerun, so state it as its own command, not as part of the fork.
  - Step 3: keep today's warning that a second run is a second paid ticket. It applies to `gh issue create` exactly as it did to `lingtai ticket new`.

## Knock-on files, deliberately left alone

These become stale but are not touched here:

- `doc/team.md:5` (*"Chapter 1 left one change on `lingtai-base` and its ticket open"*)
- `doc/requirements.md:17` (*"the tutorial's Part 1 uses"* a local repository)
- `tickets/666/design.md:6`, which links `#step-2--open-one-ticket`

Chapter 2 and the book order belong to #1626, and design notes are records. Name these three in the commit body so #1626 picks them up. Do not edit them in this change.

## Checks

These are unit-level, and that is enough. No claim here needs `pnpm test:integration`.

- `HOME=/nonexistent pnpm test`, covering `docs.test.ts` with the new headings, `tutorial-tabs.test.tsx` and `page.test.tsx`
- `pnpm lint`
- `pnpm fmt:check`
- `pnpm --filter @lingtai/site build`, for the visual check
