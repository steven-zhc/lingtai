The design note for #1856 follows. The most important finding, from reading the code (I could not run the e2e environment): the element that stays busy is most likely the hidden ⌘K palette dialog on every page, not `place-line.tsx`'s placeholder.

---

# #1856 — design note

## Which region stays busy: probably not the one the ticket names

The ticket points at `place-line.tsx`'s pending placeholder. That placeholder cannot be what fails `/p/demo/pr`:

- **It appears in one place only.** `pendingAfter` is passed at a single site, the ticket layout's `Deferred` fallback (`apps/board/src/app/p/[project]/ticket/[n]/layout.tsx:238-247`). The views it waits on come from `placeViewsOf(project0).catch(() => viewsFor(project0, { waiting: null }))` (`layout.tsx:364`). That promise always resolves.
- **`/p/demo/pr` never streams the place line.** It gets `views` from inside its `await Promise.all([... placeViewsOf(name) ...])` (`apps/board/src/app/p/[project]/pr/page.tsx:73-84`). So no `pendingAfter` is ever drawn on that page.

The candidate that fits both symptoms is the ⌘K palette:

- It is mounted on every page: `<Palette />` at `apps/board/src/app/layout.tsx:81`.
- Its state starts as `useState<Index | 'pending' | null>('pending')` (`palette.tsx:127`).
- `PaletteView` draws `{index === 'pending' ? <Skeleton shape="lines" count={3} /> : null}` (`palette.tsx:80`), and `Skeleton` is `<div className="skeleton" aria-busy="true">` (`skeleton.tsx:24`).
- That view is rendered inside the closed `<dialog>` (`palette.tsx:267-268`). Nothing fetches until `open()` calls `fetch('/api/search', …)` (`palette.tsx:146`), and `onClose` puts it back with `setIndex('pending')` (`palette.tsx:224`).
- `settle` counts `page.locator('[aria-busy="true"]').count()` (`packages/verify/src/playwright.ts:113`). Playwright's count includes hidden elements, so a closed dialog's skeleton is counted.

So every board page carries one `aria-busy` element that only resolves after someone presses ⌘K. That would explain "one busy placeholder", `/p/demo/pr`, and the opened ticket tab in #1821 line 26. It also explains why the ⌘K case in #1846 settled: the palette was open there.

It is not specific to e2e, and I could not see it fail. Two things settle it:

1. The first run on the new `settle`: its note names the element as `skeleton` inside `dialog.palette`.
2. A unit test that renders `<Palette />` without opening it and finds no `[aria-busy="true"]`.

The PR description names whichever element the run's note names. If the implementing agent finds a different element on `/p/demo/pr`, the other candidates on that page are:
- the footer's `Skeleton` while `/api/footer` is pending (`footer-fetched.tsx:41`);
- `PrBoardSkeleton`'s five `Skeleton shape="card"` while `loadPrBoard` is pending (`pr-columns.tsx:159`, `pr/page.tsx:112`).

## Fix on the board side

Give the palette a fourth state, `'closed'`, separate from `'pending'`:
- It starts `'closed'`, and `onClose` resets it to `'closed'`.
- `open()` sets `'pending'` before its fetch.
- `PaletteView` draws the skeleton only for `'pending'`. `'closed'` draws no skeleton and no problems.

This keeps what #1846 waits for: after ⌘K the skeleton is busy until `/api/search` answers. Ticket pages and real boards look the same, because a closed dialog shows nothing either way.

Keep the change inside `palette.tsx`. Its header says it imports types, `./skeleton`, `@/lib/remember` and `@/lib/search` only (#230), and `unit/palette.test.tsx` enforces that. Add the closed-palette assertion there.

Leave `place-line.tsx` alone unless the run's note names it.

## `settle` returns its note; it does not fail

- **Return type.** `settle` becomes `Effect<string | null, PageError>`. It returns `null` when the page settled clean, and the note when it stopped at the bound on a stable snapshot with only busy elements left.
- **What still fails.** Only the case where content kept changing at the bound. The current `why` already tells the two cases apart (`playwright.ts:100-105`): the last iteration either saw `now === last` or did not. Return on the first and fail on the second.
- **Busy count that fails** (`busy < 0`, `playwright.ts:98`) counts as busy at the bound. The note says the busy elements could not be counted.
- **Port change.** To put a role or class in the note, `Settling.busy()` (`playwright.ts:79-83`) returns `Promise<readonly string[]>`: one label per busy element, where the element count is the array length. `settlingOf` builds it with a single `page.locator('[aria-busy="true"]').evaluateAll(...)`. Each label is `role` if the element has one, else `tag.firstClass`, plus the nearest `dialog`/`[role=dialog]` or landmark ancestor when there is one. That ancestor is what turns `div.skeleton` into something a reader can find.
- **Note text.** `still aria-busy: <n> element(s) (<labels, first three>)`.
- **Visibility.** Keep counting hidden elements. Changing to `:visible` is a timing change to `settle`, which the ticket puts out of scope. The palette fix removes the hidden one that mattered.

### Unit tests

The four tests in `packages/verify/unit/settle.test.ts` move to the array port:

- **Busy clears within the bound:** succeeds with `null` after the empty array (the existing "waits while…" test).
- **Busy holds at the bound:** succeeds with the note naming the labels, after 40 snapshots. This replaces "fails at the bound…when still busy".
- **Content keeps changing:** still fails, `unsettled: true`.
- **Count fails:** two tests.
  - Fails once, then the page is clear: still `null` (the existing test).
  - Fails every time: succeeds with the could-not-count note, never `null`.

No browser is involved.

## How the note reaches the step's result

- **Port.** `Page.goto` and `Page.act` (`ports.ts:137`, `ports.ts:153`) return `Effect<string | null, PageError>`, and the Playwright adapter passes `settle`'s value through (`playwright.ts:151-156`, `:169-190`).
- **Runner.** At `run.ts:433-436`, an `open` with a note becomes `{ status: 'passed', message: note }`. The seed's note already does exactly this at `run.ts:425`. The tab and act paths (`run.ts:471-473`, `:499-500`) do the same.
- **Where it lands.** `StepOutcome.message`, which already reaches the run's machine output (`apps/cli/src/verify-machine.ts:89`) and Allure (`packages/verify/src/allure.ts:42`). That is "the step's result line".
- **Where it does not land.** The human per-case table (`apps/cli/src/verify.ts:776`) and `evidenceOfRed` (`packages/domain/src/verify-evidence.ts:108`, which lists only failed and broken steps) do not show a passed step's message. Do not widen either; the ticket asks for the step's result.
- **Unchanged.** The `unsettled` branch at `run.ts:439` stays, for content that kept changing.
- **Fakes to update.** `unit/run.test.ts:40,60` and `unit/translation.test.ts:228,233` return `Effect.void`, which still type-checks against `string | null` only if they return `null`. Make them `Effect.succeed(null)`. Add a `run.test.ts` case: a `goto` that answers a note gives a passed step whose message is that note.

## What nothing can verify before the merge

`settle`'s behaviour is covered by unit tests. Two claims are not:
- that the palette was the element that stayed busy;
- that `/p/demo/pr` now opens clean in e2e.

Both depend on a real browser against `pnpm e2e:start`, and neither `pnpm test` nor this ticket's own acceptance can show them: the acceptance runs on the daemon's old `settle`. What stands in:
- `palette.test.tsx`: a closed palette has no `aria-busy` element, and an opened one with a pending fetch has one;
- `settle.test.ts`: the four cases above.

The run after the operator restarts the daemon is what confirms them, and its notes should show no `still aria-busy` on an `open`.
