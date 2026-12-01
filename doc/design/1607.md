The fix is test-only. All four failures are expectations left behind by #1571 and #1579, and the code in `apps/cli/src` stays as it is. The edits go in `apps/cli/integration/doctor.test.ts` and `apps/cli/integration/service.test.ts`.

## 1. The two limit tests: change the status to `warn`, keep the fixtures, rewrite the name and docblock

- **What the code does now:** `limitsRowOf` returns `status: applied.length > 0 ? 'warn' : 'fail'` (`apps/cli/src/doctor.ts:3064`), with the comment *"A warning while something still bounds a run; a failure when nothing does."* (`doctor.ts:3072`).
- **Why both tests now get `warn`:** they hand in `enforces: ['wall']` (`doctor.test.ts:692-694`, `:745`). So `wall` is applied, and both rows are now `warn`.
- **Why the fixtures must not change:** you could make them red again with `enforces: []`, but don't. "A limit that bounds nothing at all must still fail" is already tested by its own case, *"is red when the runtime bounds a run with nothing at all"* (`doctor.test.ts:709-719`). Switching the fixture would duplicate that test and delete the only integration case that covers "a run still stopped by `wall`".
- **What to change:**
  - Flip the two `toBe('fail')` to `toBe('warn')`.
  - Rename both tests from *"is red …"* to *"warns …"*.
  - Every `toContain` on `detail` still matches today's code, so leave them all as they are:
    - `carries turns and bounds nothing with it`: `doctor.ts:3046-3047`
    - `What still stops one is wall`: `doctor.ts:3075`
    - `runtime.agent`: `doctor.ts:3060`
    - `usd $12 ← not applied`: `doctor.ts:3024`, `:3038`
  - Optionally also assert `row.title` against `doctor.ts:3067`.
- **The docblock above the first test (`doctor.test.ts:676-689`) must be rewritten, not just left alone.** It argues the opposite of what was decided. It says *"It was downgraded to `warn` for one round … The downgrade cost more than the permanent red did"*, and that `lingtai restart` would start a daemon on this row. #1571 chose exactly that consequence on purpose. Commit `d859f4a3e` says *"a recipe whose runtime ignores a limit no longer fails doctor and no longer stops `lingtai restart`. That is intended."* ADR 0121's status line (`doc/decisions/0121-the-cli-output-and-input-contract.md:3`) reads *"amended 2026-11-30: a warning is drawn as WARNING and never counted as a thing to fix"*.
  - The new docblock should say: when a runtime ignores some declared limit but still applies another, that is a warning. When it applies none, it is a failure. Then point at the test at `:709`.
  - ADR 0121 is already amended in this tree, so nothing here contradicts an accepted ADR, and no ADR file changes.

## 2. "says how many failed": count failures as "to fix" and warnings separately

- **The bug:** the test builds its expected count from `fail` **or** `warn` rows (`doctor.test.ts:835`). The renderer only counts failures as "to fix" (`doctor.ts:4679-4686`): `problems` are `fail`, and `warnings` are counted separately as `N warning`/`N warnings`. `toFixSummary` (`doctor.ts:4806-4814`) is documented as *"only a problem is a thing to fix"*.
- **What to change:** keep the test's own independent recount. Don't call `toFixSummary`, because that would compare the renderer with itself.
  - Count `fail` rows, de-duplicated by `fix` as today, and assert `` `${problems} to fix` ``.
  - Count `warn` rows the same way. Assert `` `${warnings} warning` `` only when the count is above zero; otherwise assert the line does not contain `warning`.
  - Which rows warn depends on the environment. CI produced `2 to fix · 1 warning`, but a hard-coded `1` would break on the next row that starts or stops warning.
- **Keep** `report.failed > 0` and the "every detail is non-empty" line.

## 3. The drain sentence: assert what `describeInFlight` returns

- **What the code prints:** `service.ts:1456` logs `` `draining — ${…describeInFlight(held)}.` ``. For a single item, `describeInFlight` returns `` `finishing ${items[0]}` `` (`packages/daemon/src/control.ts:437`).
- **What to change:** with `holding` returning `['lingtai#174']` (`service.test.ts:674`), the assertion at `service.test.ts:700` becomes `toContain('draining — finishing lingtai#174')`. The test is still about the order of events: drain, then exit, then bootout. That order is pinned at `:695`, so that line stays.

## What doesn't change

`apps/cli/src/**`, `apps/cli/unit/limits-row.test.ts` (#1571 already updated it), and `doc/decisions/`. If you're tempted to make `limitsRow` fail again so the old tests pass, don't: that reverses #1571.

## How to check it

- Run only these two files, as the ticket says: `pnpm vitest run --project integration apps/cli/integration/doctor.test.ts apps/cli/integration/service.test.ts`. Neither file is in `ON_POSTGRES`, so the default SQLite leg is enough.
- Then run `pnpm fmt:check`, `pnpm lint` and `pnpm typecheck`.
- `pnpm test` is unaffected because no unit file or source file changes. Its stand-in for the claim "a limit the runtime partly applies warns, and one it applies none of fails" is `apps/cli/unit/limits-row.test.ts`, which already asserts both.
- The full integration suite is not something the agent runs. CI's next run on the PR is the real check.

## Edges

- **A failed read:** applies only to the drain. `held === null` prints *"what is in flight could not be read"* (`service.ts:1456`). This test never produces that, and that's fine.
- **Restarts, concurrent runs, pause, a stale page, retries:** none of these apply to a change that only edits test assertions.
- **Cost to later changes:** this is why §2 counts per status instead of using a fixed number. Each new check that starts warning would otherwise break the reporting test again.
