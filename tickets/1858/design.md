The verification-path list goes in one place: `packages/actions/src/verification-path.ts`. Two things read it. The `verify:` action checks it before it reads any cases. A git read on the CLI side uses it for `status` and `doctor`. That second read is based on git and needs no new event.

## Where the list lives

Create `packages/actions/src/verification-path.ts`, export it from `@lingtai/actions`, and give it two things:
- `VERIFICATION_PATH: readonly string[]`, the patterns.
- `onVerificationPath(files): string[]`, which returns the files that match.

It compiles the patterns with `compileWatch` (`packages/recipe/src/watch.ts:29`), the same one `watch:` uses. That means one pattern style and no second glob syntax.

The daemon only ever sees the copy of this module it loaded itself. That is the guarantee the ticket's *Watch out* asks for, so there is nothing to read from the worktree.

**How to confirm the list.** The cost of getting it wrong is lopsided:
- A path missing from the list means the ticket runs acceptance as it does today.
- A path wrongly on the list means a change is never checked by acceptance.

So keep the list narrow. Include files whose whole job is writing, translating, running or judging cases, or running seeds:
- `packages/verify/**`
- `apps/cli/src/verify-machine.ts`, `verify-lane.ts`, `verify.ts`, `verify-seed.ts`, `verify-run.ts`, `verify-print.ts`
- `apps/cli/src/seed-shell.ts`, `seed-port.ts`, `seed-claim.ts`, `seed-run.ts`
- `packages/actions/src/verify-action.ts`, `acceptance-action.ts`
- whichever modules `acceptance-action.ts` imports that only acceptance uses (`./case-review.ts`, `acceptance-action.ts:64-73`)

Leave out general CLI modules that the machine happens to import: `discuss.ts` (`verify-machine.ts:57`), `pr.ts`, `output.ts`. Those belong to the application under test.

One correction to the ticket's evidence: the machine is not imported "at start". `verify-lane.ts:9-10` imports `./verify-machine.ts` the first time a `verify:` runs, and Node caches it from then on. The effect is the same: a merge does not reach it until the daemon restarts.

## The action

**The new dep.** Add `changedFiles(): Effect.Effect<readonly string[] | null>` to `VerifyPortDeps` (`verify-action.ts:155`) and to the promise version, `VerifyActionDeps` (`:131`), through `verifyPortDepsFrom`.

`null` means "the read failed". This is deliberately not `watch`'s shape. `watch` reads with `gitOrDieEffect` (`conduct.ts:5541`), which turns a failure into a defect, and the ticket requires that a failed read runs the cases.

In `conduct.ts`, inside the `verify:` block (`:5453`), build the dep from `changeStart()` plus `changedFilesArgs(start)` (`:512`, which is `--no-renames`). Run them through `gitAskedEffect`, and treat a non-success result as `null`. `pathsBetween` (`:4937`) has the same pattern to copy. Keep `changeStart()` as the starting point so the skip sees the same diff that `watch` sees.

Because of `--no-renames`, a moved file shows up under both its old and new names. If the old name is on the list, the ticket is skipped, and the existence test goes red on that branch. That is the right outcome.

**Where the check goes in `run`.** Put it at the very top of `body` (`verify-action.ts:224`), before `attemptCases`, the cases read and `lands`. If anything on the list matched:
- The result is `passed`. No round is bought, and `brief` and `fixRoundsLeft` play no part.
- The evidence reads `acceptance skipped: this change is the verification path` followed by the matched files.
- It also sets `acceptance` with a new `why`.

The use cases are named on a best-effort basis: read the cases and run `parseSentences` on them. That is a parse only, with no `resolve` and no `deps.run`. List each case as `status: 'skipped'`. If the cases are missing, unreadable or do not parse, the skip stays a pass with an empty `useCases` and a sentence saying why. The skip never depends on the cases.

If the read returned `null`, or nothing matched, fall through to today's code unchanged. Each `build` visit, including a fix round bought by a red `pnpm test`, reads the diff again. A ticket whose diff reaches the path in a later round is skipped from that round on. Other actions at `build` (`run:` entries) are not affected.

## The record and the PR body

Extend `AcceptanceNotPassed` (`packages/domain/src/action.ts:37`):
- Add `'verification-path'` to `why` (`:41`).
- Add `files: z.array(z.string()).optional()`. It is optional so that rows written before this change still parse.

`acceptanceNotPassedOf` (`:622`) already collects it from `StepEnded`, which is the route `apps/cli/src/pr-ports.ts:177` takes to the PR. Give `acceptanceSection` (`packages/domain/src/pr-description.ts:76`) its own heading for it: *acceptance skipped: this change is the verification path*, then the files, then the use cases with `skipped`.

Today the ternary at `:86-90` would label this case *no acceptance cases*. Make the choice exhaustive so `tsc` catches the board's reader as well (`apps/board/src/app/acceptance-block.tsx:117`).

## The restart hint is read from git, not from the landing

Do not record "a skipped ticket landed" as an event. Instead, compute the hint the same way `daemon: currency` computes "behind". Take `codeCurrencyEffect`'s own range (`packages/daemon/src/currency.ts:139`, ``log `${running.sha}..${base}` ``), add `--name-only`, and filter the files with `onVerificationPath`. The newest commit in that range with a match is the `<sha>`.

This approach has three advantages:
- It also covers #1821 and #1846, which were merged by hand and have no landing event.
- It stops by itself once the daemon's start commit contains the change. That is the *Done when* line.
- Changes a person writes and merges get the same treatment.

**Where the code goes.** Put the read in `apps/cli` and not in `packages/daemon`, because `currency.ts` imports only `@lingtai/repo` and should not depend on `@lingtai/actions`. Reuse the `Currency` base resolution (`baseRef`, `:113`).

**`doctor`.** `currencyRow` (`apps/cli/src/doctor.ts:1768`) takes the hint. When there is one, its `title` becomes *the verification path changed in <sha> — restart the daemon to use it*. It stays `warn`, with the same `RESTART_FIX`.

**`status`.** Add one line, read only when the beacon says the daemon is up. Make that read injectable the same way `reading.beacon` is (`status.ts:263-264`), so no unit test touches git.

**When there is no hint.** The hint says nothing in these cases:
- no daemon is up
- the CLI runs as a `binary` (`doctor.ts:1736`)
- the beacon has no `codeSha`
- the read fails (`unknown`): `daemon: currency` already reports that

**What the log settles.** Which ref the base resolves to on the conducting machine decides when the hint appears. If it is `origin/main` rather than `steven-zhc/studio`, the hint waits for the PR into `main`. The title of `lingtai doctor`'s `daemon: currency` row names that base (*behind <base>*).

## Tests (unit half only)

- **The action** (`packages/actions/unit/`), with a fake `changedFiles`:
  - a match skips: `deps.run` is never called and `acceptance.why === 'verification-path'` with the files
  - no match runs as today
  - `null` runs as today
  - a match with no cases written still passes
- **The PR body:** the rendering in `pr-description`.
- **`status` and `doctor`:** the line appears and disappears, using an injected read.
- **Every listed path exists.** Read the source tree from `import.meta.url`, as `packages/event-store/unit/on-postgres.test.ts:15-45` does. A `**` pattern must match at least one file, and a plain path must exist. This test reads the repository's own source, not a git checkout. That is allowed precedent under 0060 §1, as `tamper-watch.test.ts` shows. No test runs `git`.

## ADR

0132 is the topic ADR in `doc/decisions/`. Under this repo's rule (*a decision that changes is an edit to its topic's ADR*), this becomes an edit to 0132 §8: a new item saying that a change to the verification path skips `build`'s run and the unit tests are the check. It is not a superseding file.

## This ticket is subject to the old rule

`verify-action.ts` is on the list, so this change is itself on the verification path. The daemon running it does not have the skip yet, so #1858 is accepted under the old rule, like #1856. It has no `## Use cases`, so it is `brief` and lands with *acceptance not passed* once its rounds are spent (#1658).

If the reviewer disputes the line, the answer is this section, not a fix. A round-by-round count is in `AcceptanceRed` on this attempt's `build` `StepEnded`.
