/**
 * `lingtai end replay` — run the `end` point for what landed without it.
 *
 * The repair half of the doctor check next to it. `end` fires on every terminal
 * outcome, but for a while it only fired on the path where `runOnce` merged the
 * branch itself, so everything that landed through an approval merged, said
 * `TicketLanded`, and stopped: the issue was never closed and nothing on
 * GitHub showed that Lingtai had touched it.
 *
 * The code no longer does that. This is for the items it already did it to.
 *
 * **A replay, not a rewrite.** Nothing in the log is edited — an
 * `EndActionsResolved` is appended now, saying what the point resolved to, and
 * `tellGitHubAbout` carries it out exactly as it would have carried out one
 * written at the time. That is the whole reason the plan is an event rather
 * than something derived on the fly: it can be supplied late and everything
 * downstream is unchanged.
 *
 * The recipe comes from `origin/<base>` as it is *today*, which is the one
 * honest option: the recipe that was in force at the merge is not recoverable
 * from the log, and reading the current one is the same rule every other read
 * of a recipe follows (0005).
 */
import {
  endedWithoutEndActionsEffect,
  recordEndPlanEffect,
  tellGitHubAboutEffect,
  type TicketedClient,
} from '@lingtai/conductor'
import { projectClientEffect } from '@lingtai/conductor/filter'
import { currentRecipeEffect } from '@lingtai/conductor/projects'
import { hasGitHubAuth } from '@lingtai/env'
import { eventStore } from '@lingtai/event-store'
import { readProjectEffect } from '@lingtai/project'
import { modeOf, type ResolvedRecipe } from '@lingtai/recipe'
import { Cause, Effect } from 'effect'

import { noteConductor } from './conductor-note.ts'
import { heading, symbol, under } from './output.ts'

export interface EndReplayOptions {
  /** Narrows to one project; every affected one otherwise. */
  project?: string
  /** Narrows to one issue. Only meaningful with a project. */
  issue?: number
}

/** One item line, two columns in under the heading (0121 §1). */
const item1 = (line: string): string => under([line])[0]!

export const noAppLine = (): string =>
  `${symbol.fail()} no GitHub App configured — write github: in ~/.lingtai/config.yml (the /setup/github-app page on the board writes it), see doc/decisions/0114-a-github-app-not-a-token.md`
export const skippedLine = (ticketId: string, project: string): string =>
  item1(`${symbol.fail()} ${ticketId}: no project named "${project}" is onboarded — skipped`)
export const replayedLine = (project: string, issue: number, outcome: string, ref: string): string =>
  item1(`${symbol.pass()} ${project}#${issue}: end resolved for ${outcome} from the recipe at ${ref}`)
export const notReplayedLine = (project: string, issue: number, why: string): string =>
  item1(`${symbol.fail()} ${project}#${issue}: not replayed — ${why}`)
export const countLine = (replayed: number): string => item1(`${replayed} replayed`)

export const endReplay = (options: EndReplayOptions = {}, log = console.log): Effect.Effect<number, unknown> =>
  Effect.gen(function* () {
    const found = (yield* endedWithoutEndActionsEffect()).filter(
      (f) =>
        (options.project === undefined || f.project === options.project) &&
        (options.issue === undefined || f.issue === options.issue),
    )

    if (found.length === 0) {
      log('nothing to replay — every ended item with end actions has resolved them')
      return 0
    }
    if (!hasGitHubAuth()) {
      log(noAppLine())
      return 1
    }

    log(
      heading(
        [
          'end replay',
          options.project === undefined
            ? ''
            : options.issue === undefined
              ? options.project
              : `${options.project}#${options.issue}`,
        ]
          .filter(Boolean)
          .join(' '),
      ),
    )
    const replay = Effect.gen(function* () {
      // One client per project — now a project's own ticket side too
      // (`projectClient`, #383), never GitHub's for a `db` project. An
      // installation token is scoped to one repository, and minting one per item
      // would be a lookup per item.
      const clients = new Map<string, TicketedClient>()
      let replayed = 0

      for (const item of found) {
        const project = yield* readProjectEffect(item.project)
        if (!project?.owner) {
          log(skippedLine(item.ticketId, item.project))
          continue
        }
        // Named and carried on, for a defect as much as a typed failure: one
        // unreadable recipe must not strand the other items, and the log is
        // intact either way. An interruption passes.
        const one = Effect.gen(function* () {
          let client = clients.get(item.project)
          let resolved: ResolvedRecipe
          if (!client) {
            // Built and resolved together, so the recipe that decided this
            // project's ticket source is the one whose `end` runs here too.
            const built = yield* projectClientEffect(project)
            client = built.client
            resolved = built.resolved
            clients.set(item.project, client)
          } else {
            resolved = yield* currentRecipeEffect(project, client)
          }
          // The outcome the item actually reached, not a constant. This read
          // `"landed"` when landing was the only ending audited; a closed ticket
          // replayed as landed would write a resolution naming an outcome its own
          // log does not contain, and run every `when: landed` action on a ticket
          // that landed nothing (0044).
          const ended = yield* recordEndPlanEffect(
            eventStore,
            item.ticketId,
            resolved.recipe.steps.end,
            item.outcome,
            modeOf(resolved.recipe),
          )
          // Resolved and then carried out, in that order and in this process. The
          // outbox used to stand between them; there is nothing to wait for now.
          yield* tellGitHubAboutEffect({ store: eventStore, github: client, ticketId: item.ticketId, appended: ended })
          return resolved
        })
        const done = yield* Effect.matchCauseEffect(one, {
          onSuccess: (resolved) => Effect.succeed({ ok: true as const, resolved }),
          onFailure: (cause) =>
            Cause.hasInterruptsOnly(cause)
              ? Effect.failCause(cause as Cause.Cause<never>)
              : Effect.succeed({ ok: false as const, why: (Cause.squash(cause) as Error).message }),
        })
        if (done.ok) {
          replayed += 1
          log(replayedLine(item.project, item.issue, item.outcome, done.resolved.ref))
        } else {
          log(notReplayedLine(item.project, item.issue, done.why))
        }
      }

      log(countLine(replayed))
      return 0
    })
    const code = yield* replay
    if (code === 0) yield* noteConductor(log)
    return code
  })
