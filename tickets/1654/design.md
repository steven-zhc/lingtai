# #1654 design note: the attempt stepper

## Read first: the spec is on `main`, not in this worktree

The ticket cites "ADR 0118 §2 (amended)" and "the style spec". The amendment is commit `39d10b70c` (*"0118: the task page is two columns, an attempt is chosen with a stepper…"*). Running `git merge-base --is-ancestor 39d10b70c HEAD` shows it is **not** an ancestor of this worktree's HEAD. In this worktree, `doc/decisions/0118-a-hold-explains-itself.md:363-371` still says *"The three newest attempts have tabs, and so do the attempt being decided on and the one open"*, and `doc/design/ticket-page-b.html` is not here at all. Read the spec with `git show main:<path>`. Do not merge `main` and do not cherry-pick the commit; #1652's note made the same call (`tickets/1652/design.md:5-12`).

- `git show main:doc/decisions/0118-a-hold-explains-itself.md`: *"one bar reading `← Attempt N of M →`, the attempt's state and its cost and time, and one numbered chip per attempt coloured by its outcome. More than nine attempts fold the oldest into one *earlier* control. With one attempt the bar is one line with no arrows and no chips."*
- `git show main:doc/design/the-board-style.md:168-173`: *"`←` and `→` as small bordered buttons, *Attempt N* in 14px/700 with *of M* in `--fs-2xs` mono `--muted`, the attempt's state in its state colour, then its cost and time in mono `--muted`; at the right, one 26×22px chip per attempt with its number in mono, bordered in its outcome's colour, the chosen one filled."*
- `git show main:doc/design/ticket-page-b.html`:
  - The CSS is at `:41-50`.
  - The bar is at `:115-116`, in this order: `←`, *Attempt 3 of 3*, state, `$2.10 · 9m`, `→` (disabled), then chips `1 2 3` **oldest first**.
  - The single-attempt line is at `:202`. It reads *Attempt 1* with no *of 1*.

No ADR is edited by this ticket, and the shape below does not contradict the amended §2.

## Where it goes

**`apps/board/src/lib/tabs.ts`** is the pure half, and the stepper's rules all live there.
- Delete `NEWEST_TABS` (`:35`) and `visibleAttempts` (`:42-59`).
- In their place, add one function, for example `stepperOf({ attempts, selected })`. It returns:
  - the chosen attempt's index;
  - `prev` and `next` as attempt numbers or null;
  - the chips shown, ascending;
  - the folded ones;
  - the chosen chip when it is among the folded.
- `defaultTabOf` (`:25-32`) needs **no change**. Its Ticket fallback already went in #1653: it returns `null` when there is no run (*"else none: a ticket with no attempt has no record"*, `:16-17`). The ticket's "minus its Ticket fallback" is already true.
- Move the chip's colour rule here too, for the reason under *The colour* below.

**`apps/board/src/app/record-tab-row.tsx`** is still the client component.
- Replace `RecordTabRow` with an `AttemptStepper` in the same `'use client'` file, or in a new `attempt-stepper.tsx` beside it.
- Keep `LegacyFragment` (`:97-116`) as it is. The layout imports both from this file (`layout.tsx:28`).
- Keep `selectedOf` (`:32-36`) and the `useSelectedLayoutSegments()` read (`:50`) unchanged. Its comment is why the work stays on the client: *"The layout does not re-render on a soft navigation, so it cannot know which attempt is open now"* (`:8-12`).

**`layout.tsx:291-308`** builds the props on the server, as it does today.
- Add a worded `time` to each fact: `elapsed(r.durationMs)` from `@/lib/progress:224`, or nothing when `durationMs` is null.
- `cost` and `costTitle` are already worded there (`:299-302`). Word `time` the same way, so no formatter or `Bill` enters the client graph (`record-tab-row.tsx:27`: *"a `Bill` never enters this client graph"*).
- `durationMs` comes from the receipt (`task.ts:1707`), so a running attempt has none. The bar then shows its cost alone, not `—`.
- Drop the `deciding` prop (`:308`); see the fold rule below.
- `fallback` stays `defaultTabOf(task.standing, task.runs)`.

**`apps/board/src/app/globals.css`**:
- Replace `.rtabs`, `.rtab` and `.rearlier*` (`:2285-2316`) with the mock's `.stepper`, `.arr`, `.arr.off` and `.chip` rules.
- Remove `.rtab` from the shared selector at `:163`.
- `.rname` and `.rfact` (`:2334-2350`) go if nothing else uses them. Grep before deleting.
- Per the spec, the stepper is the top edge of `.record` (`:2280-2284`) with no bottom border. Move the border, not the section.

## Decisions the ticket leaves to the design

- **Chips are ascending, oldest at the left; the arrows step by one through the whole list.** This order is the reverse of today's newest-first. The mock draws it this way, and it is the only order in which `←` means "earlier".
  - `prev` and `next` are the neighbours in the full ascending list, including folded attempts. From the oldest chip shown, `←` goes to the newest folded attempt.
  - The arrows step by index in the list, not by `n ± 1`.
- **The fold keeps the nine newest and nothing else.** Ten attempts show chips 2–10 plus *earlier (1)*.
  - Today's rule also kept the `deciding` attempt (`tabs.ts:38-40`). The amended §2 does not, so `deciding` stops being an input.
  - On the bare page the deciding attempt *is* the selection, because `defaultTabOf` picks it, so the chosen-chip exception already covers it.
  - The chosen attempt, when it is folded, is drawn as one extra chip directly after the *earlier* control. That makes ten chips plus *earlier*, and the nine newest do not move.
  - *earlier* stays a `<details>` holding its chips as links, as today (`record-tab-row.tsx:79-85`), because a `<details>` opens without JavaScript.
- **A disabled arrow is a `<span className="arr off" aria-disabled="true">` in the same box as the link**, never a `<Link>` without an `href`. That keeps the bar from shifting. Give both arrows an `aria-label` ("previous attempt" / "next attempt"). Arrows never carry `aria-current`. Keep `scroll={false}` on every `<Link>`, as `:58` has it.
- **One attempt (when it is the chosen one) draws no `<a>` at all**: one line with *Attempt 1*, its state, and cost · time. The test asserts the markup contains no `<a`.
- **An `attempt/<k>` with no such attempt**, i.e. `selectedOf` returns a key not in the list:
  - no chip is current;
  - both arrows are disabled;
  - the label and state are omitted;
  - the chips are drawn even when there is only one attempt, so the person has a way to a real attempt.
  - The child page already says the attempt is missing (`tab-view.ts:10`, `TabRead`'s `missing`).
- **Live updates for a running attempt:** the stepper takes its facts as props from the layout, exactly as the tab row does. Whatever re-renders the tab row's outcome today re-renders the stepper, and nothing is added for it.

## The colour, and the trap in it

The current pill colour rule is `outcomeClass` in `attempt-tab.tsx:37-41`:
- `failed` → `fail`
- `finished` → `pass`
- everything else → `hold`

That gives a running attempt `hold`. The ticket wants the running state's colour, which is `.pill.run` (`globals.css:712`, `var(--accent)`).

- **Do not import `outcomeClass` into the client component.** `attempt-tab.tsx` imports `@lingtai/conductor/queue`, `@/lib/recipe`'s `readRecipe` and `./run-log.tsx` (`:1-21`). Pulling those into a `'use client'` graph is the #230 failure. `tsc` does not see it, and neither does `pnpm test`; only `apps/release/integration/build.test.ts` does, after the merge.
- **Do this instead.** Put a chip-class function in `lib/tabs.ts`:
  - `failed` → `fail`
  - `finished` → `pass`
  - `running` and `claimed` → `run`
  - otherwise → `hold`
- Leave `outcomeClass` and the attempt's own pill alone. The attempt's content is #1655.
- The unit-level stand-in for the build check is that the stepper's file imports only `next/link`, `next/navigation`, `react`, `@/lib/paths` and `@/lib/tabs`. The tab row already imports all of these from the client (`record-tab-row.tsx:14-19`).
- The bar's state word is `outcome.state` itself, in the same colour class.

## Tests

- `apps/board/unit/tabs.test.ts:26-53` (*"which attempts get a tab of their own"*) is rewritten against the new function:
  - nine shown, none folded;
  - ten fold attempt 1;
  - a folded selection comes back as the extra chip;
  - `prev` / `next` at both ends and across the fold.
- The *"the tab row"* block in `apps/board/unit/attempt-tab-order.test.tsx:117-153` is rewritten as *"the stepper"*. It keeps the `renderToStaticMarkup` approach it already uses. The router hook returns null there, so `fallback` stands in for the selection, as the existing `:130` case relies on. It covers:
  - each chip's `href` and class;
  - exactly one `aria-current="page"`, on the chosen chip;
  - both arrows' `href`s, plus a disabled `span` at each end;
  - no `<a` for one attempt;
  - ten attempts produce *earlier* holding attempt 1.
- Every check here is unit-level, so `pnpm typecheck` and `HOME=/nonexistent pnpm test` cover the ticket. The one thing out of reach is the client-graph build check above.

## Not this ticket

- The attempt's own summary line, steps and record row under the stepper (#1655).
- Keyboard ← →.
- The `doc/` copies of 0118 and the style spec, which reach `steven-zhc/studio` on their own.
