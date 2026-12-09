# #1039: design note

## Two in-place edits, and neither one is a superseding ADR

`doc/decisions/0111-the-board-is-a-local-app.md` is in `doc/decisions/`, not `doc/decisions-archive/`. CLAUDE.md says that directory holds "one ADR per topic … each stating the current decision", and that "a decision that changes is an edit to its topic's ADR, not a new file beside it". So §15 (line 118) is edited in place, with no date, ticket number or "since". The same goes for `doc/design/the-bar.md`. Don't touch `tickets/1037/design.md` or `1038.md`.

## 0111 §15: one clause in the existing sentence

The sentence to change is "It is sized from the last answer seen, when there was one, so the page does not jump when the answer arrives." Add the project switch as an example of that sizing. Don't start a new paragraph. The example should say:

- the columns' cards on a project switch are drawn as skeletons;
- each column's count is what that column held for that project the last time it was drawn;
- with no earlier render, the count is a default.

The code behind it is in `apps/board/src/lib/board.ts:1182-1189`: "How many skeletons a column draws on a switch: what it held last time for this scope, capped (Landed at the rows it opens; the rest at 3), 0 meaning the label alone; 2 when this scope has never been rendered". Queued's count adds the log's last count to what GitHub last offered (`queuedSkeletonCount`, `board.ts:1197-1201`). You can write the caps as numbers or leave them out. If you do write them, quote them from `board.ts:1154-1155` (`SKELETON_MOST = 3`, `SKELETON_UNKNOWN = 2`).

**Don't add a second placeholder.** §15 says "There is one placeholder component, and every waiting part uses it". The bar's loading mark is not a card skeleton, though: it is the `ct-pulse` span (`page.tsx:716-717`, "The loading mark: a pulse, never a figure, a tone or an absence"). If §15's wording would make that read as a second component, describe the pulse as the placeholder for a part shaped like a single figure or mark. That way the ADR covers what is built and doesn't contradict it. Keep this to a few words, not a new rule.

## the-bar.md: one line, written from what the code does

The ticket says "the paused chip, the health dot and the counts". The merged code pulses more than that and shows some parts only once they answer. The line has to describe the code (Watch out: "Describe what is built"). Here is the list, read from `main` at `5d5655fb`:

- **Pulse until answered:**
  - the paused chip (`page.tsx:1087`, `fallback={<Pulse />}`)
  - the headline (`page.tsx:1090`)
  - the health dot (`live.tsx:379`, `className="dot ct-pulse"`, aria-label "reading the l…")
  - the filter's summary (`page.tsx:1053`)
  - each column's count (`page.tsx:719-722`)
  - every figure in the footer (`footer.tsx:152-169`, "every figure is the pulse")
- **Nothing until answered** (`fallback={null}`):
  - the project actions (`page.tsx:1030`)
  - the filter menu (`page.tsx:1045`)
  - the banner (`page.tsx:1120`)

Don't claim the bar's whole row pulses. Name the pulsing parts and say the rest show up when they answer.

Put the line in "The bar is a frame and a row" (after the row's objects, around line 36), or as a short sentence under "What it looks like now" (line 162). Don't add a new `##` section, because the doc argues against growth. Your line covers the bar and the columns' frame. The footer is covered by `footer.tsx`; mention it only if the sentence stays one sentence.

Leave the Status header (line 3) as it is. Adding a "revised … #1039" entry is history, and the done-when asks for present tense.

## Checks

The `build` step runs `pnpm fmt:check` and `pnpm lint`, and both scan `doc/`. Run both. `typecheck` and `test` can't change with a docs-only diff, but the gate runs them anyway, so they should be green. The memory notes list known flakes in apps/cli and apps/release; rerun before you blame the docs.
