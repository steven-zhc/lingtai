# #1651: design note

## Two things the ticket asks for that are not on disk yet

The ticket's Fix reads everything from `allure-results/`. Two of the facts it wants to show are not written there today. That makes a change to the writer part of this ticket.

- **No line numbers.** A step is written with `name: s.name`, the script line as text, and nothing else that locates it (`packages/verify/src/allure.ts:36-58`). The use case is written with `parameters: []` (`allure.ts:72`). `StepOutcome.line` and `UseCaseOutcome.line` exist in memory (`packages/verify/src/result.ts`) but are never written. The machine keeps them only in its own `readOf` (`apps/cli/src/verify-machine.ts:67-80`), which builds from the outcome and never parses a file.
- **No element.** A failed `check:` says only `` `got "${actual}", want ${step.op} "${step.expected}"` `` (`packages/verify/src/run.ts:417`). The model answers *"the ref of the element you read it from"* (`run.ts:51`). That ref is checked against the snapshot (`run.ts:398-413`) and then thrown away. The mock's `p.pr-end` is a CSS selector, and Lingtai never has one. What it does have is the snapshot's line for the ref: role and accessible name.

**Decision: write both, as Allure parameters.**
- In `toAllure`, give every step `parameters: [{ name: 'line', value }]`, and give the use case its own `line`.
- Add `readFrom?: string` to `StepOutcome`. `run.ts` sets it on a failed `check:` to the snapshot line of `read.ref`, or to `the address` when `read.ref === 'url'`. `toAllure` writes it as `{ name: 'read from', value }`.
- Allure displays parameters, so `npx allure open` shows them too. This is §10's *"one format, and any tool that reads Allure can show a run"*.
- Results written before this change have neither parameter. On those, the line omits *line N* and *from …*, and draws the rest.

## Which directory is "the run's"

`claimDir` claims the first free `<round>-<k>` (`verify-machine.ts:52-64`). Nothing else is written to say which execution a directory holds, so the loader reads what the names give:

- The **highest round** with a directory is the one read, and the `k`s within it are its executions in order. The newest is the one drawn as the round's results.
- **Whose commit the results are is recorded beside them, never inferred from a round number.** The machine writes `<round>-<k>/commit`, the worktree's `HEAD` when it claimed the directory. The view is *current* by two rules, one for a build that is over and one for a build that is running (`onThisCommit`, `apps/board/src/lib/acceptance-view.ts`).
  - **Over:** the reducer's `headSha` is *not* required to equal the recorded commit, because a clean base merge moves the head without telling the reducer. Instead no head may have been produced after the last `build` step ended (`headMovedSinceBuild`, read from the order of `RunProducedDiff`, `RunProposedCompletion` and `StepEnded` in the attempt's stream: a fixer's round that stopped before its build leaves the verdicts and the directory on the commit before it, and its results are not the attempt's). Then the recorded commit must be the one a `verify` verdict of the `build` step is about, and every `build` verdict must be about that same commit (a person's rounds move the round number without moving the head).
  - **Running:** the verdicts in the state are the previous build's, so they say nothing; the reducer's `headSha` must equal the recorded commit.
  - A directory with no `commit` file is never current. The refusal's text that draws the use cases of a gone directory is read from the same rule (`currentBuildVerdicts`), not from `StepVerdict.stale`, so a clean base merge's verdicts do not lose their lines.
  - Otherwise the view says so (`stale`: *acceptance of an earlier commit (round R)*, and a notice in the block): a build that fails before `verify`, or a `verify` that failed before writing a directory, leaves the previous commit's results on disk, and a verdict alone does not say it wrote them.
- **A use case red in an earlier execution of the round and not red in the newest is still drawn**, open and marked *red on the first run, not on the rerun*, with that execution's own screenshot and trace. The `verify:` action refuses a red-then-green run unless it is established flaky (`verify-action.ts:365-386`), so the first run's failure is what the person has to investigate. A use case red in both is drawn once, from the newest, with *the same both times*.
- No `run.json` is written: the loader does not group by environment, and two `verify:` actions in one round are read as one run of executions.

## Where it goes

- **The field is on `AttemptTabDetail`, not on `StepVerdict`.** The ticket says *"a field on the step's view"*. But `StepVerdict` is built by `presentAttempt` (`apps/board/src/lib/task.ts:1656-1693`), which `loadTask` also calls, and a field there invites the layout to fill it.
  - Add `acceptance?: AcceptanceView | null` and `acceptanceProblem?: string | null`, filled only in `loadAttemptTab` (`task.ts:2716`). This follows the `sandboxView`/`sandboxProblem` precedent: *"A view that throws is said in Recipe and the rest of the attempt is drawn"* (`task.ts:2753-2763`).
  - 0118 §2 is the rule: *"**Only the chosen attempt is sent**"* (`doc/decisions/0118-a-hold-explains-itself.md:403`).
- **The disk read** is `lib/acceptance-read.ts` (server). It takes #1650's injected `VerifyIo` (`apps/board/src/lib/verify-files.ts:27-34`).
  - Extend `lstat` with `mtimeMs`.
  - Find the run's project with the same walk `resultsDir` does (`verify-files.ts:58-76`), and never follow a link.
- **The reduce** is `lib/acceptance-view.ts`. It is pure and type-only towards `task.ts`, so `evidence.tsx` (which is `'use client'`, `:1`) can import its types.
  - As #1655 warned: a server-only import that reaches the client graph is seen only by `apps/release/integration/build.test.ts`, after the merge (#230). `tsc` cannot see it.
- **The block** goes inside `StepRows`'s `build` `<details>` (`evidence.tsx:196-262`), passed in as a prop from `attempt-tab.tsx:256`.
  - With an acceptance view present, the row's one line (`oneLine`, `evidence.tsx:157`) becomes *acceptance N of M · UCk red at line L*. Without one, the line stays as it is.
  - The raw `gevidence` stays under the block, because it is the fixer's brief.

## What each fact comes from

- **Use cases, status, steps, time:** `*-result.json`.
  - UC numbers come from ordering by the use case's `line` parameter, or by `start` where there is none.
  - The time is the span from the earliest `start` to the latest `stop`.
  - *1 of 2 checks* counts the steps whose name begins `check:`.
- **Cost:** sum `RunSpent.costUsd` where `for._tag === 'Acceptance' && for.round === R` (`packages/domain/src/events.ts:713-720`), over `streams[n - 1]`, which the loader already holds. This needs no `spend` read. Any null makes it *cost unknown*, never a smaller sum.
- **Kept until:** the newest `mtime` in the newest execution's `allure-results/`, plus the thirty days.
  - Move `VERIFY_KEEP_MS` (`packages/daemon/src/reconcile.ts:347`) into `packages/domain/src/verify-files.ts` and re-export it from reconcile, so the page's date and the sweep cannot drift apart.
  - It is the earliest date the directory can be removed. Reconcile runs when a conductor starts (`reconcile.ts:1077`).
- **Links** come from `verifyFileHref` (`packages/domain/src/verify-files.ts:17-24`) on the absolute path, and stay plain text where it answers null.
  - Thumbnail: an `<img>` of the screenshot, linking to the image itself.
  - `trace ↗`: `/trace/index.html?trace=<encoded file href>`.
  - `allure-results.zip ↓`: `/api/verify/<runId>/<round>-<k>/allure-results.zip`.
- **`look:`:** from the `verdict` and `reason` `.txt` attachments on the `look:` step in the same results directory, not from the `AcceptanceLooked` events. An observation therefore goes with the directory.
  - It is drawn as *with an observation*, opened with its verdict and reason, on a failed use case and on a passed one alike, and never in `--fail` (0132 §9: *"`look:` is observed before it decides"*).

## The edges, decided

- **A result that does not parse.**
  - It is named in the facts block whether or not the step is running: *1 result could not be read: `<file>` — `<why>`*, and while the build step is running *yet (the run is still writing it)*. A file may be half-written, because `fsResultWriter` writes each file as a use case ends (`allure.ts:118-123`), but a result is never left out of what is reported: the one line says *· N unreadable* beside the count of what did parse, and the count is never *0 of 0*.
  - A torn file in an earlier execution of the round is named by its directory, `<round>-<k>/<file>`.
  - A read that throws (anything other than ENOENT, as `orNull` in `verify-files.ts:42-48` already does) sets `acceptanceProblem`, and the rest of the tab is drawn.
- **The directory is gone.** "Gone" means no `allure-results/` for the round, with the log showing it existed: an `Acceptance` `RunSpent` for round R.
  - The facts line says *removed after thirty days*, with no links and no thumbnail.
  - The use case lines come from the current build verdict's evidence, which is `evidenceOfRed`'s text. `evidenceOfRed` lives in `@lingtai/domain` (`verify-evidence.ts`) beside `readEvidenceOfRed`, and one unit test round-trips them, so a change to the brief's wording fails a test instead of silently emptying this row. Only a verdict about this head is read, and the use cases are drawn only where a `verify` verdict is about the head and no other `build` verdict disagrees.
  - With no such event and no such lines, nothing is drawn: an environment that failed before `claimDir` never wrote anything.
- **`broken`.** Any broken use case makes the whole action an environment failure (`verify-action.ts:315-317`). That use case's line is drawn in the refusal style, with the broken step's message and never ✗ in `--fail`. If nothing was written at all, `gevidence` already carries `failureSaid`'s tail (`verify-machine.ts:121`).
- **Twelve or more use cases:** one closed line for the passed ones; each failed use case open.
- **Dark mode:** only `--fail`, `--pass`, `--signal` and `--muted`, as in the mock's `.light`/`.dark` (`doc/design/ticket-page-b.html:7-8`).

## Tests: all unit, none waiting on integration

- `toAllure` writes `line` and `read from`.
- The `evidenceOfRed` round-trip, in `packages/domain`.
- `acceptance-read` against a fake `VerifyIo`. This is the ticket's *seeded results directory*: a real temp directory would be integration under 0060 §1.
  - One failed use case and eleven passed.
  - A first execution red and its rerun green; an earlier fix round's results; an earlier execution's torn file.
  - The gone directory, with and without its refusal text.
  - A truncated `result.json`, with the step running and with it not running, and one beside a complete one.
- `renderToStaticMarkup` of `StepRows` with a view:
  - the failed use case is open, with its line, the value read, the element, both links and the thumbnail;
  - the passed ones are one closed line, and a passed use case's observation opens from it;
  - `broken` is not ✗.

  The unit project has no DOM (`discussion-live.test.tsx:17-18`).
- What only the operator can check: the side-by-side with the mock, light and dark. What only the post-merge build can check: the client/server import boundary.
