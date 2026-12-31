## Shape

Three files change, plus one more reader of `why`. No seed changes.

### 1. The record: `packages/domain/src/action.ts:37`

- Add `'untested'` to the `why` enum at `:41`.
- On each use case, beside `blocked` (`:53-54`), add an optional `untested: { line, step, reason }[]`. These are the step's own `VerifyStepRead.line`, `.name` and `.notTested` (`packages/actions/src/verify-action.ts:42-47`).
- On the record, add an optional `nothingTested: true`.

All three new fields are optional, like `files` and `blocked` ("absent on a row written before it", `action.ts:44,53`). That is why an old event still parses. For the old-event test, run `StepEnded.safeParse` on a `build` outcome with a `blocked` record and no new fields, then pass it to `acceptanceNotPassedOf` (`action.ts:636`). That is the exact path the PR reads from (`apps/cli/src/pr-ports.ts:174-177`).

**Why a flag and not a check on the lines:** the PR cannot work out *every check was untested* from the record. The record holds the untested lines but never the checks that passed. Only the action can tell. It already does, in `passed()`: `const none = checks.length > 0 && checks.every((st) => st.notTested !== undefined)` (`verify-action.ts:674-675`). Store that result; don't compute it again in `pr-description.ts`.

### 2. Setting it: `packages/actions/src/verify-action.ts`

- **Collect the untested lines in `notPassed` (`:632`)**, from the steps of the use cases it is given, the same way it already takes `screenshot` from them (`:646-647`). Don't do it at each call site. This way every record that is already written carries them:
  - `blockedPass` with `'blocked'` (`:358`) and the flake-with-hits record (`:595`). This gives "`why` stays `blocked` and both kinds are listed" without new code.
  - `landed` with `'red'` (`:371-378`), for a `brief` ticket.
- **Set `nothingTested` inside `notPassed` too**, using the rule from `:674-675`. `passed()` and the record then cannot disagree. Lift that rule into one helper and use it in both places.
- **The new record is only needed where none is written today.** That is the two calls to `passed()`:
  - green at once (`:507`);
  - let through as a flake (`:591`).

  Put the check in `passed()` (`:665`): if any step has `notTested`, add `acceptance: notPassed(environment, 'untested', path, null, useCases)`. `passed()` will need `environment` as a new argument. A run with no untested step returns exactly what it returns today. At `:592-596`, the `hitsOfBoth` spread then replaces the record with a `blocked` one, and that one also carries the untested lines because they come from `notPassed`.
- **Which run's lines a flake records:** the second run's (`second.useCases` at `:591`, `:595`). Do not merge them the way `mergeHits` merges blocked lines (`:619`). A step that was red in run 1 and untested in run 2 never gets this far: it already stands as a red (`:545-569`, "A red that is *not tested* on the rerun stands (#2001)"). So the only untested lines left are those of the run that was let through.
- A red `verdict: 'failed'` run gets no record, as today.

### 3. The PR: `acceptanceSection`, `packages/domain/src/pr-description.ts:87`

- **Headline:** use `nothingTested` first, whatever the `why`: *not accepted: nothing could be tested*. Next comes `blocked` (unchanged), then a new `untested` branch, *acceptance passed with lines that could not be tested*. The new branch must come before the `a.why !== 'red'` catch-all (`:101`). That catch-all would otherwise print "no acceptance cases".
- **Lines:** under each use case, after its blocked lines (`:111-114`), add `    - line N could not be tested: <step> — <reason>`.
- **Escaping:** run both the step name and the reason through `escapeMarkdown` (`:19`), the function blocked words use (`blockedWords(b, escapeMarkdown)`, `:113`). A stylesheet address is in the reason, and that is the case the test with markdown-like characters should cover.
- The `**Acceptance not passed**` heading (`:120`) does not change.

### 4. The other reader of `why`: `hasAcceptanceResults`, `packages/domain/src/acceptance-spend.ts:104`

It returns true only for `why === 'red' || why === 'blocked'`, because those "write a directory" (`:84-85`). An `untested` run also ran the cases and wrote a results directory. Add `'untested'` there; otherwise the board (`apps/board/src/lib/task.ts:2356`) loses that attempt's results once the directory is deleted. I searched `packages/` and `apps/` for other readers of `acceptance.why` and found none outside `pr-description.ts` and `acceptance-spend.ts`. The board's `'blocked'` matches are `StandingState`, a different type.

### What settles it on a real run

On the `build` `StepEnded`, look at `outcome.actions[plugin=verify].result.assessment.acceptance`: `why`, `nothingTested`, and `useCases[].untested`. The PR reads the last `build` `StepEnded` on the pass's stream (`pr-ports.ts:177`, `found =` is overwritten each time), so after a rerun the record is the last run's with no extra code. Every check above is a unit test; nothing here needs `pnpm test:integration`.
