/**
 * Writes `doc/events.json`: each event, where it is defined, and where it is
 * appended, as permalinks at the commit the file was generated from (#629).
 *
 * **The finder is deliberately incomplete.** An append site is exactly one
 * shape: an object literal whose `type:` is a string literal naming an event,
 * passed as an argument — or as an element of an array argument — to a call
 * whose callee name is in `APPEND_CALLEES`. Variables, spreads, helpers that
 * return events and computed `type`s are not followed, and widening the finder
 * to follow them is not the remedy for an event it misses: that event goes in
 * `ELSEWHERE`, by hand, with the line that appends it.
 *
 * `pnpm events:generate` runs this and formats the result.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'

import { EVENT_AT, EVENTS, RETIRED, SCHEMA_VER, type EventType } from '../src/index.ts'

export const REPOSITORY = 'https://github.com/steven-zhc/lingtai'

/** The only callee names whose arguments are searched for an append site. */
export const APPEND_CALLEES: ReadonlySet<string> = new Set([
  'append',
  'appendNow',
  'appendAt',
  'appendTo',
  'appendFrom',
])

export type StreamPrefix =
  | 'ticket-'
  | 'pass-'
  | 'int-'
  | 'prj-'
  | 'pr-'
  | 'ctl-'
  | 'chat-'
  | 'ext-'
  | 'bkl-'
  | 'rcp-'
  | 'acct-'

/**
 * Appends the finder cannot see, one row per site. A row finds its line by
 * `anchor`, a piece of one line of `file` that occurs exactly once in it, and
 * that line must hold the event's name as a quoted string — never by a line
 * number, which every unrelated edit above it would move (#651). If the line
 * names the event only as part of something not unique, put a trailing comment
 * on it and anchor on that. `packages/domain/unit/events-json.test.ts` checks
 * both, and `generate` refuses an anchor that does not occur exactly once. A
 * row whose event the finder now finds fails the test, so this table cannot go
 * stale in that direction.
 */
/**
 * Events declared before anything appends them, for the ticket that appends them (#1164 for the two sandbox
 * events of #1156), and the one event still read from old logs that nothing appends any more:
 * `ConductorPaused`, whose only appender was the tier refusal #1158 deleted, kept so every written pause decodes.
 * `events-json.test.ts` accepts an event here with no site, and fails the moment the finder finds one, so the
 * entry is deleted in the commit that adds the append.
 */
export const NOT_YET_APPENDED: ReadonlySet<EventType> = new Set<EventType>(['ConductorPaused'])

export const ELSEWHERE: readonly { event: EventType; why: string; file: string; anchor: string }[] = [
  {
    event: 'AcceptanceLooked',
    why: "the pipeline builds the event for the `verify` action's `looked` callback and hands it to the pass's `emit`, so the finder cannot attribute it",
    file: 'packages/actions/src/action.ts',
    anchor: "type: 'AcceptanceLooked',",
  },
  {
    event: 'PromptEdited',
    why: 'the owner builds the event and hands it to its own append, so the finder cannot attribute it',
    file: 'packages/conductor/src/ticket/commands.ts',
    anchor: "type: 'PromptEdited',",
  },
  {
    event: 'DiscussionHeld',
    why: 'the owner builds the event and hands it to its own append, so the finder cannot attribute it',
    file: 'packages/conductor/src/ticket/commands.ts',
    anchor: "type: 'DiscussionHeld',",
  },
  {
    event: 'TicketLanded',
    why: 'the owner builds the event and hands it to its own `appendOnTicket`, so the finder cannot attribute it',
    file: 'packages/conductor/src/ticket/commands.ts',
    anchor: "type: 'TicketLanded',",
  },
  {
    event: 'TicketSatisfied',
    why: "`ticket.ts`'s transitions return the event and `conductor/src/ticket/commands.ts` appends the value, so the finder cannot attribute it",
    file: 'packages/domain/src/ticket.ts',
    anchor: "type: 'TicketSatisfied',",
  },
  {
    event: 'FindingsVoided',
    why: "`resolve-wait.ts` builds the event and `resolveTicketWaitEffect` appends the value in the resolution's own append, so the finder cannot attribute it",
    file: 'packages/conductor/src/resolve-wait.ts',
    anchor: "type: 'FindingsVoided',",
  },
  {
    event: 'WaitStarted',
    why: 'the owner builds the event and hands it to its own `appendOnTicket`, so the finder cannot attribute it',
    file: 'packages/conductor/src/ticket/commands.ts',
    anchor: "type: 'WaitStarted',",
  },
  {
    event: 'DispatchRefused',
    why: 'the owner builds the event and hands it to its own `appendOnTicket`, so the finder cannot attribute it',
    file: 'packages/conductor/src/ticket/commands.ts',
    anchor: "type: 'DispatchRefused',",
  },
  {
    event: 'TicketClaimed',
    why: "`ticket.ts`'s transition returns the event and `conductor/src/ticket/commands.ts` appends the value, so the finder cannot attribute it",
    file: 'packages/domain/src/ticket.ts',
    anchor: "type: 'TicketClaimed'",
  },
  {
    event: 'TicketContinued',
    why: "`ticket.ts`'s transition returns the event and `conductor/src/ticket/commands.ts` appends the value, so the finder cannot attribute it",
    file: 'packages/domain/src/ticket.ts',
    anchor: "type: 'TicketContinued'",
  },
  {
    event: 'TicketReleased',
    why: "`ticket.ts`'s transition returns the event and `conductor/src/ticket/commands.ts` appends the value, so the finder cannot attribute it",
    file: 'packages/domain/src/ticket.ts',
    anchor: "type: 'TicketReleased'",
  },
  {
    event: 'TicketClosed',
    why: "`ticket.ts`'s transition returns the event and `conductor/src/ticket/commands.ts` appends the value, so the finder cannot attribute it",
    file: 'packages/domain/src/ticket.ts',
    anchor: "type: 'TicketClosed'",
  },
  {
    event: 'TicketSplit',
    why: "`ticket.ts`'s transition returns the event and `conductor/src/ticket/commands.ts` appends the value, so the finder cannot attribute it",
    file: 'packages/domain/src/ticket.ts',
    anchor: "type: 'TicketSplit'",
  },
  {
    event: 'TriageStarted',
    why: "`ticket.ts`'s transition returns the event and `conductor/src/ticket/commands.ts` appends the value, so the finder cannot attribute it",
    file: 'packages/domain/src/ticket.ts',
    anchor: "type: 'TriageStarted'",
  },
  {
    event: 'WaitTriaged',
    why: "`ticket.ts`'s transition returns the event and `conductor/src/ticket/commands.ts` appends the value, so the finder cannot attribute it",
    file: 'packages/domain/src/ticket.ts',
    anchor: "type: 'WaitTriaged'",
  },
  {
    event: 'WaitResolved',
    why: "`ticket.ts`'s transition returns the event and `conductor/src/ticket/commands.ts` appends the value, so the finder cannot attribute it",
    file: 'packages/domain/src/ticket.ts',
    anchor: "type: 'WaitResolved'",
  },
  {
    event: 'ProjectSandboxObserved',
    why: '`transitionProject` appends `[next]`, the value `sandboxObservation` returns, so the finder cannot attribute it',
    file: 'packages/domain/src/project.ts',
    anchor: "type: 'ProjectSandboxObserved'",
  },
  {
    event: 'ProjectRecipeChanged',
    why: '`transitionProject` appends `[next]`, the value `recipeChange` returns, so the finder cannot attribute it',
    file: 'packages/domain/src/project.ts',
    anchor: "type: 'ProjectRecipeChanged'",
  },
  {
    event: 'ConductorShutdownRequested',
    why: "type is the call's first argument, a string",
    file: 'packages/daemon/src/control.ts',
    anchor: "append('ConductorShutdownRequested', { by, reason, timeoutMs, force }, store)",
  },
  {
    event: 'ConductorShutdownRequested',
    why: "type is the call's first argument, a string",
    file: 'packages/daemon/src/control.ts',
    anchor: "return yield* append('ConductorShutdownRequested', { by, reason, timeoutMs, force }, store, at)",
  },
  {
    event: 'ConductorStarted',
    why: "type is the call's first argument, a string",
    file: 'packages/daemon/src/control.ts',
    anchor: "'ConductorStarted',",
  },
  {
    event: 'RunRequested',
    why: "type is the call's first argument, a string",
    file: 'packages/daemon/src/control.ts',
    anchor: "append('RunRequested', { project, issue, by }, store)",
  },
  {
    event: 'DiscussionAsked',
    why: "type is a string argument of the module's own `appendEvent`",
    file: 'packages/conductor/src/discuss.ts',
    anchor: "yield* appendEvent(ports.store, stream, before.length, options.by, 'DiscussionAsked', {",
  },
  {
    event: 'DiscussionAnswered',
    why: "type is a string argument of the module's own `appendEvent`",
    file: 'packages/conductor/src/discuss.ts',
    anchor: "appendEvent(ports.store, stream, -1, `agent:${options.chatId}`, 'DiscussionAnswered', {",
  },
  {
    event: 'EndActionsResolved',
    why: 'the event is built, then handed on',
    file: 'packages/conductor/src/end-step.ts',
    anchor: "type: 'EndActionsResolved',",
  },
  {
    event: 'IntegrationAttempted',
    why: "type is a string argument of the module's own `append`",
    file: 'packages/repo/src/integrate.ts',
    anchor: "append('IntegrationAttempted', {",
  },
  {
    event: 'IntegrationRefused',
    why: "type is a string argument of the module's own `append`",
    file: 'packages/repo/src/integrate.ts',
    anchor: "yield* append('IntegrationRefused', {",
  },
  {
    event: 'IntegrationSucceeded',
    why: "type is a string argument of the module's own `append`",
    file: 'packages/repo/src/integrate.ts',
    anchor: "yield* append('IntegrationSucceeded', {",
  },
  {
    event: 'IssueUpdated',
    why: 'type is a string argument of `recordIssueUpdate`',
    file: 'packages/conductor/src/write-section.ts',
    anchor: "recordIssueUpdate(store, ticketId, 'IssueUpdated', {",
  },
  {
    event: 'IssueUpdateFailed',
    why: 'type is a string argument of `recordIssueUpdate`',
    file: 'packages/conductor/src/tell.ts',
    anchor: "'IssueUpdateFailed', // the update threw",
  },
  {
    event: 'ProposalRouted',
    why: 'the event is built, then handed on',
    file: 'packages/conductor/src/conduct.ts',
    anchor: "type: 'ProposalRouted' as const,",
  },
  {
    event: 'StepRedone',
    why: 'the walk emits it through the pass-level `emit`, which appends the type it is handed',
    file: 'packages/conductor/src/run-attempt.ts',
    anchor: "type: 'StepRedone',",
  },
  {
    event: 'ProjectRecovered',
    why: 'returned from a function; the caller appends it',
    file: 'packages/domain/src/project.ts',
    anchor:
      "return { type: 'ProjectRecovered', actor: 'conductor', data: { project, ref: seen.ref, codeSha: seen.codeSha } }",
  },
  {
    event: 'ConductorResumed',
    why: "type is a string argument of the module's own `append`",
    file: 'packages/daemon/src/control.ts',
    anchor: "append('ConductorResumed', { by }, store, at)",
  },
  {
    event: 'DayCeilingReached',
    why: 'returned from a function; the caller appends it (the guard, `packages/daemon/src/guard.ts`)',
    file: 'packages/domain/src/ceiling-lock.ts',
    anchor: "type: 'DayCeilingReached',",
  },
  {
    event: 'DayCeilingLifted',
    why: 'returned from a function; the caller appends it (the guard, or `raiseDayCeiling` for a person)',
    file: 'packages/domain/src/ceiling-lock.ts',
    anchor: "type: 'DayCeilingLifted', actor: 'conductor',",
  },
  {
    event: 'ProjectPaused',
    why: 'returned from a function; the caller appends it',
    file: 'packages/domain/src/locks.ts',
    anchor: "type: 'ProjectPaused',",
  },
  {
    event: 'ProjectResumed',
    why: 'returned from a function; the caller appends it',
    file: 'packages/domain/src/locks.ts',
    anchor: "type: 'ProjectResumed',",
  },
  {
    event: 'ProjectRemoved',
    why: 'nothing appends it yet; `lingtai remove` (#1933) will — only the reducer reads it today',
    file: 'packages/domain/src/project.ts',
    anchor: "case 'ProjectRemoved': {",
  },
  {
    event: 'PrDraftTicketAdded',
    why: 'returned from a transition; nothing appends it yet',
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrDraftTicketAdded',",
  },
  {
    event: 'ProjectPrNumbered',
    why: "built inline by `@lingtai/project`'s `numberBatch` and written in the same `appendAll` as the PR event",
    file: 'packages/project/src/pr.ts',
    anchor: "type: 'ProjectPrNumbered',",
  },
  {
    event: 'ProjectPrHosted',
    why: "built inline by `@lingtai/project`'s `recordPrDraftOpened` and written in the same `appendAll` as `PrDraftOpened`",
    file: 'packages/project/src/pr.ts',
    anchor: "type: 'ProjectPrHosted',",
  },
  {
    event: 'PrSubmitRequested',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrSubmitRequested',",
  },
  {
    event: 'PrSubmitRefused',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrSubmitRefused',",
  },
  {
    event: 'PrInProgress',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrInProgress',",
  },
  {
    event: 'PrStepDone',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrStepDone',",
  },
  {
    event: 'PrPushed',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrPushed',",
  },
  {
    event: 'PrDraftOpened',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrDraftOpened',",
  },
  {
    event: 'PrCiSkipped',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrCiSkipped',",
  },
  {
    event: 'PrCiFollowing',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrCiFollowing',",
  },
  {
    event: 'PrChecked',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrChecked',",
  },
  {
    event: 'PrCiRerun',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrCiRerun',",
  },
  {
    event: 'PrCiFailureRead',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrCiFailureRead',",
  },
  {
    event: 'PrFixOpening',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrFixOpening',",
  },
  {
    event: 'PrFixOpened',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrFixOpened',",
  },
  {
    event: 'PrOpened',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrOpened',",
  },
  {
    event: 'BranchSynced',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'BranchSynced',",
  },
  {
    event: 'PrOutsideMerged',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrOutsideMerged',",
  },
  {
    event: 'PrFixLanded',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrFixLanded',",
  },
  {
    event: 'PrMainConflicted',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrMainConflicted',",
  },
  {
    event: 'PrMergedBack',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrMergedBack',",
  },
  {
    event: 'PrMergeBackFailed',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrMergeBackFailed',",
  },
  {
    event: 'PrCaughtUp',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrCaughtUp',",
  },
  {
    event: 'PrCatchUpFailed',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrCatchUpFailed',",
  },
  {
    event: 'SyncRoundStarted',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'SyncRoundStarted',",
  },
  {
    event: 'SyncRoundRefused',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'SyncRoundRefused',",
  },
  {
    event: 'PrMerged',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrMerged',",
  },
  {
    event: 'PrClosed',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrClosed',",
  },
  {
    event: 'PrRoundsGranted',
    why: "returned from a transition; `@lingtai/project`'s `requestOnPr` / `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrRoundsGranted',",
  },
  {
    event: 'PrRetryRequested',
    why: "returned from a transition; `@lingtai/project`'s `requestOnPr` / `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrRetryRequested',",
  },
  {
    event: 'PrHeadAdopted',
    why: "returned from a transition; `@lingtai/project`'s `requestOnPr` / `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrHeadAdopted',",
  },
  {
    event: 'PrBackRequested',
    why: "returned from a transition; `@lingtai/project`'s `requestOnPr` / `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrBackRequested',",
  },
  {
    event: 'PrSummaryWritten',
    why: "returned from a transition; `@lingtai/project`'s `requestOnPr` / `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrSummaryWritten',",
  },
  {
    event: 'PrSummaryNotWritten',
    why: "returned from a transition; `@lingtai/project`'s `requestOnPr` / `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrSummaryNotWritten',",
  },
  {
    event: 'PrSummaryEdited',
    why: "returned from a transition; `@lingtai/project`'s `requestOnPr` / `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrSummaryEdited',",
  },
  {
    event: 'PrDescriptionPushed',
    why: "returned from a transition; `@lingtai/project`'s `requestOnPr` / `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrDescriptionPushed',",
  },
  {
    event: 'PrWaiting',
    why: "returned from a transition; `@lingtai/project`'s `transitionPr` appends it",
    file: 'packages/domain/src/pr.ts',
    anchor: "type: 'PrWaiting',",
  },
  {
    event: 'AccountLimitReached',
    why: 'returned from a function; the caller appends it (`reachAccountLimit`)',
    file: 'packages/domain/src/account.ts',
    anchor: "type: 'AccountLimitReached',",
  },
  {
    event: 'AccountLimitLifted',
    why: 'returned from a function; the caller appends it (`liftAccountLimit`)',
    file: 'packages/domain/src/account.ts',
    anchor: "type: 'AccountLimitLifted',",
  },
  {
    event: 'ProjectRefused',
    why: 'returned from a function; the caller appends it',
    file: 'packages/domain/src/project.ts',
    anchor: "type: 'ProjectRefused',",
  },
  {
    event: 'RunAwaitingInput',
    why: 'type is a string argument of the hook socket’s `append`',
    file: 'packages/agent/src/hook-socket.ts',
    anchor: "yield* appendQuietly(run, 'RunAwaitingInput', { prompt: prompt.slice(0, 2_000) })",
  },
  {
    event: 'RunContextExhausted',
    why: 'type is a string argument of the hook socket’s `append`',
    file: 'packages/agent/src/hook-socket.ts',
    anchor: "yield* appendQuietly(run, 'RunContextExhausted', { turn: run.calls })",
  },
  {
    event: 'RunTouchedFile',
    why: 'type is a string argument of the hook socket’s `append`',
    file: 'packages/agent/src/hook-socket.ts',
    anchor: "yield* append(run, 'RunTouchedFile', t)",
  },
  {
    event: 'RunProducedDiff',
    why: 'the array is built before it is appended',
    file: 'packages/conductor/src/conduct.ts',
    anchor: "type: 'RunProducedDiff',",
  },
  {
    event: 'SplitStarted',
    why: 'type is a string argument of `note`',
    file: 'packages/conductor/src/split-ticket.ts',
    anchor: "yield* note('SplitStarted', {",
  },
  {
    event: 'SplitFailed',
    why: 'type is a string argument of `note`',
    file: 'packages/conductor/src/split-ticket.ts',
    anchor: "note('SplitFailed', { waitId, step, detail })",
  },
  {
    event: 'SplitChildWritten',
    why: 'type is a string argument of `note`',
    file: 'packages/conductor/src/split-ticket.ts',
    anchor: "yield* note('SplitChildWritten', { waitId, key: child.key, number: sub.number, id: sub.id })",
  },
  {
    event: 'SplitLinkWritten',
    why: 'type is a string argument of `note`',
    file: 'packages/conductor/src/split-ticket.ts',
    anchor: "yield* note('SplitLinkWritten', { waitId, ticket: d.ticket, blockedBy: d.blockedBy })",
  },
  {
    event: 'StepStarted',
    why: 'handed to `options.emit`, which appends',
    file: 'packages/conductor/src/run-attempt.ts',
    anchor: "type: 'StepStarted',",
  },
  {
    event: 'TicketDiscovered',
    why: 'the only append left is the probe event the bootstrap script writes (0012 took the queue off the log)',
    file: 'packages/event-store/scripts/bootstrap.mjs',
    anchor:
      'const ev = (v) => [`ticket-probe-1`, v, "TicketDiscovered", JSON.stringify({ probe: true }), "conductor"];',
  },
]

/**
 * The stream prefixes each event is appended to, **filled in by hand** from the
 * append sites. Nothing in the code declares it, and only the log
 * (`events.stream_id` grouped by `type`) could say whether it is true; the
 * `satisfies` makes `tsc` refuse an event with no entry, which is all it checks.
 */
export const STREAMS = {
  TicketDiscovered: ['ticket-'],
  TicketClaimed: ['ticket-'],
  TicketContinued: ['ticket-'],
  TicketReleased: ['ticket-'],
  WaitStarted: ['ticket-'],
  WaitResolved: ['ticket-'],
  TicketSplit: ['ticket-'],
  SplitStarted: ['ticket-'],
  SplitChildWritten: ['ticket-'],
  SplitLinkWritten: ['ticket-'],
  SplitFailed: ['ticket-'],
  TicketLinked: ['ticket-'],
  TicketLanded: ['ticket-'],
  TicketSatisfied: ['ticket-'],
  FindingsVoided: ['ticket-'],
  TicketClosed: ['ticket-'],
  DispatchRefused: ['ticket-'],
  RunStarted: ['pass-'],
  RunPrompted: ['pass-', 'pr-'],
  RunTouchedFile: ['pass-'],
  RunContextExhausted: ['pass-'],
  RunAwaitingInput: ['pass-'],
  RunProducedDiff: ['pass-'],
  RunRefsPublished: ['pass-'],
  RunKeptUncommitted: ['pass-'],
  RunAppliedKeptWork: ['pass-'],
  RunProposedCompletion: ['pass-'],
  RunFinished: ['pass-'],
  SandboxBoundaryRecorded: ['pass-'],
  SandboxConnectionsRefused: ['pass-'],
  RunFailed: ['pass-'],
  RunSpent: ['pass-', 'chat-', 'ticket-', 'pr-'],
  StepsResolved: ['pass-'],
  RecipeRecorded: ['rcp-'],
  EndActionsResolved: ['ticket-'],
  StepStarted: ['pass-'],
  StepEnded: ['pass-', 'pr-'],
  FindingAccepted: ['bkl-'],
  FindingProposed: ['bkl-'],
  FindingDeclined: ['bkl-'],
  MergeLaneWaited: ['pass-'],
  AcceptanceModeDecided: ['pass-'],
  AcceptanceLooked: ['pass-'],
  IntegrationAttempted: ['int-'],
  IntegrationRefused: ['int-'],
  IntegrationSucceeded: ['int-'],
  BaseChecked: ['int-'],
  BaseFixProposed: ['int-'],
  PassRouted: ['pass-'],
  ProposalRouted: ['pass-'],
  StepRerunInPlace: ['pass-'],
  StepRedone: ['pass-'],
  ConductorPaused: ['ctl-'],
  ConductorResumed: ['ctl-'],
  DayCeilingReached: ['ctl-'],
  DayCeilingLifted: ['ctl-'],
  ConductorShutdownRequested: ['ctl-'],
  ConductorStarted: ['ctl-'],
  ConductorShutdownWithdrawn: ['ctl-'],
  OutboxDelivered: [],
  OutboxFailed: [],
  IssueUpdated: ['ticket-'],
  IssueUpdateFailed: ['ticket-'],
  QueueChanged: ['ctl-'],
  RunRequested: ['ctl-'],
  ContinueRequested: ['ctl-'],
  DiscussionRequested: ['ctl-'],
  DiscussionAsked: ['chat-'],
  DiscussionAnswered: ['chat-'],
  DiscussionHeld: ['ticket-'],
  PromptEdited: ['ticket-'],
  ProjectOnboardingStarted: ['prj-'],
  ProjectConfigured: ['prj-'],
  ProjectRecipeChanged: ['prj-'],
  ProjectSandboxObserved: ['prj-'],
  ProjectRefused: ['prj-'],
  ProjectRecovered: ['prj-'],
  ProjectPaused: ['prj-'],
  ProjectRemoved: ['prj-'],
  ProjectResumed: ['prj-'],
  PrDraftTicketAdded: ['pr-'],
  PrSubmitRequested: ['pr-'],
  PrSubmitRefused: ['pr-'],
  PrInProgress: ['pr-'],
  PrStepDone: ['pr-'],
  PrWaiting: ['pr-'],
  PrPushed: ['pr-'],
  PrDraftOpened: ['pr-'],
  PrCiSkipped: ['pr-'],
  PrCiFollowing: ['pr-'],
  PrChecked: ['pr-'],
  PrCiRerun: ['pr-'],
  PrCiFailureRead: ['pr-'],
  PrFixOpening: ['pr-'],
  PrFixOpened: ['pr-'],
  PrOpened: ['pr-'],
  BranchSynced: ['pr-'],
  PrOutsideMerged: ['pr-'],
  PrFixLanded: ['pr-'],
  PrMainConflicted: ['pr-'],
  PrMergedBack: ['pr-'],
  PrMergeBackFailed: ['pr-'],
  PrCaughtUp: ['pr-'],
  PrCatchUpFailed: ['pr-'],
  SyncRoundStarted: ['pr-'],
  SyncRoundRefused: ['pr-'],
  PrMerged: ['pr-'],
  PrClosed: ['pr-'],
  PrRoundsGranted: ['pr-'],
  PrRetryRequested: ['pr-'],
  PrHeadAdopted: ['pr-'],
  PrBackRequested: ['pr-'],
  PrSummaryWritten: ['pr-'],
  PrSummaryNotWritten: ['pr-'],
  PrSummaryEdited: ['pr-'],
  PrDescriptionPushed: ['pr-'],
  AccountLimitReached: ['acct-'],
  AccountLimitLifted: ['acct-'],
  Reconciled: ['ctl-'],
  GitHubAppCreated: ['ctl-'],
  TriageStarted: ['ticket-'],
  WaitTriaged: ['ticket-'],
  ProjectPrNumbered: ['prj-'],
  ProjectPrHosted: ['prj-'],
  PluginFailed: ['ext-'],
} as const satisfies { readonly [T in EventType]: readonly StreamPrefix[] }

/**
 * What each stream prefix is, for the generated section of `doc/reference.md`
 * (#859). `state` is the glossary's name for what the stream reduces to, or
 * `null` for a stream nothing reduces. The `satisfies` makes `tsc` refuse a
 * prefix with no row.
 */
export const PREFIXES = {
  'ticket-': { onePer: 'issue, `ticket-{project}-{issue}`', state: 'TicketState' },
  'pass-': { onePer: 'attempt, `pass-…`', state: 'AttemptState' },
  'int-': { onePer: 'base branch, `int-{project}-{base}`', state: 'IntegrationState' },
  'prj-': { onePer: 'repository, `prj-{project}`', state: 'ProjectState' },
  'pr-': { onePer: 'PR, `pr-{project}-{n}`', state: 'PrState' },
  'ctl-': {
    onePer: 'control stream: `ctl-conductor` (one per machine) and `ctl-github-app`',
    state: 'ControlState (`ctl-conductor`); none for `ctl-github-app`',
  },
  'chat-': { onePer: 'discussion, `chat-…`', state: 'ChatState' },
  'ext-': { onePer: 'extension, `ext-subscribers` (the only one so far)', state: null },
  'bkl-': { onePer: 'finding, `bkl-{project}-{key}`', state: 'Finding state' },
  'rcp-': { onePer: 'recipe, `rcp-{configHash}`', state: null },
  'acct-': {
    onePer: 'platform account on this machine (a runtime, or `github`), `acct-{account}`',
    state: 'AccountState',
  },
} as const satisfies { readonly [P in StreamPrefix]: { readonly onePer: string; readonly state: string | null } }

/** Why a type is on more than one prefix. A type on several with no row here fails the generator. */
export const MULTI: Partial<Record<EventType, string>> = {
  RunPrompted:
    'the prompt is recorded beside the `RunSpent` it belongs to: on an attempt (`pass-`) or on a PR whose conflict agent ran (`pr-`)',
  StepEnded:
    "a step's outcome is recorded on an attempt (`pass-`), or on a PR for the review of a conflict agent's resolution (`pr-`), so its minors are read the same way",
  RunSpent:
    'spend is recorded on the stream of whatever spent it: an attempt (`pass-`), a discussion (`chat-`), a ticket-level agent such as triage (`ticket-`) or a PR (`pr-`)',
}

export const STREAMS_BEGIN = '<!-- streams:begin -->'
export const STREAMS_END = '<!-- streams:end -->'
const GLOSSARY_STATES = 'glossary.md#the-log-and-its-states'

/** The text between the markers, heading included: a pure function of `doc/events.json`'s events. */
export function renderStreams(doc: {
  events: readonly { name: string; stream: readonly string[]; retired: boolean }[]
}): string {
  const prefixes = Object.keys(PREFIXES) as StreamPrefix[]
  const link = (e: { name: string; retired: boolean }) =>
    `[${e.name}](events.json#${e.name})${e.retired ? ' *(retired)*' : ''}`
  const notes: string[] = []
  for (const e of doc.events) {
    const on = e.stream.length
    const note = MULTI[e.name as EventType]
    if (on >= 2 && note === undefined) throw new Error(`${e.name} is on ${on} prefixes and has no MULTI note`)
    if (on < 2 && note !== undefined) throw new Error(`MULTI names ${e.name}, which is on ${on} prefixes`)
    if (note !== undefined) notes.push(`- ${link(e)} is on ${e.stream.map((p) => `\`${p}\``).join(', ')} — ${note}.`)
  }
  for (const name of Object.keys(MULTI)) {
    if (!doc.events.some((e) => e.name === name)) throw new Error(`MULTI names ${name}, which is not in the manifest`)
  }
  const rows = prefixes.map((p) => {
    const { onePer, state } = PREFIXES[p]
    const types = doc.events
      .filter((e) => e.stream.includes(p))
      .map(link)
      .join(', ')
    const st =
      state === null
        ? 'none'
        : `[${state.split(' (')[0]}](${GLOSSARY_STATES})${state.includes(' (') ? ' (' + state.split(' (').slice(1).join(' (') : ''}`
    return `| \`${p}\` | ${onePer} | ${st} | ${types} |`
  })
  const none = doc.events.filter((e) => e.stream.length === 0).map(link)
  return [
    `## stream — ${prefixes.length} prefixes, unbounded instances`,
    '',
    'Generated from `doc/events.json` by `pnpm events:generate` — edit `STREAMS` and `PREFIXES` in',
    '`packages/domain/scripts/events.ts`, not this.',
    '',
    'The events about one thing, in order. The **prefixes** are a closed set,',
    'validated by regex in `packages/domain/src/envelope.ts`. The streams themselves',
    'are not — one per work item, attempt, lane and project, forever.',
    '',
    '| Prefix | One per | State | Event types |',
    '|---|---|---|---|',
    ...rows,
    ...(notes.length ? ['', ...notes] : []),
    ...(none.length ? ['', `On no stream: ${none.join(', ')}.`] : []),
  ].join('\n')
}

/** Replaces the span between the markers; throws unless each occurs exactly once, `begin` first. */
export function spliceStreams(markdown: string, section: string): string {
  const count = (m: string) => markdown.split(m).length - 1
  const b = markdown.indexOf(STREAMS_BEGIN)
  const e = markdown.indexOf(STREAMS_END)
  if (count(STREAMS_BEGIN) !== 1 || count(STREAMS_END) !== 1 || b > e) {
    throw new Error(`doc/reference.md needs exactly one ${STREAMS_BEGIN} followed by one ${STREAMS_END}`)
  }
  return `${markdown.slice(0, b + STREAMS_BEGIN.length)}\n${section}\n${markdown.slice(e)}`
}

export type EventsDoc = {
  sha: string
  events: {
    name: string
    group: string
    stream: readonly StreamPrefix[]
    schemaVersion: number
    retired: boolean
    at: readonly string[]
    summary: string | null
    definition: string
    sites: string[]
    subscribers: string
  }[]
}

export type Site = { event: EventType; file: string; line: number }

const EVENTS_FILE = 'packages/domain/src/events.ts'

function isEventType(s: string): s is EventType {
  return Object.hasOwn(EVENTS, s)
}

function sourceFiles(root: string): string[] {
  const out: string[] = []
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      if (name === 'node_modules') continue
      const path = join(dir, name)
      if (statSync(path).isDirectory()) walk(path)
      else if (/\.tsx?$/.test(name) && !name.endsWith('.d.ts')) out.push(path)
    }
  }
  for (const top of ['apps', 'packages']) {
    for (const pkg of readdirSync(join(root, top))) {
      try {
        walk(join(root, top, pkg, 'src'))
      } catch {
        // a workspace with no `src/`
      }
    }
  }
  return out.sort()
}

/** Every append site of the one shape described at the top of this file. */
export function findAppendSites(root: string): Site[] {
  const sites: Site[] = []
  for (const path of sourceFiles(root)) {
    const sf = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true)
    const file = relative(root, path)
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)) {
        const callee = node.expression
        const name = ts.isIdentifier(callee)
          ? callee.text
          : ts.isPropertyAccessExpression(callee)
            ? callee.name.text
            : null
        if (name !== null && APPEND_CALLEES.has(name)) {
          for (const arg of node.arguments) {
            const literals = ts.isObjectLiteralExpression(arg)
              ? [arg]
              : ts.isArrayLiteralExpression(arg)
                ? arg.elements.filter(ts.isObjectLiteralExpression)
                : []
            for (const literal of literals) {
              for (const prop of literal.properties) {
                if (
                  ts.isPropertyAssignment(prop) &&
                  ts.isIdentifier(prop.name) &&
                  prop.name.text === 'type' &&
                  ts.isStringLiteral(prop.initializer) &&
                  isEventType(prop.initializer.text)
                ) {
                  const line = sf.getLineAndCharacterOfPosition(prop.getStart(sf)).line + 1
                  sites.push({ event: prop.initializer.text, file, line })
                }
              }
            }
          }
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
  }
  return sites
}

type Definition = { line: number; group: string; summaries: string[] }

/** Where each `export const Name =` is, under which banner, and the `@summary` tags of its doc comment. */
function definitions(root: string): Map<string, Definition> {
  const text = readFileSync(join(root, EVENTS_FILE), 'utf8')
  const sf = ts.createSourceFile(EVENTS_FILE, text, ts.ScriptTarget.Latest, true)
  const banners = [...text.matchAll(/^\/\/ -+ (.+?) -+$/gm)].map((m) => ({
    line: sf.getLineAndCharacterOfPosition(m.index).line + 1,
    name: m[1]!,
  }))
  const out = new Map<string, Definition>()
  for (const stmt of sf.statements) {
    if (!ts.isVariableStatement(stmt)) continue
    for (const decl of stmt.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name) || !isEventType(decl.name.text)) continue
      const line = sf.getLineAndCharacterOfPosition(decl.name.getStart(sf)).line + 1
      const group = banners.filter((b) => b.line < line).at(-1)?.name ?? ''
      // Only a comment touching the statement is its doc: one with a blank line
      // between is the file's own prose (the note above `TicketDiscovered`).
      const doc = (ts.getLeadingCommentRanges(text, stmt.getFullStart()) ?? [])
        .filter((r) => text.startsWith('/**', r.pos) && !/\n\s*\n/.test(text.slice(r.end, stmt.getStart(sf))))
        .map((r) => text.slice(r.pos, r.end))
        .at(-1)
      out.set(decl.name.text, { line, group, summaries: summariesIn(doc) })
    }
  }
  return out
}

/**
 * Every `@summary` tag in a `/** … *\/` comment, each on one line. The comment is
 * parsed by the compiler (as the doc of a statement of its own), so a tag runs to
 * the next tag or the end of the comment and a wrapped one is joined with spaces.
 */
export function summariesIn(comment: string | undefined): string[] {
  if (comment === undefined) return []
  const sf = ts.createSourceFile('doc.ts', `${comment}\nexport const x = 0\n`, ts.ScriptTarget.Latest, true)
  const stmt = sf.statements[0]
  if (stmt === undefined) return []
  return ts
    .getJSDocTags(stmt)
    .filter((t) => t.tagName.text === 'summary')
    .map((t) => (ts.getTextOfJSDocComment(t.comment) ?? '').replace(/\s+/g, ' ').trim())
}

/** The `@summary` of every event type, read from `events.ts` as the generator reads it. */
export function summaries(root: string): Map<string, string[]> {
  return new Map([...definitions(root)].map(([name, d]) => [name, d.summaries]))
}

/** The 1-based line of every occurrence of `anchor` in `text`; an anchor is part of one line. */
export function anchorLines(text: string, anchor: string): number[] {
  return text.split('\n').flatMap((line, i) => {
    const hits: number[] = []
    for (let at = line.indexOf(anchor); at !== -1; at = line.indexOf(anchor, at + 1)) hits.push(i + 1)
    return hits
  })
}

export function permalink(sha: string, file: string, line: number): string {
  return `${REPOSITORY}/blob/${sha}/${file}#L${line}`
}

/**
 * `ref` is the name the links carry (a release tag); `sha` stays the commit the
 * lines were read at. The caller guarantees `ref` resolves to `sha`.
 */
export function generate({ root, sha, ref }: { root: string; sha: string; ref?: string }): EventsDoc {
  const named = ref ?? sha
  const defs = definitions(root)
  const found = findAppendSites(root)
  const elsewhere = ELSEWHERE.map((row) => {
    const lines = anchorLines(readFileSync(join(root, row.file), 'utf8'), row.anchor)
    if (lines.length !== 1) {
      throw new Error(
        `${row.event} in ${row.file}: anchor ${JSON.stringify(row.anchor)} occurs ${lines.length} times, not once`,
      )
    }
    return { event: row.event, file: row.file, line: lines[0]! }
  })
  const sites = [...found, ...elsewhere]
  const events = (Object.keys(EVENTS) as EventType[]).map((name) => {
    const def = defs.get(name)
    if (def === undefined) throw new Error(`${name} is in EVENTS but has no \`export const ${name}\` in ${EVENTS_FILE}`)
    return {
      name,
      group: def.group,
      stream: STREAMS[name],
      schemaVersion: SCHEMA_VER[name],
      retired: RETIRED.has(name),
      at: EVENT_AT[name],
      summary: def.summaries[0] ?? null,
      definition: permalink(named, EVENTS_FILE, def.line),
      sites: sites
        .filter((s) => s.event === name)
        .sort((a, b) => (a.file === b.file ? a.line - b.line : a.file < b.file ? -1 : 1))
        .map((s) => permalink(named, s.file, s.line)),
      subscribers: `on: [${name}]`,
    }
  })
  return { sha, events }
}

if (import.meta.main) {
  const here = dirname(fileURLToPath(import.meta.url))
  const root = join(here, '..', '..', '..')
  if (process.argv[2] === '--emit') {
    // The child: this file is the snapshot's own copy, so `ELSEWHERE`, `STREAMS`
    // and everything imported from `src/` are the ones at the commit.
    const [, , , sha, out, ref] = process.argv
    writeFileSync(out!, JSON.stringify(generate({ root, sha: sha!, ref: ref || undefined }), null, 2) + '\n')
  } else {
    const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
    const sha = git('rev-parse', 'HEAD')
    const at = process.argv.indexOf('--ref')
    const ref = at === -1 ? undefined : process.argv[at + 1]
    if (at !== -1 && !ref) {
      console.error('--ref needs a value')
      process.exit(1)
    }
    // The links would name `ref` while the lines are read from HEAD: refuse a
    // ref that is not HEAD rather than publish links to the wrong lines.
    if (ref !== undefined && git('rev-parse', `${ref}^{commit}`) !== sha) {
      console.error(`refusing to generate: ${ref} is not HEAD (${sha}), so its links would point at the wrong lines`)
      process.exit(1)
    }
    // A permalink's line numbers must be the lines of the commit it names, so
    // everything is read from that commit's own objects, and the generator that
    // reads them is that commit's copy of this file, run as a child: an edit
    // saved, undone or redone while this runs cannot reach the output through
    // the sources or through this module's tables.
    const dirty = git('status', '--porcelain', '--', 'apps', 'packages')
    if (dirty !== '') {
      console.error(
        `refusing to generate: uncommitted changes would make the links point at the wrong lines of ${sha}\n${dirty}\ncommit them first, then run pnpm events:generate`,
      )
      process.exit(1)
    }
    const snapshot = mkdtempSync(join(tmpdir(), 'events-json-'))
    try {
      const tar = execFileSync('git', ['archive', '--format=tar', sha, 'apps', 'packages'], {
        cwd: root,
        maxBuffer: 1 << 30,
      })
      execFileSync('tar', ['-x', '-C', snapshot], { input: tar })
      symlinkSync(
        join(root, 'packages', 'domain', 'node_modules'),
        join(snapshot, 'packages', 'domain', 'node_modules'),
      )
      const out = join(snapshot, 'events.json')
      execFileSync(
        process.execPath,
        [join(snapshot, 'packages', 'domain', 'scripts', 'events.ts'), '--emit', sha, out, ref ?? ''],
        { cwd: snapshot, stdio: 'inherit' },
      )
      writeFileSync(join(root, 'doc', 'events.json'), readFileSync(out))
      // Rendered here, not in the child: the snapshot holds no `doc/`.
      const refPath = join(root, 'doc', 'reference.md')
      const before = readFileSync(refPath, 'utf8')
      const after = spliceStreams(before, renderStreams(JSON.parse(readFileSync(out, 'utf8')) as EventsDoc))
      if (after !== before) writeFileSync(refPath, after)
    } finally {
      rmSync(snapshot, { recursive: true, force: true })
    }
  }
}
