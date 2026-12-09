## Design: #1547, a closed PR in the last column

### Where it goes

All of it is in `apps/board/src/lib/pr-board.ts` (the view model), `apps/board/src/app/globals.css` (one rule) and `apps/board/src/lib/prs.ts` (the reader's count). Add a `closed` branch after `merged` (`pr-board.ts:518`) that pushes onto the same `mergedAll`, so the existing sort `[...input.prs].sort((a, b) => b.n - a.n)` (`:429`) already puts merged and closed together, newest first. The column object at `:711-717` and `PR_COLUMNS` (`:42-48`) are not touched. Rename `mergedAll` to `endedAll` if you want; nothing outside the function sees it.

### What the ticket does not settle

**1. The card's tone must not be `merged`.** The ticket says "on the column's own grey-blue", but the column has no colour of its own. A card's colour is its header, set by `card.tone` through `className={`pr-card ${…card.tone}`}` (`apps/board/src/app/pr-columns.tsx:24`), and `.pr-card.merged .pr-head { background: var(--pass); }` (`globals.css:3408`) paints a merged card green. So `cardOf(pr, 'merged', …)` on a closed PR gives it a green header with a merged-green dot (`globals.css:3423`). That breaks the "distinguishable at a glance" check.
- Add `'closed'` to `Tone` (`pr-board.ts:39`). `PR_COLUMNS` only `satisfies` that union, so a new member moves neither the columns nor the skeleton.
- Add one rule: `.pr-card.closed .pr-head { background: var(--pr-dusk); }`. `--pr-dusk` is `#6c7aa3`, the board's grey-blue (`globals.css:68`), with a dark-theme value beside the others. The pill is already `border: 1px solid currentColor` (`:3397`), so on that header it reads muted without a class of its own.
- Do not use `--fail` (the ticket's Out of scope rules it out) or `--pass`.

**2. The reader must count closed PRs toward the five.** `prs.ts:357` reads the board's PRs with `readProjectPrs(…, { merged: MERGED_SHOWN })`. The walk stops after five *merged* reads: `if (pr.status === 'merged') merged++` (`prs.ts:113`), documented as "the walk stops once that many merged PRs have been read (#1422)".
- Left alone, the board is still correct, because every closed PR newer than the fifth merged one is read. But it reads extra streams, and the comment on `MERGED_SHOWN` (`pr-board.ts:145`, "nothing older is read") stops being true for the column it describes.
- Change it to count `merged || closed`, and update the doc comment at `prs.ts:80` to say "ended PRs".
- Leave the `since` cut (`:114`) keyed on `merged`. It belongs to another caller, and #1321's cut is about merges.
- The tests for the reader are unit tests on a memory store: `apps/board/unit/pr-board.test.tsx:161-185`, "with `merged: 5`, reads five of ten merged PRs…". Their fixtures are all merged PRs, so they keep passing. Add one case: ten PRs with PR 9 closed and `merged: 5` should read and return 6–10 and nothing older.

**3. What the card shows.**
- `pill: 'closed'`.
- One `sub` line: the end date in the same `MM-DD · ` form the merged card uses (`pr-board.ts:530`, from `pr.ended.at`), then `closed without merging — its tickets are back in the draft`. That is the wording `pr-page.ts:840` already uses, so the board and the PR page say the same thing (#1549 owns the page's wording, not this line).
- No "N tickets closed" count.
- The slips are all of `pr.tickets` (no `only` set), because they show *which* tickets went back.
- The fold leaves `tickets` alone when it closes a PR: `case 'PrClosed'` (`packages/domain/src/pr.ts:504-507`) sets `status`, `ended` and clears the waits, nothing else. So the slips are what the PR held when it closed. Those tickets also show on the Draft card, and the sub line explains why.
- `cardOf` already sets `href: href(project, n)` (`pr-board.ts:359`) and adds the "no summary: …" meta (`:368-370`). Both apply unchanged.
- The card should contain no `Closes`. Assert that the rendered card's text does not match `/Closes/`, rather than relying on `Closes` being absent from `cardOf` today.

**4. Two places that read the count stay as they are.**
- The column's count stays `Math.min(endedAll.length, MERGED_SHOWN)` (`:713`).
- The empty text "Nothing has merged yet." (`:715`) is still true whenever the column is empty, since a closed card makes it non-empty.

### ADR

Edit the line in ADR 0131 at `doc/decisions/0131-a-pr-goes-from-draft-to-merged.md:364` ("The PR page's *Merged* column is the PR history.") in this same change. For example: "…is the PR history: merged PRs and those closed without merging, marked *closed*, newest first." This extends the decision rather than contradicting it, and doc/README.md's rule is "one ADR per topic … a decision that changes is an edit to its topic's ADR". So it is an edit, not a superseding file.

### Checks

Everything here can be checked by unit tests. There is nothing that only `pnpm test:integration` would see.
- In `unit/pr-board.test.tsx`: `prBoard` with merged PR 1 and closed PR 2. The last column's cards are `[pr-2, pr-1]`; PR 2 has tone `closed`, pill `closed`, `href` ending in `/pr/2`, and the "back in the draft" sub line. `columns[4].title === 'Merged'`.
- The reader case from point 2.
- For the visual check: if comic-r3's PR 2 does not show up, look at whether its stream has a `PrClosed` event. If it has none, the fold's `status` is not `closed`, and the missing card is not this change's fault.
