# #1859: design note

## The record has to come from a `build`, so the landing goes through `build`, not straight to `review`

The ticket's **Fix** says that, instead of `person(…)`, a brief ticket "goes on to `review` with the not-passed record". Built that way, the ticket would land with nothing in the PR body.

- **The PR body only reads the last `build`.** It reads the record off the pass's last `build` `StepEnded` and nowhere else. `apps/cli/src/pr-ports.ts:177`: `if (ended.data.outcome.step === 'build') found = acceptanceNotPassedOf(ended.data.outcome)`.
- **A red `build` carries no record.** `verify` attaches `acceptance` only when it lands the ticket. `packages/actions/src/verify-action.ts:303-312` returns `failed` unchanged unless `lands`.
- **So skipping `build` loses the record.** Routing straight from `proposed` to `review` leaves the last `build` as the red one, with no `acceptance`. `acceptanceSection` (`packages/domain/src/pr-description.ts:77`) then finds nothing to flag.

**The decision: the landing is one more `build`, told to land.** It uses the same rule and the same `notPassed(...)` (`verify-action.ts:529-550`) that write the record today. `pr-ports.ts` and `pr-description.ts`'s list of lines stay as they are.

This costs one acceptance run: no agent, and no fix round spent. After that, the walk carries on to `review` the same way it does after a `rerun-blocked` `build` today.

## The ticket's Fix site misses #1821

The ticket points at the two `person(…)` calls in `linesReply` (`proposed-route.ts:319-322`, `:331-334`). #1821's hold comes from somewhere else.

- **#1821 came from `notAskedWhy`.** Its text, *"nothing but a person was on offer (`fix-lines` — `refusalFixes` is spent)"*, is `notAskedWhy` (`proposed-route.ts:376-389`). That is reached when `replyFor` answers `NotAsked` at `offer.available.length < 2` (`:139`), before any judge is asked.
- **Why only a person was on offer.** The arrival was `ImplementerDisagrees`. For that proposal `offerFor` offers only `fix-lines` (`packages/domain/src/failure/respond.ts:868-879`), and `round` puts it in `unavailable` once `fixRoundsLeft` is 0 (`:686-696`).
- **What settles it in the log.** The `offer` on #1821's `StepRouted` (`run-attempt.ts:2105` records `offer: routedOffer`) would show `available` holding only `hand-to-person`.

So there are two entry points. Don't build a filter that matches the text of the `why` sentence.

## Shape

**1. Add a rule's candidate, `land-not-passed`, in `offerFor`.**
- It is offered only for `AcceptanceRed`, `ImplementerDisagrees` and `CasesDisagrees`, and only when `RoutingPolicy.brief === true`. `brief` is a new optional field in `packages/domain/src/routing.ts:37-46`.
- Leave it out entirely otherwise; don't put it in `unavailable`. That follows the `land-again` precedent: *"When spent it is simply absent, never `unavailable`: a rule's candidate is never shown to a chooser"* (`respond.ts:883-885`).
- Its `next` is a `RerunStep` of `build` carrying a landing mark, the same way `rerun-blocked` carries `blocked` (`respond.ts:752-760`).
- `destinationOf` maps it to `build` (`proposed-route.ts:97-114`).

**2. Fill `brief` from the same getter `verify` reads.** `run-attempt.ts:2037` builds `policy`. Pass the brief flag through the options run-attempt already takes, and fill it from `conduct.ts`'s `ticketIsBrief`, which is what `verify` reads (`conduct.ts:5475-5477`). Never add a second read of the labels.

`null` (not read) maps to `false`. That keeps the ticket's "an unknown mode is `spec`" and `briefAfterAdmit`'s own note: *"`null` where the read failed, because an unknown mode is `spec`"* (`tell.ts:324-325`).

**3. Hide it from judges.** A judge must never be offered it:
- filter it out where `rerun-blocked` is filtered (`proposed-route.ts:124` and `:145`);
- don't count it in `offer.available.length < 2` (`:139`), otherwise #1821's offer becomes two candidates and a judge gets paid to look at a dead end.

**4. Select it in two places.**
- **(a) In `run-attempt.ts`'s rule chain, before `replyFor`** (`:2161-2205`), next to `check-done` and `land-again`: when it is available and nothing besides it and `hand-to-person` is on offer. This is #1821, and no judge is asked.
- **(b) Inside `linesReply`, at its three "not on offer" person calls**: `fix-lines` (`:319-322`), `rerun-blocked` (`:331-334`), and `rerun-cases` (`:343-345`, the same case with flaky lines). When the candidate is on offer, reply with it instead of `person(…)`. This is #1846. Whether `fix-lines` was also on offer there doesn't matter: the lines were judged tooling, which a fix round can't change.

**5. Teach `verify` the landing flag.** Add a context field to `ActionContext` (`packages/actions/src/action.ts:773` sits beside `fixRoundsLeft`). Change the rule at `verify-action.ts:298` to:

```
deps.brief === true && (context.fixRoundsLeft === 0 || <landing>)
```

Keep the `deps.brief === true` check there. Even a wrong route can't land a spec ticket, because 0132 §8's one place a red becomes a pass stays where it is.

**6. Make the landing durable, and one `build`'s.**
- Record it on the rerun's `StepRedone`, as `blocked` is: add a new `cause` value next to `'acceptance-blocked'` (`packages/domain/src/events.ts:1964-1973`).
- Fold it in `attempt.ts`, beside the `acceptance-blocked` fold (`:692-698`). That way a continuation after a restart still has it, and the `build` it began carries the flag until it is spent.
- One build's, not attempt-wide. The landing is spent by the `verify` of the `build` it told to land (`StepEnded` of a `build` whose `verify` was reached). A `build` an earlier `run:` check stopped before `verify` spends nothing, so a redo of it still lands. Once spent, a later red (say after `review` buys a round) is judged on its own rounds and is never waived while fix rounds are left.
- Like `rerun-blocked`, it spends no `stepRedos` (`run-attempt.ts:1929-1930`).

**7. Put the dispute and the ruling into `AcceptanceNotPassed.reason`.**
- Today `reason` is `null` for `red` (`verify-action.ts:310`), and the `red` heading ignores it (`pr-description.ts:83-89`).
- Pass the objection and the judge's ruling through the landing context into `reason`, and print `reason` under the `red` heading when it is not null.
- Rows already in the log have `null` there and read the same as before.

## What still stops

- **Spec tickets and unknown mode.** No candidate is offered, and `verify` refuses anyway.
- **`BuildRed`, `ReviewFindings`, `EnvironmentFailed` and every other proposal.** `offerFor` never adds the candidate to them.
- **A judge's unreadable reply, or one naming something that wasn't offered** (`UnreadableReply`/`UnknownCandidate`, `proposed-route.ts:413-432`). A move was on offer; the judge failed. Those stay a person's.
- **A tooling line whose filing failed** (`proposed-route.ts:313-317`). This is a design decision: the write failed, and the PR would list a tooling line no ticket holds. 0108 §25 keeps it a person's: *"A filing that fails after its tries leaves the line unblocked and the answer goes to a person."*

## The decisions files

This change departs from two records:
- **0108 §25** for brief tickets: *"Every line blocked is `rerun-blocked` … the next red is a person's"* (`respond.ts:748`).
- **The 0108 table row** for `implementer-disagrees`: *"still split, a person"*.

It also widens **0132 §8**'s *"Red after the fix rounds lands anyway"*: a ticket can now land with rounds left when every line is tooling.

This pass's instructions say a superseding decisions file rather than an edit. The repository's own rule (`CLAUDE.md`, "one ADR per topic … a decision that changes is an edit") says the opposite, so the operator should pick which one applies.

## Tests (all unit, through the seams that exist today)

- **`packages/domain/unit/routing.test.ts`: `offerFor`.**
  - The candidate is present for brief `AcceptanceRed`, `ImplementerDisagrees` and `CasesDisagrees`.
  - It is absent for spec, for `brief` unset, and for `BuildRed`.
- **`packages/conductor/unit/a-judge-answers-acceptance-red-by-line.test.ts`.**
  - All lines blocked with `rerun-blocked` absent: brief lands, spec stops.
  - Code lines with `fix-lines` spent: the same.
  - An unfiled tooling line: still stops.
- **`packages/conductor/unit/a-judge-rules-once-more-on-a-dispute.test.ts`.** The #1821 case: a brief ticket lands and no judge is called; a spec ticket and unknown mode stop with the same `notAskedWhy` text as today.
- **`packages/conductor/unit/run-attempt.test.ts`.**
  - The landing's `StepRedone` carries the new cause.
  - The next `build`'s context carries the flag.
  - A fix round after the landing's `verify` does not land: the flag is spent.
  - A landing `build` stopped by its `run:` check keeps the flag for the redo.
- **`verify-action`'s unit tests.**
  - The flag lands a brief red with `acceptance.why: 'red'` and the lines.
  - Spec or `null` with the flag set is still `failed`.
- **`pr-description`'s unit tests.** `reason` is printed under a `red` heading.

None of this needs `pnpm test:integration`. The end-to-end claim (a landed brief ticket's PR lists the lines) stands on two unit claims together: `verify` writes `acceptance` on the landing `build`, and `acceptanceNotPassedOf` reads the last `build` unchanged.
