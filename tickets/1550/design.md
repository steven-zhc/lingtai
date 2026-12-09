# #1550 — the shape

Three of the four edits are mechanical and the ticket already describes them. The breadcrumb is the one that needs a decision. The ticket's way of doing it rests on a premise that is false. If the page awaits the load, the bar can be held back by a request to GitHub, and the #1439 test stops passing.

## 1. The breadcrumb tail streams in; the page does not await the load

The ticket's *Watch out* says the load can be awaited because `loadPrDetail` reads only the log. That comment covers ticket facts only:

> *Only the log here: whether a ticket is still open is GitHub's, and `readGeneratedBody` asks it in a streamed part, so no request to the host holds the page back.* (`src/lib/prs.ts:596-597`)

Fourteen lines further down, the same read calls the ticket source:

- `readPrFixes(project, pr, { listing: isOpen(pr) && asksListing(pr), history: true })` (`src/lib/prs.ts:611`).
- `asksListing` is true for `in-review` and for `waiting` on `ci-red | ci-none-started | ci-timeout` (`src/lib/prs.ts:292-296`).
- When the projection finds no pr-fix, it runs `reads.listing(project)` (`src/lib/prs.ts:248-249`). That call is `source.listOpenIssues()` (`src/lib/prs.ts:180-190`), which goes to GitHub for any project whose ticket source is not `db`.
- The call is bounded by `ISSUE_READ_BUDGET = '3 seconds'` (`src/lib/prs.ts:68`).

So an in-review PR, which is exactly the PR that has a GitHub number, could hold the whole bar back by up to 3 s.

Awaiting would also break #1439's pin. `unit/pr-detail-page.test.tsx:118-131` (*starts the load … while every bar read is pending, and hands Detail that promise*) never settles `load` and expects `await page(raw)` to return. A `Page` that awaits `load` would hang that test.

**Decision:** the tail streams in through its own `Suspense`, like the host line and the generated body already do (`src/app/p/[project]/pr/[n]/page.tsx:66-77`). `Page` stays as it is: it starts the load and does not await it.

- **Widen `tail` from `string` to `ReactNode`.** It is typed in `RecipeBar` (`src/app/p/[project]/recipe/recipe-bar.tsx:47`) and in `PlaceLine` (`src/app/place-line.tsx:115`). `PlaceLine` puts it straight into `<span className="crumb">{tail}</span>` (`:168`). Both are server components; `place-line.tsx:6` says *it stays out of every `"use client"` graph*. So a server child works. The other callers (`backlog/page.tsx:98`, `landed/page.tsx:65`, `ticket/[n]/layout.tsx:237,243`) pass strings and need no change.
- **Add a small async server component in `pr/[n]/page.tsx`** (call it `PrTail`). It takes `load` and `n`:
  - It returns `read.view.header.name` when `read.kind === 'team' && read.view.kind === 'pr'`.
  - Every other case returns `` `PR ${n}` ``: `failed`, `none`, `unknown`, `solo`, **and a rejected `load`**. It must catch the rejection itself. Unlike `Detail`, it must not let it reach the error boundary; a broken breadcrumb would take the bar down with it.
- **`/pr/next` keeps its string `'Next PR'`** and gets no `Suspense`. An invalid `n` keeps `undefined`.
- **The `Suspense` fallback is `` `PR ${n}` ``**, the same words as a failed read. That is true as an address, and for a PR with no host number it is also the final name, so nothing changes on screen. For a PR with a host number it reads *PR 1* until the log fold arrives. I accept that over holding the bar back.

**Unit claim that stands in for the visual check** (extend `unit/pr-detail-page.test.tsx`, which already mocks `loadPrDetail`):

- `Page` still returns while `load` is pending. The existing test, unchanged, proves this.
- Find the tail element in the tree and call its `type(props)`:
  - a `team` read whose `view.header.name` is `PR #6` gives `PR #6`;
  - a `{ kind: 'failed' }` read gives `PR 1`;
  - a rejected promise gives `PR 1`.

## 2. The next-PR drawing

`src/lib/pr-branches.ts` already imports from `./pr-board.ts` (`:16`), so importing `prName` adds no cycle.

- Replace `k` (`:118`) with `prName(named)`. It feeds the label (`:135`) and the pointer text (`:142`).
- `named.n === null` gives `PR ?` today and `prName` gives `PR ?` too (`src/lib/pr-board.ts:186-187`), so no special case is lost.
- `named` is `previous.pr`, the same object `draftPage` passes to `prName` for the sentence (`src/lib/pr-page.ts:964-985`). The two will then agree by construction.

## 3. The header and Facts (`src/lib/pr-page.ts`)

- **Host label:** `'on GitHub ↗'` (`:901`). The `href` stays the same. `pr-detail.tsx:173-178` already draws it beside the name, so the component needs no change. Update the pin at `unit/pr-page.test.tsx:294` (`'GitHub #88 ↗'`).
- **Sub line:** drop `` `Lingtai PR ${pr.n ?? '?'}` `` (`:905`).
- **Facts:** add `{ label: 'Lingtai id', value: pr.n === null ? '?' : String(pr.n) }` as the **first** row of `facts` (`:873`), ahead of `Branch`. The draft's Facts (`:1000`) gets no row, because it has no `n`.

## Places left as they are, and why

These are the remaining Lingtai-`n` strings I found under `src`:

- `pr-board.ts:663` (*`PR n queued`*) and `actions.ts:721` (*`PR n submitted`*): a requested PR has no host number yet, so `prName` would give the same words.
- `pr-board.ts:344, :437`, `prs.ts:730`, `pr-page.ts:373`, `task.ts:967`: an unread PR. The ticket's edge already says `n` is all there is.
- `history.ts:514` (`ProjectPrNumbered`): about the numbering itself.
- `pr/[n]/page.tsx:51,57`: Detail's *no PR {n}* and *could not be read*. No state was read, so this is the ticket's failed-read edge.
- `backlog/page.tsx:40` (`PR {entry.pr.n}`): **outside the PR pages and not in the ticket's list.** `BacklogEntry.pr` comes from the `finding_backlog` projection and carries no host number. Naming it properly would mean reading the PR's fold per entry, which is a new read on another page. If the reviewer raises it, it belongs in the backlog, not in this ticket.

## Checks

- **No ADR is contradicted.** This applies 0131 §10.
- **No new IO.** `PrTail` awaits a promise `Page` already holds, so neither `async` nor `Effect.run*` is added on the backend side of the ratchet. It is an `async` React component in `app/`, like `Detail`. If the ratchet counts `apps/board/src/app`, check its number does not go up. If it does, the component can take the already-settled read instead.
- **Everything above is covered by the unit half:** the `pr-branches` test with `host.number: 6, n: 1`, the `pr-page` view test, and the `pr-detail-page` tail test.
- **The one thing a unit test cannot see** is the client/server boundary that a `ReactNode` tail now crosses. `apps/release/integration/build.test.ts` checks that after the merge. It holds today, because both bar components are server-only (`place-line.tsx:6`).
