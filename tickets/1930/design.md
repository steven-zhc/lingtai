---
seeds: []
---

# #1930: the shape

## Start from attempt 5, without its board filter

Attempt 5's work is on `agent/1930`. Its tip is `c7cd2e718`, whose subject is *"fix(board): a removed project's cards no longer put its name back in the project filter"*. This worktree's `HEAD` is 4 commits past the base that branch merged in (`git merge-base HEAD c7cd2e7` = `a737bdcef`). So:

1. Merge `c7cd2e7` into `HEAD`.
2. In a commit of its own, undo `c7cd2e7`'s changes to `apps/board/src/lib/board.ts` and `apps/board/unit/filter.test.ts`. Those are the only `apps/board` paths that commit touched; check with `git show --stat c7cd2e7` before reverting all of it.
3. After step 2, `git diff HEAD~N -- apps/board/src/lib/board.ts` against the pre-merge `HEAD` must be empty. Three things must not be left behind: `withoutRemoved`, the `cardProjects` rename, and `onBoardProjects` reading `loadAllProjects()`. Grep `withoutRemoved` across the repo; nothing should still import it.

Keep everything else attempt 5 changed under `apps/board`. Each is something the ticket asks for, or a fixture:
- `app/setup/repository/read/page.tsx` and `app/setup/repository/view.ts`: the `removed` row on the repository list.
- `lib/history.ts` and `unit/history.test.ts`.
- `unit/queue-early.test.ts` and `unit/refused-unreadable.test.ts`: `removed: null` fixtures, from `9b1602144`.
- `unit/pending.test.tsx`: from `c1a396bc8`. It pins `splitRegister` putting a removed project in neither half. That is the ticket's *"check that nothing there assumes every listed project is in one half"*, not the filter, so it stays.

**Why the board stays untouched.** Between #1930 and #1932 the log can hold a `ProjectRemoved` only if a test put it there, because #1933 (the only thing that appends it) lands after both. #1932 is what takes a removed project off the board, by deleting its `task_view` and `finding_backlog` rows. Attempt 5's review found two majors in filtering ahead of that:
- `.catch(() => [])` on the register read put a removed project back in the menu.
- `ProjectLayout` made `/p/<name>/ticket/<n>` a 404.

Neither problem exists if `board.ts` is the base's.

`tickets/1930/design.md` from attempt 5 (`8c8719317`) comes in with the merge. This note replaces it; overwrite it rather than keep both.

## The review minor: `packages/project/unit/removed.test.ts:54`

The test reads its events back from `createMemoryEventStore()`, and with one project in the store each event's `seq` equals its `version` (both are 1 and 2). It also takes `at` from the store. So a reducer that stored `event.version` as `seq`, or `new Date()` as `at`, would still pass, because the expected values come from the same envelope.

Replace the store in that one test with a hand-built `Envelope[]` (`packages/domain/src/envelope.ts:83`: `seq: bigint`, `version: number`, `at`). Use:
- `ProjectConfigured` at `version: 1, seq: 40n`;
- `ProjectRemoved` at `version: 2, seq: 907n, at: new Date('2026-12-20T09:30:00Z')`.

Pass that array to `reduceProject` and assert `removed` against those literals: `{ by: 'human:me', archive: 'removed/foo', seq: 907n, at: new Date('2026-12-20T09:30:00Z') }`.

The reduce case is at `packages/domain/src/project.ts:164-169` on `c7cd2e7`. It already reads `event.seq` and `event.at`, so this changes only the test.

Leave the other tests in that file on the memory store. They check lists and refusals, not the reduce.

## Nothing else changes from attempt 5

Its event, reducer state, floor (`changeRecipe`, and the `removed` answer from `registerProject`), add-path refusals, picker and `init` filter are what the ticket asks for, and review raised nothing against them. Do not reshape them.

`e2e/seeds/lib/seeds.ts:116` already fails on any answer that is not `registered` (`if (answer.kind !== 'registered')`). The new `removed` member of `RegisterAnswer` therefore typechecks there unchanged, and no seed is touched.

## Checks

Run `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `HOME=/nonexistent pnpm test`. Nothing in `effect-ratchet.baseline.json` may rise. Removing attempt 5's `onBoardProjects` wrapper takes out one `async` function it had added, so the board's count should go back to what it was on the base, not up.

Attempt 5 also edited three integration files to add the `removed: null` fixture: `packages/daemon/integration/*.test.ts` and `apps/cli/integration/init.test.ts`. Nothing here can run those. What stands in for them is `pnpm typecheck`, which fails if any `ProjectState` literal lacks `removed`.
