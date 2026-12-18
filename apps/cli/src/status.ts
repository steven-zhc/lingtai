/**
 * `lingtai status` — what is runnable, and what is not.
 *
 * The old loop's equivalent was `pick_ticket`, a GitHub issue search re-run every
 * hour whose result nobody could see. The important half of this command is
 * therefore not the queue but the **absences**: an issue that is not being
 * worked has a reason, and until now the reason was never written down anywhere.
 */
import {
  backingOff,
  filterFacts,
  githubClientFor,
  heldUntil,
  lookAtBase,
  type BaseRedLook,
  passedOver,
  passOverBaseRed,
  type BaseHead,
  projectFilter,
  rankedKinds,
  blockersLanded,
  landedFor,
  runnableNowEffect,
  type ClientFor,
  type RecipeFor,
  accountsFor,
  currentRecipe,
} from '@lingtai/conductor'
import { cachedBlockers, readBlockersEffect } from '@lingtai/conductor/blockers'
import { selectRunnableEffect } from '@lingtai/conductor/queue'
import {
  explainQueueEffect,
  omittedTickets,
  whyRows,
  type Beacon,
  type WhyFacts,
  type WhyNothingRuns,
} from '@lingtai/conductor/why-nothing-runs'
import { conductorLockHolder, lastBeat, readControlEffect } from '@lingtai/daemon'
import { readStatusEffect } from '@lingtai/daemon/control'
import {
  agentBranchOf,
  attemptReducer,
  ceilingFacts,
  localDay,
  locksOn,
  savedHeadOf,
  waitWords,
  ticketReducer,
  standingSystemResolution,
  systemLineOf,
  systemLineText,
  SYSTEM_LINE_UNREAD,
  type SystemLimits,
  type AccountState,
  type CeilingFacts,
  type Account,
  type ControlState,
  type Lock,
  type ProjectState,
  type SavedHead,
} from '@lingtai/domain'
import type { WaitReason } from '@lingtai/domain/wait'
import { adviceResolution, recommendedResolution, triageCauseOf, waitMoves } from '@lingtai/domain/wait'
import { machineDayCeiling } from '@lingtai/env'
import { paint, stateInk } from '@lingtai/env/colour'
import { eventStore, log, readThroughSnapshot } from '@lingtai/event-store'
import { loadProjectsEffect } from '@lingtai/project'
import { describeArm, describeWaitLines, describeWait, readTasksEffect, type TaskCard } from '@lingtai/projector'
import {
  atOnceText,
  attemptsAtOnce,
  branchOf,
  modeOf,
  queueOf,
  selectionOf,
  ticketSourceOf,
  type AtOnce,
  type CeilingRead,
  type TicketSource,
} from '@lingtai/recipe/settings'
import { mirrorBranchShaEffect } from '@lingtai/repo'
import { Effect } from 'effect'

import { ceilingFactsJson, ceilingUnreadLine, lockJson, lockLine, raisedLine, reachedLine } from './ceiling-words.ts'
import { daySpendLine } from './day-ceiling.ts'
import { lift, recovering } from './exit.ts'
import { heading, keyValues, renderNextColon, section, table, things, type Thing } from './output.ts'
import { restartHintOfBeacon, restartHintSentence } from './verification-path-hint.ts'
import { waitCommand, waitEntries } from './wait-command.ts'

/** The resolution `recommendedResolution` names for a triaged `ConflictingHunks`; null for anything else (#656). */
export function conflictRecommendation(
  reason: WaitReason,
  triage: TaskCard['triage'] | undefined,
  savedHead?: SavedHeadReading,
): string | null {
  const result = triage?.result
  if (triageCauseOf(result)?._tag !== 'ConflictingHunks' || result === null || result === undefined) return null
  return recommendedResolution(
    reason,
    { _tag: 'Done', result },
    { savedHead: typeof savedHead === 'object' ? false : savedHead },
  )
}

/**
 * A conflict's triage, worded for the listing: the recommendation the board
 * draws (a refusal fix up to `CONFLICT_ROUND_HUNKS` hunks, triage's own resolution
 * above) and triage's resolution and summary beside it, so the override is
 * never hidden (#652). `null` for anything but an advised `ConflictingHunks`; when the recommendation is
 * unavailable, `rec` is null and triage's own words still come back (#656).
 */
export function conflictLines(
  reason: WaitReason,
  triage: TaskCard['triage'] | undefined,
  savedHead?: SavedHeadReading,
): { rec: string | null; advised: string | null } | null {
  const result = triage?.result
  if (result === null || result === undefined || result._tag === 'TriageFailed') return null
  if (result.cause._tag !== 'ConflictingHunks') return null
  const unreadable = typeof savedHead === 'object' ? savedHead.unreadable : null
  const rec = conflictRecommendation(reason, triage, savedHead)
  if (result._tag === 'TriageAnswered') {
    if (unreadable !== null)
      return {
        rec: `triage read a conflict — ${result.summary}`,
        advised: `the saved head could not be checked (${unreadable}), so a refusal fix is not recommended; check again to see whether saved work can be continued`,
      }
    if (rec === null)
      return {
        rec: null,
        advised: `triage read a conflict: ${result.summary} — this wait does not offer a move for it, so no resolution is recommended`,
      }
    return { rec: `recommends ${rec} — ${result.summary}`, advised: null }
  }
  if (unreadable !== null) {
    return {
      rec:
        rec === null
          ? `triage advised ${result.resolution} — ${result.summary}`
          : `recommends ${rec} — ${result.summary}`,
      advised: `the saved head could not be checked (${unreadable}), so a refusal fix is not recommended; check again to see whether saved work can be continued`,
    }
  }
  if (rec === null) {
    return {
      rec: null,
      advised: `triage advised ${result.resolution}: ${result.summary} — this wait does not offer it, so no resolution is recommended`,
    }
  }
  if (rec === 'FixRefusal' && adviceResolution(result.resolution) !== 'FixRefusal') {
    return {
      rec:
        'recommends a refusal fix — a small conflict is resolved in place rather than started over' +
        (result.cause.hunks.some((h) => h._tag === 'Divergent')
          ? ', and triage’s recommended answer for each divergent hunk goes to the fixer'
          : ''),
      advised: `triage advised ${result.resolution}: ${result.summary}`,
    }
  }
  return { rec: `recommends ${rec} — ${result.summary}`, advised: null }
}

/**
 * The wait's detail lines, with the conflict recommendation and triage's own
 * words wherever triage advised `ConflictingHunks` — whether or not the reason
 * supplied a recommendation line of its own, as `FixerDisagrees` does not (#656).
 * The rule stays in `conflictLines`; this only places its lines.
 */
export function waitPassOf(
  issue: string,
  base: string | null | undefined,
): { branch: string; base: string; findings: never[] } {
  return { branch: agentBranchOf(issue), base: base ?? '', findings: [] }
}

export function waitDetail(
  words: Parameters<typeof describeWaitLines>[0],
  reason: WaitReason,
  triage: TaskCard['triage'] | undefined,
  savedHead?: SavedHeadReading,
): string[] {
  const lines = describeWaitLines(words)
  const c = conflictLines(reason, triage, savedHead)
  if (c === null) return lines.map((l) => l.text)
  const advised = c.advised === null ? [] : [c.advised]
  if (!lines.some((l) => l.part === 'rec'))
    return [...lines.map((l) => l.text), ...(c.rec === null ? [] : [c.rec]), ...advised]
  return lines.flatMap((l) => (l.part === 'rec' ? [...(c.rec === null ? [] : [c.rec]), ...advised] : [l.text]))
}

/** A run's saved head: whether one is there, or why that could not be read. */
export type SavedHeadReading = boolean | { unreadable: string }

export interface StatusOptions {
  /** Restrict to one project. */
  project?: string
  /** Show items that have left the queue, and what holds them. */
  all?: boolean
}

/**
 * One line of it, at a width a listing survives.
 *
 * A question can be a paragraph and a git message has newlines in it, and this
 * is a table — the whole value is on the card and in the log, which is where a
 * reader who needs all of it goes.
 */
function oneLine(text: string, n = 140): string {
  const said = text.replace(/\s+/g, ' ').trim()
  return said.length > n ? `${said.slice(0, n - 1)}…` : said
}

/**
 * `ticketSourceOf`'s two values, in the words a person reads rather than the
 * schema's own (`#389`). A `db` project's queue lives in `dbTickets` —
 * `recipe.ts`'s own phrase is *"the `tickets` table on whichever store this
 * machine chose"* — never GitHub, so the two lines below must not say GitHub
 * about it.
 */
function sourceName(source: TicketSource): string {
  return source === 'db' ? 'the ticket table' : 'GitHub'
}

/** The eligible-count line, named after wherever this project's tickets live. */
export function offerLine(source: string, count: number, passed: string | null): string {
  return `from ${source}: ${count} eligible` + (passed !== null ? `, ${passed}` : '')
}

/** The failure line, naming the same system the line above would have. */
export function offerFailedLine(source: string, err: Error): string {
  return `(${source} unavailable: ${err.message} — the queue cannot be listed)`
}

/**
 * The arm line, in `describeArm`'s own words (#100, #504) — pulled out so a
 * unit test can render it beside the board's `toCard` without going through
 * `status()`, which `unit/status.test.ts` says is unreachable from here.
 */
export function armLine(row: { newAttempts?: number }, newAttemptsOf: number | null): string | null {
  return describeArm({ newAttempts: row.newAttempts ?? 0 }, newAttemptsOf)
}

/**
 * How a project's client and recipe are found — defaulted, and injectable.
 *
 * The seam exists for one promise. The onboarding wizard's last screen tells an
 * operator what the next pass will take (#165), and the only thing that makes
 * that true an hour later is that both screens call `selectRunnable` and
 * `passedOver`. A test can only hold that by running *this* command against the
 * same GitHub the preview was given and comparing the two outputs, and
 * `projectFilter` already takes both as arguments for exactly this reason.
 */
export interface StatusReading {
  clientFor?: ClientFor
  recipeFor?: RecipeFor
  /** Today's spend against the ceiling, in the one sentence. */
  spendLine?: (
    control: ControlState | null,
  ) => Effect.Effect<{ text: string; unknownWhy: { reason: string; runs: number }[] | null }, unknown>
  /** The accounts the project uses (its recipe's runtimes, and github with an owner) and their `acct-` state. Replaceable so a test need not own a log. */
  accounts?: (project: ProjectState) => Effect.Effect<ReadonlyMap<Account, AccountState>, unknown>
  /** The daemon's beacon: how it stands, or why that could not be read. Replaceable so a test need not open a store. */
  beacon?: () => Effect.Effect<Beacon, unknown>
  /** The commit that changed the verification path past the running daemon's, or null (#1858). Replaceable so a test need not run git. */
  restartHint?: () => Effect.Effect<string | null>
  /** The blockers of each `blocked-by` skip. Replaceable so a test need not ask GitHub. */
  blockers?: typeof readBlockersEffect
  /** The control stream, whole. Replaceable so a test need not own a log. */
  control?: () => Effect.Effect<ControlState, unknown>
  /** The configured daily ceiling; throws where `limits.day_usd` does not parse. */
  configuredCeiling?: () => number | undefined
  now?: () => Date
  /** The step a run is at, from its stream — the last `StepStarted`. Replaceable so a test need not own a log. */
  stepOf?: (runId: string) => Effect.Effect<StatusAttempt['step'], unknown>
  /** Whether a run published a clean head a refusal fix can continue from. Replaceable so a test need not own a log. */
  savedHeadOf?: (runId: string, project: ProjectState) => Effect.Effect<SavedHeadReading, unknown>
  /** The system's line for a ticket (#1259). Replaceable so a test need not own a log. */
  systemOf?: (taskId: string, limits: SystemLimits) => Effect.Effect<string | null, unknown>
  /** Whether some conductor holds the lock. Replaceable so a test need not read the lock file. */
  conductorHeld?: () => Effect.Effect<boolean>
  /** The registered projects. Replaceable so a test need not own a log. */
  projects?: () => Effect.Effect<readonly ProjectState[]>
  /** The log's rows for a project. Replaceable so a test need not own a log. */
  tasks?: typeof readTasksEffect
}

/** The ticket's standing triage resolution as one sentence, or null (#1259). A read that fails is no line, never a made-up one. */
const systemOf = (taskId: string, limits: SystemLimits) =>
  readThroughSnapshot(eventStore, ticketReducer, taskId, 'all', { snapshots: log.snapshots }).pipe(
    Effect.map((state) => {
      const wait = standingSystemResolution(state)
      const line = wait === null ? null : systemLineOf(state, wait, limits)
      return line === null ? null : systemLineText(line)
    }),
  )

/** A run's state through the log's snapshots. Read-only: a short command offers none (0124 §5, #878). */
const attemptOf = (runId: string) =>
  readThroughSnapshot(eventStore, attemptReducer, runId, 'all', { snapshots: log.snapshots })

/**
 * Whether the run's last `RunRefsPublished` left a clean head to continue, and
 * the remote ref still points at it — the precondition `FixRefusal` is
 * offered on, which the recommendation must not outrun (#652). The task page
 * makes the same remote comparison, so a deleted or moved branch is no saved
 * head here either. A stream or a remote that will not read is neither: it is reported as unreadable, so the recommendation is not drawn from a guess.
 */
const hasSavedHead = (
  runId: string,
  project: ProjectState,
  clientFor: ClientFor = githubClientFor,
): Effect.Effect<SavedHeadReading> =>
  attemptOf(runId).pipe(
    Effect.flatMap((attempt) => lift(() => readingOf(savedHeadOf(attempt), project, clientFor))),
    recovering((e) => Effect.succeed<SavedHeadReading>({ unreadable: e instanceof Error ? e.message : String(e) })),
  )

/** Only `Saved` goes on to the remote comparison; every other answer is no saved head. */
export function readingOf(
  saved: SavedHead,
  project: ProjectState,
  clientFor: ClientFor = githubClientFor,
): Promise<boolean> {
  if (saved._tag !== 'Saved') return Promise.resolve(false)
  return clientFor(project)
    .then((client) => client.refSha(`heads/${saved.ref}`))
    .then((sha) => sha === saved.head)
}

/** Where one running pass is: its run, and the step and round of the last `StepStarted` (#640). */
export interface StatusAttempt {
  runId: string
  step: { step: string; round: number } | null
  /** Set when the run's stream could not be read: `step` null then means unknown, not "no step". */
  error?: string
}

/**
 * The step a run is inside: `AttemptState.step` off its reduced stream (D12). A failed read throws — it
 * is not "no step".
 */
const lastStep = (runId: string): Effect.Effect<StatusAttempt['step'], unknown> =>
  Effect.map(attemptOf(runId), (attempt) => attempt.step)

/** What a person is being waited on for, in the words the card and the board use (#147). */
export interface StatusWait {
  /** `WaitReason`'s `_tag`. */
  reason: string
  /** `waitWords`' sentence: the question itself for an `OwnQuestion`. */
  line: string
  /** `waitWords`' short name for the reason, where it has one; not in `--json`. */
  short: string | null
  needs: 'judgement' | 'acknowledgement'
  /** `describeWait`'s phrase, where the wait is one a person can tell apart at a glance. */
  words: 'waiting for your answer' | 'waiting for your review' | null
  /** `describeWaitLines`' lines — what was diagnosed about it. */
  detail: string[]
  /** The resolution recommended for a conflict triage advised, as `recommendedResolution` names it; null when none. */
  recommendation: string | null
  /** The command line for the wait (#769): the system's move first, the others after it; not in `--json`. */
  command: string
  /** The one command the system ranked first, null when it ranked none; what `next:` closes on. Not in `--json`. */
  first: string | null
  /** There is raw failure output, kept on the log and the card rather than printed. */
  raw: boolean
}

export interface StatusRow {
  taskId: string
  ref: string
  kind: string
  title: string
  /** The projection's own state value — `verifying` stays `verifying`. */
  state: string
  newAttempts: number
  /** `describeArm`'s sentence, or null. */
  arm: string | null
  /** `backingOff`'s sentence while the retry window holds it. */
  held: string | null
  /** Queued, but the ticket source is not offering it — closed by hand, relabelled, excluded. */
  unoffered: boolean
  wait: StatusWait | null
  /** For a `running` or `verifying` row: which run, and the step it is at. Null otherwise. */
  run: StatusAttempt | null
  /** What the system did for a wait it resolved itself, as `systemLineText` words it (#1259). Null on every other row. */
  system: string | null
}

/** `ProjectFilter` reduced to what a reader needs, so a report can be built by hand in a test. */
export type StatusFilter =
  | {
      ok: true
      /** `describeFilter`'s words, as key/value pairs (`filterFacts`). */
      facts: (readonly [string, string])[]
      recipe: string
      /** How many attempts may run at once under a ceiling read, by the one rule (`attemptsAtOnce`); absent in a report built by hand. */
      atOnceFor?: (ceiling: CeilingRead) => AtOnce
      ref: string
      kinds: string[]
      exclude: string[]
    }
  | { ok: false; facts: (readonly [string, string])[]; problem: string }

export interface ProjectStatus {
  project: string
  base: string | null
  filter: StatusFilter
  /** `GitHub` or `the ticket table`. Null when the recipe would not resolve. */
  source: string | null
  /** How many the recipe's `kinds` and `exclude` will take. Null when the source was not asked. */
  eligible: number | null
  offerError: string | null
  passedOver: { ref: number; reason: string }[]
  /** `passedOver`'s one sentence, or null. */
  passedOverLine: string | null
  /** `discover.ts`'s sentence when GitHub sent no dependency summary, else null. */
  dependenciesUnread: string | null
  /**
   * One line per ticket the team queue took, or kept passed over, because of what landed on `branch.personal`
   * (#1423): `discover.ts`'s sentences, each led by the ticket. Absent or empty when none.
   */
  landedLines?: readonly string[]
  /** What could start next, in `selectRunnable`'s order. */
  runnable: StatusRow[]
  /** Every row the log has for this project. */
  known: StatusRow[]
  /** Why nothing runs under the queue (0122 §8, #1215), or null where it does not apply. */
  whyNothingRuns?: WhyNothingRuns | null
  /** What holds new work here (0126 §5), the ceiling included; unread as a whole where the control stream was not. */
  locks: readonly Lock[] | { unread: string }
}

export interface StatusReport {
  projects: ProjectStatus[]
  /** The one-line answer when there is nothing to report on. */
  message: string | null
  /** Today's spend across every project, and how much of it is unknown (#637). */
  spend?: string
  /** Why each unknown run is unknown, beside the sentence; absent where the spend could not be read, since `[]` would claim nothing is unknown. */
  spendUnknown?: { reason: string; runs: number }[]
  /** The day's ceiling; absent when none is configured and none stands. */
  ceiling?: CeilingFacts | { unread: string }
  /** Whether the configured daily ceiling is set, three-valued: a figure that could not be read is neither (#1555). */
  ceilingRead?: CeilingRead
  /** When the report was read, for the words that say `14:20` rather than a date. */
  now?: Date
}

/** `verifying` reduces into `running`: from an operator's seat they are the same fact. */
const NAMES: Record<string, string> = {
  running: 'running',
  verifying: 'running',
  approved: 'approved, not yet taken up',
  waiting: 'waiting on you',
  landed: 'landed',
  satisfied: 'satisfied',
}

/**
 * Everything `status` knows, and nothing printed. The reads are the same ones in
 * the same order the command always made; the words are computed here so that
 * `renderStatus` and `statusJson` are pure.
 */
export const readStatus = (
  options: StatusOptions = {},
  reading: StatusReading = {},
): Effect.Effect<StatusReport, unknown> =>
  Effect.gen(function* () {
    const projects = (yield* (reading.projects ?? loadProjectsEffect)()).filter(
      (p) => !options.project || p.project === options.project,
    )
    if (projects.length === 0) {
      return {
        projects: [],
        message: options.project
          ? `no project named "${options.project}" — run lingtai add <owner>/<repo> first`
          : 'no projects registered — run lingtai add <owner>/<repo>',
      }
    }

    const readAt = (reading.now ?? (() => new Date()))()
    // A failed read is `{ unread }`, never *not paused*; a store failure is a defect (0101 §6), and an interruption is not a failed read.
    const control: ControlState | { unread: string } = yield* Effect.suspend(
      reading.control ?? (() => readControlEffect()),
    ).pipe(recovering((err: unknown) => Effect.succeed({ unread: err instanceof Error ? err.message : String(err) })))
    const controlState = 'unread' in control ? null : control

    const out: ProjectStatus[] = []
    for (const project of projects) {
      const name = project.project!
      // Said before the numbers that depend on it, by the facts of the function
      // `lingtai daemon` prints at startup, so the two cannot disagree (#76).
      const filter = yield* lift(() => projectFilter(project, reading.clientFor, reading.recipeFor))
      const view: StatusFilter = filter.ok
        ? {
            ok: true,
            facts: [...filterFacts(filter)],
            recipe: filter.configHash,
            atOnceFor: (ceiling) => attemptsAtOnce(filter.recipe, ceiling),
            ref: filter.ref,
            kinds: [...filter.kinds],
            exclude: [...filter.exclude],
          }
        : { ok: false, facts: [...filterFacts(filter)], problem: filter.problem }

      // Priority order is the recipe's `kinds`, and the recipe lives in the
      // managed repository — so without GitHub the queue can still be listed, just
      // not prioritised.
      const kinds: readonly string[] = filter.ok ? filter.kinds : []
      // Empty when the ticket source could not be asked, which is not the same as
      // an empty queue and is said differently.
      let offered: { ref: string; title: string; kind: string }[] = []
      let asked = false
      let source: string | null = null
      let eligible: number | null = null
      let offerError: string | null = null
      let skipped: { ref: number; reason: string }[] = []
      let fullSkipped: Parameters<typeof readBlockersEffect>[1] = []
      let lookedAt: BaseRedLook | null = null
      let passed: string | null = null
      let unread: string | null = null
      let landedLines: string[] = []
      if (filter.ok) {
        // After where this project's tickets actually live (#389).
        source = sourceName(ticketSourceOf(filter.recipe))
        const { tickets, recipe } = filter
        // Always, never behind a flag; takes nothing, claims nothing, appends no
        // event. **`tickets`, not `client`** (#382): a `db` project's queue lives
        // in `dbTickets`, same as `board.ts` and `queued.ts`.
        const asked_ = yield* runnableNowEffect({
          client: tickets,
          queue: queueOf(recipe),
          selection: selectionOf(recipe),
          landed: landedFor({
            recipe,
            links: cachedBlockers(name, filter.links ?? null),
            store: eventStore,
            project: name,
          }),
        }).pipe(
          Effect.map((found) => ({ found })),
          recovering((err) => Effect.succeed({ failed: err.message })),
        )
        if ('failed' in asked_) offerError = asked_.failed
        else {
          const found = asked_.found
          offered = found.runnable
          asked = true
          // **`eligible`, not `runnable`** (#54): this is about the recipe, the queue line about state.
          eligible = found.runnable.length
          // **A red base, from what the last look fetched** (#1208): status is a read, so the head is the
          // mirror as it stands and never a fetch of its own. A mirror it cannot read passes the tickets over,
          // as the look does — unknown is not green.
          const looked = yield* lookAtBase(
            { store: eventStore, project: name, base: branchOf(recipe), recipe },
            mirrorBranchShaEffect({ project: name, ref: `refs/heads/${branchOf(recipe)}` }).pipe(
              Effect.map((head): BaseHead => ('at' in head ? head : { unreadable: 'the mirror has no such branch' })),
            ),
          )
          const { offered: seen } = passOverBaseRed(looked, found)
          fullSkipped = seen.skipped
          lookedAt = looked
          skipped = seen.skipped.map((s) => ({ ref: s.ref, reason: s.reason }))
          passed = passedOver(seen.skipped)
          unread = found.dependenciesUnread
          landedLines = [
            ...found.runnable.flatMap((r) =>
              r.landedBlockers === undefined
                ? []
                : [`#${r.ref}: ${blockersLanded(r.landedBlockers, branchOf(recipe))}`],
            ),
            ...found.skipped.flatMap((k) => (k.held === undefined ? [] : [`#${k.ref}: ${k.held}`])),
          ]
        }
      }

      // Zero when the recipe would not resolve: nothing was offered either.
      const backoffMs = filter.ok ? filter.backoffMs : 0
      // The ceiling `describeArm` says `of` against — `limits.restarts`, null where the recipe would not resolve (#504).
      const newAttemptsOf = filter.ok ? filter.limits.newAttempts : null
      const runnable = yield* selectRunnableEffect({
        project: name,
        offered,
        kinds,
        mode: filter.ok ? modeOf(filter.recipe) : 'solo',
        backoffMs,
      })
      const tasks = yield* (reading.tasks ?? readTasksEffect)({ project: name })
      // **The arm comes from the row, because the offer cannot carry it** (#100):
      // a restarted ticket is queued, so it is listed from here and nowhere else.
      const newAttemptsByTask = new Map(tasks.map((t) => [t.taskId, t.newAttempts ?? 0]))
      const now = Date.now()
      const offeredKinds = rankedKinds(kinds.length > 0 ? kinds : ['bug'], filter.ok ? modeOf(filter.recipe) : 'solo')
      const offeredRefs = new Set(offered.filter((o) => offeredKinds.includes(o.kind)).map((o) => o.ref))

      const rowOf = (
        t: {
          taskId: string
          issue: string
          kind: string
          title: string
          state: string
          lastAttemptAt?: Date | null
          repairPending?: boolean
          wait?: TaskCard['wait']
          triage?: TaskCard['triage']
          awaitingSha?: string | null
          savedHead?: SavedHeadReading
        },
        newAttempts: number,
      ): StatusRow => {
        // **When, not whether** (#95): the sentence is `backingOff`'s, so the card says it in the same words (#100).
        const until =
          t.state === 'queued'
            ? heldUntil(
                { lastAttemptAt: t.lastAttemptAt ?? null, repairPending: t.repairPending === true },
                backoffMs,
                now,
              )
            : null
        const words = t.wait == null ? null : waitWords(t.wait.reason, waitPassOf(t.issue, project.base))
        return {
          taskId: t.taskId,
          ref: t.issue,
          kind: t.kind,
          title: t.title,
          state: t.state,
          newAttempts,
          arm: armLine({ newAttempts }, newAttemptsOf),
          held: until ? backingOff(until, now) : null,
          // Said only when the source actually answered: with no answer every row looks unoffered.
          // Against the offer and not `runnable`, which the retry window has already thinned.
          unoffered: t.state === 'queued' && asked && !offeredRefs.has(t.issue),
          run: null,
          system: null,
          wait:
            t.wait == null || words === null
              ? null
              : {
                  reason: t.wait.reason._tag,
                  line: words.line,
                  short: words.short,
                  needs: words.needs,
                  words: describeWait({
                    waiting: true,
                    asked: t.wait.reason._tag === 'OwnQuestion',
                    awaitingSha: t.awaitingSha ?? null,
                    needs: words.needs,
                  }),
                  detail: waitDetail(words, t.wait.reason, t.triage, t.savedHead),
                  recommendation: conflictRecommendation(t.wait.reason, t.triage, t.savedHead),
                  ...(() => {
                    const moves = waitMoves(t.wait.reason, {
                      triage: t.triage?.result ?? null,
                      savedHead: typeof t.savedHead === 'object' ? false : t.savedHead,
                    })
                    const at = { project: name, issue: t.issue, reason: t.wait.reason }
                    return { command: waitCommand(moves, at), first: waitEntries(moves, at).first }
                  })(),
                  raw: Boolean(words.diagnosis?.raw),
                },
        }
      }

      // A read that fails is said, never shown as *not limited* (0126 §5).
      const accounts = yield* Effect.suspend(() =>
        (
          reading.accounts ??
          ((p) => accountsFor(eventStore, p, (state) => (reading.recipeFor ?? currentRecipe)(state, undefined)))
        )(project),
      ).pipe(
        Effect.map((a) => ({ accounts: a })),
        recovering((err: unknown) => Effect.succeed({ unread: err instanceof Error ? err.message : String(err) })),
      )
      const locks: readonly Lock[] | { unread: string } =
        controlState === null
          ? { unread: (control as { unread: string }).unread }
          : 'unread' in accounts
            ? { unread: accounts.unread }
            : locksOn({ project, control: controlState, accounts: accounts.accounts })
      let why: WhyNothingRuns | null = null
      // Only where the Queue section can say anything: a refusal or an unreadable source already does.
      // **Except the conductor's own refusal**, which the project's setup failing (no GitHub credentials, a recipe
      // that would not resolve) does not make less true: with the source unanswered, the log's queued rows are
      // what is waiting, as the board reads them.
      const answered = filter.ok && asked && offerError === null
      if (answered || project.refused != null) {
        const logQueued = tasks.filter((t) => t.state === 'queued').map((t) => Number(t.issue))
        const facts: WhyFacts = {
          now: new Date(now),
          // Read last: nothing here is asked unless unheld work is queued and nothing is in flight.
          beacon: { up: true },
          draining: controlState !== null && controlState.shutdown !== null,
          refused: project.refused,
          queueUnseen: !answered,
          locks,
          base: lookedAt,
          offered: answered ? offered.map((o) => Number(o.ref)) : logQueued,
          runnable: answered ? runnable.map((r) => Number(r.issue)) : logQueued,
          skipped,
          rows: whyRows(tasks, backoffMs, now),
          repository: filter.ok ? (filter.links?.repository ?? null) : null,
          canListBlockers: filter.ok && filter.links !== null,
        }
        // The order of the reads is the shared function's (#1216): the board reads them the same way.
        why = yield* explainQueueEffect(facts, {
          beacon: Effect.suspend(
            reading.beacon ??
              (() =>
                readStatusEffect().pipe(
                  Effect.map((st): Beacon => (st === null ? { never: true } : { up: lastBeat(st, now).up })),
                )),
          ).pipe(
            recovering((err: unknown) =>
              Effect.succeed<Beacon>({ unread: err instanceof Error ? err.message : String(err) }),
            ),
          ),
          // A `lingtai run` conducts without a beacon: its lock is what says a pass may be live. A failed read counts as held.
          conductorHeld: Effect.suspend(
            reading.conductorHeld ??
              (() => Effect.tryPromise(() => conductorLockHolder()).pipe(Effect.map((holder) => holder !== null))),
          ).pipe(recovering(() => Effect.succeed(true))),
          blockers:
            filter.ok && fullSkipped.some((s) => s.reason === 'blocked-by')
              ? (reading.blockers ?? readBlockersEffect)(filter, fullSkipped, () => now)
              : Effect.succeed(null),
        })
      }
      out.push({
        whyNothingRuns: why,
        locks,
        project: name,
        base: project.base ?? null,
        filter: view,
        source,
        eligible,
        offerError,
        passedOver: skipped,
        passedOverLine: passed,
        dependenciesUnread: unread,
        landedLines,
        runnable: runnable.map((r) => rowOf({ ...r, state: 'queued' }, newAttemptsByTask.get(r.taskId) ?? 0)),
        known: yield* Effect.forEach(
          tasks,
          (t) =>
            Effect.gen(function* () {
              const conflict =
                t.wait != null &&
                t.runId &&
                (t.triage?.result?._tag === 'TriageAnswered'
                  ? t.triage.result.cause._tag === 'ConflictingHunks' || t.triage.result.cause._tag === 'FixableLines'
                  : t.triage?.result?._tag === 'TriageAdvised' &&
                    (t.triage.result.cause._tag === 'ConflictingHunks' ||
                      adviceResolution(t.triage.result.resolution) === 'FixRefusal'))
              const savedHead = conflict
                ? yield* Effect.suspend(() =>
                    (reading.savedHeadOf ?? ((id, p) => hasSavedHead(id, p, reading.clientFor)))(
                      t.runId as string,
                      project,
                    ),
                  )
                : undefined
              const row = rowOf({ ...t, savedHead }, t.newAttempts ?? 0)
              // The one line a triage resolution leaves on the ticket, only where it can still be standing (#1259).
              if (
                (t.state === 'queued' && (t.attempts ?? 0) > 0) ||
                t.state === 'running' ||
                t.state === 'verifying' ||
                t.state === 'approved'
              ) {
                row.system = yield* Effect.suspend(() =>
                  (reading.systemOf ?? systemOf)(t.taskId, filter.ok ? filter.limits : null),
                ).pipe(recovering(() => Effect.succeed<string | null>(systemLineText(SYSTEM_LINE_UNREAD))))
              }
              // Every pass in flight is a row with its step, not only the first (#640).
              if ((t.state === 'running' || t.state === 'verifying') && t.runId) {
                const runId = t.runId
                row.run = yield* Effect.suspend(() => (reading.stepOf ?? lastStep)(runId)).pipe(
                  Effect.map((step): StatusAttempt => ({ runId, step })),
                  recovering((err) => Effect.succeed<StatusAttempt>({ runId, step: null, error: err.message })),
                )
              }
              return row
            }),
          { concurrency: 'unbounded' },
        ),
      })
    }
    const spend = yield* Effect.suspend(() => (reading.spendLine ?? daySpendLine)(controlState))
    let configured: number | undefined
    let ceilingRead: CeilingRead
    try {
      configured = (reading.configuredCeiling ?? machineDayCeiling)()
      ceilingRead = configured === undefined ? 'unset' : 'set'
    } catch (err) {
      // Unparsable: a `reached` in the log still prints, and the sentence says the figure could not be read.
      configured = undefined
      ceilingRead = { unread: err instanceof Error ? err.message : String(err) }
    }
    // The control-state read failing (`ceilingUnreadLine`) leaves the number unknown too, whatever the configuration says.
    if (controlState === null) ceilingRead = { unread: (control as { unread: string }).unread }
    const facts = controlState === null ? undefined : ceilingFacts(controlState, readAt, configured)
    const ceiling: CeilingFacts | { unread: string } | undefined =
      controlState === null ? { unread: (control as { unread: string }).unread } : facts
    return {
      projects: out,
      message: null,
      now: readAt,
      ceilingRead,
      ...(ceiling === undefined ? {} : { ceiling }),
      spend: spend.text,
      ...(spend.unknownWhy === null ? {} : { spendUnknown: spend.unknownWhy }),
    } satisfies StatusReport
  })

/** The state column: the wait's words, the clock, the absence — and the arm, muted. */
function stateCell(row: StatusRow): string {
  const parts: string[] = []
  if (row.state !== 'queued') {
    const said = row.wait?.words ?? row.state
    // Amber is ● and nothing else (0121 §2): a wait is amber on its own line below.
    parts.push(row.wait ? `[${said}]` : stateInk(row.state)(`[${said}]`))
  } else if (row.held) parts.push(paint.muted(`[${row.held}]`))
  else if (row.unoffered) parts.push(paint.muted('[not offered]'))
  if (row.arm) parts.push(paint.muted(row.arm))
  return parts.join('  ')
}

/**
 * 0121's layout: the project block, the queue and the people being waited on,
 * as separate sections. `columns` is the terminal's width, `undefined` when
 * redirected, which is never truncated.
 */
export function renderStatus(
  report: StatusReport,
  options: { all?: boolean; columns?: number | undefined } = {},
): string[] {
  if (report.message !== null) return [report.message]
  const blocks: string[] = []
  const now = report.now ?? new Date()
  // Spend is today's, across every project, so it is drawn once: in the first project's block, where the Queue's
  // *nothing starts: ceiling* points at it.
  const spendSection = (): string[] => {
    if (report.spend === undefined && report.ceiling === undefined) return []
    const spendLines = report.spend === undefined ? [] : [report.spend]
    const c = report.ceiling
    if (c !== undefined && 'unread' in c) spendLines.push(ceilingUnreadLine(c.unread))
    else if (c !== undefined) {
      // A reached ceiling is a stop, not a failure: plain, neither bold red nor the amber of a person waited on.
      if (c.reached !== null) {
        const said = reachedLine(c.reached, now, 'no new work starts')
        spendLines.push(c.reached.passed ? paint.muted(said) : said)
      }
      if (c.raised !== null) spendLines.push(paint.muted(raisedLine(c.raised, now)))
    }
    return ['', section('Spend', spendLines)]
  }
  let nextCommand: string | null = null
  report.projects.forEach((p, index) => {
    const lines: string[] = [heading(p.project)]
    if (index === 0) lines.push(...spendSection())
    const locks =
      'unread' in p.locks
        ? [`could not read what holds ${p.project} — ${p.locks.unread}`]
        : p.locks.flatMap((l) => lockLine(p.project, l, now) ?? [])
    if (locks.length > 0) lines.push('', section('Locks', locks))
    lines.push(
      '',
      section(
        'Project',
        keyValues([
          ['base', p.base ?? '(unrecorded)'],
          ...(p.filter.ok && p.filter.atOnceFor !== undefined && report.ceilingRead !== undefined
            ? [['at once', atOnceText(p.filter.atOnceFor(report.ceilingRead))] as const]
            : []),
          ...p.filter.facts.map(([k, v]) => [k, v] as const),
        ]),
      ),
    )

    // `verifying` reduces into `running`. A row with a wait is in the Waiting section, not counted twice (#147).
    const elsewhere = new Map<string, number>()
    for (const t of p.known) {
      if (t.state === 'queued' || t.wait !== null) continue
      const label = NAMES[t.state] ?? t.state
      elsewhere.set(label, (elsewhere.get(label) ?? 0) + 1)
    }
    const elsewhereSays = [...elsewhere].map(([label, n]) => `${n} ${label}`).join(', ')

    const queue: string[] = []
    if (p.whyNothingRuns != null) {
      const [first] = p.whyNothingRuns.roots
      if (options.all) for (const r of p.whyNothingRuns.roots) queue.push(r.sentence)
      else if (first !== undefined) {
        const n = omittedTickets(p.whyNothingRuns)
        queue.push(
          n > 0
            ? `${first.sentence}, and ${n} more ${n === 1 ? 'ticket' : 'tickets'} for other reasons`
            : first.sentence,
        )
      }
    }
    if (p.source !== null) {
      if (p.offerError !== null) queue.push(offerFailedLine(p.source, new Error(p.offerError)))
      else if (p.eligible !== null) queue.push(offerLine(p.source, p.eligible, p.passedOverLine))
    }
    if (p.dependenciesUnread !== null) queue.push(`(${p.dependenciesUnread})`)
    for (const line of p.landedLines ?? []) queue.push(`(${line})`)
    // `--all` widens the listing to everything the project has a row for.
    const ids = new Set(p.known.map((t) => t.taskId))
    const rows = options.all ? [...p.known, ...p.runnable.filter((r) => !ids.has(r.taskId))] : p.runnable
    if (rows.length > 0) {
      queue.push(
        ...table(
          ['ID', 'KIND', 'TITLE', 'STATE'],
          rows.map((r) => [paint.muted(`#${r.ref}`), r.kind, r.title, stateCell(r)]),
          { columns: options.columns },
        ),
      )
    }
    // A count alone reads as *this many will start*; say what stops them.
    const stops =
      'unread' in p.locks
        ? ' — what holds it could not be read'
        : (() => {
            const kinds = [
              ...new Set(p.locks.filter((l) => l.kind !== 'ceiling' || l.day === localDay(now)).map((l) => l.kind)),
            ]
            return kinds.length === 0 ? '' : ` — nothing starts: ${kinds.join(', ')}`
          })()
    lines.push(
      '',
      section(`Queue  ${p.runnable.length} runnable${elsewhereSays ? ` — ${elsewhereSays}` : ''}${stops}`, queue),
    )

    // Every wait, every time: the reason is a question only a person can answer.
    const waiting = p.known.filter((t) => t.wait !== null)
    if (waiting.length > 0) {
      const asThings: Thing[] = waiting.map((t) => {
        const w = t.wait!
        // "ready to land" already says what "waiting for your review" said.
        const prefix = w.short === null && w.words ? `${w.words}: ` : ''
        const facts: [string, string][] = [['run', w.command]]
        if (options.all) {
          // Compared whole, then cut: a cut sentence would swallow the suffix after it.
          const rests = w.detail
            .map((d) => (d.startsWith(w.line) ? d.slice(w.line.length).trim() : d))
            .filter((rest) => rest !== '')
          rests.forEach((rest) => facts.push(['detail', oneLine(rest)]))
        }
        return { waiting: true, id: `#${t.ref}`, name: t.title, sentence: `${prefix}${oneLine(w.line)}`, facts }
      })
      lines.push('', section('Waiting on you', things(asThings)))
      if (nextCommand === null) nextCommand = waiting.find((t) => t.wait!.first !== null)?.wait!.first ?? null
    }

    // What the system decided for a person, while it still stands (#1259). Plain, never the amber of *waiting on you*.
    const decided = p.known.filter((t) => t.system !== null)
    if (decided.length > 0) {
      const asThings: Thing[] = decided.map((t) => ({
        id: `#${t.ref}`,
        name: t.title,
        sentence: t.system!,
        facts: [],
      }))
      lines.push('', section('Decided for you', things(asThings)))
    }
    blocks.push(lines.join('\n'))
  })
  const out = blocks.join('\n\n').split('\n')
  return nextCommand === null ? out : [...out, '', renderNextColon(nextCommand)]
}

/** `whyNothingRuns` as `--json` carries it: the first root, and every other under `--all`. */
function whyJson(why: WhyNothingRuns | null, all: boolean): Record<string, unknown> | null {
  const first = why?.roots[0]
  if (why === undefined || why === null || first === undefined) return null
  const one = (r: (typeof why.roots)[number]) => ({ root: r.root, sentence: r.sentence, tickets: r.tickets })
  if (all) return { ...one(first), others: why.roots.slice(1).map(one) }
  const more = omittedTickets(why)
  return more > 0 ? { ...one(first), moreTickets: more } : one(first)
}

const rowJson = (r: StatusRow): Record<string, unknown> => ({
  taskId: r.taskId,
  ref: r.ref,
  kind: r.kind,
  title: r.title,
})

/** The body `--json` wraps in `{ version, command }` (0121 §5). */
export function statusJson(report: StatusReport, all = false): Record<string, unknown> {
  return {
    ...(report.spend === undefined ? {} : { spend: report.spend }),
    ...(report.spendUnknown === undefined ? {} : { spendUnknown: report.spendUnknown }),
    ...(report.ceiling === undefined
      ? {}
      : { ceiling: 'unread' in report.ceiling ? report.ceiling : ceilingFactsJson(report.ceiling) }),
    projects: report.projects.map((p) => {
      const byState: Record<string, unknown[]> = {}
      for (const t of p.known)
        (byState[t.state] ??= []).push({
          ...rowJson(t),
          newAttempts: t.newAttempts,
          held: t.held,
          arm: t.arm,
          unoffered: t.unoffered,
          ...(t.run === null
            ? {}
            : {
                runId: t.run.runId,
                step: t.run.step?.step ?? null,
                round: t.run.step?.round ?? null,
                ...(t.run.error === undefined ? {} : { stepError: t.run.error }),
              }),
        })
      return {
        project: p.project,
        locks: 'unread' in p.locks ? p.locks : p.locks.map(lockJson),
        base: p.base,
        atOnce:
          p.filter.ok && p.filter.atOnceFor !== undefined && report.ceilingRead !== undefined
            ? p.filter.atOnceFor(report.ceilingRead)
            : null,
        filter: p.filter.ok
          ? {
              ok: true,
              recipe: p.filter.recipe,
              ref: p.filter.ref,
              kinds: p.filter.kinds,
              exclude: p.filter.exclude,
              facts: p.filter.facts.map(([key, value]) => ({ key, value })),
            }
          : { ok: false, problem: p.filter.problem, facts: p.filter.facts.map(([key, value]) => ({ key, value })) },
        source: p.source,
        eligible: p.eligible,
        offerError: p.offerError,
        passedOver: p.passedOver,
        whyNothingRuns: whyJson(p.whyNothingRuns ?? null, all),
        dependenciesUnread: p.dependenciesUnread,
        runnable: p.runnable.map((r) => ({
          ...rowJson(r),
          newAttempts: r.newAttempts,
          held: r.held,
          arm: r.arm,
        })),
        byState,
        waiting: p.known
          .filter((t) => t.wait !== null)
          .map((t) => ({
            taskId: t.taskId,
            ref: t.ref,
            reason: t.wait!.reason,
            line: t.wait!.line,
            needs: t.wait!.needs,
            asked: t.wait!.reason === 'OwnQuestion',
            detail: t.wait!.detail,
            recommendation: t.wait!.recommendation,
            raw: t.wait!.raw,
          })),
      }
    }),
  }
}

/** Reads and prints the text form — what the tests that drive the command with a `log` use. */
export const status = (
  options: StatusOptions = {},
  log = console.log,
  reading: StatusReading = {},
): Effect.Effect<number, unknown> =>
  Effect.gen(function* () {
    const report = yield* readStatus(options, reading)
    for (const line of renderStatus(report, { all: options.all, columns: process.stdout.columns })) log(line)
    const hint = yield* Effect.suspend(reading.restartHint ?? (() => restartHintOfBeacon()))
    if (hint !== null) log(`\n${restartHintSentence(hint)}`)
    return 0
  })
