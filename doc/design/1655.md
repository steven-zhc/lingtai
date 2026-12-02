# #1655: design note

## Where it goes

- **`AttemptTab`** (`apps/board/src/app/attempt-tab.tsx:68-249`) stays a server component and builds the new order. The ticket's line numbers are out of date: the five sections are now `:149-246`.
- **`Evidence`** (`evidence.tsx:100-134`) becomes the step rows. It stays in `evidence.tsx`.
- **`RunLog`** (`run-log.tsx:279-331`) gives up its own `<details>`.
- **`loadAttemptTab`** (`lib/task.ts:2716`) gains one field for the *why* clause.
- **`AttemptRecord`** (`record-row.tsx`, new, `'use client'`, imports only `react`) is the row and its one open body.
- **Both pages** that render `AttemptTab` still pass `recipeOpen` (`?recipe=1`, #1653); `AttemptTab` reads it as *open the Recipe entry at first paint*. Nothing else about the record is in the URL.

## The decision: a record entry is client state, not a URL

*This attempt's record* is one row of five entries, each a `<button type="button">` with `aria-expanded`. One is open at a time, held in `useState` in `AttemptRecord`; pressing the open one closes it. **No `?record=` parameter exists, and no page reads one.** The only link into an entry is the old `?recipe=1`, which `AttemptTab`'s `recipeOpen` prop turns into the Recipe entry open at first paint (`proxy.ts:31` still sends old `/sandbox` links there). A landed attempt's run log *"is not a link"*: it is plain text, not a button.

- **Draw only the open body.** `AttemptTab` builds every body as an element and hands them all to `AttemptRecord`, which renders only the open one. An element nobody renders runs nothing, so *read when opened* is structural:
  - `RunDiff` is mounted only under Changes. Its button stays the only caller of `loadDiff`.
  - The log is tailed only while Run log is open.
  - Prompt, Recipe and Events are already in `detail` (`task.ts:2664-2688`); they are not loaders.
- **First paint.** `open` (a seam for tests and for a page that wants to link to an entry) or `recipeOpen`, else a running attempt's Run log, else none.
- **A run going live.** `openWhen` opens Run log once if the attempt starts running after mount; nothing but the reader closes it.
- **Retire the stale comment.** `attempt-tab.tsx`'s *"Reading them only when opened is a later ticket"* is this ticket.

### The run log entry

`RunLog`'s comment (`attempt-tab.tsx:224-226`) says *"a second [`<details>`] around it would close under the reader when a run ends"*. With no `<details>` at all, that problem goes away.

- `RunLog` is now only a body that follows while it is mounted: `useLogTail(runId, true)`. The latch only made sense for a `<details>`.
- `RunLog` has no other caller in `src` (only `attempt-tab.tsx:18,227`). Confirm with grep before deleting it.

The entry has three special cases:
- **Followed above** (`followed`, `attempt-tab.tsx:84-86`): the entry is plain text saying it is followed above, not a button. Today it is left out; keep all five entries so the row does not change shape.
- **Running, not followed, nothing chosen:** opens Run log. This keeps #132's rule that the run happening right now opens itself (`run-log.tsx:18-23`).
- **Landed** (`run.landing !== null`, which `task.ts:312` sets only on the landing attempt): plain text *removed at landing*. Other attempts of a landed or closed ticket keep the button. Their `gone` state already says why (`run-log.tsx:319-323`).

## Which step row is open: `stoppedAtOf`, not "the failed one"

`run.steps` holds one verdict per **action** (`step:action`, `task.ts:1666-1683`), for the **whole attempt**. `refusalOn`'s comment (`task.ts:776-781`) warns: *"a `failed` from an earlier round of the same pass is still in `run.gates` — about a commit that is no longer the head."* So opening every `failed` row would open stale ones.

- **Choosing the open row.** `stoppedAtOf` (`lib/attempt-why.ts`) applies `refusalOn`'s ranking: never-ran, then did-not-finish, then asked, then failed. **Within a rank a verdict about the current head beats a stale one, and position only breaks a tie**: `run.steps` is in the order each action was first recorded, so a build that fails in a later round sits before the review refusal it superseded.
- **What a row is.** A row is one step: the verdicts grouped by their prefix before `:`.
- **Chips.** They come from `run.progress.steps[i].actions` (name and state, `progress.ts:149-169`). There are no chips when `run.progress === null || run.progress.planKnown === false`. That covers the ticket's attempt from before recipes were recorded.
- **The one line.** Fresh verdicts speak for a step; an action the latest round did not reach keeps an earlier verdict, which is drawn beneath the row labelled *about an earlier commit* and never in the line. The line is the findings count, else the last line of a refusing action's evidence, plus *about an earlier commit* only when every verdict of the step is stale.
- **Silent steps.** Every step with no evidence and no findings is listed on one line, in pass order, with its state word. A step running now (the `${step}:` entry, `task.ts:1684-1693`) counts as silent unless it has said something.
- **What the open row shows.** It opens to the findings and evidence as today, including the backlog note for a minor on a passing step (`evidence.tsx:121-126`).

**Hold this line:** `evidence.tsx` is `'use client'` (`:1`) and `task.ts` is server code. `StepRows` takes the verdicts and `run.progress` as plain props and imports only types; `stoppedAtOf` lives in `lib/attempt-why.ts`, which imports only a type from `task.ts`. A server-only import reaching a client graph is caught only by `apps/release/integration/build.test.ts`, after the merge (#230); `tsc` cannot see it.

## The one line and *why it exists*

- **Merged line.** `asum` (`:97-113`) and `ameta` (`:118-122`) become one line, with `title={run.runId}` kept on it.
  - The outcome is followed by *at review*, the step coming from `stoppedAtOf(run.steps)`.
  - Base → head and the branch join it.
- **The date.** The ticket's list leaves out the date, which `:108-112` keeps for #102. Put `run.at` and the relative age in the time figure's `title` rather than dropping it.
- **The landing line.** `LandingLineView` (`:123`) stays directly under the line.
- **The *why* clause.** `AttemptTabDetail` gains `previous?: PreviousAttempt | null` (attempt number, outcome, the step it stopped at), filled in `loadAttemptTab` from `runs[n - 2]`; `whyOf` words it.
  - It is `null` for attempt 1, which means no clause.
  - `finished` is the agent's exit, not a verdict on the gates: a previous attempt that finished and was then stopped says *finished, then stopped at review*, so the refusal that caused the restart is never dropped.
  - It is a pure reduce of the log. Whether a later attempt was really started by a person's *new attempt* is a `WaitResolved{StartNewAttempt}` on the ticket stream. Do not infer that from the outcome.
- **The deciding reasoning.** It stays as it is (`:140-147`), after the silent-steps line.

## ADR

0118 §2 (`doc/decisions/0118-a-hold-explains-itself.md:371-377`) still says *"one summary line (its outcome, turns, time, cost, the size of its diff and its date)… then **Changes**, **Prompt**, **Recipe**, **Run log** and **Events**, each closed."* This change contradicts that text, so the bullet has to change in this change.

The pass's general rule is a superseding file. This repository's rule for `doc/decisions/` from 0100 is the opposite: *"A decision that changes is an edit to its topic's ADR, not a new file beside it"* (CLAUDE.md). Edit the bullet in place. The append-only rule covers `decisions-archive/`.

## Tests

The unit project has no DOM. `discussion-live.test.tsx:17-18`: *"There is no DOM here and no `EventSource`"*. So everything below uses `renderToStaticMarkup`.

1. **Order test** (`attempt-tab-order.test.tsx`, rewritten): one line, `areview`, rail, step rows, silent line, then the record row. None is open: no `open=""` and no `aria-expanded="true"`.
2. **Refusing row**: exactly one `open=""`, on the step the attempt stopped at; no chips when `planKnown` is false; only the silent line when nothing said anything.
3. **Loaders** (`record-row.test.tsx`): `actions.ts` is mocked with `loadDiff: vi.fn()` and the run-log body is a spy. With nothing open neither runs; a running attempt mounts the log once; `loadDiff` is never called by rendering. The press inside `RunDiff` is unchanged code, and `useLogTail`'s `EventSource` lives in an effect a browser test after the merge would watch.
4. **Edge lines**: landed says *removed at landing* and is not a button; `open="recipe"` opens Recipe.
5. **Freshness and provenance**: a fresh build failure after a stale review refusal stops at build; a step whose fresh action failed is not summarised by a stale action's output; a previous attempt that finished and was then stopped names where.
