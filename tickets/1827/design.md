# #1827: design note

## Where the reasons come from

A split round already exists (#1825). The `acceptance-red` judge answers line by line. `visitsOfLines` (`packages/conductor/src/run-attempt.ts:3333-3365`) then turns that answer into up to two `implement` visits: first the cases agent's (`role: 'cases'`), then the implementer's (`role: 'code'`). `lineVisitNow` (`run-attempt.ts:2795`) holds the visit that is running. The two disputes start in different places today:

- **Implementer (`role: 'code'`).** `Disputed` goes through `commitFellShort` → `FixerDisagrees` (`packages/domain/src/attempt-next.ts:316-324`). The code visit's brief has `verifyRed` stripped (`run-attempt.ts:3350`), so `casesReviewed` is unset (`packages/conductor/src/conduct.ts:6485`). The brief says the dispute *"reaches a person"* (`packages/conductor/src/fix.ts:637-640`).
- **Cases agent (`role: 'cases'`).** It cannot declare `Disputed`. Its answers are `stand` / `change` / `retranslate` (`packages/domain/src/answer-schemas.ts:60`). A `stand` outside a person's answer is `standsInRound`, which is `verdict: 'passed'` (`packages/actions/src/acceptance-action.ts:950-957`). `nextOf`'s #1714 branch only fires when `disputedOf(outcome) !== null` (`attempt-next.ts:213-221`), and the cases visit has no implementer action. So today a `stand` on a line the judge gave to the cases agent **passes silently**. The split hand-off (`run-attempt.ts:3018-3025`) then moves on to the implementer's visit or to `build`, and the objection is lost.

**Decision: on a split round's cases visit, `stand` *is* the cases agent's `Disputed`.** Its `why` is the objection. Don't add a fourth answer to the schema. A `change` or `retranslate` is not a dispute, even if it touched only some of the visit's lines. The answer covers the whole visit, so a `stand` disputes every line in that visit. An implementer's `Disputed` on a code visit disputes **only the lines it names**. Its `findings[].index` is the acceptance file's own line number (`line`, the number the visit lists the line under), and not a finding's ordinal: `decideImplementOutcome` takes the visit's code lines as `linesOffered` and refuses an index that is none of them (`AgentFailed`, "which was not offered"), a line of the other owner's included. The proposal's `lines` are the named ones, so a line the implementer was given and did not name is not counted. The `findings` indexes of every other round refer to a one-command refusal ("finding 1", `fix.ts:650`), and are unchanged.

**`nextOf` decides, so the role must be on the outcome.** `nextOf` is pure and reads only `StepOutcome` (`packages/domain/src/action.ts:349`, called at `run-attempt.ts:2935`). Add an optional `lineRound: { role: 'code' | 'cases' }` to `StepOutcome`, stamped in `run-attempt.ts` when the visit has a `lineVisit`. In `nextOf`:

- `role: 'cases'` and `reviewedCasesOf(outcome)?.answer._tag === 'stand'` → `Propose CasesDisagrees`;
- `role: 'code'` and a `Disputed` → `Propose ImplementerDisagrees`, instead of `FixerDisagrees`.

Every other `Disputed` is unchanged. That includes `fixer-disagrees` after review findings, which is out of scope.

**A dispute ends the round.** Once a cases visit's `stand` proposes, the implementer visit still in `lineVisits` is not run. The hand-off at `run-attempt.ts:3018` only continues on `Advance`, so it already does this once the outcome proposes. Clear `lineVisits` at the route, as `run-attempt.ts:2478-2479` already does for any new round. Commits the cases agent made earlier in the round stay on the branch (0108: committed work is kept), and the second ruling sees them in the diff.

## The proposals and the reasons

Add two `Proposal` tags, `ImplementerDisagrees` and `CasesDisagrees`, with the same shape. Use two tags rather than one tag with a `by` field because `judgeWhenOfTag` takes the tag alone (`packages/domain/src/proposal.ts:58`). Each carries:

- `output` — the `AcceptanceRed` refusal the round was bought on;
- `said` — the objection;
- `lines` — the visit's lines, each with `line`, `key` (= `redLineKey`) and the first ruling's `cause` and `why`.

Add `implementer-disagrees` and `cases-disagrees` to `JudgeWhen` after `acceptance-red`. This forces the total records to change:

- `BUILT_IN_FOR` (`packages/domain/src/failure/respond.ts:943`): both `null`. With no judge, a person answers, as `fixer-disagrees` does today (`respond.ts:955`).
- `WHEN_ROWS` (`packages/conductor/src/judge-agent.ts:178`).
- The board's list (`apps/board/src/lib/recipe.ts:585`).
- `wait-words.ts` / `problems.ts` / `report.ts:422`. Each must say which agent disputed which sentence; this is "board and status show which agent disagreed".

ADR 0108 §18 already has this row (`doc/decisions/0108-*.md:467`: *"The same judge once more, with the objection; still split, a person"*). Nothing here contradicts an ADR.

**Which judge.** `judgeDeclaredAt(actions, when)` matches `action.when === when` (`packages/conductor/src/judge.ts:110`). For these two reasons the router looks up the `acceptance-red` entry instead. A recipe entry `when: implementer-disagrees` or `when: cases-disagrees` would otherwise be a second judge that is silently never asked. So refuse it by name when the recipe resolves, saying it is answered by the `acceptance-red` judge.

## The second ruling

The second ruling uses the same prompt as the first: `linesText` (`judge-agent.ts:274`), extended for the two new reasons. Pass the same material: `acceptanceMaterialOf(proposal.output)` (`conduct.ts:4353`), so the evidence is the same refusal, and the diff now includes anything the round committed. The extension adds a section with the first ruling for each disputed line and the objection, verbatim. The judge answers every failed line again, because `linesIn` holds the answer to the full set (`packages/domain/src/answer-schemas.ts:87`), so the prompt shows every failed line and a section beside them for the disputed lines' first ruling and the objection. It may keep or change any cause, including `tooling`, which then takes #1826's filing path unchanged.

The offer is the one `AcceptanceRed` builds in `respond.ts`. Its route is an ordinary `fix-lines` and spends `refusalFixes` like any other round. If that bound is spent, the offer has no round, and the judge's answer reaches a person through the existing path. The alternative, making the second ruling free, needs a new route kind, and the disputing round changed nothing that would justify one.

## The count, by `redLineKey`

`redLineKey` does not exist yet; add it to `packages/domain/src/verify-evidence.ts`. It is `${red.useCase}\n${red.step}`, falling back to `line ${N}` only where a judge's line number has no `RedLine` in `readEvidenceOfRed(output)`. This was the operator's decision on 2026-12-17.

`stepLine` stays the way a line is found:

- the judge still answers by `line` (`packages/domain/src/routing.ts:105-110`);
- `acceptanceMaterialOf` still dedupes by `stepLine` (`conduct.ts:4356`);
- `lineRound.lines[].line` (`packages/domain/src/events.ts:1457`) stays.

The key is only the identity a dispute is counted against. Write `redLineKey`'s comment to say that, and make the comments on the new fields in `events.ts` and `proposal.ts` say the same.

**Durable, from the log.** The second ruling's `Selected` route (`routing.ts:99`) gets an optional `reruled: string[]`: the disputed keys it ruled on. Add `reruled?: readonly string[]` to `Spent` (`attempt-next.ts:170`), reduced in `packages/domain/src/attempt.ts` per attempt, the way `casesReruns` is (`attempt.ts:263`, `attempt.ts:690`). **Every failed line the second ruling answered is counted, not only the disputed ones** (`ruledKeysOf`: the keys of all lines of the red the judge was shown, and the disputed lines' own), since the ruling was paid for on all of them and a later dispute of any is a person's. That way a restart, a continuation after an account limit, or a person's redo cannot buy another ruling. Bump the snapshot reducer version, with a line beside 17's (`packages/domain/src/run-codec.ts:221`). A snapshot cut without the fold must be void.

**Not looping.** In `respond.ts`, if a `*Disagrees` proposal has any line whose key is already in `spent.reruled`, offer nothing but `hand-to-person`, so the judge is never asked. The wait is `askPerson(unclear)` (`respond.ts:1065-1071`), and the page names the agent and the disputed sentence or sentences. This is a rule in front of the judge, not a check of its answer, so *"whatever the judge said"* holds because it isn't asked. One spent key sends the whole dispute to a person. The judge can't be re-asked about only part of a visit's lines, because it answers every line.

## Unit tests that stand in

All of this is `nextOf`, `respond`, the reducer and `redLineKey`, which are pure domain code, plus the run-attempt loop, which already has unit coverage (`conductor/unit/conduct-a-whole-pass.test.ts`). None of it needs `pnpm test:integration`. Pin:

- `redLineKey`: one use case and sentence at two line numbers is one key; one sentence under two use cases is two keys.
- `nextOf`: on a `lineRound: cases` outcome, `stand` → `CasesDisagrees` and `change` → `Advance`. On a `lineRound: code` outcome, `Disputed` → `ImplementerDisagrees`. With no `lineRound`, `Disputed` is still `FixerDisagrees`.
- `respond`: an unspent key offers the `AcceptanceRed` candidates; a spent key offers `hand-to-person` alone; no declared judge reaches a person.
- Reducer: `reruled` survives a fold from the log, and a second copy of the same sentence goes to a person.
- Run loop: after a cases visit's `stand`, the owed implementer visit is not run.
