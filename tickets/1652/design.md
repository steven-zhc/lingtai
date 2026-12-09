# #1652 design note: the task page as two columns

## Read first: the spec is not in this worktree

This worktree's `HEAD` does not have the decision the ticket cites. The amendment is commit `39d10b70c` (*"0118: the task page is two columns, an attempt is chosen with a stepper, and Discussion is the right column's last block"*). `git merge-base --is-ancestor 39d10b70c HEAD` says it is not an ancestor; it is on `main` only. Three files differ:

- `doc/decisions/0118-a-hold-explains-itself.md` here still has the old §2.
- `doc/design/the-board-style.md:153-171` here still says *"the full width of the content column"* and *"The figures panel has one equal column per figure"*.
- The mock, `doc/design/ticket-page-b.html`, is not in this worktree at all.

Read all three with `git show main:<path>`. Do not merge `main` in and do not cherry-pick the commit: it is a docs commit that will reach `steven-zhc/studio` on its own. The numbers below come from `main`'s copies:

- The style section (from `39d10b70c`): *"`minmax(0, 1fr)` on the left and 360px on the right, 16px apart, the right column sticky at the top of the viewport. Below 1000px they stack, left above right."*
- The mock: `.B { display:grid; grid-template-columns:minmax(0,1fr) 360px; gap:16px; align-items:start; }` and `.side { position:sticky; top:12px; }` (lines 35-36).

ADR 0118 §2 on `main` describes more than this ticket builds: the stepper, the end of the Ticket and Sandbox tabs, and Discussion asking about the chosen attempt. Those are #1653, #1654 and #1656. Build only the columns. The tab row stays exactly as it is.

## The ticket's line numbers are stale

`standing.tsx` last changed in `0ca7edfad` (2026-12-01), and the ticket's citations are off by about 60 to 180 lines. The current positions:

| What | Line |
|---|---|
| `RunningPanel` | `:343` |
| `QueuedPanel` | `:403` |
| `TicketContext` | `:785` |
| `Standing` | `:979` |
| The Discussion element, built once | `:1471-1484` |
| `<section className="standing">` | `:1530` |
| The framed header and the unframed head | `:1531-1576` |
| The `swhere` section | `:1627-1755` |
| `QueuedPanel` gets `discussion` | `:1768` |
| `RunningPanel` gets `discussion` | `:1784` |
| Blocked: `.sreading` and its `.spair` | `:1789-1802` |
| The rest: `.spair` with `data-rank="pair"` | `:2189-2213` |
| `DeferredStanding` | `:2519` |

## Where the split happens: inside `Standing`, with the record passed in

The record is drawn by the layout, outside `Standing` (`layout.tsx:297-312`). The left column must end with it, so it has to enter `Standing`'s tree. Add a `record: ReactNode` prop to `Standing`. `DeferredStanding` already spreads its props through (`:2531`). `TaskBody` then passes its `<section className="record" data-rank="record">…</section>` as that prop instead of drawing it as a sibling. `Standing` returns:

```
<section class="standing…">
  {objectTitle}                    — title and facts line, full width
  <div class="tcols">
    <div class="tleft" data-column="left">  state's panel … record </div>
    <aside class="tright" data-column="right"> ticket · so far · where · discussion </aside>
  </div>
</section>
```

**The two column elements are drawn in every state, never inside a per-state branch.** This is the decision that matters most. `FollowedLog` is *"rendered in the same place whatever the ticket's state, so that the views … may mount and unmount inside it without the tail … going with them"* (`run-log.tsx:389-393`). `DeferredStanding` keeps *"One tree whatever `untouched` says … so nothing typed into it is remounted"* (`:2528-2529`).

Today Discussion sits inside a different parent in each state. So when a live refresh moves a page from running to blocked, it remounts Discussion and loses whatever was typed. Putting `{discussion}` as the unconditional last child of `.tright` fixes this, provided the `.tright` element is the same element in every state. The test for that is in **Tests** below.

Moving the record inside `FollowedLog` and `TriagePicks` is harmless. `RawRunLog`, the only reader of `FollowedContext` (`run-log.tsx:475`, `:493`), is used only from `standing.tsx` (`:1719`). Nothing under the record body reads either context.

## What goes where

**Above the columns:** `objectTitle` (`:1533` / `:1569`).

**Right column, in this order:**

1. **The ticket.** The `.sticket` div, with triage's `want` line and `{opening}`, `:1536-1539` / `:1572-1575`. Give it `data-rank="ticket"`.
2. **The ticket so far.** `{strip}` (`:1339-1347`) inside a panel headed *The ticket so far*, with `data-rank="so-far"`. `TotalsStrip` already renders a `<dl className="meters facts">` (`totals-strip.tsx:53`). The two-column list is CSS scoped to `.tright .meters`; no markup changes. `TotalsStrip` has no other caller in `src`.
3. **Where it is.** Only the `OnYourBranch` / `WhereHeading` boundary (`:1634-1640`), in its own `<section className="swhere" data-rank="where" aria-label="Where it is">`.
4. **Discussion,** last.

**Left column, in this order:** the framed header's `Rail` boundary (`:1541-1564`), `saftermove` and `bodyWriteFailed` (`:1579-1616`), the rest of the old `swhere` (explained next), `QueuedPanel` / `AnsweredAsk` + `RunningPanel` / `.sreading` with `TriageBand`, then the resolutions or actions section and its `.spair` holding `Outgoing`, then `{record}`.

**Splitting `swhere` is a decision the ticket does not make.** The ticket says to move *Where it is* "unchanged inside", but the `swhere` section (`:1627-1755`) holds two different things:

- the branch panel (`:1634-1640`);
- the state's reasoning: the blocked `Rail` (`:1642`), and `.sbody` / `.swhy`, which holds the refusal, the question, the so-what line and `<RawRunLog where="ended" />` (`:1649-1753`).

ADR 0118 §2 on `main` gives the second part to the left: *"The line of what refused … is the state panel's."* The ended run log belongs to the attempt, not in a 360px column. So split at that seam. Each piece moves unchanged; nothing inside either is rewritten.

- The `Rail` and `.sbody` keep a wrapper on the left, with `data-rank="why"` still inside them.
- `data-rank="where"` and the *Where it is* label go with the right piece.
- On a queued page the old `swhere--quiet` drew no heading (`:1637-1639`). Keep that: the right piece is not drawn there.
- A running page draws no `swhere` today (`:1627`, #917). It stays absent. *"A block that has nothing to say is not drawn."*

**Removing the four Discussion placements:**

- Drop the `discussion` prop from `QueuedPanel` (`:403`, rendered at `:464-466`) and `RunningPanel` (`:343`, rendered at `:396-398`, the `.spair.running-ask` wrapper).
- Drop the `.spair` with `data-rank="discussion"` from `.sreading` (`:1799-1801`).
- Drop `{… ? null : discussion}` from the `pair` (`:2211`).
- `Discussion`'s own props stay as they are, `quiet` included (`:1482`). What it asks about is #1656.

## CSS (`apps/board/src/app/globals.css`)

- Add the `.tcols` grid with `main`'s numbers, and a `@media (max-width: 1000px)` rule that sets one column. The 1000px value is the style doc's own, though the rest of this file uses rem. Stacking left above right then follows from DOM order, which is also tab order.
- **A sticky right column taller than the viewport would hide Discussion until the end of the page.** The ticket panel plus a long conversation will often be that tall. Follow the precedent already in this file at `.rfile` (`:3682`): `position: sticky; top: 12px; align-self: start; max-height: calc(100dvh - 24px - var(--footer-h, 0px)); overflow-y: auto`. The footer is itself sticky at the bottom (`:309-315`). Below 1000px, drop `position: sticky` and the `max-height`.
- Rules that styled Discussion through its old parents stop matching: `.spair > .chat` (`:1816-1851`) and `.sreading--advised .spair` / `.chat` (`:1562-1572`). Give `.tright .chat` what it needs, and remove the selectors that now match nothing. `.spair > :only-child` (`:1821`) already handles the `pair` with only `Outgoing` left in it.
- `.sticket`'s stacked layout and the panel ground for the right-column blocks:
  - Scope them to `.tright`. The ticket panel's columns stack through `.tright .tcontext …` rather than a markup change to `TicketContext` (`:816`).
  - `:is(.detail--waiting, .detail--resolved) .sticket, .swhere` (`:1362-1368`) already paints a panel. Check that it still applies to the split `swhere` on the right, and decide what the left remainder looks like.
- `.detail--framed .swaiting-head` (`:1370-1396`) styled the header that held the title, the strip, the ticket and the rail together. After the split it holds less; trim it to what is left rather than leaving dead selectors.

## Streaming placeholders

Every `Gh` / `Suspense` boundary moves whole with its block, so each placeholder appears in the block's new place (0111 §15):

- The ticket's `TicketContext pending` fallback (`:1409-1415`).
- The `Rail` / `Skeleton` fallback (`:1544-1550`).
- `WhereHeading` (`:1635`).
- `Outgoing`'s boundary (`:2195`).

Discussion's `revealed={shown}` promise (`:1464-1470`, `:1483`) still decides whether Discussion shows before GitHub has answered; do not wrap it in a boundary.

## Tests

- **`arrangement()`** (`task-page.test.tsx:478-496`) reads `data-rank` marks in document order. It does not split by column, and today the strip and the ticket panel have no mark: they are folded into the `subject:` line of the snapshot (`__snapshots__/task-page.test.tsx.snap:5`). Change it to cut the HTML at `data-column="left"` and `data-column="right"`. It should emit the title's marks (`state`, `subject`), then a `left:` group, then a `right:` group, each listed as today. The new marks `ticket` and `so-far` make the right column legible.
- **Snapshots** (`:503-505`, `:653-655`): rewrite them to the new order. Add a landed page beside blocked, running and queued; the Done-when asks for all four.
- **The order tests** (`:515-521`, `:523-547`): they assert one global order that includes `where`. Rewrite each as two orders: `where` against the right column and `why` against the left. Do not delete them.
- **Discussion, one test per state:** it is drawn exactly once (count `data-rank="discussion"`, which now goes on Discussion's own wrapper in `.tright`), and it is the last mark in the right group.
- **The remount test:** render the same task as running and then as blocked, and assert that Discussion's ancestor path of tag and class names is identical. This is the unit-level claim that stands in for "nothing typed is lost on a live refresh".
- Update `standing.test.tsx` (`:1211`, `:2029`, `:2054`, `:2164`) and `queued.detail.test.tsx` (`:558`, `:629`) to the new order. Re-locate each by what it asserts; those line numbers may be stale too.
- `QueuedPanel` and `RunningPanel` lose a prop, so `pnpm typecheck` finds every caller.
- Nothing in this change reaches IO. `pnpm test` and `pnpm typecheck` cover it, and `pnpm test:integration` has nothing to add.
- The light and dark comparison against `ticket-page-b.html` is the operator's. Open that file from `main`.

## Edges not covered above

- **The branch sketch in 360px.** The style section on `main` says *"the branch sketch one click away"*, and the ticket says *"behind the branch picture ▸ when it does not fit"*. `OnYourBranch` (`on-your-branch.tsx:125-136`) currently draws the sketch beside its facts. In the right column, draw the facts first, then the sketch inside a closed `<details>` labelled *the branch picture ▸*. That needs no measuring and works without JavaScript. Do not scale the sketch down.
- **JavaScript off.** This is layout only, and the columns are plain CSS grid, so nothing changes.
- **The cost to later tickets.** #1653 to #1655 change the left group's snapshot, and #1656 does not touch the right group. Keeping the two groups separate in `arrangement()` is what limits each later ticket to one group.
