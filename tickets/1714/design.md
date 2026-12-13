# Design note for #1714: on a `verify:` red, the fixer and the cases agent share one fix round

## Where it goes

The cases agent already has a place at `implement`, and fix rounds take it out. Three pieces of current code decide the shape:

- `packages/conductor/src/run-attempt.ts:3304-3311` drops the cases agent from every fix round: *"**The cases agent does not run in a fix round** (#1752): an `implement` with `again` set is the round…"* (`.filter((action) => !(spec.step === 'implement' && again !== null && action.kind === 'acceptance'))`). This filter is the switch. It should leave the `acceptance` action in when the round was bought by a `verify:` red, and keep removing it for every other round.
- `packages/actions/src/action.ts:1567-1597` runs the `acceptance` action beside the others at `implement`. It forks the action when the first agent starts and later tells it whether to keep its result (`keepAfterOthers`, used at `acceptance-action.ts:713`).
- `packages/actions/src/acceptance-action.ts:415` (`makeAcceptanceAction`) is the action. The review mode is a second branch of its `run`, chosen by a new field on `ActionContext`. It is not a new plugin and not a new recipe key: the recipe already declares `acceptance:` at `implement`, so nothing is pasted onto the conducting machine.

## Decision 1: the cases agent runs after the fixer, not alongside it

The ticket says "together", and it also says the cases agent is given the fixer's `Disputed`. Both can only be true if the cases agent starts once the fixer has ended. "Together" therefore means **the same fix round and the same `implement` visit**. It does not mean concurrent.

In a verify round, the pipeline does not fork the action at `startAt`. It runs the action once the fixer has returned. The fixer's `Disputed` findings are passed on the context, as `disputedOf` reads them (`packages/domain/src/attempt-next.ts:572-583`).

Running one after the other also settles two other problems without extra work:

- **The fixer's own guard.** `fixRound` checks the fixer's commits for changes to the cases before the cases agent has committed anything (`packages/conductor/src/conduct.ts:6337-6346`, `withCasesCheck(… acceptanceCasesCheck(brief.ticket.ref, roundStart))`). So the cases agent's commit can never look like the fixer's.
- **Two writers on one stream.** No two actions append to the attempt's stream at once, which is the race 0132 §7 names (#1719, #1722).

The cost is wall time: one cases-agent run after each verify fixer.

**The pipeline must not stop at the fixer in a verify round.** Today the loop in `action.ts` returns on an action that did not pass, and a `Disputed` fixer does not pass. In a verify round the cases agent still runs when the fixer:

- ended normally and committed, or
- ended normally and declared `Disputed`.

It does not run when the fixer:

- crashed,
- never started,
- hit the account's wall,
- ran out of budget, or
- was `AgentFailed`.

Those already route by their own rules (`conduct.ts:6349-6380`), and the redo or the person's decision covers both agents.

## Decision 2: how a round knows it came from `verify:`

`printed` cannot tell: `grantCriterion`'s `checkBrief` names the action by **name** (`packages/domain/src/wait.ts:501-507`), and the mechanical route copies only `step` and `detail` (`run-attempt.ts:3129-3138`).

Read it where `sentBackTo` (`run-attempt.ts:3116`) already reads the arriving visit. Set the flag when `arrived.step === 'build'` and the `build` outcome's deciding action has `plugin === 'verify'` (the same `plugin` field `disputedOf` tests, `attempt-next.ts:576`). Carry it on `SentBack` and through to the context.

Because `verify:` runs after the `run:` checks, a red `run:` stops `build` before `verify:` runs (0132 §7, *"runs the ticket's cases after the `run:` checks"*). So "deciding action is `verify`" is exactly "a `verify:` red".

**A person-granted round** (`options.from.grant`, `run-attempt.ts:3289-3294`) carries only `grantCriterion`'s text. If the granted wait cannot be tied to a `verify` action without a new read, the granted round runs the fixer alone. Say so in a comment there. The ticket covers rounds the rule buys after a red; a person who receives a neither-changed round can edit the body (Out of scope).

## Decision 3: the answer is edits, not a whole file

In review mode the agent answers one of two JSON shapes (an `outputSchema`, as triage uses):

- `{ "_tag": "stand", "why": … }`
- `{ "_tag": "change", "edits": [{ "line": N, "now": "<text, may be several lines or empty>", "quote": "…" }] }`

`line` is a line of the **current** file. Since a quotation belongs to each edit by construction, the action never has to work out which lines changed by diffing two files.

- **Quotation check.** The quotation must appear in the ticket body with whitespace collapsed on both sides. This is a pure function, tested at unit level.
- **Any refused edit refuses the whole answer, and the cases stand.** The ticket's *"that change is refused and the cases stand for this round"* is read as all or nothing, because applying half an answer can leave a use case that no longer follows from either version.
- **Checks on the result.** The edited text goes through `parseAgainst` and the small-model check (`checkCases`, `acceptance-action.ts:576-644`), with the one send-back the first run already has (`:649-708`).
- **Refused twice.** The result is `failed` with `environment` set, the way `verify-action.ts` marks environment failures. `nextOf` sends that to a person (`environmentFailedOr`, `attempt-next.ts:200`). The fixer's commit stays on the branch.
- **A person's cases.** If `whoWrote` says `a-person` (`acceptance-action.ts:452`), the action answers *stand* without paying for an agent. A person's cases are the specification.
- **Inputs.** The agent is given the ticket body, the current cases, `again.printed.detail`, and the fixer's `Disputed`. The `detail` is `verify:`'s evidence, which already names each failing line, the step, the model's reason and the screenshot path (`verify-action.ts:9-12`), so the Allure results need no second read. It still runs in its own empty directory (`acceptance-action.ts:95`, `conduct.ts:4995-5000`) and never sees the diff.
- **Dispatch id.** The review mode gets its own id, `${runId}:implement:<name>:round:<k>` through `rerunId`, so a redo is a new session.

## Decision 4: the round subject must be recognised as Lingtai's in three places

The commit is `test(acceptance): the cases for #<n>, round <k>`, with `k` taken from `context.round`.

1. **The subject is fixed when the keep is built.** `makeKeep` takes `message` at construction (`packages/conductor/src/keep-port.ts:28`, built at `conduct.ts:5002-5007`). The round keep needs its subject per call. It must still go through `keepCases` (`conduct.ts:5013-5027`), because that is what appends `RunProposedCompletion`, and *"Recording it is also how a later run knows the commit is Lingtai's"*.
2. **`makeWhoWrote` compares subjects exactly** (`keep-port.ts:93`). A round subject would read as `a-person`, and every later review round would answer *stand* without running.
3. **`changedFilesBesidesOurs` compares the subject exactly too** (`keep-port.ts:124`). A redone round is measured from where it first started (`conduct.ts:6271-6273`, #1246). If an earlier run of that round left its cases commit in the range, it would fail the fixer as having changed the cases.

Make one predicate, `isAcceptanceSubject(subject, issue)`, that accepts the plain subject, the round form and the retired form, and use it in both functions. There is at most one Lingtai cases commit inside any single round's range, so the function's "first such commit" loop still holds.

`declinedReasonIn` (`packages/domain/src/events.ts:1563-1577`) takes the **last** `StepEnded` that has an `acceptance` action, on the stated premise that *"a fix round's `implement` holds none"*. That premise is no longer true. Make it skip review-mode results.

## Decision 5: routing — keep `FixerDisagrees`, add the cases agent's answer

`commitFellShort` turns `Disputed` into `FixerDisagrees` (`attempt-next.ts:291-292`). In an `implement` outcome that also holds a review-mode `acceptance` result:

- **The cases changed** (the result carries `head`): the fixer's `Disputed` does not decide, and the step goes on to `build` on the new head. The same applies when the fixer committed too.
- **The cases stand, and the fixer disputed or committed nothing:** `FixerDisagrees`, with a new optional `cases` field holding the cases agent's *why*.
  - This field goes on the proposal (`packages/domain/src/proposal.ts:230`) and on the wait (`wait.ts:115`). Old rows parse unchanged.
  - Render it in `wait-words.ts:349,402` and add it to `FIXER_DISAGREES_ROW`'s evidence (`packages/conductor/src/judge-agent.ts:142-162`).

This is the rule that stops "`FixerDisagrees` alone" reaching a person on a `verify:` red. The dispute can only arrive together with the cases agent's answer.

I chose not to add a new wait reason: `FixerDisagrees` has about fifteen `switch` arms across `wait.ts`, `problems.ts`, `report.ts` and `respond.ts`. If the implementer finds a judge-declared `fixer-disagrees` would wrongly offer `implement` here, that is the point to reconsider.

## Decision 6: where the PR body gets the changes

Add an optional `amended: { round, edits: [{ line, now, quote }] }` to the `design` result's `Drafted` (`packages/domain/src/action.ts:242-248`), beside the `declined` field #1676 added there.

- `apps/cli/src/pr-ports.ts:130-157` reads `build` `StepEnded`s for `acceptanceNotPassedOf`. Add a reader beside it that collects every `implement` `StepEnded`'s `amended`, failing to `'unread'` the same way.
- Add a new `PrSection` to `GENERATED_SECTIONS` (`packages/domain/src/pr-description.ts:116`) that lists each round's lines and quotations.
- `doc/events.json` is checked by `packages/domain/unit/events-json.test.ts`; `9f02f16ef` is what forgetting it looked like.

## Prompts

- **The fix brief.** Its `Disputed` section says *"It is how your objection reaches a person"* (`packages/conductor/src/fix.ts:602-605`). In a verify round it should say the objection goes to the cases agent. Pass the flag into `fixBriefParts` (`fix.ts:474`).
- **Triage.** `triage.ts`'s `RULES` (`packages/conductor/src/triage.ts:155`) gets one sentence for a wait from a `verify:` red: the cases file is never a `FixableLines` line. `TriageEvidence` (`:57`) carries the flag.

## Tests (all unit; none of this needs the integration half)

- **Which rounds run the cases agent** (`run-attempt.ts` filter and `sentBackTo` flag): a `verify` red keeps `acceptance` in the round's actions; a `run:` red removes it. Use `conductor/unit/conduct-a-whole-attempt.test.ts`'s fakes.
- **Review mode** (`packages/actions/unit/acceptance-action.test.ts`):
  - a found quotation commits with the round subject;
  - a missing or unfound quotation refuses the whole answer, and nothing is kept;
  - a person's cases stand with no agent run;
  - two check refusals give an environment failure.
- **Routing** (`attempt-next`): `Disputed` with *stand* gives `FixerDisagrees` with `cases` set; `Disputed` with `amended` gives `Advance` to `build`.
- **Keep port** (`keep-port`, fake `GitHere`): `whoWrote` and `changedFilesBesidesOurs` accept the round subject.
- **PR body** (`pr-description`): the new section renders.

## ADR

The worktree's ADR 0132 §7 still has the old bullet (*"Until sending it back to the acceptance agent is built, that reaches a person"*). The edit is `7003d7a45` on #1750's branch, which is not on this branch. This change builds that edit and should not write it again. If #1750 has not merged when this lands, the two meet at that bullet.
