# #1690: the shape

## Where the ticket's line numbers stand now

#1689 and #1572 have merged into this worktree, so some lines have moved. Use these:

- The pipeline's stop is `packages/actions/src/action.ts:1415-1437`, and the ending is at `:1428-1432`. It sits inside `if (result.verdict === 'passed')`, and the comment above it reads *"The verdict stays in `results` either way, and the conductor resets again before anything else runs."*
- The restore answer is handled at `packages/actions/src/agent-action.ts:1189-1228`. There are **two** `restoreFailed` returns:
  - `:1203-1208` keeps the verdict;
  - `:1215-1227` has no verdict and answers `did-not-finish`, either `crash` or `aborted`.
- The conductor's stop is `packages/conductor/src/run-attempt.ts:2543-2566`. `unrestored` is set at `:2669` and declared at `:1604-1605`.
- `unansweredEnd` is at `run-attempt.ts:2961-2978`.

## The decisions the ticket leaves open

**1. Carry the failure with the sentence, everywhere the sentence goes.**
- Both returns in `agent-action.ts` copy `restoreFailure` onto the result: `:1207` (verdict kept) and `:1226` (no verdict). The `:1226` case matters because a crashed review with a failed restore also sets `unrestored` (`:2669`), and the conductor's site reads it from there.
- At `:1191`, the `catchCause` fallback (*"the restore threw"*) fills `failure: portFailureOf(Cause.squash(cause)) ?? undefined`. An interrupt carries no fields, so it never classifies.
- `action.ts:1353` spreads `restoreFailure` the same way it spreads `restoreFailed`.
- `run-attempt.ts:1605`: `unrestored` becomes `{ said: string; failure?: PortFailure } | null`. `:2669` reads both fields from the same result.

**2. The conductor's site also classifies its own reset, so `resetToHead`'s `failed` arm gets the same optional `failure`.**
- Today the reset answers `{ failed: string }` with no fields. The types are at `run-attempt.ts:952` and `:1203`, and `resetToHead` in `kept-run-port.ts:265-290` returns `` `git reset refused it: ${reset.failure.detail}` `` and similar.
- Fill those returns the same way `restoreAfterReview`'s are filled.
- When both the restore and the reset classify, **the restore's failure is used**, as the ticket orders it. Both sentences are already in `detail`.
- The pipeline's `putBack` (`action.ts:1032`, which returns `string | null`, wired at `run-attempt.ts:3242-3245`) stays a string. At the pipeline's site only `restoreFailure` is read, as the ticket says.

**3. One predicate for all three sites.**
- #1689 wrote the rule inline at `action.ts:1311`: `failure.kind === 'lasting' || (failure.kind === 'unknown' && failure.retries >= 1)`.
- Move it into `packages/domain/src/failure/port.ts` beside `portFailureOf` (`:285`). Use it at `:1311`, at the pipeline's stop and at the conductor's stop, so the line between *transient* and *lasting or still unknown* exists once.

**4. The ending carries `environment`, and `unansweredEnd` builds the wait itself rather than going through the router.**
- `StepDidNotFinish` (`run-attempt.ts:398-403`) gets `environment?: NonNullable<ActionResult['environment']>`.
- `PipelineResult.didNotFinishAt` (`action.ts:833`) gets the same field, and `endingOf` (`run-attempt.ts:3444-3456`) copies it.
- Going straight to the wait is consistent with the router's result: a judge cannot be declared for this case. `recipe.ts:3676-3681` refuses one: *"a script's environment is the operator's, so only a person is ever offered it and nothing judges it"*. The router itself answers `NotAsked` when there is no judge (`routing.ts:143`).
- `unansweredEnd` returns `WaitOnPerson{ ProposedEscalated{ run, proposal: { _tag: 'EnvironmentFailed', from: step, ...ending.environment }, because: { _tag: 'NotAsked' } } }`. Its `run` comes from the caller, and `conduct.ts:6611-6634` patches `run`/`standing` onto every `WaitOnPerson` the same way.
- Update the comment on `AttemptOver.unanswered` (`:1385-1396`) and the header of `unansweredEnd` (`:2955-2960`). Both say "anything else becomes `AgentCrashed`", which stops being true.
- `said` is worded like #1689's (`action.ts:1317`): `the ${step} step could not put the worktree back: ${failure.row ?? <sentence>}`. Put the full `"<restore>; <reset>"` sentence in `detail`.

## Unchanged on purpose

- **The redo's reset failure** (`run-attempt.ts:1885-1889`, `because: 'redo-not-started'`) reads `unrestored` too, but it is not a `worktree-not-restored` ending, and the ticket keeps every other ending as it is. It stays `AgentCrashed`. If the person running the pass wants it classified too, that is a follow-up ticket.
- **A restore that failed while the reset worked**: `action.ts:1422` (`problem === null → continue`) and `run-attempt.ts:2565` do not change. The classification is read only after `problem !== null`.
- **A `failed` review whose restore failed**: the pipeline stops at `failedAt` and never reaches `:1420`. The verdict routes as it does today, and `unrestored` is then handled at the next step's start (`:2545`).
- **What goes on the log**: the only new thing written is the wait's `proposal`. Its schema is #1689's (`proposal.ts:277-284`), and `wait-words.ts:311` already words it. `adapters.ts`'s `actionOf` copies named fields, so `restoreFailure` on an `ActionResult` never reaches an event. To check a real case, read the `WaitOnPerson` event's `reason.proposal._tag` and `reason.because._tag`.

## Tests (all unit tests, none need the integration half)

- `packages/conductor/unit/kept-run-port.test.ts`: a fake `git` whose `RepoFailed` carries a `PortFailure` directly makes `restoreAfterReview` answer `failure`. Without the fields it answers no `failure`. Do the same for `resetToHead`.
- `packages/actions/unit/agent-action.test.ts`: `restoreFailure` is copied on both arms, and the verdict is kept.
- The pipeline's stop (`action-ports.test.ts` or wherever the #1599 *reset fails* test is): `lasting` → `didNotFinishAt.environment` is set. `unknown` with `retries: 1` → it is set. A spent `transient` or no fields → it is absent.
- `packages/conductor/unit/run-attempt.test.ts`:
  - Both sites end in `ProposedEscalated{EnvironmentFailed, NotAsked}` with `detail`, `retries` and `repair`.
  - At the conductor's site, a restore with no fields plus a reset whose failure is `lasting` also ends there.
  - A spent `transient` stays `AgentCrashed`.
  - The existing #1599 tests are unchanged.
- No new `async` functions and no new `Effect.run*`. Everything added is a field or a pure function, so `effect-ratchet.baseline.json` stays as it is.

## ADR

The shape follows 0108 §24 as the ticket quotes it, and no ADR is contradicted.
