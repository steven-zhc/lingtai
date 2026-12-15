import { userInfo } from 'node:os'

import type { IssueChannel } from '@lingtai/conductor'
import { projectClientEffect } from '@lingtai/conductor/filter'
import { ownerlessClientEffect } from '@lingtai/conductor/ownerless'
import { currentRecipeEffect } from '@lingtai/conductor/projects'
import { resolveWaitEffect } from '@lingtai/conductor/resolve-wait'
import { ticketReducer, ticketStream } from '@lingtai/domain'
import { hasGitHubAuth } from '@lingtai/env'
import { eventStore, log, readThroughSnapshot } from '@lingtai/event-store'
import { readProjectEffect } from '@lingtai/project'
import { Effect } from 'effect'

import { withConductorNote } from './conductor-note.ts'
import { VERBS, logVerdict, refusal, type Answered } from './verdict.ts'

/**
 * What a person sees (0121 §5): the ticket as `#n`, never its stream id, and a command the
 * outcome names as the closing `next:`. `ticketId` stays on the verdict, so `--json` keeps it.
 */
export function forAPerson(answered: Answered, of: { project: string; issue: number; ifHead?: string }): Answered {
  const { verdict } = answered
  const subject = `#${of.issue}`
  const detail = verdict.detail
  const rewritten = verdict.ticketId === undefined ? detail : detail.replaceAll(verdict.ticketId, subject)
  const unscheduled = verdict.extra?.['unscheduled'] !== undefined
  const next = unscheduled
    ? `lingtai fix-refusal ${of.project} --issue ${of.issue}${of.ifHead === undefined ? '' : ` --if-head ${of.ifHead}`}`
    : verdict.next
  return {
    ...answered,
    verdict: { ...verdict, subject, detail: rewritten, ...(next === undefined ? {} : { next }) },
  }
}

/** The SHA and ref are selected under the decision lock from the held run's log. */
export function fixRefusalVerdict(
  options: { project: string; issue: number; ifHead?: string },
  _progress: (line: string) => void,
): Effect.Effect<Answered, unknown> {
  return Effect.gen(function* () {
    const project = yield* readProjectEffect(options.project)
    if (!project) {
      return forAPerson(refusal(1, 'no-project', `no project named "${options.project}"`), options)
    }
    let client: IssueChannel & { refSha(ref: string): Promise<string | null> }
    if (project.owner === null) {
      const resolved = yield* currentRecipeEffect(project)
      client = (yield* ownerlessClientEffect(project, resolved.recipe)).client
    } else {
      if (!hasGitHubAuth()) {
        return forAPerson(refusal(1, 'no-github-app', 'no GitHub App configured'), options)
      }
      client = (yield* projectClientEffect(project)).client
    }
    const append = Effect.gen(function* () {
      const ticketId = ticketStream(options.project, options.issue)
      const item = yield* readThroughSnapshot(eventStore, ticketReducer, ticketId, 'all', { snapshots: log.snapshots })
      if (
        item.lifecycle.status !== 'blocked' &&
        !(item.lifecycle.status === 'approved' && item.lifecycle.grantRef !== undefined)
      ) {
        return refusal(1, 'not-waiting', `#${options.issue} is not waiting on a fix decision`, { ticketId })
      }
      const result = yield* resolveWaitEffect({
        ticketId,
        issue: options.issue,
        waitId: item.lifecycle.waitId,
        resolution: { _tag: 'FixRefusal', onSha: options.ifHead ?? '', ref: '' },
        by: `human:${userInfo().username}`,
        client,
        github: client,
      })
      if (!result.ok) {
        return refusal(1, result.reason, result.detail, { ticketId: result.ticketId })
      }
      if (result.unscheduled !== undefined) {
        // The wait is resolved but nothing was queued: not an acceptance.
        return refusal(1, 'unscheduled', `the wait was resolved, but scheduling failed: ${result.unscheduled}`, {
          ticketId,
          extra: { unscheduled: result.unscheduled },
        })
      }
      return {
        code: 0,
        verdict: { outcome: 'accepted', ticketId, detail: 'one more implementation round is granted' },
      } satisfies Answered
    })
    const answered: Answered = forAPerson(yield* append, options)
    return answered.code === 0 ? yield* withConductorNote(answered) : answered
  })
}

export function fixRefusalCommand(
  options: { project: string; issue: number; ifHead?: string },
  log = console.log,
): Effect.Effect<number, unknown> {
  return Effect.map(fixRefusalVerdict(options, log), (answered) => logVerdict(VERBS['fix-refusal'], answered, log))
}
