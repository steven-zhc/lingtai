## Design note: #1902, a task-page section in `doc/board.md`

### Where it goes and what it touches
- Add one `## The task page` section between `## Keys` and `## Other pages`, at `doc/board.md:60`.
- Add one image reference in the section, `![…](img/board-task.png)`. This follows the page's own pattern, `img/board.png` at `:9` and `img/board-pr.png` at `:23`. The PNG sits beside the doc so the site can show it, but it is never committed. Name `doc/img/board-task.png` in the PR body for the operator to upload.
- Change nothing else outside `doc/board.md`, apart from the trimming described under the word limit below.

### The decision the ticket leaves open: what the evidence link is called
ADR 0132 §10 says *"The task page's attempt tab links to it"* (`doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md:325`). That tab no longer exists. In today's code the evidence is not a link from the attempt as a whole. It is a block inside **the attempt's `build` step row**:
- `apps/board/src/app/evidence.tsx:275`: `{name === 'build' ? <AcceptanceBlock … /> : null}`
- The block's facts line carries the link, `allure-results.zip ↓` (`apps/board/src/app/acceptance-block.tsx:99`), followed by `· kept until <date>` (`:102`).
- A failed use case is opened in place, with its screenshot thumbnail and `trace ↗` (`:42-48`). Passed ones fold into `N passed` (`:125-128`).
- The 30 days is `VERIFY_KEEP_MS = 30 * 24 * 60 * 60 * 1000` (`packages/domain/src/verify-files.ts:7`). The date is computed at `apps/board/src/lib/acceptance-read.ts:276`.
- When the directory is gone, `zip` is null and the link disappears (`acceptance-view.ts:71`, *"null where the directory is gone"*). The block then says *"the results are gone"* (`acceptance-block.tsx:112`).

So write the sentence about the step row, not about a tab. For example: where acceptance ran, the `build` row shows its use cases, a screenshot for each failed one, and an `allure-results.zip` download, kept thirty days. The files live in `~/.lingtai/runs/<project>/<runId>/verify/`.

This changes no code and no ADR text. 0132's wording is now stale, but rewording it is out of scope here and needs its own ticket. Do not edit 0132 in this PR.

Confirm the words on the real page before writing them; the ticket says to write from the page. The 0.17.0 run checked these on #1852, which has two attempts (`doc/milestone/0.17.0/acceptance-zh.md:614`):
- `← Attempt 2 of 2 →`
- the Discussion placeholder *ask about attempt 2…*
- *not in Lingtai's log yet* for a ticket the log has not seen

The ticket cites `:576-590` for this, but the block is actually at `:610-625`. #1852 is a good page for the screenshot, if it still has a `build` row with acceptance.

### The 800-word limit
I could not find the site's word counter in `apps/site/src/lib`. Before writing anything, find how the site gets 794. If you can't find it, measure the current page with a count of your own. Then keep the new count no more than 6 words over that baseline, so the page stays at or under 800 by the site's count.

Expect the section to need about 100–130 words. Take them from `## Keys` (`:37-58`):
- Collapse `Enter`/`Shift+Enter` in the table into one row, with the box's keys described in the new section instead, since the Discussion box lives there.
- Shorten the two paragraphs under the table (`:56`, `:58`). They repeat what the table says, for example "`G P` does nothing" on solo.

Leave the other sections alone; they are out of scope.

### Checks
This is a docs-only change, so `pnpm test` and `pnpm typecheck` are unaffected. `pnpm lint` scans `doc/`, so check it accepts the image reference without the file present: `board.png` and `board-pr.png` are already referenced without being committed, which is the same case.
