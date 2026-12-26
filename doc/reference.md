# Reference: every term, and everything currently in it

One table per term. Each says where the list lives in code, so a reader can
check rather than trust — the two doc defects found on 2026-09-02 were both a
document asserting a state of the world the code had moved past.

Where a list is open-ended (streams, runs, projects) it says so and gives
examples instead of pretending to be exhaustive.

**Counted 2026-09-10**, except where a table says otherwise: a recount is the
whole of one table against its named source, and it stamps that table. The
`event` table drifted 59 → 66 under a stamp that never moved, which is how a
reader learns to disbelieve the stamp instead of the table.

> **This describes the code as it is.** It is updated as each step lands, never ahead of it. A
> reference that documents intent instead of behaviour is the defect this
> repository hit four times on 2026-09-02, and it is the one thing this file
> exists not to do.

---

## event

One fact that already happened, past tense. Never edited, never deleted.
The list of types is [doc/events.json](events.json), and the site draws it as
`/docs/events/`. It is generated from the registry at the bottom of
`packages/domain/src/events.ts` by `packages/domain/scripts/events.ts`, and
`packages/domain/unit/events-json.test.ts` checks it against that registry — so
this section carries no count and no list of its own, and what follows is only
what the manifest does not say.

`RunRefsPublished` is what a claim left on origin, appended on every outcome of
the publish including the ones that are not failures — but on no run that
**landed**, where the publish is skipped and the merge's own push writes no row
([0062](decisions-archive/0062-what-a-claim-leaves-behind.md) §1, `#251`): the
absence of a push had four meanings and a run log could tell none of them apart,
which cost `#250` its whole run. `RunKeptUncommitted` is a stopped run's dirty
tree, committed by the conductor and kept on the arm alone rather than lost with
the worktree (`#468`).

`FindingAccepted`, `FindingProposed` and `FindingDeclined` are the minors a
passing gate raised, and what a person then did with each one. `finding_backlog`
is the projection that reduces them (`#137`).

`PassRouted` is where `proposed` sent an attempt and why (`#271`). It carries
**`chose` beside `to`**, and a `ceiling` naming which limit is the difference: a
judge may choose `implement` and the attempt still go to `waiting` because `refusalFixes`
is spent, and *the decision sent this to a person* and *the decision wanted
another round and there was none* are the two sentences a person reads on the
card. Written by the attempt and not by whatever routed, because the budget is the
workflow's ([0061](decisions-archive/0061-the-recipe-is-the-pipeline.md) §3,
[0064](decisions-archive/0064-a-plugin-declares-the-steps-it-implements.md) §7).
**It was never named `Gate…`** — the allowlist below could only shrink — so for
three days the log carried two vocabularies, which is what a log with two eras
looks like; `#247` ended that with the reset 0061 §7 spends.

`GitHubAppCreated` is the team's own App, minted from a manifest (`#169`). **Two
fields, and the other four values that arrived are the reason**: the private key,
the webhook secret and an OAuth client secret Lingtai has no flow for. The log is
permanent and `projection rebuild` replays it, so what is recorded is the **id
and the slug** — the key goes to a `0600` file, the webhook secret to the env
file, and the OAuth pair is dropped where the conversion is read
(`packages/github/src/manifest.ts`).

`TriageStarted` and `WaitTriaged` are triage's advice, or its failure, on the
ticket's stream, keyed by the wait's `waitId`
([0118](decisions/0118-a-hold-explains-itself.md) §3). `TriageStarted` is
appended before the agent is dispatched; `WaitTriaged` finishes the attempt it
names, with `result` a `TriageResult` (`TriageFailed` \| `TriageAdvised`), so
advice and failure can never be written on the same row. Both carry `by`:
`Agent` (`runtime`, `model` — no `costUsd` or `usage` field on either event; an
agent's cost is a `RunSpent` instead, 0110 §10) or `Mechanical`, where Lingtai
answered without an agent and there is nothing to record (`#414`).

Every type has a Zod payload schema and an entry in `SCHEMA_VER`. A payload
change means bumping that type's version and adding an upcaster in the same
commit — old events are never rewritten.

A **retired** type is one the log holds and nothing appends again: it is named in
`RETIRED` (`packages/domain/src/events.ts:2244`), and the manifest marks each one
`"retired": true`. The outbox pair was retired with the outbox itself
([0022](decisions-archive/0022-the-seams.md)). The refusal is
on the write side because the read side has no honest way to decline a row:
retiring is two things, and only the second can be enforced — stop writing them,
and keep reading them for ever.

A **transition** type is appended when a state changes, never while it lasts.
`ProjectRefused` and `ProjectRecovered` are the pair (`#148`). A conductor's
turn that cannot look at a project — the catch in `conduct.ts`, a recipe that
will not resolve or a client that will not build — appends `ProjectRefused` to
`prj-{project}`, carrying the message, the `ref` the recipe was read from and
the `codeSha` of the refusing process. A later turn that looks at the project
without refusing appends `ProjectRecovered`. Something that fails after the
project was looked at — the issue listing, a run, the merge lane — is reported by
the turn and is not a `ProjectRefused`: that project was read and worked. A turn whose refusal matches the
one on record — same `ref`, same `codeSha`, same message with its digits taken
out — appends nothing, so N sweeps against one broken recipe are one event. The
decision is read off the project's own reduce (`turnTransition`,
`packages/domain/src/project.ts`) and reads no clock
([0027](decisions-archive/0027-the-lease-is-deleted.md)). The same message from another
`codeSha` is a new refusal: that commit is what tells *this recipe is broken*
apart from *this process is too old for a recipe that is fine*. It is not
`DispatchRefused`, which is about tiers and is appended after a claim that a
refusing turn never reaches. A run that `runOnce` stops before its claim is not
a `ProjectRefused` either.

No new project becomes pending, because the event that starts the state is
retired; the pending projects are the ones an older log already holds. A project
is **pending** between `ProjectOnboardingStarted` and
`ProjectConfigured` (`#163`): recorded, visible on the board, and conducted by
nothing. There is no flag and no table — `isRegistered` is `project !== null &&
configHash !== null`, and `configHash` arrives only with a recipe that was read.
`loadProjects()` has filtered on it since before pending existed, which is why
the daemon needed no guard. **What pending waits for is `Recheck`, not an
installation** (`#182`): the wizard that wrote the recipe on this machine
recorded the project only through a client built on the App's installation on
the repository, refusing without one — so every pending project had one when it
was recorded, and that writer no longer exists. What can still refuse is `lingtai add`'s checks: the
installation's permissions, the recipe, or an installation removed since. The
board draws a card with `Recheck` on it, and `Recheck` is `recheck`
(`packages/conductor/src/onboard.ts`): it asks `installationForRepo` first and
answers *not installed* with nothing written, and otherwise runs `lingtai add`'s
own path — the scopes, `~/.lingtai/<project>/recipe.yml`, `ProjectConfigured` —
saying everything `add` said when it refuses. Nothing finishes it
automatically, by decision
([the onboarding wizard](design/the-onboarding-wizard.md)).

`ProjectOnboardingStarted` is retired: it is still parsed and reduced for logs
that hold it, and nothing appends it. A project starts today with `lingtai add`,
whose stream begins at `ProjectConfigured`.

<!-- streams:begin -->
## stream — 11 prefixes, unbounded instances

Generated from `doc/events.json` by `pnpm events:generate` — edit `STREAMS` and `PREFIXES` in
`packages/domain/scripts/events.ts`, not this.

The events about one thing, in order. The **prefixes** are a closed set,
validated by regex in `packages/domain/src/envelope.ts`. The streams themselves
are not — one per work item, attempt, lane and project, forever.

| Prefix | One per | State | Event types |
|---|---|---|---|
| `ticket-` | issue, `ticket-{project}-{issue}` | [TicketState](glossary.md#the-log-and-its-states) | [TicketDiscovered](events.json#TicketDiscovered), [TicketClaimed](events.json#TicketClaimed), [TicketContinued](events.json#TicketContinued), [TicketReleased](events.json#TicketReleased), [WaitStarted](events.json#WaitStarted), [WaitResolved](events.json#WaitResolved), [TicketSplit](events.json#TicketSplit), [SplitStarted](events.json#SplitStarted), [SplitChildWritten](events.json#SplitChildWritten), [SplitLinkWritten](events.json#SplitLinkWritten), [SplitFailed](events.json#SplitFailed), [TicketLinked](events.json#TicketLinked) *(retired)*, [TicketLanded](events.json#TicketLanded), [TicketSatisfied](events.json#TicketSatisfied), [FindingsVoided](events.json#FindingsVoided), [TicketClosed](events.json#TicketClosed), [DispatchRefused](events.json#DispatchRefused), [RunSpent](events.json#RunSpent), [EndActionsResolved](events.json#EndActionsResolved), [IssueUpdated](events.json#IssueUpdated), [IssueUpdateFailed](events.json#IssueUpdateFailed), [DiscussionHeld](events.json#DiscussionHeld), [PromptEdited](events.json#PromptEdited), [TriageStarted](events.json#TriageStarted), [WaitTriaged](events.json#WaitTriaged) |
| `pass-` | attempt, `pass-…` | [AttemptState](glossary.md#the-log-and-its-states) | [RunStarted](events.json#RunStarted), [RunPrompted](events.json#RunPrompted), [RunTouchedFile](events.json#RunTouchedFile), [RunContextExhausted](events.json#RunContextExhausted), [RunAwaitingInput](events.json#RunAwaitingInput), [RunProducedDiff](events.json#RunProducedDiff), [RunRefsPublished](events.json#RunRefsPublished), [RunKeptUncommitted](events.json#RunKeptUncommitted), [RunAppliedKeptWork](events.json#RunAppliedKeptWork) *(retired)*, [RunProposedCompletion](events.json#RunProposedCompletion), [RunFinished](events.json#RunFinished), [SandboxBoundaryRecorded](events.json#SandboxBoundaryRecorded), [SandboxConnectionsRefused](events.json#SandboxConnectionsRefused), [RunFailed](events.json#RunFailed), [RunSpent](events.json#RunSpent), [StepsResolved](events.json#StepsResolved), [StepStarted](events.json#StepStarted), [StepEnded](events.json#StepEnded), [MergeLaneWaited](events.json#MergeLaneWaited), [PassRouted](events.json#PassRouted) *(retired)*, [ProposalRouted](events.json#ProposalRouted), [StepRerunInPlace](events.json#StepRerunInPlace) *(retired)*, [StepRedone](events.json#StepRedone), [AcceptanceModeDecided](events.json#AcceptanceModeDecided), [AcceptanceLooked](events.json#AcceptanceLooked) |
| `int-` | base branch, `int-{project}-{base}` | [IntegrationState](glossary.md#the-log-and-its-states) | [IntegrationAttempted](events.json#IntegrationAttempted), [IntegrationRefused](events.json#IntegrationRefused), [IntegrationSucceeded](events.json#IntegrationSucceeded), [BaseChecked](events.json#BaseChecked), [BaseFixProposed](events.json#BaseFixProposed) |
| `prj-` | repository, `prj-{project}` | [ProjectState](glossary.md#the-log-and-its-states) | [ProjectOnboardingStarted](events.json#ProjectOnboardingStarted) *(retired)*, [ProjectConfigured](events.json#ProjectConfigured), [ProjectRecipeChanged](events.json#ProjectRecipeChanged), [ProjectSandboxObserved](events.json#ProjectSandboxObserved), [ProjectRefused](events.json#ProjectRefused), [ProjectRecovered](events.json#ProjectRecovered), [ProjectPaused](events.json#ProjectPaused), [ProjectRemoved](events.json#ProjectRemoved), [ProjectResumed](events.json#ProjectResumed), [ProjectPrNumbered](events.json#ProjectPrNumbered), [ProjectPrHosted](events.json#ProjectPrHosted) |
| `pr-` | PR, `pr-{project}-{n}` | [PrState](glossary.md#the-log-and-its-states) | [RunPrompted](events.json#RunPrompted), [RunSpent](events.json#RunSpent), [StepEnded](events.json#StepEnded), [PrDraftTicketAdded](events.json#PrDraftTicketAdded), [PrSubmitRequested](events.json#PrSubmitRequested), [PrSubmitRefused](events.json#PrSubmitRefused), [PrInProgress](events.json#PrInProgress), [PrFixLanded](events.json#PrFixLanded), [PrMainConflicted](events.json#PrMainConflicted), [PrStepDone](events.json#PrStepDone), [PrWaiting](events.json#PrWaiting), [PrPushed](events.json#PrPushed), [PrDraftOpened](events.json#PrDraftOpened), [PrCiSkipped](events.json#PrCiSkipped), [PrCiFollowing](events.json#PrCiFollowing), [PrChecked](events.json#PrChecked), [PrCiRerun](events.json#PrCiRerun), [PrCiFailureRead](events.json#PrCiFailureRead), [PrFixOpening](events.json#PrFixOpening), [PrFixOpened](events.json#PrFixOpened), [PrOpened](events.json#PrOpened), [BranchSynced](events.json#BranchSynced), [PrOutsideMerged](events.json#PrOutsideMerged), [PrMergedBack](events.json#PrMergedBack), [PrMergeBackFailed](events.json#PrMergeBackFailed), [PrCaughtUp](events.json#PrCaughtUp), [PrCatchUpFailed](events.json#PrCatchUpFailed), [SyncRoundStarted](events.json#SyncRoundStarted), [SyncRoundRefused](events.json#SyncRoundRefused), [PrMerged](events.json#PrMerged), [PrClosed](events.json#PrClosed), [PrRoundsGranted](events.json#PrRoundsGranted), [PrRetryRequested](events.json#PrRetryRequested), [PrHeadAdopted](events.json#PrHeadAdopted), [PrBackRequested](events.json#PrBackRequested), [PrSummaryWritten](events.json#PrSummaryWritten), [PrSummaryNotWritten](events.json#PrSummaryNotWritten), [PrSummaryEdited](events.json#PrSummaryEdited), [PrDescriptionPushed](events.json#PrDescriptionPushed) |
| `ctl-` | control stream: `ctl-conductor` (one per machine) and `ctl-github-app` | [ControlState](glossary.md#the-log-and-its-states) (`ctl-conductor`); none for `ctl-github-app` | [ConductorPaused](events.json#ConductorPaused), [ConductorResumed](events.json#ConductorResumed), [DayCeilingReached](events.json#DayCeilingReached), [DayCeilingLifted](events.json#DayCeilingLifted), [ConductorShutdownRequested](events.json#ConductorShutdownRequested), [ConductorStarted](events.json#ConductorStarted), [ConductorShutdownWithdrawn](events.json#ConductorShutdownWithdrawn) *(retired)*, [QueueChanged](events.json#QueueChanged), [RunRequested](events.json#RunRequested), [ContinueRequested](events.json#ContinueRequested), [DiscussionRequested](events.json#DiscussionRequested), [Reconciled](events.json#Reconciled), [GitHubAppCreated](events.json#GitHubAppCreated) |
| `chat-` | discussion, `chat-…` | [ChatState](glossary.md#the-log-and-its-states) | [RunSpent](events.json#RunSpent), [DiscussionAsked](events.json#DiscussionAsked), [DiscussionAnswered](events.json#DiscussionAnswered) |
| `ext-` | extension, `ext-subscribers` (the only one so far) | none | [PluginFailed](events.json#PluginFailed) |
| `bkl-` | finding, `bkl-{project}-{key}` | [Finding state](glossary.md#the-log-and-its-states) | [FindingAccepted](events.json#FindingAccepted), [FindingProposed](events.json#FindingProposed), [FindingDeclined](events.json#FindingDeclined) |
| `rcp-` | recipe, `rcp-{configHash}` | none | [RecipeRecorded](events.json#RecipeRecorded) *(retired)* |
| `acct-` | platform account on this machine (a runtime, or `github`), `acct-{account}` | [AccountState](glossary.md#the-log-and-its-states) | [AccountLimitReached](events.json#AccountLimitReached), [AccountLimitLifted](events.json#AccountLimitLifted) |

- [RunPrompted](events.json#RunPrompted) is on `pass-`, `pr-` — the prompt is recorded beside the `RunSpent` it belongs to: on an attempt (`pass-`) or on a PR whose conflict agent ran (`pr-`).
- [RunSpent](events.json#RunSpent) is on `pass-`, `chat-`, `ticket-`, `pr-` — spend is recorded on the stream of whatever spent it: an attempt (`pass-`), a discussion (`chat-`), a ticket-level agent such as triage (`ticket-`) or a PR (`pr-`).
- [StepEnded](events.json#StepEnded) is on `pass-`, `pr-` — a step's outcome is recorded on an attempt (`pass-`), or on a PR for the review of a conflict agent's resolution (`pr-`), so its minors are read the same way.

On no stream: [OutboxDelivered](events.json#OutboxDelivered) *(retired)*, [OutboxFailed](events.json#OutboxFailed) *(retired)*.
<!-- streams:end -->

`ctl-github-app` is the installation's App and holds one event per creation
(`#169`). It is beside `ctl-conductor` rather than on it because the daemon
appends to that stream while it runs, and a board recording an App would race a
turn for the version — `ext-subscribers` is apart for the same reason.

## upcaster — 15 chains, 20 steps

A function reading an older event shape and returning the current one.
Source: `UPCASTERS` in `packages/domain/src/upcast.ts`.

| Type | Step | What changed, and why the honest reading is the one given |
|---|---|---|
| `ProjectConfigured` | 1 → 2 | `owner` — the repo name alone could not reach GitHub again. v1 events get `null`, not a guess. |
| `ProjectConfigured` | 2 → 3 | `base` — defaulting to the repo's default branch is only right by convention, and admin's default was a feature branch. `null` means "ask GitHub", which is what those runs did. |
| `Reconciled` | 1 → 2 | each finding gained `action` |
| `TicketClaimed` | 1 → 2 | `title` and `kind`, because the queue left the log |
| `TicketClaimed` | 2 → 3 | `leaseUntilMs` **removed** ([0027](decisions-archive/0027-the-lease-is-deleted.md)). The reason it is a step at all: the log holds thousands of these timestamps and none is rewritten, so the reader is what stops believing them |
| `RunStarted` | 1 → 2 | `invocation` — the command, the tier and the limits as applied, where there had been only the runtime's name (`#88`) |
| `RunPrompted` | 1 → 2 | the prompt text and not only its length (`#88`) |
| `WaitTriaged` | 1 → 2 | `ContinueConflict` left the advice (#591); a stored one reads as `GrantFixRound`, which is what a conflict is answered by now |
| `AccountLimitReached` | 1 → 2 | `runtime` became `account`, which names a platform (a runtime, or `github`) — [0126](decisions/0126-a-stop-is-a-lock-and-an-unlock.md) §2, #1212. The value is unchanged: every runtime is an account |
| `AccountLimitLifted` | 1 → 2 | the same rename, on both shapes (with `by` and without) |
| `PromptEdited` | 1 → 2 | `hash` and `basedOn` (`#104`). Both null: the digest could be recomputed from `text`, but recomputing it and recording it are different claims |
| `TicketReleased` | 1 → 2 | `cause: Restart{restart}` is `NewAttempt{newAttempt}` (0108, #1241). A release with no cause stays without one |
| `ProposalRouted` | 1 → 2 | a candidate's `FixRound`, `MergeBase` and `Requeued{Restart}` are `FixRefusal`, `MergeBaseBranch` and `Requeued{NewAttempt}`, and an excluded candidate's `ceiling` is named for its bound (`rounds` → `refusalFixes`, `conflict-rounds` → `conflictResolutions`, `restarts` → `newAttempts`, `base-merges` → `baseBranchMerges`), in the offer and in an escalated decision (#1241) |
| `RunKeptUncommitted` | 1 → 2 | `arm` became `ref`, which names `agent/<n>` for a new row (0108 §20, #1243). The value is unchanged: an old row's WIP is on the arm it named |
| `PassRouted` | 1 → 2 | the same rewrite, on the retired type's rows |
| `WaitStarted` | 1 → 2 | a `ProposedEscalated` whose excluded candidate hit a ceiling names the ceiling by its bound (#1241) |
| `WaitResolved` | 1 → 2 | a person's resolution is named for the move it asks for: `GrantFixRound` is `FixRefusal`, `RerunStep` is `RedoStep`, `Requeue` is `StartNewAttempt` and `EditBodyAndRequeue` is `EditBodyAndStartNewAttempt`; every other tag and every field is unchanged (0108, #1267) |

**The counts in this heading are counted off the table, never computed.** Each
of the **fifteen** chains below is its own row — a heading that is arithmetic on a
number nobody re-derived is how a reader comes to believe a row is stale and
deletable.

**`FixRequested`, `StepDidNotFinish` and `StepPassed` had rows here and do not
any more.** The phase-2 switch (#502, 0120) deleted all three types outright —
their payload lives on `StepEnded`'s `outcome` now — and reset the log, so
there is no stored row left for either chain to walk.

**`WorkItemBlocked` had a `1 → 2` row here and does not any more.** #445
replaced its payload in place with `{hold}` rather than bumping to a third
version, because before 1.0 the log is reset rather than carried forward
(0118 §1) — there is no upcaster from either the v1 or the v2 shape, so a
stored row of either one now fails this type's own zod parse rather than
growing this table a third row for a history the reset is about to spend.
Refusing such a row by name, at daemon start and in `lingtai doctor`, rather
than failing partway through a reducer, is #451 and is not done yet; until it
lands, a person resets the log before any daemon restarts onto this commit.

**The nine `1 → 2` steps went when the log went**, on 2026-09-27 (`#247`).
[0061](decisions-archive/0061-the-recipe-is-the-pipeline.md) §7 said this history would
be spent by **resetting** it rather than migrating it;
[the-pipeline](design/the-pipeline.md)'s T5b reduced the old log into
[013](experiments/013-the-log-before-the-third-reset.md) and the cut followed.
A store that holds no row holds none at version 1 either, so the nine
`SCHEMA_VER`s and the nine steps beneath them came down in one commit — which
is the only shape this was available in. At `StepPassed` the step could not have
come down alone: that type sat at 3 with `findings` above the rename, and *an
unbroken chain of steps for every type past version 1* makes a hole at 1 as loud
as a missing step.

**`StepsResolved` came all the way down to 1 rather than to 3.** Its other two
steps — a `recipe` nothing recorded before 0047, and a five-step plan widened to
the ten 0058 §3 named — are about the same vanished rows, and both were written
in the payload's old spelling: `points` of `gate`, which `#247` renamed to
`steps` of `step`. Kept, they would have had to claim a history in words that
history never used. What a lowered version costs while a row still stands at it
is the reason none of this could be done early: every such row goes down
`upcast`'s *the writer is newer than the reader* branch, which names the wrong
party.

**The mechanism is untouched, and that is the point**
([0001](decisions-archive/0001-event-sourcing.md)): it was built before it was needed,
because the first upcaster is written under time pressure against real history,
and a Lingtai whose log nobody may reset will want it. Nine chains still stand
here for the types the rename never touched.

Every other type is still at version 1. `SCHEMA_VER` is derived from `BUMPED` in
`packages/domain/src/events.ts`; everything absent from it is 1.

## projection — 1

A regular Postgres table built by replaying the log. Holds no truth of its own.
Source: `taskViewProjection` in `packages/projector/src/task-view.ts`, wired in
`apps/cli/src/projector.ts`.

| Name | Answers | Owns its table? |
|---|---|---|
| `task_view` | what is the current state of every task the board shows | yes — `create`/`reset` build and drop it, along with `task_view_run` |

There were two. The `outbox` projection is gone with the outbox itself
([0022](decisions-archive/0022-the-seams.md)), dropped by the
`20260904T2359_drop_outbox` migration; `task_view` is now a reducer and nothing
else, with the queue cache gone the same way. **Nothing writes to it but the
projection**, and the way to correct it is `lingtai projection rebuild
task_view` — replay, never a repair by hand.

## task state — 5, board lane — 4

Source: `LABEL_STATES` in `packages/domain/src/streams.ts:61`, re-exported as
`TaskState` by `packages/projector/src/task-view.ts:65`.

`queued` · `running` · `verifying` · `waiting` · `landed`

**The board shows four**: `verifying` reduces into `running` (ADR 0016 §8). From
an operator's seat "the agent is working" and "the build is running" are the
same fact — the machine is busy and you are not needed. `waiting` is the lane
the board exists for, and it stays its own.

The state survives because it is a real distinction *in the log*; only the
column is merged.

**It was `gates` until `#247`**, and it is a *stored* value, so the rename is
`lingtai projection rebuild task_view` and not only a diff. `#249` left it
standing because the phase had no word under ten steps — `proposed` is a step
rather than a phase; the word is what the attempt does between an agent proposing
completion and an item landing, and it is the one `verify-failed` carries for
the way that phase ends badly.

`queued` is the only one not driven by an event — it comes from GitHub, because
Lingtai never decided which issues exist ([ADR 0012](decisions-archive/0012-one-task-view.md)).

## policy — every number that decides behaviour

Every other section counts a **kind**: event types, steps, doctor checks,
tiers. This one lists **limits** — the numbers that decide what a run is told,
what it may spend and how long a card survives. Nothing here names a thing; each
row is a rule, and until [0029](decisions-archive/0029-the-prompt-budget-is-the-recipes.md)
this file had no shape that could hold one.

That gap is why six of these lived in three source files with **no mention
anywhere in `doc/`, `README.md` or `CLAUDE.md`** (`#96`). They were well
commented where they sat — `agent-gate.ts` cited experiment 001's diff size as
its evidence — and being well commented is not the same as being findable. It is
the same structural gap that hid the lease ([0027](decisions-archive/0027-the-lease-is-deleted.md))
and the backoff ([0028](decisions-archive/0028-the-backoff-is-the-recipes.md)).

**A limit is either the recipe's or Lingtai's, and the column says which.** A
number a repository should be able to choose belongs in the recipe (0016 §7);
one that governs the log or the board belongs in code, and then this table is
where its value is written down.

### what a run may reach — `sandbox`, the recipe's

Checked when the recipe resolves, in `packages/recipe/src/sandbox.ts` and
`sandbox-block.ts` ([ADR 0127](decisions/0127-what-an-agent-can-reach.md) §13). [Safety](safety.md#turning-it-on) shows one complete block.

- `network.allow`, `write` and `deny` only add: none removes a built-in entry. A
  network entry is a hostname or `*.` and a hostname, with no scheme, port or path.
- A path is `~/…` or absolute. A relative path is refused.
- `enabled: false` with `required: true` is refused: a project cannot need a
  sandbox and not have one.
- A `write` or a `deny` that is, lies inside or contains a protected path is
  refused: the deny list, `~/.lingtai`, the mirror, the runtimes' configuration
  directories (`~/.claude`, `~/.claude.json`, `~/.codex`) and the host's tool and
  cache directories. `$HOME`, or a path containing it, is refused; `~/work/fixtures`
  is not. A `deny` is also refused inside the worktree or the mirror, because the
  run's `allowRead` overrides `denyRead` there.
- A recipe that still says `runtime.tier` is refused, with its replacement by
  value (`packages/recipe/src/resolve.ts:295-305`): `tier: sandboxed` becomes
  `sandbox: { enabled: true, required: true }`, and `tier: guarded` or
  `tier: open` is deleted. Lingtai does not rewrite the file.

### where acceptance cases run — `verify`, the recipe's

Checked when the recipe resolves, in `packages/recipe/src/verify-block.ts`
([ADR 0132](decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md) §1, §6 and §12). **Optional, and
nothing in it is defaulted by the schema**, so a recipe without the block keeps the `configHash` it had;
`verifyOf` in `settings.ts` supplies the defaults. The block is strict: a key it does not list is refused.

| key | meaning | default |
|---|---|---|
| `cases` | where a ticket's cases live; a relative path, no `..`, and it must contain `{{issue}}` (`verify-block.ts:163-174`) | `e2e/cases/{{issue}}.md` (`:19`) |
| `example` | the example cases file the acceptance agent is shown; a relative path (`:175-184`) | `e2e/example.md` (`:20`) |
| `seeds` | the directory whose subdirectories are seeds, each holding a `SEED.md`; a relative path, no `..` (`:185-190`) | `e2e/seeds` (`:22`) |
| `seedModel` | the model that runs a `given:` line, an alias (`haiku`) or a full id (`claude-haiku-5-5`); shaped, not looked up, so a well-formed id that does not exist passes here and fails when the run starts (`:24-36`, `:156-162`) | `claude-haiku-5-5` (`:25`) |
| `environments.<name>` | where the cases run | none |

An environment holds:

| key | meaning | default |
|---|---|---|
| `runs-on` | only `local` until 0.18 (`verify-block.ts:66-74`) | required |
| `run` | only `ai` until 0.18 (`:75-81`) | required |
| `workdir` | relative to the checkout's top level, no `..` (`:82-89`) | `.` |
| `ports` | a map from a name to `free`, or to a port number from 1024 to 65535; `/tcp` after either marks a port that is not HTTP (`db: 5432/tcp`). A name starts with a letter and holds letters, digits, `_` and `-`. An empty or other value is refused (`packages/verify/src/placeholders.ts:17-35`) | none |
| `env` | one-off values for the processes; a value that reads a `LINGTAI_*` variable is refused (`:93-104`) | none |
| `setup` | run once, before `start` | none |
| `start` | the application; it runs in a process group of its own until the environment stops | required |
| `ready` | an http URL, or a list of them; the run goes on once every one answers | required |
| `open` | where the browser starts; a `do: open /path` is relative to it | the origin of the first `ready` |
| `reset` | run before every case but the first; returns the data to what `setup` left without restarting `start` | none |
| `clean` | run when the environment stops, after `start` is stopped and on a failure too; removes what lies outside `{run:dir}` | none |
| `timeout` | a positive duration for `setup` and `ready`, and a `given:` line's whole time (`:90-92`) | `120s` |

**Two placeholders, `{run:dir}` and `{port:<name>}`**, are expanded in `env` values, `setup`, `start`, `ready`,
`open`, `reset`, `clean`, a seed's `SEED.md` body and a `given:` sentence (`placeholders.ts:58-62`,
`verify-block.ts:123-140`). `{run:dir}` is a directory made for the run and removed after it, unless `--keep`;
`{port:<name>}` is the port that name got. A seed's params are not placeholders: each is an environment variable of its
own name in every command the seed runs, so a command reads it as `"$name"` (`packages/verify/src/seed-lint.ts`). **Any
other `{…}` is shell text and is left alone.** The retired
spellings are refused at resolve, each naming its replacement (`placeholders.ts:40-55`):

- the placeholder the run directory used to be written as, a word `tmp` in braces: *write `{run:dir}`*;
- a `port` in braces with no name after it: *declare the port in `ports` and write `{port:<name>}`*;
- `{port:<name>}` for a name `ports` does not declare, and any `{run:…}` but `{run:dir}`.

A recorded `StepsResolved` that an earlier recipe wrote with those spellings is still read: only today's recipe is held to
the grammar (`verify-block.ts:44-49`).

**What `ports` gives.** A `free` port is asked of the system for every run; a number is the port wanted, not a
promise: when something holds it Lingtai takes a free one and the environment log says so. Nothing is locked, and
every placeholder carries the port the run actually got. The ports are held together until `start` is about to be
spawned, so two names never get one number and nothing takes a number while `setup` runs
(`packages/verify/src/environment.ts:329-335`).

**`reset` and `clean`.** With a `reset`, the application stays up between cases and `reset` returns its data to
what `setup` left; without one, the environment is stopped and `setup` and `start` run again, on new ports, before
each case after the first (`environment.ts:36-41`). A `reset` that fails falls back to that restart and the log says
so. **`clean` belongs to an environment instance, not to the run**: it runs when that instance stops, so without a
`reset` it runs once per case, each time with the ports and `{run:dir}` of the instance it cleans. It runs even
when `setup`, `start` or `ready` failed partway, and without the run's abort signal, so a Ctrl+C still cleans. A
`clean` that fails is only written to the log and changes no verdict (`environment.ts:531-541`).

**An example**, built from this repository's own commands. The port's name is the project's to choose, and the
database is a SQLite file under `{run:dir}`, so there is nothing for `clean` to remove:

```yaml
verify:
  environments:
    web:
      runs-on: local
      run: ai
      ports:
        board: free
      env:
        LINGTAI_HOME: '{run:dir}/home'
        LINGTAI_BOARD_PORT: '{port:board}'
        LINGTAI_BOARD_HOST: 127.0.0.1
        NEXT_TELEMETRY_DISABLED: '1'
      setup: pnpm e2e:init
      reset: pnpm e2e:reset
      start: pnpm --filter @lingtai/board dev
      ready: http://127.0.0.1:{port:board}/
      timeout: 180s # the board's first start on a tree with no `.next` took 61 s
```

`LINGTAI_HOME` here is a one-off value for the application, not a name Lingtai reads for itself: a *key* that
starts with `LINGTAI_` is fine, a *value* that reads one (`$LINGTAI_X`, `${LINGTAI_X}`) is refused. The environment
declares no seed: seeds are the project's, in the directory `verify.seeds` names.

- **A run** (`lingtai verify run <cases> --env <name>`) gives each environment a fresh `{run:dir}` and its ports,
  runs `setup`, starts `start` in a process group of its own, waits for every `ready` to answer, runs the cases, and
  stops the group: `SIGTERM`, five seconds, `SIGKILL` (`environment.ts:310-313`). The base is the origin of `open`,
  else of the first `ready`.
- The process sees `PATH HOME TMPDIR LANG USER LOGNAME` and the declared `env` — never this process's own
  environment (`environment.ts:108-115`).
- `setup` failing, a restart failing, `start` exiting, a `ready` not answering, or a cases file
  that does not parse is an *environment failure*: exit 2, the step and the last 40 lines of its output, never red.
  The whole log is `<out>/environment.log`.
- A group member that outlives the stop is named; so is a port that cannot be bound again. `{run:dir}` is removed
  unless `--keep`.
- Stopped on a red, a failure, a defect and Ctrl+C. **A `SIGKILL` of the CLI itself cannot be covered.**

#### the cases file

Markdown at the path `verify.cases` names for the ticket, one `## ` heading per use case, each line a step that
begins `given:`, `do:`, `check:` or `look:` (`packages/verify/src/cases.ts:24`). The acceptance agent writes it at
`implement`, beside the implementer and checked by a small model (`verify.checkModel`); the implementer may not change it,
nor anything under `verify.seeds`.

- `given: <seed> <sentence>` names the lowest seed whose data this case needs, a directory under `verify.seeds`, and
  says in a sentence what state that is; the seed's `needs` chain runs first (see *a seed*). One leading `——`, `—` or `--` before the sentence is punctuation, not part of it (`cases.ts:102-109`). A
  case may have several, and they run in order before its first `do:`. The sentence is not JSON and not
  validated: the model that runs the seed reads it.
- `do: open /path` is navigation, and `do: open /path at <W>×<H>` sets the window to W×H first (`at <W>` alone keeps the
  height at 720; every case starts at 1280×720, `packages/verify/src/window.ts:1`), `do: <instruction>` is one action, `check: <description> <op> <expected>` compares
  a value read from the page (`=`, `contains`, `matches`, `count =`), and `look: <question>` is observed and decides
  nothing yet (0132 §2, §9).

#### a seed

A directory under `verify.seeds` whose name is the seed's: letters, digits, `_` and `-`, starting with a letter
or digit (`packages/verify/src/seed-name.ts:2`). It holds a `SEED.md` and the files that file uses. A directory with
no `SEED.md` is a helper folder and is skipped; a seed whose `SEED.md` is refused is reported and left out
(`packages/verify/src/seeds.ts:107-132`).

- **One kind of data, its state in params.** A seed makes one kind of the application's data (a project, a ticket,
  an attempt), never a scenario; what state that data is in is a param, not part of the name. A new state is a new param
  on the seed that makes that data, and only a new kind of data is a new seed.
- **The frontmatter** has `name` (the directory's name), `description` (what data it makes and when to use it),
  `run`, `taken-if`, `needs` and `params`, and optionally `taken-when`. `run:` and `taken-if:` are commands, each
  answering one JSON line (below); a `SEED.md` without either is refused by name, saying what to write. `needs` is a list of seed names whose data must exist first (`needs: [project]`); absent, it
  needs nothing. A `needs` that is not a list, names no seed, names a refused seed or forms a cycle refuses the seed
  with the reason (`packages/verify/src/seeds.ts`). `params` maps a param's name to one line of
  text saying what it is, for the params call to read and never validated. The four seeds in `e2e/seeds/` are `project`
  (`project`), `ticket` (`project`, `number`, `title`, `kind`), `attempt` (`project`, `ticket`, `until`, `red`,
  `evidence`, `worktree`) and `pr-history` (`project`, `merged`, `closed`).
- **The two commands** are run by Lingtai, never by a model, each with every param as an environment variable of its
  own name (`"$name"` in a shell, `os.environ['name']` in Python; a param name is lower-case letters, digits and `_`),
  and Lingtai never rewrites a command. Each prints one JSON object as the last line of its stdout, read by
  `packages/verify/src/seed-answer.ts`; the exit code is ignored when that line is valid:
  - `taken-if: <command>` answers `{"taken": true|false, "message": …}`;
  - `run: <command>` answers `{"made": true, "message": …}`;
  - either answers `{"is_error": true, "message": …}` when it could not do its job. A last line that is not one JSON
    object, lacks the key of its command, or a command killed at the timeout or by a signal, is `is_error` too, and
    `is_error` is never `taken: false`: a check that could not look says nothing about whether the data is there.
  - `taken-when: <what a page shows>`, optional and on the lowest seed only, is checked in the browser once the
    cookies are loaded, the model answering YES or NO (`packages/verify/src/run.ts`).

  **The body** is for the person reading: Lingtai never reads it. A body that ends in an old `taken-if:` or
  `taken-when:` line is refused, saying to move it into the frontmatter.
- **A missing parent is said, never made.** A seed whose `run:` finds its parent's data absent answers `is_error` and
  names the seed to run first (`e2e/seeds/lib/seeds.ts`); it never makes its parent's data.
- **Signing in.** A seed that signs in writes its cookies to `{run:dir}/cookies.txt` in curl's `-c` format, and
  Lingtai loads them into the browser before the case's first `do:` (`packages/verify/src/cookies.ts`).

#### how a `given:` line runs

Lingtai walks `needs` up from the seed the line names, parents first, and prints the chain (`chain: project → ticket →
attempt`; `chainOf`, `seed-loop.ts:134`). One call of `verify.seedModel` is then given every seed's `params` in the
chain and the sentence, and answers each seed's params (`seed-loop.ts:163-176`); they are printed, `params <seed>:
k="v", …`. Then from the top, for each seed Lingtai calls `taken-if:` with its params: taken, the seed is skipped
(`<seed>: skipped (taken)`). Not taken, it calls `run:` and then `taken-if:` again, which must now say taken
(`<seed>: took`); anything else is a seed that did not take, with both messages. `is_error` from any call stops the
line with its message. A second `given:` in one case therefore does not make the same project again, and does make a
different one, whatever language the check is written in. When no seed makes a kind of data the chain needs, the run
stops and names the missing kind.

No model runs a seed: the only model call of a line is the one that chooses the params. The two commands run in the
seed's directory with the placeholders `{run:dir}` and `{port:<name>}` expanded, and the line is bound by the
environment's **`timeout`**, checked before every call (`packages/verify/src/seed-loop.ts`).

**The shell is Lingtai's process, not the model's**, so it holds no credential: each command is Lingtai run again
as a one-shot sandbox, in the seed's directory (`apps/cli/src/seed-shell.ts:1-10`, `:48-86`).

- It writes only `{run:dir}`; the seed's directory is read-only.
- It sees the environment's `env` and the carried names, and nothing of the conductor's (`seed-shell.ts:69`).
- It reaches no host but this machine. HTTP reaches only the ports this run declared, through the sandbox's proxy.
- **A `/tcp` port cannot be opened alone**, since a database client does not use the proxy: when the environment
  declares one, the shell may reach every port on this machine, and `seeds.log` and the report say so
  (`seed-loop.ts:27-28`).
- A host that cannot sandbox is an environment failure with the sandbox's own sentence; the shell is never run
  without one (`seed-shell.ts:88-95`).

Every command, its exit code, its whole output (both streams) and the answer read from it go to `seeds.log` beside `environment.log`. **A seed that does
not take is red and buys a fix round**, not an environment failure: the seed was tried on the branch it came
from, and on this branch only the code has changed.

#### the commands that make seeds

[`lingtai seed run`, `seed write`, `seed merge`, `seed drop`, `seed list` and `seed show`](cli.md#lingtai-seed) and
[`lingtai verify init`](cli.md#lingtai-verify) are
described, with every flag, on the CLI page (`seed write` first extends the seed that makes that kind of data with a param, and writes a new seed only for a kind no seed makes); the code is `apps/cli/src/verify-seed.ts`, `seed-branch.ts` and
`verify-init.ts`.

### what a run is given — `runtime.budget`, the recipe's

Together these are the answer to *what does an agent know about why the last
attempt failed*, which is the premise of `#82`. It was also `repair`'s
([0025](decisions-archive/0025-a-failure-buys-one-agent.md)), and a refusal buys no run
to be told anything since `#143` — so what carries a failure forward is the
attempt history in `{{failure}}`, and the round inside the attempt, which is handed
the refusal verbatim. An agent that cannot see the failure repeats it.

| Key | Default | What it decides | Applied by |
|---|---|---|---|
| `runtime.budget.evidence` | `2000` chars | how much of one earlier failure's output the next prompt quotes verbatim | `clamp` in `packages/conductor/src/attempts.ts` |
| `runtime.budget.attempts` | `5` rows | how many attempts the history table names before "and N earlier" | `attemptBrief`, same file |
| `runtime.budget.findings` | `5` | how many of a review gate's findings are carried into the next attempt | `attemptOutcome`, same file |
| `runtime.budget.diff` | `400000` bytes | past this, the diff handed to a **review agent** is truncated | `buildReviewPrompt` in `packages/actions/src/agent-action.ts` |

The `diff` default is [experiment 001](experiments/001-cold-review-issue-58.md)'s
reasoning: its diff was 1391 lines across 6 files and fitted comfortably, and far
past that is a work item scoped too large — which the compaction counter already
reports. A megabyte produces a worse review, not a better one.

### what an attempt may spend — `runtime.limits`, the recipe's

A failure is answered in three layers, and a person is the last of them
(0108 §6, §16): **a rule** answers what is mechanical or transient, free;
**a judge** (within the bounds) or **triage** (where a wait would open) **names
a cause**, and the system chooses the action and carries it out; **a person** is
asked only for a *limit* (a bound is spent), an *unclear* requirement or a broken
*environment*. This section is the bounds. The keys are grouped by what each
one counts, and each bounds exactly one action (0108 §8):

- `run` bounds **one agent run**;
- `attempt` bounds what **one attempt** may buy: how many times it sends the
  agent back, and how many times it resolves a conflict;
- `ticket` bounds what **one ticket** may buy: how many attempts.

The number anybody actually wants is the product, and it is computed once —
`attemptCeiling` — so `lingtai add`, the board's chip and `lingtai shutdown` cannot
say different things about the same recipe
([0039](decisions-archive/0039-the-worktree-is-the-whole-of-a-pass.md) §3,
0108 §8).

| Key | Default | What it decides |
|---|---|---|
| `runtime.limits.run.turns` | `300` | turns before the runtime stops the agent, **per run** |
| `runtime.limits.run.wall` | `2h` | wall clock before the same, **per run** |
| `runtime.limits.run.usd` | *(none)* | a dollar ceiling before the runtime stops the agent, **per run** (`#370`). No default, unlike `turns` and `wall` — absent means no dollar ceiling, and `lingtai doctor` says so (`usd — none declared`) rather than assuming unbounded or reading a Codex project red forever the way a defaulted `turns` would. **A `copilot` or `antigravity` run is unpriced** (`costUsd: null`, `packages/agent/src/acp.ts:323`): `run.usd` never stops a run on it, and `turns` and `wall` are what bound it. The day's ceiling does not see a Copilot run, which names no model; an Antigravity run names its model, so where a rate for that model has been fetched the day's ceiling counts an *estimate* of it (`packages/projector/src/spend.ts`) |
| `runtime.limits.attempt.refusalFixes` | `6` | how many times an attempt sends the agent back **into the same worktree**, carrying what a build or review refused. `0` buys no fix, and a refusal then goes to a person |
| `runtime.limits.attempt.conflictResolutions` | `6` | how many times an attempt sends the agent back to resolve a merge conflict. Two things that mean differently have two names even where their values agree. `0` buys no resolution |
| `runtime.limits.ticket.newAttempts` | `2` | how many times a spent attempt **starts the ticket over** from the base instead of asking a person. It is bought when a cause says the approach was wrong (`WrongApproach`, from a judge at `findings` or triage) or a conflict has a `Contradicting` hunk — whether or not `refusalFixes` is spent (`actionFor`, `packages/domain/src/failure/respond.ts`). A red build buys one only when triage names `WrongApproach` after its `refusalFixes` are spent (`StartNewAttempt` is permitted for `BuildRed`); a conflict with only mechanical hunks never does. Not a daemon restart. `0` means a spent attempt asks a person |
| `gates.<point>[].timeout` | `15m` | per process action, not per point |
| `source.backoff` | `1h`, flat | how long a failed attempt keeps its own ticket out of the queue — its own section, below |

`runtime.limits.rounds` and `runtime.limits.restarts`, and a `turns`, `wall` or
`usd` written directly under `runtime.limits`, are **refused by name**, and the
refusal says which key replaced each (`retiredLimits`,
`packages/recipe/src/resolve.ts`). `rounds` became the two bounds `refusalFixes`
and `conflictResolutions`; `restarts` became `newAttempts`.

**The nine actions and their bounds** (0108 §8). Seven are chosen from a cause by
`actionFor` (`packages/domain/src/failure/respond.ts`), and two are done by the
conductor and not chosen from one. A recipe key is a number a person may set; the
others are constants in `BOUNDS`, *"a constant and not a recipe knob: a knob is a
value somebody can set to a loop"* — their rows are in *what Lingtai decides for
itself*, below.

| Action | What it does | Bound | Scope | Value | Where |
|---|---|---|---|---|---|
| `fixRefusal` | one more `implement` carrying what refused it, from the saved head | `refusalFixes` | the attempt | `6` | recipe: `runtime.limits.attempt.refusalFixes` |
| `resolveConflict` | the same for a merge conflict | `conflictResolutions` | the attempt | `6` | recipe: `runtime.limits.attempt.conflictResolutions` |
| `redoStep` | the step that did not finish runs again, whole, from the saved head | `stepRedos` | the attempt | `3`, after 1, 5, 15 minutes | constant: `BOUNDS.stepRedos`, `BOUNDS.stepRedoWaits` |
| `writeSpentOnThenRedoStep` | writes where the turns went into the body, then redoes the step | `stepRedos` | the attempt | `3` | constant: `BOUNDS.stepRedos` |
| `startNewAttempt` | the ticket is released and claimed again, from the base | `newAttempts` | the ticket, across attempts | `2` | recipe: `runtime.limits.ticket.newAttempts` |
| `splitTicket` | triage's plan opens child tickets; the parent waits behind them | `ticketSplits` | the root ticket | `1` | constant: `BOUNDS.ticketSplits` |
| `askPerson` | a wait for a limit, a question or the environment | `personAsks` | the ticket | `5` questions | constant: `BOUNDS.personAsks` |
| *(the conductor)* a base that moved is merged in | `build` and `review` run again on the merged head | `baseBranchMerges` | the attempt | `10` | constant: `BOUNDS.baseBranchMerges` |
| *(the conductor)* a landing origin refused is landed again | the same head, from the saved head, after the lane's own tries | `landingRetries` | the attempt | `3`, on the same waits as a redo | constant: `BOUNDS.landingRetries` |

Each bound is counted where its scope says — the attempt's own stream, or the
ticket's — so **a daemon restart, a release or a person's resolution resets none
of them**. With `refusalFixes`, `conflictResolutions` or `newAttempts` at zero the
action is not bought and the wait is a person's. A person's own `FixRefusal` and
`RedoStep` spend none of these.

**`attemptCeiling` counts `implement` runs alone** (0108 §8):
`(newAttempts + 1) × (1 + refusalFixes + conflictResolutions + stepRedos) + personAsks`
runs of `implement`, each within `run.wall` (and `run.usd` where declared). The
other steps' runs are **listed by step and never summed**: `design`, `review`, a
judge and triage each keep a bound of their own (`packages/conductor/src/ceiling.ts`).
With the defaults it is `(2 + 1) × (1 + 6 + 6 + 3) + 5 = 53`, and `lingtai add`
prints it. A test holds the opening, *up to 53 implement runs a ticket*
(`packages/conductor/unit/filter.test.ts`); the line at the defaults is:

> up to 53 implement runs a ticket — 3 attempt(s) of 16 runs (an attempt is the work, 6 refusal fix(es) back to the agent carrying what refused it, 6 conflict resolution(s), and up to 3 reruns of a run an API error cut off) and up to 5 answers to a person — 2h and 300 turns each, so at most 106h

**And a step may narrow `turns` and `wall`, never widen them** (`#314`,
[0070](decisions-archive/0070-a-dispatch-is-one-shape-and-the-ceiling-is-stated-once.md) §5).
`turns` and `wall` bound one call, so a dispatch may write its own `limits:` —
`agent:` and a runtime `judge:` both — and `limits: { turns: 50 }` narrows the
turns and keeps the attempt's wall. A figure past the ceiling is refused when the
recipe resolves, by name:

> steps.implement's "write the change" asks for 300 turns; runtime.limits.turns
> is 150, and a step may only narrow it (0070 §5)

The ceiling is said **once**, here, and every other number is a reduction from
it — otherwise what an attempt may spend would only be knowable after reading every
action in every step, and `attemptCeiling`'s sentence would stop being an upper
bound. `refusalFixes`, `conflictResolutions` and `newAttempts` may not move at all: they
count *how many* calls, which is not a thing one action can have an opinion about.
`usd` bounds one run, the same as `turns` and `wall` — but a dispatch's `limits:`
has no key for it either, so writing it there is refused the same way: the three
counts are refused by name, with the reason above; `usd` is refused as an
unrecognized key, the schema saying nothing else about it yet. Where a step
does narrow,
`attemptCeiling` names it on the same line — *1h and 150 turns each at implement
(review 30m/50 turns)* — and a recipe that narrows nothing prints exactly what it
always printed.

**Why the defaults are what they are.** 0025 §3's rule for a spending default is
the smallest number that makes the feature exist. A build going red, a review
refusing and a merge conflict are different failures with different bounds, and one
count shared between them would let whichever happens first decide whether the
others get an attempt at all — which is why the old `rounds` is two keys. `newAttempts`
defaults to `2` because a ticket spent twice is the failure the ceiling exists
for, and evidence for the number is what more runs in `doc/experiments/` change
([experiment 011](experiments/011-patching-versus-starting-over.md),
0108 §8).

**`repair.maxAttempts`, `repair.fix` and `repair.on` are gone**, and a recipe
still carrying a `repair` block is **refused by name** rather than ignored —
`z.object` would have dropped it silently, leaving a repository running on a
default while its own file said otherwise. The two old ceilings do not add up to
the new one, so nothing migrates it for you.

### what a PR summary may spend — `pr:`, the recipe's

`pr:` configures the agent that writes a PR's title and summary, and a solo recipe that writes it is refused. Defaults are read off the schema and `ciOf`.

| Key | Default | Where |
|---|---|---|
| `pr.agent` | `runtime.agent`, where that runtime can run with no tools (`claude-code` or `codex`); a written `agent` must be one of those two, because a PR summary runs with no tools | `packages/recipe/src/recipe.ts:2927` (`DiscussAgent`), `:3005` |
| `pr.model` | absent: the runtime's own default, handed over as written | `packages/recipe/src/recipe.ts:283`, `:3006` |
| `pr.prompt` | absent: the fixed brief alone; written, it is appended to the brief and never replaces it | `packages/recipe/src/recipe.ts:285`, `:3007` |
| `pr.limits.turns` | `20` | `packages/recipe/src/recipe.ts:3010` |
| `pr.limits.wall` | `5m` | `packages/recipe/src/recipe.ts:3013` |
| `pr.limits.usd` | none: it spends outside any attempt, so each run counts against the day's ceiling | `Pr` carries no `usd` |
| `pr.ci.timeout` | `60m` | `packages/recipe/src/settings.ts:278` |
| `pr.ci.required` | every check on the PR's head; an empty list is refused | `packages/recipe/src/settings.ts:277` |
| `pr.ci.provider: jenkins` | refused in 0.16; its credentials are `jenkins.user` and `jenkins.token` in `~/.lingtai/config.yml`, never the recipe | `packages/recipe/src/resolve.ts:546` |

### what triage may spend — `triage:`

`triage:` names the agent that explains a hold ([0118](decisions/0118-a-hold-explains-itself.md) §3).
Its bounds are `turns` (`40`), `wall` (`5m`) and `usd` (`0.5`). Copyable blocks
for both Codex routes are in `config.example.yml`.

| | `claude-code` | `codex` + `none` | `codex` + `full` |
|---|---|---|---|
| authentication | Claude login | `codex_text.api_key` | `codex login` |
| billing | subscription | **separate OpenAI API billing, approval required** | the Codex login's plan |
| what binds | all three | `wall`, `turns` between read rounds, `usd` from the reserved spend bound | `wall` only; `turns` is checked between rounds and `usd` never fires |
| what runs | no tools | no tools | shell in a disposable checkout |
| doctor row | `triage: <project> signed in` | `triage: <project> codex ready` | `triage: <project> signed in` and `triage: <project> limits` |

The `full` route is not Discussion's containment: see 0118 §3 for what the
checkout does and does not protect. The log does not record which route ran.

### what Lingtai decides for itself

Not the recipe's, and each row says why.

| Constant | Value | What it decides | Why it is not a recipe key |
|---|---|---|---|
| `EVIDENCE_LINES` / `EVIDENCE_BYTES` (`packages/actions/src/command.ts`) | `60` lines / `8000` bytes | how much evidence **any** action puts on the log: the tail a failed command keeps, and — through `boundedEvidence`, since `#298` — an `agent:` action's answer, which at `design` is the whole document. Up to a quarter as many bytes again of the start, on top of the tail rather than out of it, when it does not all fit, and a clip says so | it is written into `StepFailed.evidence` and its neighbours — **event payloads**. A recipe may decide what a run is told; it may not decide how much a project writes into a log that is never rewritten. `runtime.budget.evidence` then clips that tail again on the way into a prompt, and that is the bound that is about cost |
| `DEFAULT_RETENTION_DAYS` (`packages/projector/src/task-view.ts`) | `2` days | how long a landed task stays on the board — **a query, not a rebuild** | one board across every project, so no single recipe is the place to decide it. [0012](decisions-archive/0012-one-task-view.md) settled the concept — *"Retention must not be in the projection, and this is the part that is easy to get wrong"* — and only the number was unrecorded |
| `BUFFER_BYTES` (`packages/actions/src/command.ts`) | `2000000` bytes | above this, older output is dropped **while the command is still running** | a runaway process can print faster than anything reads it. This bounds memory, not meaning |
| `RUN_LOG_MAX_BYTES` (`packages/agent/src/run-log.ts`) | `8000000` bytes | where a run's log file stops, saying so in itself on the line it stops at | it bounds a file on the operator's disk, not what a run is told or may spend. A trace line is about sixty bytes, so this is ~130,000 tool calls — the cap is not for the trace but for `#109`'s agent stream, which can be tens of megabytes for one run. Past this it stops being a file somebody opens to find out why a run failed ([0034](decisions-archive/0034-the-run-log.md) §7) |
| `TRACE_LINE_CHARS` (`packages/agent/src/claude-code.ts`) | `4000` characters | where one line of the agent's own output stops, saying how much more there was | it bounds a line of a file, not what a run is told or may spend. `#109` put the agent's prose in the log and a single message has no bound; this is what keeps one runaway line from spending the whole of `RUN_LOG_MAX_BYTES` at once, and past a long paragraph more of it in the file is not more of it read. Nothing is lost: `sessionIdFor` makes the full transcript computable from a run id forever |
| `RUN_LOG_POLL_MS` (`packages/agent/src/run-log.ts`) | `250` ms | how often `lingtai attach` and the board's run-log stream look for more of the file | it is the cost of *reading* a log, which nothing about a project decides. There is no notification to wait on — 0034 chose a file over a socket precisely so that reading one needs nothing from the process that wrote it, and `tail -f` polls for the same reason. Under the threshold at which a person watching a scrolling log perceives a delay, and a pass that finds nothing costs one `read` returning zero bytes |
| `KEEP_LINES` (`apps/board/src/app/run-log.tsx`) | `2000` lines | how much of one run log the *browser* holds; the head is dropped, never the tail | it bounds a DOM node and nothing else. `RUN_LOG_MAX_BYTES` bounds the file, and eight megabytes in one `<pre>` is a tab that stops responding — a worse failure than showing less. `lingtai attach` has no such bound, because a terminal is a scrollback |
| `AGAIN_MS` / `AGAIN_MAX_MS` (`apps/board/src/app/run-log.tsx`) | `1500` ms doubling to `15000` ms, **never stopping** | how often the discussion box asks again for a turn's trace that has not been opened yet | it is the cost of an open tab, not of a project. A question asked with no daemon running is queued and answered when one starts (`answerOutstanding`), so the asking backs off rather than ending: a first attempt at #132 stopped after thirty seconds and told the reader the turn was dead, and a reader told that asks again and buys a second agent |
| `RUN_LOG_BEAT_MS` / `RUN_LOG_QUIET_MS` (`packages/agent/src/run-log.ts`) | `5000` ms, quiet past `15000` ms | how often the daemon answering a discussion touches the chat's trace, and how long untouched before the board says nothing is writing it | a trace a killed daemon left behind opens exactly like one being written, and the contents may not say which (0034 §8). The beacon cannot either: a `--no-conduct` daemon beats and answers nothing, and a page reads it once. Three missed beats, as `STALE_AFTER_MS` is for the beacon |
| `AGAIN_PATIENCE` (`apps/board/src/app/run-log.tsx`) | `5` asks, about 22 s | when the box stops saying *waiting for the daemon* and says *no daemon has started on this yet* | it changes a sentence and nothing else — the asking goes on. Far past the time a running daemon takes to open the file, so what is left is the likelier reading |
| `BOUNDS.stepRedos` (`packages/domain/src/failure/respond.ts`) | `3` per attempt | how many times a step that crashed, answered unreadably or got a registry 5xx is redone whole from the saved head (#1200, #1201, #1224); `writeSpentOnThenRedoStep` spends the same count | *"a constant and not a recipe knob: a knob is a value somebody can set to a loop."* A redo costs an agent, and the count is what stops a crash that repeats from being paid for forever |
| `BOUNDS.stepRedoWaits` (same) | `1 minute`, `5 minutes`, `15 minutes` | the growing wait before the first, second and third redo of a step. A landing retry waits on the same schedule | the schedule is the cost of a redo that is not paid for in agents; a knob would be a way to make it a spin |
| `BOUNDS.landingRetries` (same) | `3` per attempt | how many times the rule lands the same head again after origin refused a landing — `unreachable`, `remote-error` (#1221) | *a count of its own, never `stepRedos`*: a refused landing is not a step that did not finish, and sharing the count would let one starve the other |
| `BOUNDS.baseBranchMerges` (same) | `10` per attempt | how many times a base that moved is merged in by the system before a person is asked (#593) | a base merge costs no agent, so this bounds a base that keeps moving, not money |
| `BOUNDS.personAsks` (same; the number is `PERSON_ASKS`, `packages/domain/src/wait.ts`) | `5` per ticket | how many times a ticket stops to ask a person for an answer: counted when the question wait **opens**, answered or not. The sixth is an `AskLimit` wait and an agent never assumes (0108 §22, #1254). A wait for a limit or for the environment is not counted | a limit on how much a ticket may interrupt somebody is the project's *tolerance*, and a recipe key for it is a way to ask a person forever |
| `BOUNDS.triageRetries` (same) | `1` | how many more times a triage whose answer failed or went stale is asked, before the wait is a person's (0118 §3, #1258) | each retry is a paid agent turn, and a knob is a value somebody can set to a loop |
| `BOUNDS.ticketSplits` (same) | `1` per root ticket | how many times a ticket is split: spent by its first `SplitStarted` for any wait (#1261), so a parent that returns in a new attempt has no second split | a split opens tickets, which is a cost to a repository and not only to a run; unlimited it is an unbounded tree |
| `TRIAGE_SPLIT_CHILDREN_MAX` (`packages/domain/src/triage.ts`) | `8` | how many children a triaged split proposal may suggest (0118 §12) | it bounds what one answer may open, as `TRIAGE_QUESTIONS_MAX` bounds what it may ask |
| `CONFLICT_ROUND_HUNKS` (same file) | `5` | read only by `recommendedResolution` (`packages/domain/src/wait.ts`), for a recorded `TriageAdvised` row: a conflict of up to this many hunks recommends `FixRefusal` over the advice's own resolution (#652). It does not decide what the system does with a current `TriageAnswered` cause: `actionFor` reads the hunks' kinds — a `Divergent` hunk asks a person, a `Contradicting` one starts a new attempt, otherwise the conflict is resolved in place — within `conflictResolutions`, whatever the hunk count | the line between *the work is still there* and *the work is not worth keeping* is a judgement about the shape of a conflict, not a project's budget |
| a red check's one rerun (`flakyVerdict`, `packages/domain/src/failure/flaky.ts`; `packages/conductor/src/base-check.ts`) | **one rerun, at once**, in the same tree; `prepared` is not rerun | whether a check that failed goes on (0108 §17). The rerun can only turn a red into a green. A red then green lets the attempt go on, filed as a minor `flaky:` finding, when **all three** hold: the failing tests can be named; no failing test's file is in this diff; and every failing test has failed on the base before, or the backlog already names it. A read that failed is red, saying which | a rerun is a second run of somebody's command, so it is the system's rule and not a number: the conditions say what a flake is, and a recipe that wrote *two* would be deciding that a project's red is allowed to repeat |

**And these rows are why the section exists.** `RUN_LOG_MAX_BYTES` and
`TRACE_LINE_CHARS` are the first constants of this kind added since `#96` was
filed, and 0034 §7 wrote the requirement into the decision rather than into
anybody's intentions: *that number goes into `doc/reference.md`'s policy section
on the day it is written*.
Six of the rows above spent months deciding behaviour with no mention anywhere
in `doc/`, `README.md` or `CLAUDE.md`; being well commented where it sits is not
the same as being findable.

The two files a run leaves outside the repository are `0600` and `0700`
respectively — `RUN_LOG_MODE` and `RUN_LOG_DIR_MODE`, the standard
`agent-env`'s `ENV_FILE_MODE` set. The log holds whatever the agent printed,
which includes values it read from its filtered environment and contents of
files it opened; that output was parsed and discarded until `#109`, so
persisting it is a **new** exposure rather than a wider view of an existing
one.

**The bounds are passed in, never defaulted at the point of use.**
`attemptBrief`, `attemptOutcome` and `buildReviewPrompt` take the number as an
argument, so the value has exactly one home — the schema. A second default beside
the call site would be a second place the answer lives, which is how these got
lost in the first place.

Nothing bounds the *number* of attempts at a work item. That is a ceiling rather
than a budget, and 0028 leaves it undecided on purpose.

## claim — what holds a ticket, and the two things that are not it

**A `TicketClaimed` on `ticket-{project}-{n}`.** It says which run took the ticket
and which `worker` — host and pid — took it for. Source:
`claimWorkItem` in `packages/conductor/src/claim.ts`; the reducer is
`WorkItemLifecycle` in `packages/domain/src/work-item.ts`.

| | |
|---|---|
| what excludes | `UNIQUE (stream_id, version)`. The claim is an append at the version the reader saw; two conductors racing both append at that version and the database rejects one, which comes back as `lost-race` |
| what expires it | **nothing.** A claim held is a claim held, for as long as the log says so |
| what returns it | an appended `TicketReleased` — the run ending, a gate failing, `lingtai now`, or the recovery below. There is no other way back |
| what recovers it | a conductor starting. It holds `lingtai:daemon`, and since `#93` every conductor takes that lock, so it knows it is alone: every claim naming another `worker` is dead. `releaseForeignClaims` in `packages/daemon/src/reconcile.ts` appends the release, citing the lock |
| where a person sees it | a `running` card on the board, and the `TicketReleased.reason` naming the lock when one was recovered |

**There was a third thing, and it was none of the above.** `leaseUntilMs` was a
fixed thirty minutes written into every claim and never renewed, against a
`runtime.limits.wall` of an hour here and two hours by default — so every run
past the half hour was alive and holding an expired lease, and the next caller
could take its ticket. It excluded nobody, because two conductors pass a
timestamp check together. [0027](decisions-archive/0027-the-lease-is-deleted.md) deleted
it: exclusion is the constraint, liveness is the lock, and neither is a number.

**Recovery is an append and never a recomputation.** A projection is a reducer and
cannot read a clock; if `running` versus `queued` depended on `now()` the same
log would produce different tables at different moments, and `lingtai projection
rebuild task_view` would disagree with the incremental reduce. That is what forced
the lease's expiry to be inert, and it is unchanged.

## backoff — the first rule that was written down here

The rule that decides when Lingtai spends money again lived in a constant with
no decision behind it and no mention here (`#95`), because there was nowhere in
this file shaped to hold a rule. [0028](decisions-archive/0028-the-backoff-is-the-recipes.md)
moved it to the recipe; [0029](decisions-archive/0029-the-prompt-budget-is-the-recipes.md)
built the section above so the next one has somewhere to land.

**How long a failed attempt keeps its own ticket out of the queue.** Source:
`source.backoff` in the recipe; applied by `selectRunnable` and read forwards by
`heldUntil`, both in `packages/conductor/src/queue.ts`.

| | |
|---|---|
| where it is decided | the recipe, `source.backoff`. There is no constant and no override |
| default | `1h`, **flat** — the wait does not grow with attempts |
| measured from | `task_view.last_attempt_at`, written by the claim, so it outlives the release |
| what jumps it | `lingtai now`, and a pending repair (0025 §3) — neither is a *blind* retry, which is the only thing this guards against. Nothing buys a repair since `#143`, so the only pending one is an item the old code released for a repair before the deploy, and the next claim consumes it |
| what does not jump it | an ordinary release, however the run ended — and a retired `RepairRequested` a claim has already consumed |
| where a person sees it | `[backing off — runnable in 12m]` in `lingtai status`, a `runnable in 12m` pill on a Queued card, and the `retries` line wherever a project is described |

Zero is not a shorter backoff, so the schema refuses anything that is not a
positive duration. Nothing bounds the *number* of attempts: that is a ceiling
rather than a delay, and 0028 leaves it undecided on purpose rather than bending
this into a curve.

## tool restriction — none

Lingtai restricts no tool call. There were eight rules; they are gone (ADR
0016 §6), and so is the `PreToolUse` wiring that evaluated them.

Tool limits belong to the agent runtime's own configuration — `permissions.deny`
in `~/.claude/settings.json` or a managed repository's `.claude/settings.json`.
It holds even under `--permission-mode bypassPermissions`, and it holds by
**removing the tool from the model's list**, so the agent never attempts it
([experiment 008](experiments/008-deny-survives-bypass.md)).

Containment is the filtered environment and the disposable worktree. Neither was
ever the guard's.

## hook — 7

What the runtime calls, and the only channel between a run and the log.
Source: `INTERSECTION_HOOKS` and `CLAUDE_ONLY_HOOKS` in `packages/agent/src/hook-config.ts`.

| Hook | What Lingtai does with it |
|---|---|
| `SessionStart` | lifecycle; the event is `RunStarted`, written by the conductor |
| `UserPromptSubmit` | `RunPrompted`, carrying the prompt itself and the version that produced it |
| `PostToolUse` | `RunTouchedFile`, for the four mutating tools only |
| `Stop` | hands back to the conductor, which fires the gates |
| `SessionEnd` | Claude-only; `RunFinished` comes from the process outcome |
| `PreCompact` | Claude-only; `RunContextExhausted` |
| `Notification` | Claude-only; `RunAwaitingInput` |

`PreToolUse` was the eighth and is gone with the guard. It was the only hook on
the hot path — one round trip per tool call, against a 20ms budget of which
process startup alone was 17ms.

**Four tools count as mutations** (`hook-socket.ts`), and only these produce
`RunTouchedFile`: `Write` · `Edit` · `MultiEdit` · `NotebookEdit`.

## prompt placeholder — 6

| | |
|---|---|
| **Does** | `renderPrompt` (`packages/conductor/src/prompt.ts`) fills six `{{…}}` names in the **ticket template**. |
| **Where they work** | `prompts/ticket.md`, and only there. |
| **Where they do not** | A recipe's `prompt:` — `{{issue}}` written there reaches the model as five literal characters, and nothing refuses or warns. |
| **Watch out** | Copying the idiom from the template into a recipe is the mistake this page exists for. |

| placeholder | expands to | in `prompts/ticket.md` today |
|---|---|---|
| `{{issue}}` | the ticket's number | yes |
| `{{title}}` | the ticket's title | yes |
| `{{body}}` | the ticket's body | yes |
| `{{checks}}` | what `build:`, `proposed:` and `merge:` run and the rule against waiting on anything slower (`#319`), never `""` | yes |
| `{{failure}}` | what refused the last attempt, `""` on the first | yes |
| `{{design}}` | the design note `design` produced, under a heading, `""` when none ran | **supported and unused** |

A template with no slot for `{{checks}}`, `{{failure}}` or `{{design}}` has that
text **appended** instead, so none of the three is dropped: one rule, not three.
`{{checks}}` is the one of the three that never renders blank — `checksBrief`
always has something to say, even about a project whose recipe declares no
command at `build:`, `proposed:` or `merge:` — so the only question for it is
*in the slot or appended*, never *at all*.

**Templates are substituted; a recipe's `prompt:` is not.** `prompts/ticket.md` is
read from the repository root and run through `renderPrompt`. A step's `prompt:` is
interpolated raw — `${spec.prompt}` under *Also for this project* at
`packages/actions/src/agent-action.ts:263` and `:695` — because the agent already
has the ticket in the prompt Lingtai builds, so a placeholder there would mostly
repeat it. `prompts/session-brief.md` has no placeholders and nothing renders it.

[0036](decisions-archive/0036-the-core-takes-a-ticket.md) records that `{{issue}}` should
become `{{ref}}` — *a number is not a ticket* — so that rename is an edit to the
first row. `packages/conductor/unit/prompt.test.ts` holds this table against
`renderPrompt`: a seventh name, or a row that does not expand, is a red test.

## step — 10, closed forever

A step is a **place in the attempt**, not a kind of check. The set may never grow.
It was five until 2026-09-23, when
[0058](decisions-archive/0058-lingtai-is-a-development-pipeline.md) §3 widened it to the
ten an attempt actually goes through: *the board cannot draw what the model does not
name*. Source: `Step` and `STEPS` in `packages/domain/src/events.ts`.

| Step | When | May refuse? | Built? |
|---|---|---|---|
| `claim` | the ticket is taken here, by the `queue:` the recipe declares or the one the default supplies | no | yes |
| `admit` | work starts on it; the worktree is cut here, by the `worktree:` the recipe declares or the one the default supplies | no | yes |
| `prepared` | after the worktree exists, before the agent starts | yes | yes |
| `design` | a document, before any code — or nothing, which is an answer, or a question, which since `#294` ends the step `asked` — 0058 §3c, and its own ending since `#296` — and goes to the router as the `needs-input` direction; the `agent:` the recipe declares writes it, and an unconfigured step writes none | no | yes |
| `implement` | one agent, in that worktree | no | not yet |
| `build` | the independent build of what was written | yes | yes |
| `review` | reads the diff, returns findings, judges nothing | no | yes |
| `proposed` | the agent stopped and there are commits — a change has been proposed | yes | yes |
| `merge` | after `proposed` passes, before the merge lane | yes | yes |
| `end` | the work item reached any terminal outcome | **no** | yes |

`claim`, `admit`, `prepared`, `build`, `review` and `proposed` run the recipe's actions;
`merge` holds when a `human` action asks or when `--no-merge` does; `end` runs
too, its actions being effects rather than verdicts. The conductor calls GitHub and appends the outcome; what
did not land, `reconcile` converges ([0022](decisions-archive/0022-the-seams.md)) —
durability is convergence here, not a queue.

**One of the ten is empty here and empty everywhere, and that is what the
last column is for.** No plugin implements `implement`, so
an action declared there is refused when the recipe resolves rather than
accepted and skipped (`#61`) — today's implementing agent is dispatched by
`conduct.ts` directly. **`design` was the second until `#265`**, when
`agentPlugin` took it: an `agent:` there drafts rather than reviews, and the step
runs **nothing** where a recipe declares nothing, so what an unconfigured attempt
does is what it always did — `implement` is briefed with `""` and works from the
issue. **`claim` was the third until `#269`**, when `queuePlugin`
took it and the take became an action like the cut and the lane. It was six until 2026-09-27, when `runPlugin` took
`build` and `agentPlugin` took `review`: the build and the AI review had
shared `proposed:` because it was the only door open, and each has its own step
now. `admit` was the fourth until `#268` gave the cut to `worktreePlugin` and
emptied that body — the first of 0061 §3's five names for the attempt's own calls to
become a key, and the shape the other four move in
([0065](decisions-archive/0065-the-default-is-a-plugin.md) §4). They are all ten steps regardless — the closed set is about
the places in the attempt, not about what is built today — and naming them is what
lets the log, the recipe and the board say where an attempt is. What is left of
0058's own plan is [the-pipeline](design/the-pipeline.md).

`proposed` was called `diff` until
[0018](decisions-archive/0018-the-proposed-point.md); stored events are upcast on read.

## retired name — 4 words and a pair, and an allowlist that is no longer empty

**This is the one section that describes code the repository has moved away
from.** Everything else here says what is true; this says what is no longer. The
four words' allowlist is empty — `#247` closed it on 2026-09-27 — and the
section stayed closed until `#450`'s epic named its own retired pair, *work* +
*item*, and `#516` added the rule that catches it: the table below carries that
debt now, none of it the four words coming back. The
pipeline epic ([the-pipeline](design/the-pipeline.md)) renames the vocabulary
over several tickets, and a rename spread over several tickets ends as two
vocabularies for one thing unless something counts — which is
[0058](decisions-archive/0058-lingtai-is-a-development-pipeline.md) §Context's own
defect. `packages/domain/unit/retired-names.test.ts` reads the tables below out
of this file and holds the code to them.

### the words

Matched as **whole words inside a token**, never as substrings — so `checkpoint`,
`checkpoints`, `pointer` and `pointed` are untouched, because none of them
splits into a word that is on this list. That is the whole reason this is a list
of words rather than a regex over `point`.

| retired | current | decided by |
|---|---|---|
| `gate` | `step` | [0058](decisions-archive/0058-lingtai-is-a-development-pipeline.md) §3 |
| `gates` | `steps` | [0061](decisions-archive/0061-the-recipe-is-the-pipeline.md) §1 — *`gates:` is gone, not renamed, replaced* |
| `point` | `step` | [0058](decisions-archive/0058-lingtai-is-a-development-pipeline.md) §3 |
| `points` | `steps` | [0058](decisions-archive/0058-lingtai-is-a-development-pipeline.md) §3 |

And three tokens whose replacement is **not** the word substitution, so a
renamer reading the four rows above would get them wrong. All three are already
caught by `gate`; these rows say what to put in their place:

| retired | current | decided by |
|---|---|---|
| `GatePoint` | `Step` | [0058](decisions-archive/0058-lingtai-is-a-development-pipeline.md) §3, landed as `#227` |
| `GateAction` | `StepAction` | `#250` — **not `Plugin`**, which the glossary said until this diff and `#228` has since taken for the plugin *definition*: a key, its fields and its schema. A `GateAction` is one written *use* of one, so the noun stays and only the retired word moves |
| `Gate` | `Action` | `#248` — in `@lingtai/actions` it names **the runnable thing**, `{ name, kind, run() }`, and so does its whole family: `GateContext`, `GateResult`, `GateEvent`, `GateDeps`, `GateVerdict`, `GateFinding`, `AgentGate*`, `WatchGate*`, `HumanGateSpec`, `ProcessGateSpec`, `createAgentGate` …, `runGatePipeline`, `gatesFromRecipe` |

**Why the four words do not reach `Gate`, and why they must not.** `gate` → `step`
is the substitution, and applied there it collided with the ten step names: in
`packages/actions/src/action.ts` the pipeline's `point` was *where* and its
`gates` were *what runs there*, so a word-level sweep made both `step` and
compiled the object literal into the wrong field — `{ step: step, action:
step.name }`. That is what `#246` measured, at 111 typecheck errors that were
not converging. **And the name crosses a package boundary**, so a per-directory
rule is worse than no rule: `runGatePipeline` would be `runActionPipeline` in
`actions` and `runStepPipeline` in `conductor`, and nothing would compile. The
family was pinned above as whole tokens for exactly that reason, `#248` moved
it, and `#250` then ran the four words over everything left — where every
occurrence meant a step and the collision could not happen.

**Where it is enforced:** every `.ts`, `.tsx` and `.css` under
`{apps,packages}/*/src/` — identifiers, types, event types, recipe keys, a
stylesheet's class selectors, and the strings and JSX a person reads: the
board's copy, a refusal's text, `lingtai`'s output. **A module specifier is one
of those strings**, and deliberately: it is the only place the ledger can count
a file whose own name carries a retired word. There is no such file today.
`gate-audit.ts`, `gates-resolved.ts` and `end-point.ts` became `step-audit.ts`,
`steps-resolved.ts` and `end-step.ts` in `#250` — the first of those deleted
since (`#257`) — and the five under
`packages/actions/src/` moved with their family in `#248` — so the clause is
here for the next one rather than for a file it currently catches.

**A recipe key is enforced through the schema that declares it**, which is
`packages/recipe/src/recipe.ts` and is read like any other file; no `.yml` or
`.yaml` is. The repository's own `.lingtai/config.yaml` is not read and nothing
is lost by that — nothing reads it either ([0046](decisions-archive/0046-lingtai-is-personal.md)
§3: the recipe is `~/.lingtai/<project>/recipe.yml`, outside every worktree),
and a key the schema does not declare is refused by name before it reaches
anything.

**Where it is not**, and there are four of them: comments; everything under
`doc/`; everything outside `{apps,packages}/*/src/`, which is the two test
halves, `scripts/`, `prompts/` and every config file; and, inside `src/`, every
other extension and everything in a stylesheet that is not a selector.

**The first two are the ticket's.** A comment or a document describing *history*
keeps the name that history happened under —
[0018](decisions-archive/0018-the-proposed-point.md) records that the point called
`diff` became `proposed`, and
[0059](decisions-archive/0059-a-point-carries-only-the-kinds-it-runs.md) says *`#58` was
that bug at `merge`*; both are correct and both must keep their words. Nothing
mechanical can tell a comment about the past from a comment about the present,
so the test reads neither. **A comment describing what the code does now takes
the new name** — that rule is a reviewer's, not a test's.

**The third is a boundary and not an oversight**, and the tests are the part of
it worth arguing — because what stands there is **larger than the table below**,
and describing it as a straggler or two is how somebody ticks the epic's last
box over work nobody did. The same rule run over
`{apps,packages}/*/{unit,integration,test}/` reads **at most 329 occurrences in
85 files**, counted 2026-11-25 — up from 226 in 47 because `#516`'s pair rule
below is the same rule for this purpose and is counted here with it, and down
from 661 in 62 the four words carried alone because `#247` had to
carry the halves as far as compiling and asserting against a `src/` whose event
types, payload fields and refusal reason had all moved, and no further. They are
out because a name that survives only in a test is one no
operator reads and no shipped code calls, and because a test names the thing it
tests: `step-matrix.test.ts` is the test of a matrix that is called that because
`#250` renamed the matrix, not ahead of it.
**So `#233`'s acceptance was about `src/`**, and sweeping the halves is a ticket
of its own — not a grep on the day the last row here goes.

**`at most`, and the test holds that number to the halves.** They are outside
the ledger on purpose, so pinning them exactly would red the `build` gate on
every diff that adds a test to anything this epic renames. What may not happen
is this sentence saying **less** than the halves carry, because it is what a
reader sizes the sweep from — the understatement is the failure, and it is the
direction that is checked, along with *larger than the table below*. The scope
is checked rather than described too: the test asserts that what it reads for
violations is exactly `{apps,packages}/*/src/`, so it cannot widen or narrow
without going red.

**The fourth is inside `src/`, and it was a hole before it was a boundary.**
`apps/board/src/app/globals.css` sits in the region named above and said
`.point`, `.points`, `.sgate` and `.actpoint` — the same words the `className`s
beside it said — so a rule reading only `.ts` and `.tsx` would have let `#233`
report `0 occurrences in 0 files` over a stylesheet still naming the retired
concept, with every one of those classes by then matching nothing in the TSX.
Two vocabularies and a rule matching nothing, under a green gate: 0058
§Context's own defect, arriving through the door this ledger exists to shut. So
a stylesheet's **class selectors** are read and counted like any other token,
and `#250` renamed those four with the `className`s in the same diff.
Its declarations are not — `cursor: pointer` and `1080px` are a language nobody
here renames — and out with them goes every other extension under `src/`, which
today is `packages/event-store/src/prisma/contract.prisma` and the
`contract.json` beside it: generated from a schema, renamed with it, and saying
`checkpoints` and nothing else of ours. `apps/board/src/app/fonts/` is the same
boundary from a different direction (#437): seven `.woff2` files, the
`ibm-plex-serif-regular.ttf` file, and the `OFL.txt` licence beside them carry
IBM's own words, never ours, and a rename
here has nothing in that directory to reach. The extensions the rule reads are
asserted to be exactly those three, so widening or narrowing that is a red test
too — **and those eleven files are asserted by name**, which is the other half and
not the same assertion: an extension the rule does not read is filtered out
before anything counts it, so a file arriving outside both directories would be
as silent as `globals.css` was until a `.scss` under `src/` reds this sentence
rather than slipping under it.

### the glued tokens

**A retired word glued to a letter is not a word, and the rule above cannot see
it.** `words("sgate")` is `["sgate"]`, which is on no list, so the same
whole-word match that leaves `checkpoint` alone left `className="sgate"` alone
with it — three times in the board's standing block, once more as `actpoint` on
the task page, and once each in the stylesheet that styled them. Both were the
retired concept behind a prefix, and both were on a page an operator reads.

| token | current | what it is |
|---|---|---|
| `sgate` | `sstep` | the standing block's line for what decided, and for what it refused verbatim |
| `actpoint` | `actstep` | the step column of an action's row on the task page |

**`src/` reads neither today** — `#250` renamed both — and the rows stay because
what they are for is the *next* one. A glued token is invisible to the four
words, so nothing but a row here would count it, and a row deleted the day its
token is renamed away is a door that has to be re-discovered the day it is
needed. The pair is pinned in the test as the four words are, and the case that
empties the list asks the allowlist what those rows were holding up rather than
a number written here — so on a green `src/` it asks for nothing.

**This door only opens inwards**, which is what makes it unlike the one below.
A row here can add a violation and can excuse none: every occurrence it catches
costs a count in the allowlist and raises the number above it, in the same diff.
What a row may not do is name a token the four words already reach — that would
be a second spelling of a rule that exists — or name one of `checkpoint`,
`checkpoints`, `pointer` and `pointed`, which is the substring ban coming back
in through the side. Both are cases in
`packages/domain/unit/retired-names.test.ts`, and the pair is pinned there as
the four words are.

### not the retired name

Two tokens contain one of the four words and mean something else. Each is
exempt **by name and in one file**, reviewed once, rather than by a pattern —
or by a bare token — that would exempt more than it was shown:

| token | where | what it is |
|---|---|---|
| `pointShim` | `apps/cli/src/install.ts` | *point the shim at a version* — the English verb. Nothing to do with a step |
| `entryPoints` | `apps/release/src/build.ts` | esbuild's own option. Not ours to rename |

**This table is a second door into the debt, and it is bolted differently.** An
exemption is not a row in a ledger, it is a `continue` before the match — so one
row added here excuses its token everywhere at once and nothing underneath it
moves: the allowlist does not grow, the count below does not change, and a
brand-new retired name is green in every file at once. That is the one edit
to this section a reader cannot size by reading it, so the pair in each row is
pinned in `packages/domain/unit/retired-names.test.ts` as the four words are,
and the file column is enforced: a row added, dropped or widened to a second
file is a red test, and `pointShim` in any file but `install.ts` is a violation
like any other.

**Neither token is one of the four words spelled out**, and that is the property
that keeps this door small. `pointShim` cannot be a step hiding behind an
exemption, because a step is spelled `point`; excusing the bare word `point` in
a file would excuse the step there too, which is why no row here does — and why
the English residue that used to be listed below was **reworded** rather than
excused.

`checkpoint`, `checkpoints`, `pointer` and `pointed` are **not on this list and
do not need to be** — whole-word matching never reaches inside them. They are
what a substring ban on `point` would have destroyed: 55, 34, 17 and 29
occurrences of the projector's and the installer's own vocabulary, as `#232`
counted them on 2026-09-22. What the rule actually reads of them is smaller and
uneven, and the test follows that rather than the grep: on 2026-09-23
`checkpoint` was read 9 times in 7 files and `checkpoints` 22 in 5, so those two
are asserted to be live subjects — the assertion is *read at all*, not read that
many times, so the numbers here are a measurement and not a claim the test
holds. `pointer` is read **nowhere** (all 17 are comments) and `pointed` is read
only as the one local `install.ts` declares, so neither is — an assertion
resting on a single
local is a red `build` gate the day somebody renames it, on a diff that
introduces no retired name. What is asserted of all four, live or not, is that
the rule does not flag them.

### the pair

**`item` alone is ordinary vocabulary — `items`, `lineItem` — and never meant a
ticket on its own**, so a row retiring it would be the substring ban the four
words already refuse, with a different word behind it. What is retired is the
pair: `work` immediately followed by `item` or `items`, nowhere else.

| retired | current | decided by |
|---|---|---|
| `work item` | `ticket` | `#450`, 2026-10-18 |
| `work items` | `tickets` | `#450`, 2026-10-18 |

**Matched inside one entry, never across the join that flattens them for the
four words.** `words()` already splits `WorkItem`, `workItem`, `work_item` and
`WORK_ITEM` into adjacent words, so a pair inside one token is caught the way
`GatePlan` already is. What a token cannot see is `work item`, `Work items` and
a stylesheet's or a string's `work-item` — two runs the identifier regex splits
apart — so those are caught across two runs in the *same* entry, glued by
nothing but whitespace or a dash. **Never over the flattened token stream the
four words read**, because that stream has already lost which entry a token
came from: `work.item`, or `const work = 1; item`, would sit next to each other
in it with nothing to tell them apart from `"work item"`. A template's two
halves either side of a hole and two statements either side of a `;` stay apart
for the same reason a hole already keeps `` `review${n}gates` `` from reading as
one — each is its own entry, and the pair rule reads inside one entry and
nowhere wider.

**The key is the token for a hit inside one, and the lowercased pair for a hit
across two** — `WorkItemLink`, `work_item`, but `work-item` and `work-items` for
`work item`, `Work items` and a hyphenated `work-item` alike, because none of
those three has one spelling to point at.

**The stored value is a row here, not an exemption.** `ReleaseCause`'s
`NeverStarted.scope` is written `'work-item'`
(`packages/domain/src/events.ts:226`) into every `TicketReleased.cause` that
carries it, mirrored in `action.ts` and `attempt-next.ts` and written at
`conductor/src/run-attempt.ts`. An exemption is a `continue` that excuses a spelling
everywhere at once and grows nothing — the door the four words' exemptions are
bolted against — and a stored name is a log change, which
[#450](https://github.com/steven-zhc/lingtai/issues/450) and
[#489](https://github.com/steven-zhc/lingtai/issues/489) both say rides a reset
rather than landing alone. So it stays a counted row until a reset carries the
rename, the same way `gate` sat in `events.ts` until `#247`'s reset spent it.

### the allowlist

**26 occurrences in 18 files, counted 2026-10-20** — and that sentence is
counted by the test rather than remembered, so it is the size of the table
below and not a number somebody forgot to raise when the table grew.

**The four words came down to empty, and `#516`'s pair rule reopened the table
without either word coming back.** The four words' half came down 739 → 233 →
0, and `#247` is what emptied it.

`#250` substituted the four words everywhere they meant a step — the conductor,
the board, the recipe, the CLI, the stylesheet and the copy a person reads — and
stopped where the name was a fact about bytes that were already written down.
What it stopped at was the log's own vocabulary, and that line was not `#250`'s
invention: `packages/domain/src/events.ts` had carried it since the field was
named — *"the field is still spelled `gate` for the four steps that gate and for
the six that do not. Renaming it would be a payload change on nine event types
bought for nothing"* — and `#248` wrote the same sentence into `action.ts`.

**What moved was not the argument but the log.**
[0061](decisions-archive/0061-the-recipe-is-the-pipeline.md) §7 refuses a migration for
the recipe file and for the log alike, so the only thing that could spend the
history was a **reset**: [the-pipeline](design/the-pipeline.md)'s T5b reduced the
old log into [013](experiments/013-the-log-before-the-third-reset.md) on
2026-09-27 and the cut followed the same day. A payload change on nine event
types costs nothing against a store with no rows in it. So, in one commit:

- **The eight event types** are `StepsResolved`, `StepRequested`, `StepStarted`,
  `StepPassed`, `StepFailed`, `StepNeverRan`, `StepDidNotFinish` and
  `StepWaived`, as the Zod schema, as the `type` string, and everywhere a reader
  of the log names one. `stepBase` is `stepBase` and moved with them.
- **The payload fields** are `step` and `steps`, wherever they are written, read
  or queried — including the SQL in `queries.ts` and `sqlite.ts`, which reaches
  into the stored JSON by those names, and `finding_backlog`'s column, which
  follows the field it reduces. **A column is read by the name it was declared
  under**, which is the trap `#250` fell into from the other side: it renamed the
  read with the field over a column still declared `gate`, and every backlog
  entry came back `step: undefined` with neither `pnpm typecheck` nor `pnpm test`
  able to see it. `projector/unit/drift.test.ts` is the round trip that catches it
  now.
- **`verify-failed`** is the `RefusalReason` the merge lane records, and what
  `judge:`'s `when:` reads. `gate-failed` was 0058 §3c's own complaint about
  itself — *nothing conflicted, and no gate the recipe declared is what failed* —
  and what does fail there is the lane's own verify after merging the branch in.
  **`conflict` stays, and that is the other half of the same decision**: the two
  are one thing at two depths — the branch went into the base, and either git could not merge
  it or it merged and the result no longer holds — and `conflict` was already
  saying what the lane found. It was the other one that named a machine part.
- **`verifying`** is the `LabelState` and `task_view.state` value, and the key
  every reader of it looks it up by — `status.ts`'s `NAMES`, `labelsFor`,
  `stateInk`, the board's and the site's `COLUMN_OF`. `#249` left `gates`
  standing because the phase had no word under ten steps; the word is what the
  attempt does between an agent proposing completion and an item landing, and it is
  the one `verify-failed` already carries. **A lookup renamed ahead of the value
  it reads matches nothing** and falls through to printing the stored word as a
  label of its own, which is how `1 running, 1 gates` came to be one fact under
  two labels — so all of them moved in this commit, and a live table needs
  `lingtai projection rebuild task_view`.
- **`gates:`, the v1 recipe key, is no longer refused by name.** It was, and the
  spelling was the refusal — which made it a row here that nothing could delete.
  `resolve.ts` refuses every top-level key `Recipe` does not declare instead, and
  names it from the file rather than from its own source, so `gates:`, `gate:`
  and every typo nobody thought of are all refused; `version: 1` is still refused
  by name, by the version. What it cost is one sentence in one place: the machine
  file is open at the top by design, so a `gates:` block typed into
  `~/.lingtai/config.yml` is now ignored like any other stranger's, where
  `steps:` there is still refused.

**The baseline is this table, and there is deliberately no second copy of it in
the test.** The other design reads better than it works — freeze today's
`file → tokens` in the test file and refuse any pair it does not hold — because
**this epic renames files**, by construction: `#248` moved five out of
`packages/actions/src/` and `#250` moved the last three, each renamed by the
ticket that renamed what was inside it. A frozen copy keyed by path reads a file
that moved or was renamed as a widening that did not happen, and the only way
back to green is to hand-edit the one table whose edits were supposed to be
expensive — teaching, on the epic's ordinary path, exactly the habit it was added
to prevent.

**Each row is one file, every retired token still in it, and how many times the
rule reads that token there.** The count is the entry and not decoration: a
ledger of *distinct* names cannot see a second `gate` arrive in a file that
already says `gate`. **The table is not a subset of the debt, it is exactly what
the rule reads**: the test computes the same counts from `src/` and asserts they
are these, so **a count too high is as red as a count too low**. That is what
makes the table below a claim rather than an omission, whatever its size — an
allowlist nobody parses is how *align the terms* becomes a sentence everybody
agrees with and the last ticket discovers is untrue.

**So a retired name cannot arrive quietly, and what stops it is that there is
nowhere quiet to put it.** One added to `src/` — a new name, or one more use of
an old one — is red until this table says so, and saying so makes the sentence
above it false until the number is raised too: two edits in this document, in one
diff, one of them a line that says what it is counting. **The test is what makes
that number true; a review is what makes it go down.** That division is the
honest one: no test can tell a retired name that had to arrive from one that did
not, and a test that claimed to would be refusing the diff that fixes something.

**`0 occurrences in 0 files` passed once, and `#233`'s acceptance was always
about the four words, not about the table reading empty forever.** `#246` and
`#247` reached it between them, and a test with a lower bound under it would
have redded the `build` gate on the diff that finished that job — which is why
`carries no four word or glued token, which is the acceptance and not a count that got small`,
in `packages/domain/unit/retired-names.test.ts`, was narrowed by `#516` rather
than kept as an equality against `{ occurrences: 0, files: 0 }`: it now asks
whether the four words or a glued token are in the table, not whether the table
has rows at all. A pair row is not that regression, and the case says so by
name — so the day one of the four words comes back it is still a named
failure, not a number nobody was watching.

| file | retired names in it |
|---|---|
| `apps/cli/src/attach.ts` | `work-item` ×1 |
| `apps/cli/src/commands.ts` | `work-item` ×1 |
| `apps/cli/src/doctor.ts` | `work-item` ×2 |
| `apps/cli/src/source.ts` | `work-items` ×1 |
| `apps/site/src/app/snapshot-board.tsx` | `work-items` ×1 |
| `packages/conductor/src/discuss.ts` | `work-item` ×2 |
| `packages/conductor/src/step-outcome.ts` | `work-item` ×1 |
| `packages/conductor/src/ticket-store.ts` | `work-items` ×1 |
| `packages/domain/src/action.ts` | `work-item` ×1 |
| `packages/domain/src/attempt-next.ts` | `work-item` ×2 |
| `packages/domain/src/envelope.ts` | `work-item` ×1 |
| `packages/domain/src/ticket.ts` | `WorkItemLink` ×2 |
| `packages/event-store/src/queries.ts` | `work_item` ×2 |
| `packages/event-store/src/sqlite.ts` | `work_item` ×2 |
| `packages/extension/src/index.ts` | `NotifiedWorkItem` ×2 |
| `packages/github/src/app.ts` | `work-items` ×1 |
| `packages/recipe/src/recipe.ts` | `work-item` ×2 |
| `packages/setup/src/project-checks.ts` | `work-items` ×1 |

### ordinary English

**0 of those 26 occurrences are the English word** — the 26 is the pair rule's,
read above, and none of it is the English *point at* residue this table once
carried: every occurrence the pair rule counts is the retired concept, a ticket,
not the verb. The table that stood here for the four words is gone, and that is
what `#250` spent ten reworded sentences on. It listed nine
(the tenth, `Point ${PREFIX}TEST_DATABASE_URL …` in `packages/env/src/index.ts`,
it had missed), each one word in copy that was correct as it stood, and each the
reason `0 occurrences in 0 files` could not be reached by renaming alone. They
were reworded rather than substituted, because none of them is a step: *that is
deliberate rather than an omission*, *the shim still runs …*, *`lingtai
rollback` returns to it*, *Set `LINGTAI_TEST_DATABASE_URL` … to a database of
their own*.

**They were never excused, and that is why rewording was the only way out.** An
exemption row is keyed by token and file, and in `lingtai.ts` the same spelling
was both — the `end` step in the help text, the English verb sixty-nine lines
below it — so excusing the token there would have excused the step with it,
which is what the table above is bolted shut against. The heading and the sentence
stay: the test holds this number to the table under it and to the allowlist
beside it, so the day a retired word arrives in a sentence that is genuinely the
English one, there is a row to put it in and three numbers that must agree.

| file | token | of which English | the sentence |
|---|---|---|---|

## gate action — 16 keys, of which 5 produce a verdict

What runs at a point. Source: `PLUGINS` and `kindOfAction` in
`packages/recipe/src/recipe.ts`, each of the sixteen declared with
`definePlugin` from `plugin.ts`.

**Each one owns its schema and validates its own fields**
([0061](decisions-archive/0061-the-recipe-is-the-pipeline.md) §9). There is no registry
of fields anywhere: what `agent:` accepts is a question only `agent:` answers,
and the answer is the declaration. So §8's rule has two halves now, and they
share a sentence — *a step refuses a plugin it cannot run, and a plugin refuses
a field it does not understand* — both when the recipe resolves, before a
worktree, before an agent, before any money. `env:` is the case that makes it
worth having: it is a field of `run:` because `run:` is the one that spawns a
process (0037 §1), and a recipe that writes one under `agent:` is told which
plugin, which field and what that plugin does declare, rather than having it
accepted and dropped. **Every problem comes back in one answer** — a resolve
that stopped at the first bad field would make a person fix one thing per
attempt, which is [#222](https://github.com/steven-zhc/lingtai/issues/222)'s
lesson about the build step applied to configuration.

A field may be marked `no_log`, and **none of the sixteen is today**: every field
they have is a name, a command, a prompt, a runtime, a model, a glob, a path, a
branch, a strategy, a label, a flag,
a severity or a GitHub login — and a login is not a credential, which is the distinction
worth reading (0046 §2: a wrong one hands this machine somebody else's tickets,
which is a mistake that shows itself). 0021 keeps values out of the file in the
first place. The mechanism is there so
that the first plugin that
needs one gets it from its declaration rather than from a convention —
`disclose` replaces the **value** with a digest of itself before an action
reaches the log's body, the hash over it, or the board's reading.

**A stand-in and not a deletion**, because a `configHash` is the identity of a
document ([0047](decisions-archive/0047-the-recipe-a-run-got-is-on-the-log.md) §2) and
the task page settles *is this the recipe at head* by that hash alone: a field
dropped before the digest would make a recipe and the same recipe with the
credential rotated one document, and the page would say so. So the body records
that the action carried a token, a rotation is a hash that changed and a row on
the page saying which field, and neither says what the token is.

**The mark goes on a field beside the key, and `definePlugin` throws on one that
would withhold nothing**: a mark below the field it is written on (zod keeps it
on the schema `noLog` was called on) is read by nothing, and a mark on the key,
or on `name`, would withhold what an action *does* and what every verdict
addresses it by. What it cannot reach is the recipe file's own bytes, which the
task page renders verbatim, the plugin's own output, and a value that is itself
written as a stand-in.

| Key | Verdict comes from | Needs |
|---|---|---|
| `run:` | a command's exit code | the names its `env:` declares |
| `agent:` | an AI review reading the diff — **or, at `design` alone, the agent that writes the document** (`#265`): the same four fields, and what it builds there is `createDraftAction`, which dispatches on the ticket and answers one of three things: the document, `""` — *this change needs no design*, and the common one — or a question, written in a ` ```question ` block, which ends the step `asked` and reaches `proposed` as the `needs-input` direction (`#294`, `#296`). An answer that opened that block and asked nothing is `unreadable` and never a silently empty document (`#279`). Four fields: `agent:` is **the runtime** and is an enum of the ones Lingtai can start — `claude-code`, `codex`, `copilot`, `antigravity` (the last two only at `implement`; see [where each agent may be named](#where-each-agent-may-be-named)) — `model:` is optional, `prompt:` is what it is given, and `limits:` — `turns`, `wall` — is what that one call may spend, which may only narrow `runtime.limits` (`#314`, 0070 §5) | **the runtime it names, dispatched** since `#314`: a `review` written `agent: codex` beside a `runtime.agent: claude-code` runs on Codex, over the `RUNTIMES` table. What is refused before the claim is a runtime **nothing on this machine is signed in to** — the same refusal, with the machine as its subject rather than the conductor |
| `ticket:` | — it judges nothing: it is the first **destination**, and at `design` alone it keeps the document an earlier action in the same list made (0066 §5, `#300`). One field beside `name`, optional: `ticket:` is the ticket's folder, relative to the worktree, and the document goes to `<folder>/design.md` while the acceptance cases go to `<folder>/cases.md` (#1722); the default, for no value or `{}`, is `tickets/{{issue}}` — no `..`, not absolute, not under a home directory, and a path that escapes is refused when the recipe resolves (`whyThePathEscapes`), before a worktree and before any money (0066 §6). **`{{issue}}` in the path becomes the ticket's number when the attempt runs** (`#310`), so each attempt's note lands at its own path and the locator on an old `StepPassed` still opens the document it named; `{{issue}}` is the only placeholder — any other `{{…}}` is refused at resolve, and the expansion is asked `whyThePathEscapes` again before anything is written. **The note is committed, and there is no field for the other answer**: the worktree is removed when the attempt ends and only what was pushed survives it, so an uncommitted note — and everything its locator points at — is gone by the time anybody reads the card, which is 0066 §1 again rather than a second product. It answers with the path as the **locator**, which is what *this* action's `evidence` carries instead of the document — the drafter's own `StepPassed` still carries the document, clipped (0066 §8), so §1's third row is bounded rather than gone. A `ticket:` written **first** in a step's list is refused, because it keeps what an earlier action made; a second `ticket:` is refused, a ticket having one folder (`file:` and `verify.cases` are refused by name) | the keep — a filesystem and a `git` binary, which the conductor hands it as `ActionDeps.file`, and a `ticket:` built without one is refused by name |
| `file-brief:` | — it judges nothing either: it is the **other end of the same destination** (0066 §4, [0069](decisions-archive/0069-both-the-document-and-the-locator-cross-the-step-boundary.md) §4, [#301](https://github.com/steven-zhc/lingtai/issues/301)), and at `implement` alone it takes the locator the `design` step produced, reads the document back and hands it to the actions written after it — so the agent is briefed with what is on the branch rather than with the copy the attempt was carrying, and where the two differ this plugin owns the difference (0069 §4). One field beside `name`, and it is `true`: **where** it reads is the locator's to say and never the recipe's, because a path written here would be a second answer that could disagree with it in silence. It understands a path inside the worktree and nothing else — a locator that is not one ends the step `did-not-finish`, with a sentence naming the destination it expected, which is the second of the three rows a destination fails by. A `file-brief:` written **last** in a step's list is refused, because it briefs what comes after it | the read — a filesystem, which the conductor hands it as `ActionDeps.fileBrief`, and a `file-brief:` built without one is refused by name |
| `watch:` | globs against the diff's file list, then `request-approval` or `fail`. **`proposed` only, since `#270`** — a watch reaches a person, and only `proposed` may | the diff's file list |
| `human:` | a person, later, on the same stream; the string is the question. **`proposed` only, since `#270`**: 0058 §3b gives `merge` three ways out and the third is *anything else → `proposed`, and only `proposed` may send it to a person* — and the landing is an action in `merge`'s own list now, so a hold beside it would be asked about a merge already made | nothing |
| `close:` | — it is an effect, not a verdict. `end` only | a GitHub client |
| `labels:` | — same | a GitHub client |
| `refs:` | — same, and the only effect that **deletes**: the `agent/<n>-attempt-<k>` refs a landed ticket's abandoned approaches left on `origin`, with `branch: true` taking `agent/<n>` too. Its `when:` is `landed` and the schema admits no other value | a GitHub client that can list and delete refs |
| `worktree:` | — it cuts the branch the attempt owns, at `admit`, and reports the head the rest of the attempt is judged against. Two fields: `base`, which is the branch the work is cut from and lands on, and `submodules`, which is **required** — a block that named only the base would take `false` from a schema and override `repo.submodules` in silence | the mirror, and the cut (`provisionWorktree`), which the conductor hands it |
| `merge:` | — it lands that branch. **`merge` reads it** (`#270`): one field, `strategy`, whose enum has one legal value because `integrate.ts` offers one, and the step reports the lane's own `reason` and decides nothing. **A legal list is checks, then the lane** — `merge: [{name: smoke, run: pnpm smoke}, {name: land it, merge: {strategy: merge-commit}}]`, and the lane alone is legal too. Both ways of getting it wrong are refused when the recipe resolves (0065 §8): anything written *after* a lane would run on a change already on the base, and a step written with checks and **no** lane would pass having landed nothing — releasing the ticket and buying a second agent for the same diff. `merge: []` is neither of those, so it resolves — and **it still merges**: the conductor sees an empty list and an omitted key as the same thing, so the default lane runs (`conduct.ts`'s `defaultsAt`, and `conduct-a-whole-attempt.test.ts`'s *lands onto main with `merge: []`*). 0065 §6's *`[]` runs nothing* is decided and not built, so an empty `merge:` is **not** the way to stop landing unattended — that is a `human:` at `proposed:` | the mirror, and the `base` it is *handed* |
| `queue:` | — it picks which ticket is taken, and whether this machine may take it. **`claim` reads it** (`#269`): four fields, `kinds` `exclude` `backoff` `assignee`, all four of which are `source:`'s own (`source.assignee` since #1356) — and **all four are required**, because a block naming only its kinds would replace the other three in silence (`submodules`' rule on `worktree:`). One entry per step — a second `queue:` is refused by name, because the pipeline stops at the first action that did *not* pass and so two would read as *both must agree* rather than *first wins*. `backoff` rides on the block without being read here: it is the **queue turn**'s field, and that turn runs before an attempt exists to have steps | a GitHub client, the labels its `kinds` names, and for `assignee` this machine's login |
| `judge:` | — it says which step is next when something refuses. **`proposed` reads it** (`#274`): one entry per `when:`, and the router takes the one whose direction matches | the set of steps the workflow offers it, and for eleven of the eighteen directions an agent — `red`, `acceptance-red` (#1824, a build stopped by its `verify:`) and `verify-failed` are answered by the `same-worktree` built-in and `base-moved` by `merge-the-base` (#593), which spend nothing, `already-done` is a rule's move (`check-done`, #1251: `review` checks the implementer's evidence at the base) and never asks a judge, `sandbox-refused` is never judged at all (#1157): allowing a host or installing the sandbox is the operator's, so a `judge:` at it is refused when the recipe resolves, and `environment` (#1648) is the same for the environment a `verify:` ran its script in. **The other eleven cost a run each time they arrive** — `implementer-disagrees` and `cases-disagrees` (#1827) among them, each answered by the judge declared at `acceptance-red` and never by an entry of its own, which a recipe naming either is refused for —, and only where you declare a runtime for them — `#471`'s seven included, since `#472` wires `nextOf` to propose all of them: declare nothing and they reach a person, free, as they always did; declare one and it is asked every time the direction arrives. See §`judge:` below |
| `backlog:` | — it says what a severity costs: at or below the bar a finding is filed and buys no round. No step reads it yet | nothing, and that is the reading to budget from — filing spends no agent |
| `verify:` | — it runs the ticket's acceptance cases in a named environment at `build`: green passes, red buys a fix round, and an environment that did not work goes to a person with no round bought | one environment name, a key of `verify.environments`; the cases are the ticket's and are not the fixer's to change | what the model calls inside the cases (and each `given:` line's seed run) cost, billed one `RunSpent` per call, and a red is run once more in a fresh environment before it refuses |
| `acceptance:` | — it has an agent write the ticket's acceptance cases from its body, the example and the frontmatter of each seed, parses them, and commits them alone at `verify.cases`, at `implement`, beside the `agent:` there, once a small model has checked that every step is one the runner can do, or the check was skipped because it timed out or answered unreadably, which the evidence says and which does not block (0132 §7, `#1646`, `#1752`); on a red `verify:` it runs again beside the fixer. It never returns a design: the drafter's is what `implement` is briefed with. Cases a person already wrote are kept and no agent runs | a `verify:` block in the recipe, and the runtime it names |

**`agent:` is the one key that changed meaning rather than arriving** (`#245`,
[0063](decisions-archive/0063-every-setting-is-the-recipes.md) §2). It carried the
prompt; it carries the runtime, because 0053 has said since 2026-09-17 that
*which* CLI does a project's work is the recipe's decision and not the
machine's, and keeping the prompt in one file with its runtime in another splits
one decision across two sources. **The enum is what makes reinterpreting a key
safe**: a `z.string()` would take a paragraph of prose written under `agent:` by
an older file, resolve cleanly, and hand it on as the name of a runtime —
failing at spawn, in a worktree, after the claim. `z.enum` refuses it at resolve
and names the field (0016 §4). `model:` is optional and **absent means the
runtime's own default**, which is a thing to render rather than a blank: Lingtai
keeps no table of what each runtime defaults to, because the runtime knows and a
copy here would be a second place for it to be wrong. Present, it reaches the
review agent's spawn — `from-recipe.ts` carries it onto the gate and `agent-gate.ts`
onto `RunRequest.model`, which is `--model` for `claude-code` — so writing a
cheap model on `review` actually buys a cheap review.

**A second runtime in one attempt is dispatched since `#314`**
([0070](decisions-archive/0070-a-dispatch-is-one-shape-and-the-ceiling-is-stated-once.md)
§7). The runtime a step's `agent:` names is the one that step runs on —
`actionsFromRecipe` hands the action `runtimeFor(action.agent)`, and
`implement`'s dispatch builds the same name — so `review: agent: codex` beside
`runtime.agent: claude-code` runs its AI review on Codex. What is still refused
before the claim is a runtime **nothing on this machine is signed in to**:
`agentRefusal` (`conductor/src/conduct.ts`) reads every `agent:` in the file and
not only `runtime.agent`, and a step naming one this machine cannot start stops
the attempt before the claim, naming the point and the action — *`steps.review`'s
"review" action names agent codex, and nothing on this machine is signed in to
codex* — and `lingtai doctor`'s recipe row says the same refusal. **The remedy is
the one thing the two refusals do not share**: `runtime.agent` is written in
`~/.lingtai/config.yml` and a step's `agent:` in `~/.lingtai/<project>/recipe.yml`,
so the refusal carries which of the two it is and the row names that file. For a
step the way out is signing in to that runtime or naming one this machine has —
never repeating `runtime.agent`, which is no longer required. The alternative was
the silent pick 0046 §3 exists to refuse — a claim taken and a worktree cut for an
attempt whose `review` cannot start.

**`worktree:` and `judge:` were two of the five and are the two now wired**
(`#268`, `#274`, [0065](decisions-archive/0065-the-default-is-a-plugin.md) §4).
`worktreePlugin.at` carries `admit`, so a recipe declares the cut there and
`admit`'s body is empty; a recipe that declares nothing at `admit` runs the same
action off `baseOf` and `submodulesOf`, which is 0065 §2's *the default is an
entry in the plugin system rather than a code path beside it*. `base` is
therefore written at `admit` or under `repo:` — one setting, two spellings, and
`settings.ts` is the only thing that knows which a file used. `judgePlugin.at`
carries `proposed`, the one step that routes, and the router reads the entry
whose `when:` matches the reason the last step gave.

`mergePlugin.at` carries `merge`, the last step before `end` and the only one
that changes the base branch, and what runs there is `createMergeAction` over the
integrator, `packages/repo/src/integrate.ts` — the same call `conduct.ts` used to
make from the step's body, handed the base rather than declaring one (`#270`).

**`queue:` is the third, and its step is `claim`** (`#269`).
`queuePlugin.at` carries `claim`, the first step of the ten, and what runs there is
`createQueueAction` over `runnableNow` and `considerIssue` in
`packages/conductor/src/discover.ts` — with its `assignee` field `assigneeSkip`
beside them, and `claimWorkItem` in `packages/conductor/src/claim.ts` taking the
one that survives. That is the same pair of calls `conduct.ts` used to make from
the step's body, handed the four values rather than re-reading the recipe behind
the action (`queueOf`, `packages/recipe/src/settings.ts`).

**And the queue turn is still called directly, because it is a different question
rather than the same one twice.** `selectRunnable` in
`packages/conductor/src/queue.ts` asks GitHub which issues are on offer *before a
attempt exists to have steps*, and `backoff` is only read there. The key above is the
attempt's own re-read of that answer for the one issue it was pointed at — which is
why a label edited between the two takes effect, and why `backoff` rides on the
block without being read at `claim`.

**The one left is a name for code that already runs, and no step accepts it**
(`#236`, `#238`). `backlog:` is **two
literals and not one** — the `minor` in `backlogProjection`,
`packages/projector/src/backlog.ts`, which decides what is *filed*, and the
blocker-or-major in `verdictFor`, `packages/actions/src/agent-action.ts`, which
decides what *refuses* — beside `acceptFinding` and `declineFinding` in
`packages/conductor/src/backlog.ts`, which is where that bar now also exists as
`decideBacklog`, a function a recipe will hand its own value to. **Both halves
take that value or neither does**: replace the reducer's literal alone and a major
still fails the step, is never filed, and buys the fix the recipe said it
would not, which is why the refusal says so. So a recipe
cannot yet say either of the two: each declares `at: {}`, so every step refuses
it. They are declared
anyway because **a plugin no list carries is a plugin no step refuses**
([0061](decisions-archive/0061-the-recipe-is-the-pipeline.md) §3,
[`the-v2-recipe.md`](design/the-v2-recipe.md) §3.2): outside the closed set,
`queue:` written under `end:` is refused as *an action naming no plugin*,
which is true and about the wrong thing. Inside it, the refusal says where that
code is called today.

**`judge:` was the fifth of them until `#274`, and `merge:` the fourth until
`#270`.** Both left the same way — `at` gains the step's key, the reader that was
already there is named, and the `CALLED_DIRECTLY` row goes in the same diff — and
at `merge` the *same diff* is the expensive half rather than the tidy one:
`runStep` runs a step's declared actions before its body and skips the body only
where they did not pass, so a half-migrated `merge` lands the branch twice (0065
§7). What it kept is the reason: a refused merge carries `conflict` or
`verify-failed` on `ActionResult.because`, `endingOf` puts it on the step's ending
rather than writing `action-refused` over it, and `directionOf` routes on it one
step later.

**`judge:` is the other.**
`judgePlugin.at` carries `proposed`; `judgeDeclaredAt` in
`packages/conductor/src/judge.ts` takes the entry whose `when:` matches; and its
row in `CALLED_DIRECTLY` went in the same diff, which is what the rule above
promises will happen rather than an exception to it. The ceilings did not move
with it — `Ceilings` and `onOffer` in `packages/conductor/src/run-attempt.ts` still
decide what a judge may choose *from*, and `decideFix` in
`packages/conductor/src/fix.ts` and `decideRestart` in
`packages/conductor/src/restart.ts` are the same two questions asked in the
modules 0061 §3 lifts them out of. **The workflow counts; the judge chooses**, and
only the second half is now a recipe's to write.

**`assignee:` was the plugin that rule was written about**
— it had a row in 0061 §3 and appeared in no other list, so it was precisely
the cell nobody had decided — and
[0063](decisions-archive/0063-every-setting-is-the-recipes.md) §3 has since made it a
*field* of `queue:` rather than a plugin beside it, so the closed set went to
eleven (`#244`) — and back to twelve with `refs:` (`#240`), which is the first
member 0061 §3 did not name at all, and thirteen with `file:`
([#300](https://github.com/steven-zhc/lingtai/issues/300)), which is the second
and the first *destination*: where a large answer lands is a plugin too
([0066](decisions-archive/0066-a-large-answer-is-a-locator-on-the-log.md) §5) — and
fourteen with `file-brief:`
([#301](https://github.com/steven-zhc/lingtai/issues/301)), which is that
destination's **other end** rather than a new one: `file:` keeps the document at
`design` and this reads it back at `implement`, so a `confluence:` pair is two
more keys and no change here (0066 §4). The set is
not closed against *new* work:
§3's list is the names the v2 file gives code that already runs, and a plugin
doing something no code did before joins by the same rules — a key, a schema,
and an `at` saying which steps it serves.

**`assignee` is `queue:`'s and not a plugin of its own** (0063 §3, revising 0061
§§2–3). The two answer one question: `kinds` orders the listing, `exclude`
filters it, `assignee` filters it, and `discover.ts` applies all of them in one
pass over one GitHub response — two plugins that must both be present and must
agree is 0053's *one decision across two sources*, one level down. 0046 §3's
argument for the setting being the machine's does not survive the move either:
the recipe **is** that person's setting, written by them and outside the managed
repository, and that sentence cannot tell two files inside `~/.lingtai/` apart.
Where a person *writes* it moved with `#373`: `runtime.assignee` became the
recipe's own v1 spelling, and the machine file refuses it by name instead of
merging it in, which is 0063 §4 done for this one key; `#1356` then moved it to
`source.assignee`, beside the other three, and `runtime.assignee` is an old
spelling that `lingtai doctor --fix` rewrites. Every reader still asks
`assigneeOf` in `packages/recipe/src/settings.ts`, so neither move cost more
than that one file and none of its callers.

**All four of `queue:`'s fields *are* `source:`'s four fields, and there is
one declaration of each** — `KINDS`, `EXCLUDE` and `BACKOFF` in `recipe.ts`,
which both shapes read. `source:` is the v1 spelling and the plugin is the v2
one; sharing the schemas rather than copying them is what stops *what is a kind*
having two answers while both exist. The fourth, `assignee`, joined them with
`#1356`: `source.assignee` is the one spelling, and `runtime.assignee` is an old
one that `oldSpellingsIn` refuses (`packages/recipe/src/resolve.ts`).

**A `queue:` block must name all four, and that is the one way it differs from
`source:`** (`#269`). `source:` defaults `exclude` to `[]` and `backoff` to `1h`,
because a v1 file that says neither has always meant those; the block takes the
fields without those defaults, for the reason `worktree:` makes `submodules`
required (`#268`). A block written to narrow the kinds and nothing else would
otherwise replace a configured hold list with `[]` while `source:` sat unread two
blocks up — an `lingtai:hold` ticket claimed and an agent dispatched on work a
person was holding, which is exactly the *quietly wrong* this step can be. So the
three that would have been silent are refused by name, and `assignee: { take:
all }` is how a machine that names nobody writes what an absent
`source.assignee` has always selected.

What `queue:` deliberately does **not** declare is the half worth reading:

- **No `blocked-by` field.** Passing over an issue GitHub still reports an open
  blocker for is not a setting, and no recipe turns it off (`discover.ts:174`).
  Two facts about it carry weight and neither is configuration: `blockedBy`
  counts the blockers still **open** rather than the total, so a chain whose
  groundwork has landed reads `total_blocked_by: 2, blocked_by: 0` and runs; and
  **null is not zero** — a GitHub that says nothing about dependencies degrades
  to the behaviour from before this existed rather than passing everything over,
  which is what `Offered.dependenciesUnread` says out loud.
- **No `newAttempts`.** A universal key beside the plugin rather than a field of it
  (0061 §2 and §3): *this item may be claimed twice* is the workflow's bound on
  the step, and `runtime.limits.ticket.newAttempts` is where a person writes it today.
- **No `env:`.** Nothing here spawns a process, so a recipe writing one is
  refused by name rather than having it accepted and ignored (0061 §9).

**At `claim` a list of plugins means the opposite of what it means at
`prepared`, and the refusal is the only place that says so** (0061 §2). A step's
plugins run in the order written, and *what the step does with their results is
the step's*: at `prepared` every action must pass, and at `claim` **the first
plugin that yields a work item wins** — so reordering the list is how a person
changes priority. Nothing reduces anything at `claim` yet, so there is no table
of reductions anywhere: a `REDUCES_AT` that nothing read would be `#61` one
level up. The sentence lives in `whyNoKindAt`'s refusal, where somebody about to
wire it meets it, and `packages/conductor/unit/step-matrix.test.ts` pins it.

**`merge:` has no `base:` of its own, and that is the design rather than a gap**
(0061 §4). `base` is one value that flows — written once, at `admit`'s
`worktree:` or under `repo:`, which is the same setting's v1 spelling, with
`baseOf` the only reader of either — and `worktree.ts:133` and `integrate.ts:73`
both take it as a parameter. A second
declaration would manufacture a disagreement between what an attempt cut and what
it lands, which cannot happen today. `merge:`'s one field is `strategy`, and it
has one legal value because `integrate.ts:417` offers one: `git merge
--no-edit`, then a push that is a fast-forward where it can be one.

**`judge:` is one entry per `when:`, and the two rules that make it safe are in
the schema rather than in prose** (0061 §3). Twelve things are named at
`proposed` and ten of them are judgements worth an agent — `#471`'s seven
included, now that `#472` wires `nextOf` to propose all of them: each reaches
`proposed`'s router exactly as `findings` does, and a `judge:` entry declared
for one is asked every time the direction arrives. The `—` in the table below
means the same thing for all of them: rare, or not yet counted, never *cannot
happen*.

```
reason                       seen      what deciding actually is
build     red                   34      back to implement with the error — mechanical
merge     verify-failed          26      back to implement with the new base — mechanical
merge     conflict                6      text: resolve · intent: a person
design    needs-input            —      answer it, or `design` again stating the assumption
implement needs-input            —      interrupt, or go round stating the assumption
review    findings              231      the lines or the approach   ← the judgement
any       setup-refused           —      `prepared` lifts by a person; restart elsewhere (`#471`)
proposed/merge check-refused      —      a declared check's own evidence (`#471`)
design/review/proposed/merge answer-unreadable — the agent answered and the machine could not read it (`#471`)
implement nothing-produced        —      the first run cleared and committed nothing — only the ticket to argue with (`#471`)
implement fixer-disagrees         —      a fix of a refusal cleared and committed nothing, disagreeing with the review agent (`#471`)
merge     merge-refused           —      one of the seven integration reasons, neither conflict nor a red re-verify (`#471`)
any       budget-exhausted        —      a turn or dollar ceiling, from any step (`#471`)
```

**`needs-input` has two producers, and a `when:` cannot tell them apart**
(`#294`). `design` reaches `proposed` carrying it when its agent replied with a
` ```question ` block instead of a document, and `implement` when its agent
stopped mid-flight through the hook — so one `judge: …, when: needs-input`
entry is asked about both, and what says which is the **offer**: the arriving
step is on it, so a design's question offers `design` again and an
implementer's offers `implement`. Declare one only if the same judge should be
paid for both; a person is the floor under either, because
`BUILT_IN_FOR["needs-input"]` is null.

So `when:` is required and has no default — no entry can answer for all
thirteen — and `red` and `verify-failed` are answered by `same-worktree`, and
`base-moved` by `merge-the-base`, each a
**built-in** which is a synchronous function in
`packages/conductor/src/judge.ts`. Being synchronous is the declaration that
it spends nothing: nothing that dispatches an agent can answer without
awaiting. `#471`'s seven are among the ten with no built-in, declared nothing
reaches a person just as `conflict`, `needs-input` and `findings` already do
— see `tickets/471/design.md` for what each is and what routes it.

**The legal names are `same-worktree`, `merge-the-base` and the runtimes — `claude-code`,
`codex`** (`#277`). The rule has never changed, and it is the list that moves
under it: *a recipe cannot name a judge no code answers*. `BUILT_IN` is a total
record over the built-ins, so every one of those is answered; a runtime is
answered by `askTheAgent` in `packages/conductor/src/conduct.ts`, which is the
`Runtime`, the settings file and the prompt that `#274` took the names out for
not having ([the-plugin-body.md](design/the-plugin-body.md) §5). `ask-or-assume`
from 0061 §3's example is still refused, and now it is alone there: nothing
implements it.

**And the runtime has to be one this machine is signed in to**, which is
`agent:`'s rule and is enforced in the same place. Since `#314` the runtime a
`judge:` names is dispatched — `askTheAgent` builds it with `runtimeNamed`, so
`judge: codex` beside `runtime.agent: claude-code` buys its judgement from Codex,
and a runtime judge does not have to repeat `runtime.agent`. What `agentRefusal`
still refuses before the claim is a runtime **nothing on this machine is signed
in to** — *`steps.proposed`'s "the lines" action names judge codex, and nothing
on this machine is signed in to codex* — and `lingtai doctor` says which line to
change. A built-in `judge:` names no runtime and is passed over.

**The two halves are two kinds of decider and the difference is what answering
costs.** A built-in is a synchronous function, applied where the router reads it;
a runtime is **an agent, paid for a judgement**, dispatched every time that
direction arrives. So `judge: claude-code` at `red` is paying a model to reach a
conclusion a `switch` reaches sixty times a fortnight, and `judge: claude-code`
at `findings` is the one that is worth it: 231 refusals in fourteen days, *the
lines or the approach*, and a `switch` cannot tell those apart from a findings
array.

**What a runtime judge may spend is what the counting already left.** It is
handed no offer and no ceiling — there is no `refusalFixes` in the prompt. A judge at
`findings` **names a cause** from `JUDGE_CAUSES` (`FixableLines`, `WrongApproach`,
`UndecidedQuestion`) and never a destination: the system chooses the action from it
(`actionFor`), so `FixableLines` buys one of the fixes
`runtime.limits.attempt.refusalFixes` had already paid for, and `WrongApproach` one
`newAttempts`. Where that bound is spent the answer is still valid — the system
opens a `limit` wait naming the bound, and nothing is wrong with the judge. **Three
answers are not a cause and each is a person**: a run that never started, one that
did not finish, and an answer that does not read as one of the causes it may give
(it is refused by name). None of them is retried.

```yaml
proposed:
  - name: a red build is the agent's to fix, in the worktree it is already in
    judge: same-worktree
    when: red
  - name: the lines or the approach
    judge: claude-code
    when: findings
```

**One thing had to be true before any of this could be reached**, and it is not
about judges: the build and the AI review have to be declared at `build:` and
`review:` rather than at `proposed:`. `ARRIVE_AT_THE_ROUTER` is the seven steps
whose refusal *travels* to `proposed`, and `proposed` is not among them because it
**is** the router — so a check refusing there stops the attempt with no judge asked
and no round bought, whatever is written above (`a417908`,
[the-pipeline.md](design/the-pipeline.md) T5d).

The second rule is the expensive one:

```
a misconfiguration that fails    is cheap — it errors, you fix it
a misconfiguration that loops    is not — it never errors, it only spends
```

> **`judge:` decides which step is next. The workflow decides which steps it
> may choose from.**

A judge that could carry its own `refusalFixes` could answer *back to `implement`*
for ever, at ~31 turns and ~$3.40 a fix
([012 §3](experiments/012-where-the-turns-go.md)), and nothing anywhere would
report a fault. So the plugin declares **no `refusalFixes:` and no `newAttempts:`** —
not beside `judge:` and not inside the `limits:` it gained in `#314`; they are
universal keys on the steps they bound, written today as `runtime.limits`, and a
recipe writing either under a judge is refused by name. What it *does* declare
since that ticket is `model:` and `limits:` — which model buys the judgement and
what that one call may spend, the same two fields with the same meanings
`agent:` carries (0070 §3) — because the cheapest call in an attempt by two orders
of magnitude was the one with no way to ask for a cheap model. A built-in takes
neither: it is a function the router applies and spends nothing. A judge at
`findings` is handed no set of steps: it **names a cause** from `JUDGE_CAUSES`, and
the workflow, not the judge, chooses the action (`actionFor` in
`packages/domain/src/failure/respond.ts`) and counts what is spent against it.
A judge answers *which cause*, never *what is legal*, and a cause it may not give
is refused by name and the attempt is held for a person. A valid cause whose
bound is spent — `FixableLines` with `refusalFixes` used up, say — is not a wrong
answer: the system opens a `limit` wait naming the bound, and the judge's
configuration is not at fault. That is the reason a wrong answer costs one
attempt rather than running for ever.

**`stepsOnOffer` is the whole of that bound, so every rule the workflow has to
say *no agent for this one* is in it** — a rule left where it used to live is a
rule a judge answers past, because the judge is asked after it. That is why
`decideFix`'s first rule is there too: the bar is not *has findings*, it is
*carries something the fixer could not have authored* (0038 §2, 0039 §2), so a
review agent's findings with no `failureScenario` between them, or a command that
refused and printed nothing, offer no `implement` and no `claim` however much is
left to spend. The one rule deliberately **not** carried across is
`decideRestart`'s `exhausted`: that module offers a second approach only once
the fixes are spent, which makes *patch, patch, patch, then start over* the
only order there is — and
[#232](https://github.com/steven-zhc/lingtai/issues/232) spent four fixes on
one scanner at $46.92 before a fifth found the fault was in the design. Which
kind of refusal this is, is the judgement the split is for, so it moves to the
judge; `newAttempts` still bounds how many times it can be made.

`close:` and `labels:` carry `when:` (`landed` / `blocked` / `failed` / `closed` / `any`), because
`end` fires on *every* terminal outcome. "Close it when it lands, label it when
it is blocked" is one configuration rather than two mechanisms. `refs:` carries
the same key narrowed to `landed` alone, because it deletes. Putting any of them
at a gating point is refused by name — a gate that silently did nothing would be
worse. Which plugin may be at which step is each plugin's own `at`, below, and
every pair answers one way or the other.

The shape is GitHub Actions': a `name`, exactly one of the keys above, and its
parameters beside it. Order within a point is the array's, the first refusal
wins, and the actions after it do not run.

Verdicts: `passed` · `failed` · `never-ran` · `did-not-finish` · `asked` ·
`waived`. Only the first two judge the diff. `never-ran` is a step whose agent
never started (a quota, a signed-out runtime); `did-not-finish` is one that
started and ended with no receipt, which includes a commit that recorded no head;
`asked` is a step that stopped to put a question to a person — a requested
signoff reads `asked` — and so is not broken machinery; `waived` is a person
overriding a refusal, by name. None of the last four says the diff was bad:
nothing was judged. One ladder in `packages/domain/src/run.ts` (`verdictOf`)
reads an action into these words, and `RunState`, `task_view` and the board all
take them from it.

**Verdicts are keyed by step and action, and the run.** `reduceRun` and the
board's rail key them `step:action`, within one run's state; `task_view` keys
them `runId:step:action`, so a second attempt cannot overwrite the first's
cells. Two steps may run an action of the same name, and a bare name would let
the second silently overwrite the first.

`onSha` is load-bearing: a verdict is about a diff, so a force-push invalidates
it by arithmetic rather than by anybody noticing. That holds from `build` on, and
only there: a step before `build` makes the head, so its `onSha` is the commit
it started on and would never match the final one. Those never read stale. The
task page shows a stale verdict as stale.

## step × kind — where a plugin is legal, and who says so

Not every plugin runs at every step, and for a year ten of the pairs said
neither yes nor no: an action there was accepted by the schema, resolved into
`StepsResolved`, printed by `lingtai add`, drawn on the board — and never
called (`#61`). `merge` was a sixteenth until `#58` built its pipeline. **The
set is two-valued now**: a pair runs, or the recipe does not resolve and the
refusal names the action, its kind, the step and why.

**There is no table, and there is no copy of one here** (`#261`). `KINDS_AT`
was a hand-written hundred and twenty cells beside the schema, and this
document carried a tick-by-tick copy of it that
`packages/conductor/unit/step-matrix.test.ts` checked line by line — because
the hand-kept copy in `#61`'s own body was wrong about `merge` within three
weeks of being written.
[0064](decisions-archive/0064-a-plugin-declares-the-steps-it-implements.md) §4 removes
the thing being copied: **a plugin declares the steps it serves, and that
declaration is what makes it legal there.**

```ts
definePlugin("close", { fields: { … }, at: { end: … } });        // one step
definePlugin("run",   { fields: { … }, at: { prepared: …, proposed: …, merge: … } });
definePlugin("backlog", { fields: { … }, at: {} });              // none — see below
```

Source: each plugin's `at` in `packages/recipe/src/recipe.ts`, and
`whyNoKindAt` beside them, which is what the refusal says. `lingtai add` and
`lingtai doctor` both print it, so the answer for a recipe you are holding is
a command rather than a table to read off. Every pair is still walked by
`step-matrix.test.ts`, which asserts the same two-valued rule it always did —
what went is the third place a new plugin had to be written down.

**The table could not say what `at` says.** It answered two questions at once
— *is this plugin's output read here* and *has this step been built yet* — and
an empty row was both. That is how
[#231](https://github.com/steven-zhc/lingtai/issues/231) died: it put
configuration on steps whose rows were empty for a reason that had nothing to
do with what it was asking for. So the refusals now come in three shapes, and
each says the part an operator can act on:

- **A plugin declared where it does not serve.** *`close:` does not implement
  `proposed` — it serves `end`.* The plugin carries where it does belong, so
  the refusal is not homework.
- **A step no plugin implements.** *No plugin implements `<step>`.* That
  sentence was unwritable under the table, because an empty row could not tell
  *not yet* from *not ever*. **None of the steps
  [0058](decisions-archive/0058-lingtai-is-a-development-pipeline.md) §3 named is left**:
  `build` and `review` were here until 2026-09-27 and are served now, **`admit`
  was the fifth until `#268`**, **`claim` the fourth until `#269`**, **`design`
  the third until `#265`** and **`implement` the last until `#266`** — `worktree:`
  serves the first, `queue:` the second and `agent:` the other two, so the eleven
  other kinds at each are refused **in that step's own terms** instead. The
  refusal itself survives for a caller that hands `whyNoKindAt` a plugin set of
  its own, and the *today the work happens here* clause went with the last step
  that needed it. Each step's sentence is its own and lands in the
  same diff as the key: without one, a step whose plugin has just arrived
  answers every other kind out of `prepared`'s paragraphs, which say *nothing
  has been committed* and *the run is released back to the queue* about steps
  where neither is what went wrong. What the two share is the remedy, and it is
  what makes them one bullet: a question that must be asked *before* anything is
  spent is `lingtai ask`, which holds the item in the queue and is answered
  without a worktree — or, at `claim`, without a run at all
  ([`ask.ts`](../packages/conductor/src/ask.ts)).
- **A plugin that serves no step at all** — `backlog:`, whose `at` is `{}`, and
  it is the last one. It is a name 0061 §3 gives
  code the attempt already runs, and the recipe is not yet what tells it to.
  **`worktree:`, `judge:`, `merge:` and `queue:` were on this list and left it**, with
  `#268`, `#274`, `#270` and `#269`. Asked
  first, and the same sentence at all ten steps, because it is a fact about the
  plugin: *no plugin implements `end`* would be right about a step nothing
  decides and leave a reader hunting for the bar that files a finding.
  `CALLED_DIRECTLY` names it instead, and it
  is sharpest where the step's sentence and the plugin's are about
  the same plugin and only the plugin's says which file to open. It
  carries one more clause, and it is the only part of that refusal that is not
  a fact about today's code — what the step will do with the list when it reads
  it: `backlog:` routes nothing and files at or below the bar. The day a step
  reads one, its entry in `CALLED_DIRECTLY` goes and an `at` key arrives on the
  plugin in the same diff. **`merge:`, `judge:` and `queue:` are the three days
  that happened** (`#270`, `#274`, `#269`), and the last of them is where the
  clause turned out to be **wrong rather than merely unwritten**: it had said *at
  `claim` the first plugin that yields a work item wins*, and what `claim` does
  with a list of two is refuse the second by name. The pipeline stops at the first
  action that did *not* pass, so two takes would be *both must agree*, and an
  order that reads as a priority it does not have is worse than no second entry
  (0061 §2's reduction, not built and not wanted).
  `merge:` serves `merge`, so a lane written anywhere else is refused by the
  *first* shape above now — *`merge:` does not implement `prepared` — it serves
  `merge`* — carrying the clause its own row used to, because somebody who wrote a
  lane at the wrong step is exactly who needs it: an attempt lands once, last, after
  every step before it has passed, and what it does with the answer is report the
  reason rather than decide on it. `judge:` serves
  `proposed`, so it is refused by the *first* shape above now — *`judge:` does
  not implement `merge` — it serves `proposed`* — and that refusal carries the
  clause its `CALLED_DIRECTLY` row used to, because a judge written at the wrong
  step is exactly who needs it: at `proposed` the one entry whose `when:` matches
  the reason the last step gave, with the workflow counting the fixes and
  new attempts and the judge only naming a cause from those it may give, the
  system choosing the action (0061 §3, 0108 §6).

Where each step's list comes from. **There is one call site, and it names its
step with a variable** — `conduct.ts`'s `actionsAt`, handed to `runAttempt`, which
asks it at every step whose plugins are verdicts and hands the same
dependencies at all of them (`#256`). So a refusal is the plugins' and never a
fact about which steps a caller remembered:

```
every step but `end`   conduct.ts    actionsAt(step, actions)   every dependency, the same at all nine
end                    end-step.ts   resolveEndActions          the three effects — `end` runs no pipeline
```

Two facts worth reading off that. **`prepared` is narrower than `proposed`**,
and this is where that is written down: nothing has been committed yet, so
`agent:` would be handed no diff to read and `watch:` no file list to match —
it is a step before a change exists, not a step missing a dependency. `human:`
is refused for a different reason and a sharper one: a hold there is turned
into a *release* back to the queue, so the person would be asked a question
that re-asks itself — and pays for a worktree and an install — on every attempt,
and can never be answered. Ask before the claim, or at `proposed`, where there
is a diff to approve.

**And `end` produces no verdict**, so the four plugins that produce one are not
declared there. Its three carry `when:`, which is how one step serves every
terminal outcome — and `refs:`'s is a `z.literal("landed")` rather than the
enum the other two take, because that word is the whole safety argument for a
plugin that deletes: for an item that did *not* land, the
`agent/<n>-attempt-<k>` refs are the only surviving account of what was tried
([#239](https://github.com/steven-zhc/lingtai/issues/239) creates them so a
later attempt can fetch them), and a value nobody can write is a mistake nobody
can make. Putting one of those three at a step that decides is refused by name
for the mirror reason: they are effects rather than verdicts, and *an action
that is silently absent is worse than a run that will not start.*

The refusal arrives when the recipe resolves — so `lingtai doctor`, `lingtai
add` and the first moment of an attempt all name it, before a ticket is claimed or
an install paid for. `actionsFromRecipe` asks the same plugins again for a
caller that builds actions in code rather than reading a recipe.

## extension environment — declared, and the declaration is the whole of it

`run:` is the extension point that needs nothing declared — a plugin needs a
key, its fields and the steps it serves, and today every declaration lives in
`PLUGINS`
([0067](decisions-archive/0067-a-plugin-is-a-declaration-and-an-implementation.md)). Its
code is not trusted
([0037](decisions-archive/0037-an-extension-is-a-command.md) §1), and `env:` beside it is
**every credential its process gets**.
Source: `ExtensionEnvNames` in `packages/recipe/src/recipe.ts` — a field of the
`run:` plugin's schema and of `Subscriber`'s, and of nothing else — and
`extensionEnv` in `packages/agent-env/src/index.ts`.

```yaml
subscribers:
  - name: telegram
    on: [TicketLanded]
    run: node packages/telegram/src/cli.ts
    env: [TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID]
```

Five rules, and the first is the one that matters:

- **Absent means nothing, not everything.** An extension that declares nothing
  gets `runnableEnv`'s six — `PATH` · `HOME` · `TMPDIR` · `LANG` · `USER` ·
  `LOGNAME` — and no credential at all. It used to be handed the environment
  the *agent* was given, which is how a token put in one place reached every
  extension at once.
- **The values are 0021's**, not a second mechanism:
  `~/.lingtai/env/<project>.env` over the machine's own file, merged before the
  recipe's `allow`/`deny` — those decide what reaches *the agent*, which is a
  different consumer.
- **A plugin that spawns nothing has no `env:` at all**, and a recipe that
  writes one under `agent:`, `watch:`, `human:`, `close:` or `labels:` is
  refused by name (0061 §9). The field belongs to the plugin, which is what
  makes that refusal possible rather than a silent drop.
- **`LINGTAI_*` cannot be declared**, and the refusal names the variable and the
  field. A prefix rather than a list, for `#63`'s reason and 0021's: `RESERVED`
  was deleted because a denylist is a thing to keep up to date. It costs a
  managed repository nothing, since a project's own file keeps its own names.
- **A declared name this machine does not hold is red before a run**, in
  `lingtai doctor`'s `env: <project> extensions`, naming `lingtai env set`.

The **worktree** is not covered by this and is not meant to be: a gate action
runs where the agent worked, and `env.plantAt` put the agent's own file there.
This is about the process environment — the daemon's credentials, which is what
0037 §1 took away.

Since `#123` this binds a subscriber as well as a `run:` at a gate point: the
daemon starts what the recipes declared and hands each one exactly the names
beside it.

## what the log says was *supposed* to happen

`StepsResolved`, one per run, appended before anything is claimed. It names all
ten steps and the ordered actions resolved for each — empty arrays included.

**Ten is the schema's assertion and not a description of it**: `steps` is
`.length(10)` (`packages/domain/src/events.ts`), pinned by *refuses a plan that
is not all ten steps* in `packages/domain/unit/upcast.test.ts`. It was five
until 2026-09-23, and it moved the way every field here moved — `schemaVer: 4`
and a `3 → 4` step which widened a stored five-step plan — until
[0061](decisions-archive/0061-the-recipe-is-the-pipeline.md) §7's reset
([the-pipeline](design/the-pipeline.md)'s T5) spent that history on 2026-09-27.
The type is at `schemaVer: 1` with no step under it now (`#247`): a store with
no rows holds no five-step plan, so five is one answer here and not two. While
the reset was still pending the widening was the only thing between the log and
a projector stopped for ever — `Too small: expected array to have exactly 10
items`, raised from `parsePayload` and rethrown unwrapped by `decodeRow` with no
type, stream or seq on it.

Without it the log could not distinguish "nothing was configured here" from
"this point does not exist", because `ProjectConfigured` carries a config *hash*
and not the configuration. That distinction is what [ADR 0016](decisions-archive/0016-the-settled-model.md)
§4 rests on: an unconfigured gate is skipped and that is the user's call; a gate
that *was* configured and did not run is Lingtai's bug, and comparing this
event to the verdicts that follow is how the second becomes detectable.

## tier — 3

`open` · `guarded` · `sandboxed`. Source: `Tier` in `packages/domain/src/events.ts:50`.

A tier names what a runtime can be asked to do, not a policy on the tools —
containment is the worktree and the filtered environment, at every tier.
Source: `meetsTier` and `missingForTier` in `packages/agent/src/runtime.ts`.

| tier | the runtime… | refused as |
|---|---|---|
| `open` | runs the agent | — |
| `guarded` | honours a refusal from the lifecycle hook Lingtai installs on the prompt — `UserPromptSubmit` exiting 2 stops the run (`canFailClosed`) — so a hook that cannot reach the conductor stops the run at its first prompt rather than let it record nothing. A runtime whose `UserPromptSubmit` can only notify does not qualify. Not a guard on the tools: no hook runs before a tool use (`PreToolUse` is not wired, and `PostToolUse` fires after the tool ran), and Lingtai refuses no tool call ([ADR 0016](decisions-archive/0016-the-settled-model.md) §6) | `pre-tool-use-interception`, a name kept from before 0016 |
| `sandboxed` | also enforces a filesystem boundary of its own | `filesystem-sandbox` |

**It is the recipe's** — `runtime.tier`, defaulting to `guarded`. There is no
comparison to make and no floor underneath: `conduct.ts` refuses to dispatch
when the runtime cannot meet what the recipe asks, and that is the whole of the
enforcement.

`sandboxed` remains a value no runtime provides, so asking for it can only ever
refuse.

## work kind — open

**The repository's, not this list's.** `source.kinds` in the recipe is
`z.array(z.string()).min(1)` and `kindOf` matches against exactly it, so one
list is the vocabulary, the filter and the priority order at once. `exclude` is
free-form for the same reason and always was; the asymmetry was the defect.

There was a `WorkKind` enum here — `bug` · `feature` · `enhancement` ·
`tech-debt` — and #76 deleted it. No code ever branched on a specific kind, so
it bought no behaviour, and it cost a whole queue: a recipe naming
`documentation` did not fail to take documentation, it failed to *resolve*, and
the project offered nothing at all. It also carried `enhancement`, which no
recipe here has ever used. This is 0016 §7 — policy the core guesses at, about
a repository it cannot see.

`TicketDiscovered.kind` is therefore `z.string()`. Stored events still parse;
no upcaster was needed.

An issue with no label the recipe names has no kind and is **not runnable** —
which is why admin #156 sat invisible until it was labelled.

## runtime — 4

Source: `RuntimeId` in `packages/domain/src/events.ts:144`.

`claude-code` · `codex` · `copilot` · `antigravity`

### Where each agent may be named

`copilot` and `antigravity` are ACP agents (Copilot CLI 1.0.112 and Antigravity
CLI 1.5.9, measured 2026-11-19 in
[experiment 019](experiments/019-acp-agents-measured.md)). They are **not equals
of `claude-code` and `codex`**: today they run as the `agent:` of an action at
`implement` and nowhere else (`IMPLEMENT_ONLY_AGENTS`,
`packages/recipe/src/recipe.ts:1384`; the follow-up that would wire review and
judges is #1300). Anywhere else the recipe is refused by name when it resolves.

| Where it is named | `claude-code`, `codex` | `copilot`, `antigravity` |
|---|---|---|
| `runtime.agent` | yes | refused — *runs only at `implement`* |
| `agent:` at `implement` | yes | yes |
| `agent:` at `design` or `review` | yes | refused |
| `judge:` at any step | yes | refused |
| `discuss.agent` and triage | yes | refused — an ACP agent cannot be given no tools |

Setup offers `copilot` as the implement agent where it is signed in, and `antigravity` unless the
recipe requires the sandbox; `runtime.agent` is then the first of `claude-code` and `codex`
that is signed in, the review agent is offered only from those two, and the findings judge is
not written.

Three more limits, which a person choosing one should read before the rest:

- **Unpriced.** Neither reports a cost (`costUsd: null`), so `runtime.limits.run.usd`
  never stops a run on it; `turns` and `wall` do. The day's ceiling cannot see a
  Copilot run (it names no model). An Antigravity run names its model, so where a
  rate for it has been fetched the day's ceiling counts an estimate and can stop
  scheduling.
- **Antigravity is never sandboxed in this release**, on any host. A recipe with
  `sandbox.required: true` that names it is refused; see
  [safety](safety.md#when-the-host-cannot-sandbox).
- **`model:`** for `antigravity` is one of the models it offers (a `model`
  config option). `copilot` advertises none, so it is an id your account may use
  and is set with `session/set_model`; a wrong id comes back as the reply's text,
  *Model "…" is not available* (019 E9), not as a refusal.

## integration refusal reason — 14

Why a merge did not happen. Source: `RefusalReason` in `packages/domain/src/vocabulary.ts:52`.

`conflict` · `dirty-base` · `unpushed-base` · `pending-migration` ·
`verify-failed` · `no-commits` · `push-rejected` · `lane-busy` ·
`wip-commit` · `base-protected` · `unexpected` · `base-moved` ·
`base-checked-out` · `unreachable` · `remote-error`

`unreachable` is git failing to reach origin for the fetch or push after the
lane's own tries: nothing about the branch was judged (#1029). After those tries
the rule lands the same head again from its saved head (`LandAgain`, offered as
`land-again`), spending one `BOUNDS.landingRetries` of `3` on the waits a step
redo uses, and the card says *landing again … retry N of 3*. A person is asked
only when those are spent or the head cannot be continued.

`remote-error` is GitHub answering a push with a server error (500, 502, 503 or
504) on every one of the lane's three tries: nothing about the branch or the
base was judged (#1125), and it is answered the same way as `unreachable`.

**`verify-failed` was `gate-failed` until `#247`, and `conflict` was looked at
in the same change and kept.** The old name was 0058 §3c's own complaint about
itself — *nothing conflicted, and no gate the recipe declared is what failed* —
because what fails there is the lane's own verify after merging the branch in.
Renaming one of a pair and leaving the other is half an enum, so the pair was
the unit: `conflict` and `verify-failed` are one thing at two depths — the branch
went into the base, and either git could not merge it or it merged and the result no longer
holds — and `conflict` was already saying what the lane found. It was the other
one that named a machine part. Over the log before the reset, `merge` refused 32
times: **26 of them this reason, 6 `conflict`**
([012](experiments/012-where-the-turns-go.md)).

`wip-commit` is **read and never written** since #1243: a branch that carried a
`wip:` commit Lingtai made for a run it stopped was refused with it, and now the
`wip:` commit rides on the continuation and nothing writes the refusal. The value
stays in `RefusalReason` because rows on the log carry it, which is why this
heading's count does not change.

`lane-busy` is **read and never written** since #194: the merge lane took a lock
and told the loser this, and git's rejected push — `push-rejected` — is what
tells it now. The value stays because events on the log carry it.

A `push-rejected` on the log is a base that beat this merge **four times**
(`LOST_PUSHES`, `packages/repo/src/integrate.ts`). A single lost race says
nothing: the lane answers it itself, by merging against the base where it now is
and pushing again, and the whole run of pushes is one `IntegrationAttempted` and
one terminal. That is on purpose — an `IntegrationRefused` reaches the `desktop`
subscriber as *did not merge* and wakes a queue turn, and a race the lane goes on
to win is neither.

## run stage — 15

Where a failed run stopped, as `stopped at <stage>`. Source: the `stage:` returns
in `packages/conductor/src/conduct.ts`.

**Since `#256` all but six of them are step names**, and that is the shape of the
list rather than a coincidence: the conductor resolves the recipe, the
environment and the tier and then hands the rest to `runAttempt`, so a run that
failed inside the attempt is named by the step that stopped it. The four points and the eight hand-written stages that
used to be here are gone with the engine that had them.

Before the attempt, four:

`recipe` · `env` · `dispatch` · `unexpected`

Inside it, one per step — **nine of the ten, and `end` is not one of them**: it
runs after the walk on every ending and cannot refuse (0058 §3), so it never
becomes `stoppedAt` and there is no run it can be said to have stopped. Plus
`pass`, where the attempt ended without landing and without anybody having been
asked:

`claim` · `admit` · `prepared` · `design` · `implement` · `build` · `review` ·
`proposed` · `merge` · `pass`

And one beside them: `restart`, where the fixes were spent and a second
approach was bought (0040) — the item is released and the next claim is an
ordinary attempt from the base.

**`implement` is the one worth recognising, and what it is not is `diff: no
commits`.** That stage is gone and what replaced it is not a stage at all. The
commit is the receipt (0057 §2), so an agent that finished and wrote nothing is a
`did-not-finish` at `implement` — which `goesToTheRouter` refuses, so `outcomeOf`
reads `blocked` and the run comes back `{ok: "held", step: "implement"}` with no
`stage` on it. `schedule.ts` prints `stopped at <stage>` for a failure and
**`held at implement`** for this, so a log or a board grepped for `stopped at
implement` after `#237`'s failure mode shows nothing and the run did reach the
agent. *Where a failed run stopped* is the whole of this vocabulary, and a hold
is not one.

What `implement` **is** a stage for is the ending that asks nobody: a `never-ran`
there is an agent that never started (0031 §1), so the item is released, the
conductor stands down, and this is the word on `stopped at`.

## issue change — 3

The three things Lingtai ever says about an issue — everything that leaves this
machine and is not git. Source: `IssueChange` in
`packages/conductor/src/tell.ts`.

`comment` · `labels` · `closed`

One field rather than three event types, because with the failures that would
have been six and all three are handled identically: every attempt appends
`IssueUpdated` or `IssueUpdateFailed`, and **nothing in `tell.ts` ever throws**.
A label that did not land must not turn a merge that did into a failed run.

**There is no retry behind this, and that is the point.** The outbox — a table, a
projection, a worker, a backoff and a dead-letter standing behind three calls —
is gone ([0022](decisions-archive/0022-the-seams.md)); the failure all of it retried had
never once been observed. What it bought that was worth keeping is the *record*,
because the old loop called `gh` inline and a failed call left nothing at all.
What did not land is converged later by `reconcile`, which compares what the log
says an issue should look like against what GitHub says it does.

### where `skipped` is rendered

The board and the task page draw **all ten steps**, always, marking an empty
one `skipped` rather than leaving it out — `Segs` in `apps/board/src/app/rail.tsx`,
over `progressOf` in `apps/board/src/lib/progress.ts`, which reads the run's
`RunState`: the recorded `StepsResolved` plan against the verdicts that followed.
A step not reached yet is
`pending`; one configured, recorded nothing, on an item that landed is
`never-ran`, hatched in the fail colour — that is where "configured but did not
run" becomes visible. It used to be a `pending` count off a second reduce,
`PointView`, which could not tell the two apart (#189).

It was five until 2026-09-23 — the count moved with the vocabulary and the rule
did not, because the rule never counted. `apps/board/unit/rail.test.tsx` asserts
ten segments in all three lanes that reduce, so **an operator counting ten
segments on a card is looking at correct behaviour**. One of them — `design` —
is `skipped` on every card of a recipe that says nothing at it, because it is
the one step with a plugin and no default. It was six until 2026-09-27, when
`build` and `review` were opened to a plugin each; this repository declares
both, so they draw live here. `admit`, `claim`, `merge` and `implement` each
run a default where the recipe is silent, so they draw a verdict either way.

`lingtai add` prints the same ten at onboarding (`for (const point of STEPS)` in
`packages/conductor/src/onboard.ts`). Neither surface omits a step.

## the `end` plan, continued

`closed` comes from `EndActionsResolved`, which is how a recipe's `end` plan
reaches a projection. The conductor reads the recipe and writes down what it
resolved; the projection only reduces. **A projection may never read a recipe** —
that division is why a rebuild produces the same rows years later even if the
recipe has changed since.

`end` fires on **any** terminal outcome — `landed`, `blocked`, `failed` — from
whichever path reached it: an inline merge, `lingtai approve`, or the board's
approve button. Once per outcome, and the item's own stream is where that is
checked. A recipe that declares `end` actions gets the event even when none of
them match the outcome, so that *configured and resolved to nothing* and
*configured and never ran* are two different things in the log — which is what
`steps: end ran on what landed` compares, and what `lingtai end replay`
puts right.

Nothing that changes *code* goes through here — that is git's job. The merge
lane holds no lock to do it under: since #194 two integrations against one base
overlap, and git's ref update is what decides which of them lands, by rejecting
the second push (`push-rejected`, above).

## notification subscription — 0 by default

**There is no default.** `DEFAULT_SUBSCRIPTIONS` — four types, the same for
every project, changeable only by editing `packages/daemon/src/notify.ts` — is
gone with `#123`, and so is the file. A project that declares no `subscribers:`
is told about nothing, and the daemon says so as it starts rather than being
silent about a silence.

Source: `subscribers:` in each project's own recipe
([0037](decisions-archive/0037-an-extension-is-a-command.md) §3, `Subscriber` in
`packages/recipe/src/recipe.ts`), built by `buildSubscribers` in
`apps/cli/src/subscribers.ts`.

This repository declares two: the desktop notification that used to be
constructed by name inside the daemon, and Telegram (`#125`):

```yaml
subscribers:
  - name: desktop
    on: [ApprovalRequested, IntegrationRefused, RunAwaitingInput, WorkItemBlocked]
    run: node apps/cli/src/notify.ts
    env: []
  - name: telegram
    on: [TicketLanded, WorkItemBlocked, RunFailed, ApprovalRequested, RunAwaitingInput]
    run: node packages/telegram/src/cli.ts
    env: [TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID]
```

`desktop`'s four mean the same thing: nothing moves until a person acts. A landed
task is good news that needed nobody, and is deliberately not in **that** channel
— a desktop notification interrupts. A Telegram message is read when you choose
rather than when it arrives, so `telegram` names `TicketLanded` and
`RunFailed` without that changing what interrupts you. Same event, different
channel, different answer — sayable only because the subscription is in the
recipe.

Both render with `describe` in `packages/extension` (`@lingtai/extension`),
which depends on nothing, and Telegram imports nothing else — the path a third
party's extension would take. Neither is published, so `run:` names the file in
this checkout, the directory the daemon was started in and starts them in; `npx`
would find nothing. For the same reason both import `packages/extension` by
path rather than by package name: a merge reaches the daemon's checkout with no
`pnpm install`, so a new workspace symlink would not be there to resolve, and a
path into a package that depends on nothing needs no `node_modules` at all.
Telegram's two names go in the project's env file —
`lingtai env set lingtai TELEGRAM_BOT_TOKEN` reads the value from stdin — and
until they are there each event it is owed appends `PluginFailed` saying which
is missing. `TELEGRAM_API_ROOT` is read too, for a self-hosted Bot API server,
if it is declared.

Four rules:

- **`on:` is the subscription as well as the declaration**, so a name that is
  not in `EVENTS` fails the recipe and names itself. A retired type fails too:
  spelled right, in the catalogue, and appended by nothing, which is the same
  subscription that never fires reached by a different mistake.
- **A subscriber hears about the project whose recipe declared it**, which is
  what makes a repository with no `subscribers:` genuinely quiet rather than
  quietly served by another repository's notifier. Three of the four types above
  name no work item in their own bytes — `ApprovalRequested` and
  `RunAwaitingInput` are on a run stream, `IntegrationRefused` on an integration
  lane — so `createSubjectResolver` reads the run's own `RunStarted` for the
  first two and `data.ticketId` for the third. An event that belongs to no
  repository (`ctl-conductor`, `chat-…`, `ext-subscribers`) reaches nobody.
- **`env:` is every credential that subscriber's process gets** — see *extension
  environment* above, which is the half of 0037 §1 that makes "and nothing else"
  a fact.
- **Nothing waits for one and nothing retries one.** Its exit code decides
  nothing; a non-zero one appends `PluginFailed`, which `lingtai doctor`'s
  `subscribers: failures` reads back. The process is killed after two minutes,
  which is under the boundary's ten — that one is the backstop for a promise
  that never settles at all.

## lingtai subcommand — 36

Source: `COMMANDS` in `apps/cli/src/commands.ts`; `apps/cli/src/cli.ts` has a subcommand for each, and
`apps/cli/unit/one-parser.test.ts` holds the two lists equal.

`add` · `run` · `approve` · `backlog` · `report` · `ask` · `answer` · `close` ·
`ticket` · `attach` · `board` · `status` · `doctor` · `env` · `end` · `start` ·
`daemon` · `service` · `restart` · `pause` · `resume` · `shutdown` · `now` ·
`projection` · `version` · `init` · `fix-refusal` · `redo-step` · `start-new-attempt` · `upgrade` · `rollback` ·
`uninstall` · `ceiling` · `account` · `events` · `token`

`daemon` is `start`'s own definition (`startCommand('daemon')` in `cli.ts`),
kept answering so a supervisor's plist that still has the old name written
into it does not stop working. `waive` is not among these: it names
a decision a person can take (below), not a command.

`approve` and `waive` are the decisions a person can take from the CLI, with
the moves `fix-refusal`, `redo-step` and `start-new-attempt` (described in
[operating.md](operating.md)). There is no `lingtai requeue`: the verb is
retired. The board still calls `requeue` as a function — `apps/board/src/app/actions.ts` imports
`approve` and `requeue` from `@lingtai/conductor/decide` — and a waiver from the
board is the one `approve` appends for a gate still refusing (`#150`). That the set was not
countable from the CLI's side is how `requeue` (`#130`) and `waive` (`#129`)
went missing — and the count here was two short again, `service` and `restart`
having joined the switch without it moving.

`ask` and `answer` are the one decision taken before any attempt (`#147`) — a
`WorkItemBlocked` carrying a `Question` hold, the one variant with no `run`
(#445), and a `WorkItemUnblocked` whose `note` the reducer keeps and every later
prompt carries. The board answers too; only the CLI asks.

`help` (`--help`, `-h`) is the fallthrough rather than a subcommand.

## doctor check — 22 fixed, 6 per project, 3 deferred

Source: the `results.push` sequence in `runDoctor`, `apps/cli/src/doctor.ts`.
**Read off the file, in the order the command prints them**; the previous
version of this section was transcribed from one run's output and had drifted
by four checks and two names.

| Group | Checks |
|---|---|
| load (1) | `packages load under Node` |
| environment (1) | `environment` |
| connections (2) | `postgres: pooled connection` · `postgres: direct connection is session mode` |
| schema (5) | `schema: tables` · `schema: optimistic concurrency` · `schema: append-only` · `schema: notify trigger` · `schema: payload column` |
| projections (2) | `projections: lag` · `projections: shape` |
| running system (6) | `daemon: liveness` · `conductor: refusals on the log` · `conductor: lock` · `worktrees: reconciliation` · `github: what we said and did not manage` · `subscribers: failures` |
| the log itself (1) | `log: every type is readable` |
| steps ran (1) | `steps: end ran on what landed` |
| credentials (2) | `github: app credentials` · `runtime: signed in` |
| visibility (1) | `runtime: other settings in scope` — reports what configures a run besides the recipe |

**Six more run once per configured project**, so the total depends on how many
there are: `recipe: resolves for every project`,
`env: declared names, and which layer`, `env: <project> extensions`,
`runtime: <project> limits` and `runtime: <project> signed in`. Each reports under the
project's own name (`recipe: lingtai`, `env: lingtai`,
`env: lingtai extensions`, `runtime: lingtai limits`,
`runtime: lingtai signed in`) when it has something to say
about that project in particular.

`env: <project> extensions` is 0037 §1's half: what each `run:` action and each
subscriber declared, and whether this machine holds it. It is `fail` rather than
`warn` when one is not set, because an extension gets *only* what it declares,
so a missing name is a command that starts, finds nothing and exits — and a
subscriber's exit code is discarded.

`runtime: <project> limits` is `#89`'s: each of `runtime.limits`, and whether
the runtime that actually runs stops a run at it
(`RuntimeCapabilities.enforces`). **That runtime is the one the recipe's
`runtime.agent` names**, since `#313` — `conduct.ts` constructs from that field,
so reading it is the only way to answer for the adapter that will be started;
until then every run was handed `createClaudeCodeRuntime()` and this row asked
that regardless of the recipe. It is `fail` when a declared limit is one the
runtime merely carries — the state `turns` was in while `#84` ran 172 against a
declared 150 — and the detail says which of the two sizes it is: a run something
else still stops, or a run nothing will stop at all. **A Codex project reads red
there permanently**, because `codex exec` has no flag that bounds turns and
`runtime.limits.turns` always has a value with no spelling for *unbounded*; the
lever the row names is `runtime.agent`, and `--despite-doctor` is the waiver
until either Codex bounds turns or the schema can say unbounded. It was a `warn`
for one round, on the grounds that a permanent red is a red nobody reads — but
`warn` is not counted by `lingtai restart` (`gatingFailures`), so the check `#89`
added could no longer stop the daemon starting on the exact state it was built to
catch. A run stopped at `turns` ends as `RunFailed` with kind `out-of-turns`,
distinct from the wall's `timeout`.

**`usd` is in the same row and reads differently, because it has no default**
(`#370`). Where `runtime.limits.usd` is not declared the row says
`usd — none declared` and that line is never red, on any runtime — there is
nothing for a runtime to fail at holding. Declare one against a runtime whose
`enforces` omits it (Codex, today) and it is `fail`, the same shape `turns`
already is. Claude Code enforces it (`--max-budget-usd`), and a run it stops
there ends as `RunFailed` with kind `out-of-usd`.

`runtime: <project> signed in` is the other half of that field: whether the
runtime this project will dispatch can actually be started on this machine. The
installation-wide `runtime: signed in` asks every runtime and goes green on any
one of them, so it cannot answer this — a machine signed in to Codex alone is
green there beside a project whose recipe carries the schema default
`runtime.agent: claude-code`.

A project whose recipe declares `triage:` adds rows of its own. On the Codex CLI
route (`tools: full`) `triage: <project> signed in` asks the login the wait
will use, and `triage: <project> limits` is a `warn`: wall is enforced, turns
is passed and not enforced, usd is not observed. It is `warn` and not `fail`
because it is not `runtime.limits` and the CLI route is a deliberate choice;
`warn` does not gate `lingtai restart`. The model-only route writes
`triage: <project> codex ready`, naming `tools: full` as the alternative when
`codex_text` is incomplete.

Four statuses: `ok`, **`warn`** (nothing is wrong and you should know anyway),
`fail`, `skip`. `warn` was added with `runtime: other settings in scope`: reducing
it into `ok` hides it in a wall of green, and into `fail` makes doctor red for a
file everybody has.

The three deferred are `repository, base branch, submodules`,
`hook: fail closed` and `github: installation and labels`. A deferred detail says
**why the check is not a startup check** — of the design, and where the property
is proved instead — and claims nothing about the state of this machine. It
carries no issue number, because an issue closes and a reason that stands on its
own does not need one. They are reported rather than hidden: a check quietly
dropped is indistinguishable from one that passes.

## preset — 1

Source: `packages/recipe/src/presets.ts`.

`pnpm-workspace` — a `pnpm install --frozen-lockfile` action at `prepared` and a
`build` action at `proposed`. A preset's *name* is not part of the recipe hash, because
it is not part of what a run does.

## package — 13, plus 2 apps

`domain` · `recipe` · `event-store` · `projector` · `github` · `agent` ·
`agent-env` · `env` · `actions` · `repo` · `conductor` · `daemon` · `hook`, and
`apps/cli` · `apps/board`.

Five were renamed at [0022](decisions-archive/0022-the-seams.md) and this section still
named the old ones: `core` is `domain`, `config` is `recipe`, `store` is
`event-store`, `runtime` is `agent`, `gates` is `actions`.

## doc — 29 decisions, 10 experiments

`doc/decisions/` holds one ADR per topic, numbered from 0100, each stating the
current decision; a decision that changes is an edit to its topic's ADR.
`doc/decisions-archive/` keeps the 75 earlier ADRs unchanged, and code comments
citing `00NN §N` name those. `doc/experiments/` holds things
actually run, each with its limits.
