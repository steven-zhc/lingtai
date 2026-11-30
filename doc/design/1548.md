# #1548: the PR page's branch drawing — design note

## Read this first: one of the ticket's three causes is already handled in the code

The ticket's fix for *main twice* is to reuse the `main` node whose `sha` matches. The code already does that, one layer later. `foldCommits` merges any two nodes that share a lane and a sha: `const key = … \`${n.lane}/${n.sha}\`` (`apps/board/src/lib/pr-branches.ts:657`). Its comment says *"A dot is one commit on one lane: nodes with the same lane and sha become the first of them"* (`:637`). Two existing tests pin this:

- `unit/pr-branches.test.tsx:531`, *"draws a main commit synced again into a later head as one main dot"*.
- `:542`, which repeats `already` at `856398cdddd` over five walks and gets one `main` node.

So adding a lookup in the `BranchSynced` case (`pr-branches.ts:385-393`) would be a second copy of the fold and would change nothing. What reaches the page is one of two things. Only comic-r3's PR 1 events can say which:

- **(a) The shas are equal.** Then the page shows one dot with two lines, `dcce6cd` and `dcce6cd — already in this PR`. The fold drops a line only when it repeats the line just before it word for word: `if (last?.text === l.text)` (`:672`). The bare `dcce6cd` line comes from either:
  - the earlier sync's `label: short(d.main)` (`:375`), or
  - `mainOfCatchUp`'s `label: short(mainSha)` (`:324`).

  This is what the code predicts.
- **(b) The shas differ in form.** Then they really are two dots.

**What settles it:** compare these fields for that PR:

- the `mainCommit` of the `BranchSynced` whose `how` is `'already'`;
- the `main` of each `PrStepDone` with `step: 'sync'`;
- the `mainCommit` of the earlier `BranchSynced`;
- the `mainSha` of `PrCaughtUp`.

Every writer in `packages/conductor/src/pr-sync.ts` records a resolved sha (`:144`, `:247`, `:298`), so expect (a).

**The fix for (a)** goes in `foldWith`. When a dot's lines are folded, drop any line whose text is exactly `short(sha)` of that dot if another line on the same dot names that sha. Do it whatever order the two lines arrived in.

That means the *Done when* fixture for this case must check **lines, not only the dot count**: one `main` dot whose lines are `['dcce6cd — already in this PR']`. A fixture that counts dots passes today, as `:542` shows.

Build (b) only if the log shows it. A prefix-matched key on the `main` lane would be the smallest change.

## Lane names: a column beside the scroller, not inside it

- **Markup.** In `Branches` (`apps/board/src/app/pr-detail.tsx:39`), wrap a new names column and the existing `<ScrollEnd>` in one flex row. The names column comes first and is not inside `ScrollEnd`.
- **Placement.** Each name is absolutely positioned at `top: d.laneY[lane]`, centred on that line. The column's height is `d.height`.
- **Width.** Set it in `ch`, from the longest name shown: `main`, `personal`, and `pr ?? 'no PR yet'` only when `d.prLane`. The SVG text has the same rule today (`:63-65`).
- **Cut names.** Add a pure helper in `lib/pr-branches.ts`, `laneName(name, cap) → { text, title }`. When the name is too long it keeps the tail and puts `…` in front. The full name goes in `title`. This keeps the cut testable without a DOM.
- **Delete** the three SVG `<text className="prp-lname">` elements (`pr-detail.tsx:55-65`). Move the `.prp-lname`/`.idle` colours to the HTML spans (`globals.css:3335-3336`).

**The decision the ticket does not state: the SVG must become strictly 1:1.**

- `.prp-drawing { min-width: 100%; height: auto }` (`globals.css:3334`) stretches the SVG to the card on a card wider than `d.width`. Because it has a `viewBox`, it then scales vertically too. A name placed at `laneY` px would then sit off its lane.
- So drop `min-width: 100%` and give the SVG its `height` as-is. That is what `scroll-end.tsx:2-4` already claims: *"drawn 1:1, never scaled below the type scale"*.
- Fix the stale comment at `lib/pr-page.ts:733` while there. It says *"the SVG scales to it and nothing scrolls sideways"*, which has been false since `ScrollEnd`.

**The SVG gutter shrinks, rather than being sized to the names.** `GUTTER = 190` (`pr-branches.ts:789`) only made room for the names. Once they live in the column, `GUTTER` is just a small lead where the lane lines start (`pr-detail.tsx:58`, `:62`). Something like 16 will do. The dot seed `GUTTER + 24` (`:840`) and the floor `GUTTER + 8` (`:889`) follow it. The test at `unit/pr-branches.test.tsx:596` (`n.x >= d.gutter`) still holds.

## Labels off the lines: the diagonal belongs to the node it reaches

**The key geometry.** The page draws each connector as `M x1 y1 H max(x1, x2-|dy|) L x2 y2` (`pr-detail.tsx:97`). The layout always ensures `xs[b] >= xs[a] + dy` (`pr-branches.ts:859`). So the 45° part always fills exactly `[xs[b]-dy, xs[b]]` and moves with the target node `b`.

That makes the diagonal **a mark of `b`, at fixed offsets from `xs[b]`**, just like `b`'s dot and box. It goes into `marks` (`:827-838`) and the pair loop stays as it is:

- an earlier node's marks raise a later node;
- the loop only ever moves things right.

**Changes to marks:**

- Give `Mark` a second shape: a diagonal running from `(−dy, y_from)` to `(0, y_to)`.
- The overlap test for box against diagonal uses the diagonal's x-range **within the box's y-range**. That range is only as wide as the box is tall. Do not use the diagonal's bounding box, which is about 100×100 and would block everything.
- Skip diagonal against diagonal, and dot against diagonal.
- The horizontal run of a connector lies on its from-lane, so the lane-line rule below covers it.

**The flip is chosen before the loop, by running the loop twice.**

1. Settle with today's marks only.
2. Find every box that crosses any connector part or lane line. This includes the node's own connectors, which moving right can never fix because they move with it.
3. Flip each of those boxes to the other side of its lane. A flip happens once and is never undone. Never flip a box onto a side where it would cross another lane's line.
4. Settle again from scratch, with the diagonal marks on.

Each settle has its 400-pass ceiling, so the whole thing is bounded. A box with no clear side keeps its side and is pushed right by step 4. The flip overrides the PR lane's even/odd alternation (`aboveOf`, `:813-814`) for the boxes it touches.

**The one loop risk.** Today the only place the loop raises an *earlier* node is the back-pull `raise(a, xs[b] - dy)` (`:861`). So any cycle the new marks could cause runs through it. Example: a diagonal mark raises `b`, the back-pull drags `a`, and `a`'s marks raise the box that raised `b`.

Rule: the second settle runs in two stages. First the dots, boxes and connectors settle as they did before diagonals were marks, with the back-pull. Then the diagonal marks are added and the loop runs on from there without the back-pull. The back-pull is the only raise of an earlier node, so with it gone every raise in the second stage moves a later node right and the loop is finite, whatever the lane order.

**Exposing the ceiling to the test.** `settle` returns how many passes it used. Add `passes: number` to `Drawing` (`:740`), taken from the second settle, so the test can assert `passes < 400` with no test-only export.

## The test

`expectNoCollisions` (`unit/pr-branches.test.tsx:444`) gains these checks:

- For each `d.edges` entry, both of its segments (horizontal and diagonal, from `x1,y1,x2,y2` as the page draws them) against every box.
- The lane lines against every box: `main` and `personal` from `d.gutter` to `d.width - 15`, and `pr` over `d.prSpan`.
- `expect(d.passes).toBeLessThan(400)`.

Use a proper segment-against-rectangle test here, not bounding boxes, or diagonals will fail fixtures that are fine.

Every fixture that calls `expectNoCollisions` (`:495`, `:525`, `:539`, `:602`) must pass it. Any that fails was overlapping all along, and that is the bug.

The flip fixture checks two things: the box's `above` changes, and its `x` equals what it would be without the line.

**The render test** goes in `unit/pr-detail-page.test.tsx`. It checks that:

- the three names are not descendants of `.prp-drawing-scroll`;
- the SVG has no `.prp-lname`;
- each name's text equals `d.lanes.*` whole, e.g. `steven-zhc/foundry-pr-1`.

## Checks

Nothing here needs `pnpm test:integration`. All of it is pure layout plus a render test, so it is all in `pnpm test`.

The visual check on comic-r3 is the only part that sees CSS: whether the column lines up with `laneY` once `min-width` is gone. No unit test covers that, so do it by eye at a card width under 1000px.
