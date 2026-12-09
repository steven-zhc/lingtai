## Design: #1658, how a red `brief` lands

### What is already built, and what this ticket adds

- **The mode is already in hand.** `verify` reads `deps.brief`, a getter over `ticketIsBrief` (`packages/conductor/src/conduct.ts:4789`). That value is set from the labels at the claim (`:3398`), and admit's recorded decision overwrites it (`:6061`, `ticketIsBrief = told.decided.mode === 'brief'`). `null` already means unknown: *"`null` is *the labels were not read*, and an unknown value is never a pass"* (`packages/actions/src/verify-action.ts:126`). Anything other than `brief === true` is `spec`. Do not add a second read of the mode.
- **A `spec` ticket that is red after its rounds already reaches a person.** A red `verify` at `build` becomes `BuildRed`. `offerFor` gives `BuildRed` only `round('fix-lines', …)` (`packages/domain/src/failure/respond.ts:720`). Once `spent.rounds >= policy.refusalFixes` (`:678`) that candidate is `CeilingReached`, and *"`'hand-to-person'` is always available"* (`:660`). The `spec` case needs a test and no new code.
- **A `brief` ticket with no script already passes.** `verify-action.ts:230-235` passes on `Absent` only when `deps.brief === true`. What changes is the evidence wording and the flag described below.

So the new work is three things:
1. The action learns how many rounds are left.
2. Its result carries a structured flag that reaches `StepEnded`.
3. The PR body renders that flag.

### 1. Rounds left: from one helper that `offerFor` also uses

`ActionContext` has `round` (`packages/actions/src/action.ts:675`), which counts rounds spent. Comparing it with the recipe's `refusalFixes` would be wrong. The routing compares against something else:

- `policy.refusalFixes = roundLimit`
- `spent.rounds = roundsSpent - personRounds`

(`packages/conductor/src/run-attempt.ts:1950-1960`). `roundLimit` and `personRounds` depend on a person's grant and on triage (`:1567-1571`).

If the action computes its own number, the two can disagree:
- The action thinks no round is left while `offerFor` still offers one. A `brief` ticket then lands with rounds unspent.
- The action thinks a round is left while `offerFor` has none. The red goes to a person, which is exactly the end #1658 exists to remove.

**Decision:**
- Extract `fixRoundsLeft(policy, spent)` in `respond.ts` and make `offerFor`'s `round()` use it.
- In `contextFor` (`run-attempt.ts:1735`), set a new `ActionContext.fixRoundsLeft` from the same `roundLimit`, `personRounds` and `roundsSpent`.
- An absent `fixRoundsLeft` means rounds are left. Other callers of the pipeline (e.g. `pr-resolve.ts`) never set it, and an unknown value is never a pass.

### 2. The flag: on `Assessment`, so it lands in `StepEnded`

This is the ticket's Watch-out row. The path to the log already exists for `summary` and `clipped`:

1. Add a field to `ActionResult` (`packages/actions/src/action.ts:121` onward).
2. Spread it into `results` (`:1240-1270`).
3. Copy it into the outcome entry (`:815-835`).
4. Carry it into the domain `Assessment` (`packages/conductor/src/step-outcome.ts:130-140`).

`Assessment` (`packages/domain/src/action.ts:32`) is inside `StepOutcome`, which `StepEnded` writes (`packages/domain/src/events.ts:1528`).

**Add a zod `AcceptanceNotPassed` in `packages/domain/src/action.ts`:**
- `why: 'red' | 'no-script'`
- `scriptPath`
- `reason: string | null`
- `useCases: { name, line, status, screenshot: string | null }[]`

Add it to `Assessment` as an optional field. Rules:
- The field is absent when acceptance passed. An absent key, never `undefined`, for the reason the comments at `action.ts:1244` give.
- Old rows parse unchanged.
- Run `pnpm events:generate`. `packages/domain/unit/events-json.test.ts` holds `doc/events.json` to the schema.

**Add a reader `acceptanceNotPassedOf(outcome)` beside `reviewSummaryOf`** (`packages/domain/src/action.ts:446`, whose doc says *"Every reader calls this and none picks its own"*). The PR and, later, the board should not each walk the actions on their own.

**In `verify-action.ts`:**
- **`brief === true` and `fixRoundsLeft === 0`:** every judged `failed` the action returns becomes `passed` with the flag `why: 'red'`. That covers:
  - red twice (`:284`)
  - red then green that was not let through (`:298`)
  - a script the parser refused (`:238`)

  The evidence opens with `acceptance not passed` and keeps the red evidence after it.
- **What does not convert:**
  - `environmentFailure` and `stoppedByLock`. They judged nothing about the diff (0108 §18), so they are never a red to forgive.
  - A red while rounds are left. It stays `failed`, so the fixer's brief is unchanged.
- **`Absent` with `brief === true`:** pass with the flag `why: 'no-script'`. The evidence is `no acceptance script: <reason>`.
- **Where the reason comes from:** nothing in this tree records one. The agent that writes the script at `design` is #1646, which has not landed here: `git merge-base --is-ancestor agent/1646 HEAD` is false. Its action on that branch has no *no script, because…* answer. So `reason` is `null` in this ticket, and the evidence says `no acceptance script: the acceptance agent gave no reason (<path>)`.
- **No new port for the reason.** The slot is the field; filling it is #1646's to define. Do not invent a file format at `verify.scripts`. 0132 §1 makes every line of that file a step.

The flag is set on a pass. Nothing reads it to route, so the attempt goes on exactly as it does after a green.

### 3. The PR: a generated section, not the agent's summary

The ticket points at `pr-summary.ts` / `recordPrSummaryWritten`. That text is the wrong home, for three reasons:
- A model writes it, once per PR (`pr-summary.ts:5`: *"It runs once per PR"*).
- A person's edit wins over it (`:15`).
- A line the model drops or a person deletes would hide the one fact this ticket exists to show.

0132 §8 says *"the PR's body says"*. The body has a place for sections Lingtai writes itself. `packages/domain/src/pr-description.ts:4` says *"A later release adds one more … as one more function, with no change to the others"*, and `GENERATED_SECTIONS` is at `:67`.

**Decision:**
- Add an `acceptanceSection` before `ticketsSection`. It returns `null` when no ticket is flagged.
- Each flagged ticket gets `#n — acceptance not passed` (or `— no acceptance script: <reason>`), then one line per use case with its status and screenshot.
- `DescribedTicket` gains `acceptance: AcceptanceNotPassed | null | 'unread'`.
- `PrPorts.facts` (`packages/conductor/src/pr.ts:130`, implemented at `apps/cli/src/pr-ports.ts:317`) reads it. Read the ticket's landing pass stream, take its last `StepEnded` whose `outcome.step` is `build`, and apply `acceptanceNotPassedOf`.
- `describePr` (`pr.ts:390`) passes it through.
- **When the read fails:** the ticket is listed as *acceptance could not be read*. This follows the conservative rule `ticketsSection` already applies to `open` (`pr-description.ts:39-40`: *"an unreadable state is written as open"*).
- **The body re-renders on its own.** `pushDescription` (`pr.ts:420`) regenerates the body from the log on every serve, so no new owed-flag is needed.

### Screenshots: paths for now, not URLs

`VerifyStepRead.screenshot` is an absolute path under `~/.lingtai/runs/<project>/<runId>/verify/` (`verify-action.ts:36`). Nothing in this tree serves that directory: `find apps/board/src -path '*verify*'` finds nothing. 0132 §10's *"the board serves only the files in that directory"* is not built here.

**Decision:**
- The log records the absolute path, which stays true.
- The section renders it as a code path.
- When a board route for `verify/` lands, turning it into a URL is a change to that one function and to nothing on the log.

A link built now, with `boardUrl()` (`packages/env/src/index.ts:1116`), would point at a loopback 404.

### Edges

- **Mode unknown:** `brief !== true` takes today's `spec` branches, which are already correct.
- **Solo mode:** there is no PR and `describePr` never runs. The flag on `StepEnded` is the only record, as the ticket says.
- **A step redone or a daemon restart:** `roundsSpent` and `personRounds` come from the log, so `build` running again computes the same number of rounds left and the same verdict.
- **Two runs at once:** not applicable. There is one conductor-lock holder.
- **Other actions at `build`:**
  - A `run:` that refuses stops the pipeline before `verify`, and the step is `BuildRed` with whatever rounds are left. A `brief` ticket does not soften a red `pnpm test`.
  - A flagged pass followed by a `review` that refuses, with no rounds left, goes to a person as today.
- **Cost to later changes:** none from this ticket's own tests. The flag is a closed shape, and a test that asserts the section's text pins one function.

### Tests (all unit)

- **`packages/conductor/unit/a-script-at-build-is-a-verdict.test.ts`, or a sibling file:**
  - `brief: false` and `brief: null`, red twice, `fixRoundsLeft: 0` → `failed`.
  - `brief: true`, the same → `passed` with `acceptance.why === 'red'`.
  - `brief: true`, `fixRoundsLeft: 2` → `failed`.
  - `brief: true` with an environment failure and no rounds left → still `environment`.
  - `brief: true`, `Absent` → `passed`, `why: 'no-script'`.
- **A `step-outcome` test:** the flag reaches `Assessment`.
- **An `offerFor`/`fixRoundsLeft` test:** a person's grant, so the two cannot drift.
- **`pr-push-open.test.ts`, or a new `packages/domain/unit/pr-description.test.ts`:** a flagged ticket is listed, an unread one says so, and a clean PR has no section.

Nothing here needs `pnpm test:integration`. The one claim only a real pass can show is that the field appears on a real `StepEnded`; the `step-outcome` unit test stands in for it.
