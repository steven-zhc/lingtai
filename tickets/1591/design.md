# Design note — #1591: a ticket that landed on a PR's branch

## Where it goes

Two files and the one test file:

- `apps/board/src/lib/task.ts`: `whereOnBranch` (`:1023`) and `OnBranchSketch` (`:979`).
- `apps/board/src/app/branch-sketch.tsx`: `BranchSketch`.
- `apps/board/unit/where-on-branch.test.tsx`: it already holds both the `whereOnBranch` cases and the `describe('BranchSketch')` block (`:251`).

`on-your-branch.tsx:16` only passes `where.sketch` through and needs no change.

## Decision 1 — find the PR branch once, before the `switch`

`whereOnBranch` already knows, before it picks a holder, whether the landing is on a PR branch. The guard at `task.ts:1039` (`if (landing.base !== branch.personal && !prBranches.includes(landing.base)) return null`) only passes a non-personal base when some PR that was read has `prBranch === landing.base`.

So, just after that guard, compute it once:

```
const onPr = landing.base === branch.personal ? null : prs.find((p) => p.prBranch === landing.base)
```

`onPr` is always defined when the base is not personal, by construction. Then:

- **The tag.** If `onPr !== null` and the holder is not `draft`, the tag is `in ${prName(onPr)}` with tone `'branch'`. Two cases keep their own wording, because each already says something truer than "where": `merged` stays `merged` (`:1175`) and `after-end` stays `not on your branch` (`:1205`). Every other case uses the shared value: `open`, `merging`, `none`, `unread`. Do not repeat the rule inside each case.
- **Drop the `isFix` test from `open`.** `open`'s `landing.isFix && onFixBranch` (`:1149`) becomes a test on the shared value. The rule is decided from `landing.base`, as the ticket's Fix row says, not from the label. The *cut from its branch…* note (`:1146`) stays gated on `isFix`, because it describes the cut, not the location.
- **`in <PR name>`, not the bare branch name, for `none` and `unread`.** The Edges say *"names that branch"*, and the Fix row says `in <PR name>` in every case. These are compatible: `onPr` is always known here, `prName` is the house name (the ticket puts PR naming out of scope), and the facts line already prints the branch itself (`mergeCommit.on = landing.base`). One wording for every case is what keeps a later holder case from inventing a third.
- **`draft` is the one exception, on purpose.** `holderOf` returns `draft` for a fix merged back (`task.ts:968`, *"the draft wins"*). The ticket's Edges decide that this case says *on your branch* and is drawn on the personal rail. Write that exception as one line next to the shared value, with that comment.

**Do not try to make top-level `unread` reachable.** When the whole read failed (`'error' in read`), `prBranches` is `[]` (`:1037-1038`), so a PR-branch landing returns `null` at `:1039` and never reaches `unread`. The only way a PR-branch landing reaches `unread` is through `holderOf`'s *another PR could not be read* path or its draft-read-error path (`:971-972`). The `unread` unit test must build exactly that: the PR owning `landing.base` is read and open but does not hold the ticket, and a second PR is unreadable.

## Decision 2 — what the sketch carries

Add one field to `OnBranchSketch`:

```
/** The PR branch drawn as its own rail, with this ticket's box on it; null when the ticket is drawn on the personal branch. */
readonly pr: string | null
```

- `sketchOf` (`:1065`) fills it as `pr: holder.kind === 'draft' ? null : onPr?.prBranch ?? null`.
- Use a single nullable name, not the ticket's suggested `on` plus a boolean. The two are redundant, and `draft` must say "personal" even though `landing.base` is the PR branch. The field names the rail the ticket is drawn on, not where it landed.
- The facts line keeps `landing.base` in `mergeCommit.on`, unchanged.

## Decision 3 — the drawing

Today the box and the dots sit at `y=120` (`branch-sketch.tsx:31-53`). When `sketch.pr !== null`:

- The PR rail takes `y=120`, so the box, the dots and the ring keep their coordinates and only one thing moves.
- The personal rail moves below it: line and label around `y≈200`, `viewBox` height around 230.
- The PR rail curves off the personal rail. That matches the PR page's *"the PR branch as its own rail between the two"* (`tickets/1323/design.md:77`).
- The PR rail's label is drawn at `x=8` like the others, with no truncation.
- Extend the `aria-label` to name the PR branch.

When `pr === null`, the output must stay exactly what it is today. The render test checks this by label: two rail texts and no third.

As `branch-sketch.tsx:4-5` says, the tests read labels and titles, never coordinates. Assert on the `sketch.pr` text and on *this ticket*.

**`after-end` gets the rail and a dot.** Its ticket is not in `pr.tickets`, so the dot carries "landed after the PR ended" in place of a title, and the box is labelled with where it landed. The rail without a dot would not locate the ticket, which is what the Edges require.

## Tests that stand in for the visual check

Nothing in a pass can run the 1440px production check. The unit claims that stand in for it:

- For `open`, `merging`, `none`, `unread`, `merged` and `after-end` with a PR-branch landing:
  - `small !== 'on your branch'`
  - `sketch.pr === 'lingtai-pr-7'`
  - `merging` gives `small === 'in PR #88'`: the fixture's `prName`, see `:127-130`.
- For `draft` with a PR-branch base (merged back): `small === 'on your branch'` and `sketch.pr === null`.
- For a personal-branch landing: `sketch.pr === null`.

The existing *does not say merged outright while the merge is unproven* (`:110`) must stay green.

Which holder case comic-r4 #3 actually took cannot be read here. The `PrState` fields `status` and `mergedExact`, from the PR read behind `pr-board.ts:203`, would settle it. The fix does not depend on the answer.

No ADR is touched: 0130 §4 is what `whereOnBranch`'s comment cites (`:1019`), and this keeps its rule.
