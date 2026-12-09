# Design: #482: pin the board's waiting card, history and progress strip

> **History.** Board addresses in this note (`/task/<id>`, `/pr/…`, `/recipe/…`, `?project=`) are the ones that existed when it was written; they no longer resolve. The current forms are in [1502.md](../1502/design.md).

## Two files, both in `apps/board/unit/`

1. **`waiting-card.test.tsx`** is already written. Restore it from `a95a5bb2` as the brief says, run it, and commit it. It pins the `.wait` pill, the `.question` sentence and the `.btnrow` labels by going `aWait`/`aClaim` → real `taskViewProjection` on in-memory sqlite → `toCard` (`src/lib/board.ts`) → `<Card>` (`src/app/page.tsx:148`). It also has a coverage check: *"pins one fixture per WaitReason tag — a thirteenth variant fails here, not silently"* (line 384 of that file). Check that test's tag list against `WaitReason` in `packages/domain/src/wait.ts` before you commit. Edit only if a variant is missing.
2. **`what-a-pass-shows-today.test.tsx`** is new. It pins history rows and the progress strip, one `it` per #461 row.

## Where #461's rows come from: mirror them, don't import them

#461's rows are `it`s inside `packages/conductor/unit/what-a-pass-writes-today.test.ts` (rows at `:162`–`:1786`). None of them is exported, and they run `once()` with about 1000 lines of setup. `tickets/466/design.md:116` gives the reason they can't be reused. #480's design said to mirror them in domain (`tickets/480/design.md:88`), but `packages/projector/unit/task-view-rebuild.test.ts` numbers its own Hold-tag rows 1–26 and never mirrored #461's. **Nothing reusable exists, so build them here.** For each row, copy the two type sequences the conductor test asserts, `typesOf(theItem)` and `typesOf(theRun)`. Row 1 is at `:182–:200`: `WorkItemClaimed, IssueUpdated, WorkItemLanded, IssueUpdated` on the item, and `StepRequested … RunFinished, RunProducedDiff, RunProposedCompletion …` on the run. Rebuild each sequence as one work item plus one run stream:

- Use the builders in `@lingtai/domain/test/events` (`aRun(...)`'s step methods, `aWait`, `aRoute`, `aRelease`, `aClaim`, `aLanding`, `anIntegrationRefusal`, `aFixRound`, `aFixApplied`, `aFixDeclined`) wherever one exists.
- For any type that has no builder, use `makeStream` from `@lingtai/domain/test/support`. It validates every payload, so a payload that is wrong fails right away.
- Do not add builders to `packages/domain/test/events.ts`. That is a test file, so it is allowed, but it widens the diff into another package.

Rows to cover: 1, 2, 4, 5, 6, 7, 9, 10a, 10b, 11, 12, 13, 13b, 14a–d, 15, 15b, 15c, 16. Rows 3 and 8 don't exist. Rows 15 and 15b write no work-item events, so pin the run-only history for them; if the fixture writes nothing for a row, pin the empty result. Put the row number and the conductor test's line number in a comment on each fixture. That is the only link between the two files, and #461's file is the authority if they ever disagree.

Use the real data shapes from the conductor test's events (step names, actions, `onSha`), not invented ones. A wrong payload still renders a sentence, so a test built on it would pass while pinning nothing real.

## What each row pins, and where in the code

Pin at the **pure functions the page calls**, and route each through a **single helper in the test file**:

- **History**: `historyOf(events)` returns `groupHistory(events, attempts)` (`src/lib/task.ts:1242`) mapped to `{ label, lines: [{ type, actor, summary }] }`. Leave out `at`, `seq` and `raw`, which are clock and log noise, not something a person reads as meaning. `attempts` is `Map([[runStreamId, 1]])`.
- **Strip**: `stripOf(runEvents, plan, landed)` returns `renderToStaticMarkup(<Segs steps={foldProgress(runEvents, plan, landed)?.steps ?? []} at={null} labels />)`. `Segs` is at `src/app/rail.tsx:135` and `foldProgress` at `src/lib/progress.ts:349`. Use `labels` because the task page draws it with labels (`src/app/task/[id]/page.tsx:264`). Pass `landed = true` only for the rows whose item stream has `WorkItemLanded`. `foldProgress`'s comment is the reason: *"Passing it is what turns a point that recorded nothing from `pending` into `never-ran`."* Use one `StepPlan` (`@lingtai/conductor/filter`) for the whole file, matching the steps the fixture runs.

**Why the helpers matter, and the decision that isn't obvious from the ticket:** #484 is likely to move the task page off `foldProgress`/`groupHistory` and onto `stepOutcomesOf`/`routesOf`. If the expected literals sit next to direct calls, #484 has to edit the pin to make it compile. Then the pin no longer proves anything. With the helpers, #484 rewrites two helper bodies and leaves every literal alone. Say this in the file's header comment, the same way `waiting-card.test.tsx`'s header says *"never regenerated after the `src` change"*. For the same reason, don't pin through `foldRun`/`standingOf`/`TaskBody`. The card file's header already excludes those: *"their props are `StandingView`/`RunView`, which are #483's and #484's to rewrite."*

Write the expected values as **inline literals**, not `toMatchSnapshot()`. A snapshot is easy to refresh with `-u` when #484 lands, which is exactly what the ticket is meant to stop. Generate the literals from today's code once, read them to check they make sense, then paste them in.

## Order and checks

1. Commit the card file.
2. Commit the history/strip file once it passes, in batches of rows if it gets long. Each commit is test-only.

Run `HOME=/nonexistent pnpm test`: the card file opens an in-memory sqlite store and should not reach `$HOME`. Then run `pnpm typecheck`, `pnpm lint` and `pnpm fmt:check`. Every one of these files is unit (0060 §1: in-memory sqlite and `renderToStaticMarkup` reach nothing outside the process), so nothing here needs `pnpm test:integration`.

If a row can't be pinned without a `src` change, for example a helper `src` doesn't export, leave that row out. Name it, with the reason, in the commit body.
