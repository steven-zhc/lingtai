# #1656: shape

## Where it goes

Three files change: `apps/board/src/lib/tabs.ts`, `apps/board/src/app/discussion.tsx`, and one prop in `apps/board/src/app/p/[project]/ticket/[n]/layout.tsx`. Two test files change: `unit/tabs.test.ts` and `unit/discussion.test.ts`. Nothing changes in `actions.ts`, the domain schema or the daemon.

### 1. Move the stepper's selection rule into `lib/tabs.ts`, so Discussion uses the same one

`selectedOf` is a private function at `apps/board/src/app/record-tab-row.tsx:31-35`. It reads `['attempt', n]` and falls back to `fallback` otherwise. The stepper then decides what it shows with `stepperOf(...).chosen`, which is *"the chosen attempt, or null when none is chosen or the one named does not exist"* (`lib/tabs.ts:39`).

Move `selectedOf` into `lib/tabs.ts` and export it. Add one pure function beside it:

`shownAttemptOf(segments, attempts: readonly number[], fallback: TabKey | null): number | null` = `stepperOf({ attempts, selected: selectedOf(segments, fallback) }).chosen`.

`AttemptStepper` imports `selectedOf` from there and otherwise does not change. `lib/tabs.ts` is the right home because its header says *"No React and no reads, so the layout, the pages and the stepper share one implementation of each rule"* (`lib/tabs.ts:1-6`). If Discussion had its own copy of the segment parsing, the two would drift apart.

**Use `chosen`, not the raw segment.** `/attempt/99` on a ticket with 3 attempts goes to `attempt/[k]/page.tsx`. That page calls `notFound()` only after `loadAttemptTab` answers `missing` (`page.tsx:35`), so the layout and Discussion may still render around it. In that case the stepper highlights nothing. Discussion must then send `null` and say "ask about this ticket…", not 99. 0118 §2, as `discussion.tsx:436-437` quotes it: *"naming only an attempt that exists"*.

### 2. Discussion reads the URL itself

In `Discussion` (`discussion.tsx:470`), call `useSelectedLayoutSegments()` in the component body, the same call `record-tab-row.tsx:48` makes. Discussion is rendered under the same `[n]` layout as the stepper (`standing.tsx:1480`, reached only through `DeferredStanding` at `layout.tsx:265`), so the default `'children'` key sees the same child segment. The `@whole` and `@events` slots are not read.

Outside a router, Next's hook returns `null` (`next/dist/client/components/navigation.js:197-199`: `if (!context) return null;`). `selectedOf` already treats `null` as "use the fallback". So the existing render tests (`unit/meter.test.tsx`, `unit/discussion-live.test.tsx`, `unit/add-to-resolution.test.tsx`) need no `next/navigation` mock. If one is wanted, `unit/task-layout-spans.test.ts:50-53` shows the pattern.

### 3. New props: the fallback and the attempt list, computed on the server

Discussion needs two things the URL cannot give it: the default attempt and which attempts exist.

- **Fallback:** the layout already computes `defaultTabOf(task.standing, task.runs)` for the stepper at `layout.tsx:305`.
- **Attempt list:** `task.runs.map((r) => r.attempt)`.

Pass both into `DeferredStanding` beside `record` (for example `attemptsShown: number[]` and `fallback: TabKey | null` on `StandingProps`). `Standing` passes them to `<Discussion>` at `standing.tsx:1480-1491`.

This does not break the ticket's *"not by threading a prop through the layout"*. That rule is about the *segment*, which the server-side layout cannot know because *"The layout does not re-render on a soft navigation"* (`record-tab-row.tsx:7-8`). The fallback and the list are server facts that do not change on a soft navigation.

Remove the `attempt` prop. Its docstring, *"The attempt a new question is about — the newest one, or null"* (`discussion.tsx:487`), is exactly the claim this ticket makes false. Keep `attempts`: `askPlaceholder` no longer needs it, but nothing is gained by removing it.

### 4. What is sent

`discussion.tsx:643-648` becomes `attempt: questionAttempt(open, shown)` (an open chat's own attempt, null included, else `shown`), where `shown` is `shownAttemptOf(...)`. A chat open on null means the whole ticket and stays null; `??` would wrongly replace it.

The in-flight edge needs no code. `ask` builds the argument object synchronously when Ask is clicked, before `startTransition` (`discussion.tsx:640-649`). A stepper move after the click cannot reach a request that has already been sent.

### 5. The placeholder and the note

**The decision the ticket leaves implicit: `askPlaceholder`'s state sentences go away.** Each one names an attempt in a sentence about the *ticket's* state (`discussion.tsx:452-466`). With the stepper on attempt 2 of a running ticket, *"what is Attempt 2 doing now?"* would be false. The queued sentence, *"what will Attempt N+1 change first?"*, names an attempt the question is not about.

The function becomes:

- `ask about attempt ${n}…` when `n` is non-null;
- `ask about this ticket…` when `n` is null. This covers no attempts at all (the ticket's Edges) and an attempt number that does not exist (§1).

Its input is just `n` (`questionAttempt` does not apply here, because the placeholder only shows when `open === null`, `discussion.tsx:870`). With a chat open, the placeholder stays `ask a follow-up`.

Rewrite the `askPlaceholder` block in `unit/discussion.test.ts:193-215` to match. Those assertions describe what the ticket removes, so changing them is not loosening a test.

Leave `state` on the component: it still decides `pri` (`discussion.tsx:534`).

Show *follows the stepper* as a small line under the textarea, only when `open === null` and `shown !== null`. In those cases the next question follows the stepper. With a chat open it does not, and the line would be false. With no attempt there is nothing to follow. Use an existing muted text class from the `.chat` styles; no new CSS rule is needed.

## The test the ticket asks for

`unit/tabs.test.ts` already imports `defaultTabOf` and `stepperOf` (`unit/tabs.test.ts:4`). Add cases for `shownAttemptOf`:

- `['attempt', '2']` with attempts `[1, 2, 3]` → 2;
- `[]` with fallback `defaultTabOf(...)` → that attempt;
- `null` segments → the fallback;
- `['attempt', '9']` with attempts `[1, 2, 3]` → `null`.

The *chat open on 3 wins* case is `questionAttempt(open, shown)`. Either pull it into a small exported pure function in `discussion.tsx` and test it in `unit/discussion.test.ts`, or render `Discussion` with an open chat on attempt 3 and `vi.mock('next/navigation')` returning `['attempt', '2']`, then assert what the mocked `askDiscussion` receives. The pure function is cheaper and is enough.

Everything here is unit-level. No part of this needs `pnpm test:integration`. The Next build (`apps/release/integration/build.test.ts`) is the only check that would see a server-only import reaching this `'use client'` graph, and it runs after the merge. `lib/tabs.ts` imports nothing, so moving `selectedOf` there adds no new import to that graph.

## Not touched

- `askDiscussion`, `DiscussionRequested`, and the `attempt: number | null` schema (`packages/domain/src/control.ts:133-139`).
- The compact entry's *"ask about this decision"* (`discussion.tsx:657`).

No accepted ADR is contradicted: 0118 §2 is the rule this change follows.
