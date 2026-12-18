---
seeds: [wait]
---

# `wait`: a build red the router handed to a person

The person's answer decides the conflict between the ticket's three cards and the conductor's own shape: the seed copies the conductor. In practice that means:

- The seed appends **`ProposalRouted`** on the `pass-` stream, never `PassRouted`. `PassRouted` is in `RETIRED` (`packages/domain/src/events.ts:3905`), and the store refuses retired events at the write.
- It then appends **`WaitStarted{ProposedEscalated{proposal: BuildRed, because: CandidateUnavailable(fix-lines, CeilingReached refusalFixes)}}`** on the ticket.
- The page shows **five** cards, not three. The unit test and the first `Done when` box check five.

## Where it goes

- `e2e/seeds/wait/SEED.md`, `make.ts`, `taken.ts`. Shape them like `attempt`'s: `needs: [attempt]`, params `project`, `ticket`, `reason?`, and `taken-if: node taken.ts …`.
- `e2e/seeds/lib/wait.ts` is new. It holds the event-building half, the same way `lib/attempt.ts` serves both `attempt/make.ts` and `attempt/taken.ts`.
- `lib/seeds.ts` gets a `wait` seed. `lib/taken.ts` gets `waitTaken`. `lib/args.ts` gets `waitArgs`.
- `e2e/unit/seeds.test.ts` gets the tests.

Nothing outside `e2e/` changes.

## The two writes, and whose code makes each

The seeds' rule is `lib/seeds.ts:4-7`: *"each states a history by calling the functions the conductor calls where one records that state, and by appending the events a real history holds where none does"*. The two writes fall on opposite sides of that rule.

1. **`WaitStarted` goes through the conductor's own function.**
   - Call `holdTicketEffect(ticketStream(project, ticket), { waitId: randomUUID(), reason }, store)` from `@lingtai/conductor/ticket` (`packages/conductor/src/ticket/commands.ts:1058-1071`). It is exported through `"./ticket": "./src/ticket/commands.ts"` (`packages/conductor/package.json:8`), the same import that `prHistory` uses for `landTicketEffect`.
   - That is the call `conduct.ts:7802` makes. It reads the head through `readThroughSnapshot` and appends at that version (`commands.ts:891-900`).
   - Leave `endPlan` empty. The seed recipe declares no `when: blocked` action (`recipeFor`, `lib/seeds.ts:47-54`).

2. **`ProposalRouted` is appended through `parsePayload`.**
   - Its builder is a closure inside `conduct.ts` (`routeEvent`, `conduct.ts:6962-6985`), so nothing can call it. Copy its payload: `{ runId, offer: { ...offer, proposal: stripEvidence(offer.proposal), ended }, reply, decision }`.
   - Do not hand-write the triple. Derive it with the domain functions the router uses, all exported from `@lingtai/domain`:
     - `offer = offerFor({ _tag: 'BuildRed', output }, policy, { rounds: 0, newAttempts: 0 })` (`packages/domain/src/failure/respond.ts:677`), with `policy.refusalFixes: 0`. `round('fix-lines', …)` then pushes `unavailable: [{ id: 'fix-lines', because: { _tag: 'CeilingReached', ceiling: 'refusalFixes' } }]` (`respond.ts:686-695`). A `BuildRed` offers nothing else (`respond.ts:729-731`).
     - `reply` is what the built-in `red` judge answers: `BUILT_IN_FOR.red === 'same-worktree'` (`respond.ts:973`). The shape is `{ _tag: 'Selected', candidate: 'fix-lines', why }`, with `why` worded as `proposed-route.ts:200-203` words it for the mechanical default.
     - `decision = decideRoute(offer, reply)`. This answers `Escalated{CandidateUnavailable{excluded}}` (`packages/domain/src/routing.ts:171-174`).
     - `reason = routeNext(offer, reply, decision, { runId })` → `WaitOnPerson.reason` (`routing.ts:225-228`). So the `WaitStarted` reason comes from the same function as the conductor's, not from a literal.
   - `ended` is `{ version, action: 'test' }`. `version` is the version of the red `StepEnded` on the `pass-` stream, and `test` is the build action's name in `lib/attempt.ts:70`. Because `ended` is not null, the stored proposal must not repeat `output`, or `ProposalRouted`'s `superRefine` refuses it (`events.ts:1908-1924`).
   - Append on the claim's `runId` at the version read, with `expectedVersion` = the stream's length. A second run or a race then fails at the append.

**Order: `ProposalRouted` first, then `WaitStarted`.** The conductor appends routes after the walk (`conduct.ts:7224`) and the block after that (`conduct.ts:7802`).

## Which attempts the seed accepts

Read the claim's `pass-` stream (`readClaim`, `lib/seeds.ts:73-77`). The attempt has stopped only when its last event is a `StepEnded` for `build` whose action is refused. That is exactly what `attempt --red build` leaves (`lib/attempt.ts:99-108`, `SEED.md`: *"that step's `StepEnded` is refused and nothing follows it"*).

Anything else is a `NeedsFirst`, which `main.ts:89` turns into exit 2. Each refusal names its case:

- **No claim:** run `ticket`, then `attempt`.
- **An empty stream:** run `attempt --red build`.
- **A last event that is a `StepStarted`:** this is `--until`. Say *the attempt is still running at `<step>`; make it with `--red build`*.
- **A red `review`:** refuse by name. A review refusal routes as `ReviewFindings`, whose table offers `Approve` (`wait.ts:409-412`), so the page would draw a different wait. This seed makes only the build-red one.
- **A stream whose last event is already a `ProposalRouted`:** say *already routed*. That is the half-run case below.

## The five cards, and why each is there

`standing.tsx:1165` draws `allowedResolutions(reason, triage)` from `@lingtai/domain/wait`:

- The table for `ProposedEscalated{BuildRed}` gives `StartNewAttempt`, `EditBodyAndStartNewAttempt` and `Close` (`wait.ts:414-419`, *"nothing is merged over a red acceptance"*).
- `FixRefusal` is added because `grantCriterion` is non-null for a `BuildRed` with non-empty `output`. See the `case 'BuildRed'` in `grantCriterion` (`wait.ts:498` onward): *"`text(proposal.output) === null ? null : …`"*.
- `RedoStep` is added because `rerunStepOf` answers `build` for `BuildRed` (`wait.ts:846-848`).
- Both depend on `run.unpushed` being absent (`wait.ts:650-662`). **`AttemptRef` is `{ runId }` only, never `unpushed`**, or two cards vanish.
- The always-added edit card (`standing.tsx:1208-1214`) adds nothing here, because `EditBodyAndStartNewAttempt` is already in the list.

The order on the page comes from `rerunStepFirstAmongSavedWork` (`apps/board/src/lib/saved-fix-work.ts:67-77`): `FixRefusal`, `RedoStep`, `StartNewAttempt`, `EditBodyAndStartNewAttempt`, `Close`.

So **`output` must be non-empty.** An empty output turns `fix-lines` into `NoCriterion` (`respond.ts:682-684`) and drops `FixRefusal`.

## `reason?`

`reason?` is `BuildRed.output`, the text the page prints as the red step's detail. By default it is the red `StepEnded`'s action `evidence`, which `attempt` wrote: `DEFAULT_RED_EVIDENCE`, or the attempt's `--evidence`.

The conductor writes one text in both places. Its route names the `StepEnded` and strips `output`, and `resolveOffer` reads the evidence back from there (`events.ts:1883-1888`). So a `--reason` that differs from that evidence would be a shape no real wait has. Refuse it with exit 2, naming `reason`, and point to `attempt --evidence`. `SEED.md` says so. This is the one place the seed deviates from the ticket's *"default a fixed one"*: the default is still fixed (`DEFAULT_RED_EVIDENCE`) whenever `attempt` was run without `--evidence`.

## What it deliberately leaves out

- **The `conductor:judge` signoff `StepEnded`.** `conduct.ts:7770-7796` appends this on the run's stream when `!held && judged && onOrigin !== null`. The person's answer names two events, and the cards do not read it: `allowedResolutions` reads only the reason. What it feeds is `awaitingSha`/Approve, and that is not offered here. Whether a real build-red wait carries it would be settled by the log: on #1846's or #1821's `pass-` stream, a `StepEnded` whose action `name` is `conductor:judge`, after the `ProposalRouted`. Note that in `SEED.md` as known and not copied.
- `TicketReleased`, a GitHub comment, and labels (`tellGitHubAboutEffect`, `conduct.ts:7805`). None of these is the log the page reads.

## Edges, decided

- **Process dies halfway:** two streams cannot be one append, so a death between the writes leaves a `ProposalRouted` with no `WaitStarted`. `taken.ts` answers *not taken* because it requires the `WaitStarted`. A rerun refuses *already routed*, by the rule above. An e2e environment is rebuilt from an empty `E2E_HOME`, not repaired, as for every seed.
- **Second run / two at once:** the `pass-` append at the read version fails. `taken.ts` answers *taken*, as the ticket asks.
- **Snapshot written before:** `appendOnTicket` reads through the snapshot and appends at the head (`commands.ts:898-899`). The new event voids it, so there is nothing to do.
- **Cost to later changes:** the unit test pins five literal tags. A change to `tableResolutions`, `grantCriterion` or `rerunStepOf` that changes this wait's cards turns it red. That is wanted: the claim of this seed is what the page draws.

## Tests (`e2e/unit/seeds.test.ts`, memory store)

The tests chain `project` → `ticket` → `attempt({ red: 'build' })` → `wait`, using the existing `go`/`envOf` helpers.

- The ticket reduces (`reduceTicket`) to `lifecycle.status === 'blocked'`, `runId` = the claim's, and `reason` deep-equals `routeNext(…)`'s.
- `allowedResolutions(reason)` equals `['StartNewAttempt', 'EditBodyAndStartNewAttempt', 'Close', 'FixRefusal', 'RedoStep']`, and `rerunStepFirstAmongSavedWork` orders them as above.
- The `pass-` stream ends in one `ProposalRouted` whose `offer.ended.version` is the red `StepEnded`'s version and whose `offer.proposal` has no `output`. Reading it back through `parsePayload` passes.
- Refusals are `NeedsFirst`, each naming its case: an `--until review` attempt, a `--red review` attempt, no attempt, and a second `wait`.
- `waitTaken` answers *not taken* on an empty store and *taken* after the seed. Add it to the existing *each taken check* case (`seeds.test.ts:149`). The `SEED.md` reader test (`seeds.test.ts:246`) picks up the new directory by itself.

**The page half of `Done when` is not reachable inside a pass.** *The task page shows the reason and five cards* needs `node make.ts` against a real `E2E_HOME` and a board, which makes it an integration/e2e check. The unit claim that stands in for it is the `allowedResolutions` + `reduceTicket` assertion above, the same two calls `standing.tsx:1165` makes. `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm fmt:check` are the gate.
