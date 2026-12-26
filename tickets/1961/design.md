---
seeds: [attempt]
---

# #1961 — how the change fits together

## 1. The log, and for an attempt that reached `build`, one directory listing, decide whether there is a *Use cases* chip.

The layout has to know two things before any child page renders: whether the chip exists, and whether the bare URL opens on it. A model call, a completed `verify` action and a results directory are three different facts, and only the directory says results exist, so `readAttemptsOnce` asks the disk once per attempt whose log shows a `build` (`resultsExist` in `acceptance-read.ts`: one walk to the run's directory and one listing of its `verify/`, and nothing is read for the others). `readAttempts` is a React `cache`, so the layout, the bare page and the loaders share one read per request.

- **The rule.** An attempt has results when `verify/<round>-<n>/allure-results/` is on disk, or when its log proves results once existed that the retention has since removed: `hasAcceptanceResults(events)` in `packages/domain/src/acceptance-spend.ts` is an acceptance call's `RunSpent`, or a `build` `StepEnded` whose `verify` action refused with use cases (`assessment.acceptance.why` of `red` or `blocked`), or whose own text names use cases (`readEvidenceOfRed` finds a use case line, which is all a spec ticket's refusal carries). A skip (`verification-path`), `no-cases`, a green or environment-failed `verify` are not proof of a directory, and a run of deterministic checks logs no `RunSpent`; so neither is read as a write.
- **Which attempt.** `resultsAttemptOf(runs)` in `tabs.ts`: the newest attempt whose `AttemptView.hasResults` is true. The chip, `/use-cases` and the bare page all name it.
- The two differ from the disk only once a directory has expired: the chip stays and the view says *gone*. The layout does touch the disk: `readAttemptsOnce` lists `verify/` for every attempt that reached `build` and whose log does not already prove results, so those attempts (including ones the page does not show) cost one walk and one listing each. A listing that fails for a reason other than absence keeps the chip, and the Use cases view says what could not be read (`acceptanceProblem`); it is never read as *no results*.
- **What it costs later.** A seed gives a ticket the chip by logging a `verify` action on the build outcome, and the directory by writing files (§6); it appends no `RunSpent`; the chip is the files'.

## 2. The view is one more tab key. `defaultTabOf` returns it.

`TabKey` is `{ attempt: number } | { useCases: number }` (`apps/board/src/lib/tabs.ts`); the number is the attempt whose results the view shows.

- `selectedOf(['use-cases'], fallback, results)` returns `{ useCases: results }`, or null where there are no results.
- `defaultTabOf(standing, runs)` returns the deciding attempt while the ticket is blocked, else `{ useCases }` where `resultsAttemptOf(runs)` names one, else the newest attempt.
- `stepperOf` treats Use cases as *no attempt chosen*, so `chosen`, `prev` and `next` are null; the chip is drawn before *earlier* with `aria-current`.
- **Discussion** names the attempt whose results are shown: `shownAttemptOf` maps `{ useCases: n }` to attempt `n`.
- **Tests.** Every one of these rules is pure: `apps/board/unit/use-cases.test.ts`.

## 3. The loader and the view model

- **One shared read.** Lift the acceptance read out of `loadAttemptTab` (`task.ts:2778-2810`) into a function both loaders call: `acceptanceOf(run, attemptEvents, state)`. The new `loadUseCasesTab(taskId)` works like this:
  - It calls `readAttempts` (cached), applies §1's rule, and makes that one `readAcceptance` call.
  - It never calls `loadAttemptTab`, which also expands prompts, groups history and reads recipes (`task.ts:2740-2765`), and never calls `loadTask`.
  - That meets the 1-second target in the Edges.
  - Both live in `apps/board/src/lib/task.ts`; the page wraps the call in `guarded`, so a failed read is a sentence and not an error page (`tab-view.ts:4-9`).
- **A row's steps are never cut.** A use case draws every step it has: a failure at step 41 is as reachable as one at step 1, in the row and in the lightbox.
- **`AcceptanceCase` gains `steps: AcceptanceStep[]`.** `parseResult` already maps every step, including its `screenshot` (`acceptance-view.ts:182-193`), and then keeps only `failed` and `looks` (`:209-210`). Keep the whole list. `casesOfEvidence` (`acceptance-read.ts`) sets `steps: []` because a gone directory has no steps; `useCaseOf` then draws the one row of `failed`, with the line and what it read, as the block does.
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
- The bare `page.tsx` switches on `defaultTabOf`. On Use cases it draws the same component as `/use-cases`, in place: *"Not a redirect"* (`ticket/[n]/page.tsx` doc comment).

## 5. The build row and the lightbox

- **Build row.** Every attempt keeps the whole `AcceptanceBlock` (`evidence.tsx`): its summary line and each failed use case with its own screenshot and observations, read from that attempt's own results, so an older attempt is read through the stepper as it always was. Only the attempt that Use cases shows (`AttemptTabDetail.resultsAttempt`, `resultsAttemptOf(runs)`) also gets *use cases →*, a link to `/use-cases`; any other attempt has no link, since the link would open another attempt's results.
- **Lightbox.**
  - It is one small `"use client"` island (`use-case-row.tsx`). Its props are plain data: one use case's step rows.
  - Its only value imports are React and `acceptance-view.ts`.
  - Each thumbnail is an `<a href={src}><img loading="lazy"></a>` rendered on the server. The island takes over the click, so the page works without JavaScript.
  - `apps/board/unit/client-graph.test.ts` walks every `'use client'` file's value imports and refuses `node:` and the server packages. It is the unit-level stand-in for the Next build, which only runs after the merge (#230).
- **Colour.** A step's note is drawn in `--held`, never `--fail`: a red step is drawn red by its frame, and a note on any other step is the environment's.

## 6. The seed (`attempt`)

- An optional `results: yes` param in `SEED.md`, read by `e2e/seeds/attempt/results-arg.ts` and threaded through `make.ts`, `taken.ts` and the `run:` and `taken-if:` lines; the shared flag parser is as it was.
- It needs an attempt that reaches build (`--until build` or later, or `--red`): `--until admit`, `prepared` or `implement` is refused, and `taken-if:` says no for it.
- With it, the seed does two things:
  - **Writes files.** Under `{home}/runs/<project>/<runId>/verify/0-1/` it writes `allure-results/` (the three results and their PNGs, copied from `e2e/seeds/attempt/fixture/`) and a `commit` file holding `HEAD`. It builds them beside the directory and renames them into place **before** it appends, so a process that dies while copying leaves neither the directory nor the events.
  - **Logs a `verify` action** on the `build` outcome, in the one append of the attempt's events (accepted, or refused under `--red build`). That is what the log's rule (§1) reads. It appends no `RunSpent`.
- **`taken-if:`** wants the build to have logged a `verify` action exactly when `results` is asked, and every fixture file and the `commit` file on disk, never the directory alone.
- **Watch the homes.** `{home}` is the seed's `E2E_HOME` (`e2e/seeds/lib/seeds.ts`). The board reads `stateDir()` (`apps/board/src/lib/verify-io.ts`). The fixture is visible only where the two are the same directory.
- **Fixture file names** must match `VERIFY_NAME` (`packages/domain/src/verify-files.ts`), or `parseResult`'s `href` returns null and every frame is *not reached*.
- Test the event list and the argument parsing in `e2e/unit/seed-results.test.ts`. A test that writes the directory touches the filesystem, which makes it integration under 0060 §1; the acceptance run witnesses it.

## Checks

Everything above has a unit-level check: `use-cases.test.ts` for the tab rules, the view model and the log's rule, `acceptance-block.test.tsx` for the build row, the `acceptance-read` tests, and `client-graph.test.ts`. None of it needs `pnpm test:integration`. 0118 already describes this design, so no ADR changes.
