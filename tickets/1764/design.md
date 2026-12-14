# #1764 — the *Acceptance* chapter: shape

## Where it sits, and what moves with it

- **It is chapter 9, in *Fit it to your project*.** The row is `{ n: 9, part: 'Fit it to your project', file: 'acceptance.md' }`, placed after `checks-and-spend.md` in `BOOK` (`apps/site/src/lib/docs.ts:161-174`). `safety.md` becomes 10 and `agents.md` becomes 11. The test at `apps/site/unit/docs.test.ts:695-700` only asks that the numbers rise strictly and that the book section is `BOOK` in order, so renumbering keeps it green.
- **This contradicts an accepted ADR.** ADR 0112 §13 (`doc/decisions/0112-the-site-projects-the-repository.md:92-121`) says *"The reading path is ten chapters in four parts"* and lists `safety.md` as 9 and `agents.md` as 10. `fit.md` is unnumbered *"so the book stays ten chapters"*. The doc comment on `BOOK` (`docs.ts:149`) says *"the chapters ADR 0112 §13 lists, in that order"*. The ticket puts ADR changes out of scope, so do not touch 0112. Change the `BOOK` comment so it does not claim more than is true: chapter 9 comes from #1764 and §13 has not caught up. Say in the PR body that §13 is now out of date and that the fix is a superseding file written by a person, not an edit made in this ticket.
- **Other places that say "ten" or a chapter number** (each found with `grep`):
  - `docs.ts:213`: `note: 'Who it is for, install, then ten chapters, read in order.'` becomes *eleven*.
  - `doc/install.md:21`: *"[Setting up agents](agents.md), chapter 10."* becomes 11.
  - `doc/zh/install.md:23`: *"见第 10 章[设置智能体](agents.md)"* becomes 第 11 章.
  - The comment on `PUBLIC_SLUGS` (`docs.ts:64-70`) numbers chapters 8 and 4. Add `acceptance` to it as chapter 9 (#1764), in the same style.
- **`PUBLIC_SLUGS`**: add `'acceptance'` straight after `'checks-and-spend'` (`docs.ts:91`).
- **Next links (0112 §17, *"A chapter ends with one way on: the next chapter"*).**
  - The Next of `doc/checks-and-spend.md:53` and `doc/zh/checks-and-spend.md:58` now points to `acceptance.md`.
  - The new chapter's own Next points to `safety.md`.
  - `docs.test.ts:206` asserts `expect(body).toContain('(safety.md)')` on checks-and-spend. That Next line is the only `(safety.md)` in the file, so change the assertion to `(acceptance.md)`.

## Unit tests this changes

None of these are optional. Each one goes red if it is left alone.

- `apps/site/unit/page.test.tsx:147-167` pins the whole `PUBLIC_SLUGS` array. Add `'acceptance'` in the same place as in `docs.ts`.
- `page.test.tsx:113-123` builds the Docs menu as *every public slug except the book chapters reached through the book*, then requires the bar to link exactly those. A new public slug that is not excluded there is expected in the menu, and the test fails. Add `s !== 'acceptance'`, and add `#1764: and acceptance` to the comment on line 113. Do **not** add the chapter to `DOCS_MENU`. No other book chapter after chapter 2 is in it.
- In `docs.test.ts:212` and `:244`, the describe names *"safety is chapter 9"* and *"agents is chapter 10"* become 10 and 11. This is cosmetic, but the names are wrong otherwise.
- **Add a describe block for the new chapter**, copied from the checks-and-spend one (`docs.test.ts:189-210`):
  - `proseOf(body)` between 600 and 800. This is 0112 §14's count, `wc -w` with fenced blocks removed, and it is the only check of the *Done when* word count.
  - The `##` headings in order, ending at `Next`.
  - `toContain` for the links that must stay: `(tickets.md)`, `(checks-and-spend.md)`, `(plugins/verify.md)`, `(plugins/acceptance.md)`, `(seeds.md)` and `(safety.md)`.
- `isBilingual` (`docs.ts:107`) takes any `BOOK` row, so the zh page needs no code. `zh.test.tsx:145` lists sample slugs and needs no change.

The integration half has nothing to say about this ticket. `pnpm test` (the unit half) covers all of it.

## The chapter's headings

Six `##` sections and a Next. That is 100–130 words a section, and the ticket's seven points map onto them in order:

1. **What acceptance checks**: points 1 and 2.
2. **What a case looks like**: point 3.
3. **Turning it on**: point 4.
4. **Running a case yourself**: point 5.
5. **When a case is red**: point 6.
6. **What it costs**: point 7.
7. **Next**: [Safety](safety.md).

Title: `# Acceptance`, then an italic subtitle on line 3, like `checks-and-spend.md:1-3`. The sidebar title must be at most three words (`docs.test.ts:~663`), and *Acceptance* is one.

0112 §15 (*"Each fact has one home"*) and §16 (*"links to one [ADR] at most"*) decide what stays out: the grammar table, the plugin parameters and the environment keys. Each of those is one link away, to `plugins/verify.md`, `plugins/acceptance.md` or `reference.md#where-acceptance-cases-run--verify-the-recipes`. The one ADR the chapter links is 0132.

## Facts, and where each comes from

Every fact below is on `main`. Use these sources rather than the ADR's prose where they differ.

- **`brief` and `spec`**: 0132 §8 (`0132…md:194-201`), *"kind `bug`, or no `## Use cases` section, is `brief`… Red after the fix rounds lands anyway, and the PR's body says acceptance not passed"*.
- **Who writes the cases, and when**:
  - `doc/plugins/acceptance.md:143-147`, where the cases agent runs at `implement` beside the implementer.
  - `:178-180`, where it *"never sees the code"* and the cases are committed alone after the implementer's last commit.
  - The trap of `given:`/`do:`/`check:`/`look:` lines in a ticket is CLAUDE.md *Opening an issue*. Link to `tickets.md` for use cases and do not repeat it.
- **The example**: quote `tickets/1547/cases.md` (it exists, 2 UCs, lines 1-16) in a fenced block. A fence does not count toward the 800 words. UC1 shows all four line kinds. Cut it to the heading, the `given:`, the `do:`, two `check:`s and the `look:`.
- **`do: open /path at W×H`**: `plugins/acceptance.md:181-182`, *"`at <W>` keeps height 720; the default is 1280×720"*.
- **Turning it on**: there are three pieces.
  1. `verify: web` as the last action at `build:`. Quote `plugins/verify.md:97-104`.
  2. `acceptance: claude-code` beside the `agent:` at `implement:`. Quote `plugins/acceptance.md:203-209`.
  3. An environment under `verify.environments`.

  Do not paste the `verify.environments.web` block from `verify.md:106-118`. Say that `lingtai verify init` drafts it and writes it only on your yes, with a backup (`apps/cli/src/commands.ts:786-794`), and that `lingtai verify install` fetches Chromium ahead of time (`:779-785`). I could not read the conducting machine's `~/.lingtai/lingtai/recipe.yml`: the read was refused with *Operation not permitted*. The plugin pages' examples are the shape to quote, and nothing from `.lingtai/config.yaml`.
- **Running a case yourself**: from `lingtai verify run --help` (`commands.ts:795-822`).
  - `--base <url>` uses an app you started yourself. `--env <name>` starts the recipe's environment and stops it on every exit.
  - It writes `<dir>/allure-results/` (*"one result per use case, a step per line, a screenshot per step, a trace.zip per use case"*) and prints `npx allure serve <path>`.
  - `--out` defaults to a new temp directory. A failed environment's whole log is `<dir>/environment.log`.
  - Exit codes are 0, 1, 2 and 130.
  - It prints its model calls and their spend, and *"appends no event"*.
- **Two things that make hand-running differ from a pass. The chapter must say both, or the 1547 example misleads:**
  - `check: style` steps are skipped (`run.ts:413`), but a `look:` runs by hand: `apps/cli/src/verify.ts` supplies the screenshot-reading runtime, `run.ts` calls it, and the answer is recorded as an observation that never fails the case. It costs a model call. (`--help` at `commands.ts:803` still says both are skipped; it is out of this ticket.)
  - *"A `given:` line is broken here (no seed declared); `lingtai seed run` is what runs a seed"* (`commands.ts:810-812`). The code agrees: `packages/verify/src/run.ts:79`, *"Absent: a `given:` is broken, no seed declared"*.

  Both of 1547's use cases start with `given:`, so `lingtai verify run tickets/1547/cases.md --env web` (the `--help` example itself, `:828`) reports them broken. Write it this way: by hand, start at the state with `lingtai seed run "<sentence>"` (link to the seeds chapter, one line, no more), then point `verify run --base` at it with cases that carry no `given:`. Do not claim the 1547 file goes green by hand.
- **Where the evidence and `seeds.log` are in a pass**: 0132 §10 (`0132…md:210-226`). They are under `~/.lingtai/runs/<project>/<runId>/verify/`, with `environment.log` and `seeds.log` beside `allure-results/`. They are *"kept for thirty days"*, and *"the task page's attempt tab links to it"*. That last part answers *where on the board*. The board code is `apps/board/src/app/attempt-tab.tsx` and `acceptance-block.tsx`; name the page, not the files. `verify run` by hand runs no seed, so it writes no `seeds.log`. Do not say it does.
- **When a case is red**:
  - A red buys a fix round, and the fixer's brief quotes the failed step (`plugins/verify.md:28-33`).
  - A red is run once more in a fresh environment before it refuses (`:54`). Give that one clause, because a reader sees two runs.
  - Both agents run again. A step the fixer thinks is wrong is `Disputed`, the cases agent answers, and a changed line must quote the ticket or it is refused (`plugins/acceptance.md:183-186`; #1714).
  - An environment that will not start, or Chromium missing, is an environment failure: it goes to a person and buys no round (`verify.md:63-66`, 0108 §18).
  - A pause or the day's ceiling met mid-run is neither: the ticket is requeued (`verify.md:26`). This is worth one clause, since a reader will otherwise take it for red.
- **What it costs**:
  - Every model call is a `RunSpent`, `for: Acceptance`, recorded as it is answered (`verify.md:68-69`). The cases agent is one more (`acceptance.md:180`).
  - A hand run's spend is printed and appears on no board, because it appends no event.
  - `verify:` runs outside the sandbox, so `sandbox.required: true` refuses the recipe (`verify.md:80-81`).
  - Link to `checks-and-spend.md` for the limits. Do not restate them.

**Leave out** everything in 0132 *Not built yet* (`0132…md:303-310`): the Playwright export, `look:` as a gate, `runs-on: docker`, key, hover, scroll and upload steps, and refusing a `spec` ticket with no use cases. Also leave out the `missing-seed` fence and the seed commands other than the one `seed run` line, which belong to the seeds chapter.

## Links

- **`seeds.md` does not exist** in `doc/` or `doc/zh/`. `resolveHref` sends a `.md` that is not published to GitHub (`docs.ts:549`, `` return `${GITHUB_BLOB}doc/${rel}${suffix}` ``), so until the seeds ticket lands the link is a GitHub 404. No unit test catches it: the dangling check at `docs.test.ts:580-601` checks anchors only. The ticket decides to link by the planned slug, so write `[seeds](seeds.md)` and say in the PR body that the link is dead until the seeds chapter merges.
- **The zh page** links `plugins/verify.md` and `plugins/acceptance.md` exactly as `doc/zh/checks-and-spend.md:25` already does for `plugins/verify.md`. There is no `doc/zh/plugins/verify.md` or `acceptance.md` either. Copy that page's behaviour and do not add zh plugin pages here (#1761's).

## The Chinese page

Write it from the six headings above, in Chinese, as the existing zh chapters are written. For example, `doc/zh/checks-and-spend.md`'s headings are `## 谁来评审` and `## 下一章`, so the Next heading here is `## 下一章`. Commands, recipe keys and the fenced cases example stay byte-for-byte English. There is no zh word-count test, so make its length match the English page's section by section rather than by count.

## Edges, settled here

- **A read that fails, a restart halfway, two runs at once, a pause, a stale page, a retry, a null value**: none of these apply. This is two Markdown files and four constants, read at build time by code that already exists.
- **Cost to later tickets**:
  - The new describe block pins headings and links, like its siblings. A later edit to those headings edits the test in the same commit, as for every chapter.
  - Quote `--help` in at most one short fragment per command, as the ticket says. Paste no output, so a reworded `--help` never makes the page wrong.
  - The `PUBLIC_SLUGS` literal and the Docs menu exclusion list in `page.test.tsx` already grow by one per chapter. That cost is accepted and not new.
