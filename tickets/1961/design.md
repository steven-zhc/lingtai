---
seeds: [attempt]
---

# #1961 — how the change fits together

## 1. The log decides whether there is a *Use cases* chip. The disk does not.

The layout has to know two things before any child page renders: whether the chip exists, and whether the bare URL opens on it. It cannot read the disk to find out. `readAcceptance` is *"called by `loadAttemptTab` and by no other loader, so the layout's `loadTask` never reads the disk per attempt (0118 §2: only the chosen attempt is sent)"* (`apps/board/src/lib/acceptance-read.ts:25-27`). So answer both questions from the attempts' own events, which the layout already holds. `loadTask` destructures `streams` from `readAttempts` (`apps/board/src/lib/task.ts:2471`). `readAttempts` is a React `cache` (`task.ts:2231`), so the layout, the bare page and the new loader all share one read per request.

- **The rule.** An attempt *has results* when `lastAcceptanceRound(stream) !== null`. That function returns *"the highest round the log shows an acceptance call for, or null: the proof a directory once existed"* (`packages/domain/src/acceptance-spend.ts:21-22`). The verify action records a `RunSpent` with `for._tag: 'Acceptance'` and `round` for every acceptance call (`packages/actions/src/action.ts:1383-1392`). The ticket's *"newest attempt with a `verify/` directory"* becomes *the newest attempt whose log shows an acceptance round*. The two differ only once a directory has expired. In that case the chip stays and the view says *gone*, which is the Edges rule. A directory that has disappeared cannot make the chip vanish, and the layout never touches the disk.
- **Where the code goes.** Write a pure `useCasesAttemptOf(attempts: {attempt: number; acceptanceRound: number | null}[]): number | null` in `acceptance-view.ts`. The caller computes `acceptanceRound` with `lastAcceptanceRound`. Do not import `@lingtai/domain` into `acceptance-view.ts`: that file is *"type-only towards `task.ts` and imports nothing server-side, so `evidence.tsx` (`'use client'`) can import its types"* (`acceptance-view.ts:2-3`), and the lightbox will import it too.
- **What it costs later.** The seed has to append those events as well as write the directory (§6). Without them a seeded directory shows no chip.

## 2. The view is a different kind of selection from an attempt. `defaultTabOf` stays as it is.

Today `TabKey` is `{ attempt: number }` (`apps/board/src/lib/tabs.ts:9`), and `selectedOf` reads the router's segments into one (`tabs.ts:101`). Add the new selection next to it rather than inside it:

- `type RecordView = TabKey | { useCases: number }`. The number is the attempt whose results the view shows.
- `selectedOf(['use-cases'], …)` returns that view.
- Add a new `defaultViewOf(standing, runs, useCasesAttempt)`:
  - It returns `defaultTabOf(...)` (`tabs.ts:24`) while `standing.state === 'blocked' && standing.deciding !== null`, or when `useCasesAttempt` is null.
  - Otherwise it returns `{ useCases: useCasesAttempt }`.
  - Leave `defaultTabOf` and its tests alone. The Done-when line *"else `defaultTabOf`"* is then literally true.
- Change `stepperOf` to treat the Use cases view as *no attempt chosen*, so `chosen`, `prev` and `next` are null. The stepper draws the *Use cases* chip first, with `aria-current`.
- The layout passes `defaultViewOf` in both places that now pass `defaultTabOf(task.standing, task.runs)` (`apps/board/src/app/p/[project]/ticket/[n]/layout.tsx:292`, `:307`).
- **Discussion.** It names *"the attempt the stepper shows"* (0118, *Discussion is the right column's last block*), and `DeferredStanding` takes the same `fallback` (`layout.tsx:292`). On Use cases, Discussion names the attempt whose results are shown, which is why the view carries that attempt's number. Update `discussion.tsx` to map `{ useCases: n }` to attempt `n`.
- **Tests.** Every one of these rules is pure. Test them in `apps/board/unit/tabs.test.ts` next to the existing ones.

## 3. The loader and the view model

- **One shared read.** Lift the acceptance read out of `loadAttemptTab` (`task.ts:2778-2810`) into a function both loaders call: `readAttemptAcceptance(run, attemptEvents, state)`. The new `loadUseCases(taskId)` works like this:
  - It calls `readAttempts` (cached), applies §1's rule, and makes that one `readAcceptance` call.
  - It never calls `loadAttemptTab`, which also expands prompts, groups history and reads recipes (`task.ts:2740-2765`), and never calls `loadTask`.
  - That meets the 1-second target in the Edges.
  - Put it next to `loadDefaultTab` in `apps/board/src/app/tab-view.ts` and wrap it in `guarded`, so a failed read is a sentence and not an error page (`tab-view.ts:4-9`).
- **`AcceptanceCase` gains `steps: AcceptanceStep[]`.** `parseResult` already maps every step, including its `screenshot` (`acceptance-view.ts:182-193`), and then keeps only `failed` and `looks` (`:209-210`). Keep the whole list. `casesOfEvidence` (`acceptance-read.ts:121`) sets `steps: []` because a gone directory has no steps, and the view draws the failed-step line from `failed` as the block does.
- **Step kind** comes from the name's prefix, `given:`/`do:`/`check:`/`look:`. `parseResult` already reads `name.startsWith('check:')` this way (`:205`). A `given:` is never drawn as an `<img>`, whatever its `screenshot` field says.
- **Everything the page draws is pure and lives in `acceptance-view.ts`:**
  - each step as a frame or a label, and its caption;
  - the *not reached* frames;
  - the red step's *got …*;
  - the `stale`, `gone` and `earlierRed` lines;
  - the facts line (*attempt N · round R · on sha*);
  - the lightbox's next and previous index within one use case.

  The components only lay these out.

## 4. Routes

- Add a `use-cases/page.tsx` under `ticket/[n]/`.
- Add a `use-cases/page.tsx` in `@whole` and in `@events` that re-exports the slot's own `page.tsx`, as `@whole/attempt/[k]/page.tsx` does (*"so a soft navigation to an attempt leaves no stale slot (#1653)"*). Do not rely on `default.tsx`. It `return null`s (`@whole/default.tsx`), which would drop the `?whole=1` panel on a hard load of `/use-cases`.
- The bare `page.tsx` switches on `defaultViewOf`. On Use cases it draws the same component as `/use-cases`, in place: *"Not a redirect"* (`ticket/[n]/page.tsx` doc comment).

## 5. The build row and the lightbox

- **Build row.** Only the attempt that Use cases shows gets the one-line summary with a link to `/use-cases`.
  - Every other attempt keeps `AcceptanceBlock` (`evidence.tsx:275`) as it is today, apart from the zip label. Use cases cannot show an older attempt, and the ticket says older attempts are *"read through the stepper, as now"*.
  - `AttemptTabDetail` therefore needs to know whether its attempt is the one Use cases shows. Compute that in `loadAttemptTab` from the streams it already has.
  - Relabel the zip link (`acceptance-block.tsx:96-99`) to *export allure-results.zip* everywhere.
- **Lightbox.**
  - It is one small `"use client"` island. Its props are plain data: a list of `{ src, caption }` per use case and the index that was opened.
  - Its only value imports are React and `acceptance-view.ts`.
  - Each thumbnail is an `<a href={src}><img loading="lazy"></a>` rendered on the server. The island takes over the click, so the page works without JavaScript.
  - `apps/board/unit/client-graph.test.ts` walks every `'use client'` file's value imports and refuses `node:` and the server packages. It is the unit-level stand-in for the Next build, which only runs after the merge (#230). If that test is green and the island imports nothing else, the claim holds before the merge.

## 6. The seed (`attempt`)

- Add an optional `results` param to `SEED.md`. It is threaded through `make.ts`, `taken.ts` and `attemptArgs` the same way `evidence` is, and through the `run:` and `taken-if:` lines.
- Only with `--red build` or `--until build` (or later), the seed does two things:
  - **Writes files.** Under `{home}/runs/<project>/<runId>/verify/0-1/` it writes `allure-results/` (three `*-result.json` files and their PNGs, copied from `e2e/seeds/attempt/fixture/`) and a `commit` file holding `HEAD` (`e2e/seeds/lib/attempt.ts:18`).
  - **Appends events.** In the same append as the steps, it adds one `RunSpent` per use case with `for: { _tag: 'Acceptance', step: 'build', round: 0, … }`. `RunSpent` is allowed at `build` (`packages/domain/src/events.ts:3780`).
- **Why each piece is needed:**
  - Round `0` matches the steps the seed writes (`attempt.ts:109-110`).
  - Without `commit` the results read as stale.
  - Without the `RunSpent` events there is no chip (§1).
- **Watch the homes.** `{home}` is the seed's `E2E_HOME` (`e2e/seeds/lib/seeds.ts:311-316`). The board reads `stateDir()` (`apps/board/src/lib/verify-io.ts:9`). The fixture is visible only where the two are the same directory. `taken-if:` should check the directory exists as well as the events.
- **Fixture file names** must match `VERIFY_NAME` (`packages/domain/src/verify-files.ts:14`), or `parseResult`'s `href` returns null and every frame is *not reached*.
- **Fixture content.** The red use case at a `check:` records a step `statusDetails.message` for the *got …* caption. The seed-failure use case has a failed `given:` step followed by skipped steps.
- Test the new param in `e2e/unit/seeds.test.ts`. A test that writes the directory touches the filesystem, which makes it integration under 0060 §1. Give the unit half the argument parsing and the event list, and leave the directory write to the acceptance run.

## Checks

Everything above has a unit-level check: `tabs.test.ts`, a new `acceptance-view` test for the view model and `useCasesAttemptOf`, the existing `acceptance-read` tests extended for `steps`, and `client-graph.test.ts`. None of it needs `pnpm test:integration`. 0118 already describes this design, so no ADR changes.
