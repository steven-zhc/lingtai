/**
 * `lingtai pr [<project>]` and `lingtai pr submit [<project>]` (0130 §5).
 *
 * The read says what the draft holds and where the open PR is. Submit is a request the daemon serves: it is refused
 * synchronously where `requestSubmit` says so (`solo`, `open-pr`), and otherwise appends and **waits as `approve`
 * does** — *in progress* once `PrInProgress` lands within a minute, the serve's own refusal if it came, and where
 * nothing conducts, the sentence that says when it will be served.
 */
import { execFileSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, resolve } from 'node:path'

import { describePr, inProgressStepNames, prHostOf } from '@lingtai/conductor'
import { currentRecipeEffect } from '@lingtai/conductor/projects'
import { conductorLockHolder } from '@lingtai/daemon'
import {
  type PrState,
  attemptReducer,
  catchUpOwed,
  catchUpWaits,
  countsAsWaiting,
  isOpen,
  fixingOf,
  mergeCommands,
  NOT_FIXING,
  openAmong,
  prName,
  prStepRows,
  prWaitOf,
  runStepOf,
  ticketReducer,
  ticketStream,
  unknownLine,
} from '@lingtai/domain'
import { paint } from '@lingtai/env/colour'
import { eventStore, log, readThroughSnapshot } from '@lingtai/event-store'
import type { EventStore } from '@lingtai/event-store/store'
import {
  type PrDraftTicket,
  type PrFixReads,
  type PrRequestAnswer,
  editPrSummary,
  grantPrRounds,
  listPrs,
  loadProjectsEffect,
  openPr,
  prByAddress,
  readPr,
  readPrFixes,
  readDraftTickets,
  requestPrBack,
  requestPrRetry,
  requestPrSubmit,
} from '@lingtai/project'
import { readTasksEffect } from '@lingtai/projector'
import { type Recipe, ceilingOf, modeOf, prDestinationOf } from '@lingtai/recipe'
import { remoteOf } from '@lingtai/recipe/settings'
import { mirrorPathFor } from '@lingtai/repo'
import { Effect } from 'effect'

import { heading, keyValues, renderNextColon, section, symbol, table } from './output.ts'
import { livePrPorts } from './pr-ports.ts'
import { type Answered, type Verdict, refusal } from './verdict.ts'

/** The CI verdict as a value for the `ci` key, and the rows of the `Checks` section: failing checks, skipped ones, artifacts. */
export function ciView(pr: PrState): { value: string; rows: string[][] } | null {
  if (pr.ciSkipped !== null && pr.checks === null) return { value: `none: ${pr.ciSkipped.why}`, rows: [] }
  const read = pr.checks
  if (read === null) return null
  const passing = new Set(['success', 'neutral', 'skipped'])
  // The recorded verdict decides, never today's recipe: the same event reads the same however `pr.ci.required` is edited.
  // Only what the verdict counted and found failing: a queued or running check the recipe excludes is observed, not failed.
  const flagged = read.checks.some((c) => c.failing === true)
  const failing =
    read.verdict === 'green'
      ? []
      : read.checks.filter((c) =>
          flagged ? c.failing === true : !passing.has(c.state) && !['queued', 'running'].includes(c.state),
        )
  const skipped = read.checks.filter((c) => c.state === 'skipped')
  const total = read.checks.length
  const green = read.checks.filter((c) => passing.has(c.state)).length
  const value =
    read.verdict === 'green'
      ? `${symbol.pass()} green · ${green}/${total} checks passing`
      : `${symbol.fail()} ${failing.map((c) => c.name).join(', ')} · ${green} of ${total} green`
  return {
    value,
    rows: [
      ...skipped.map((c) => [c.name, 'skipped', '']),
      ...failing.map((c) => [c.name, 'failing', c.url]),
      ...read.checks.flatMap((c) => (c.artifacts ?? []).map((a) => [c.name, a.kind, a.url])),
    ],
  }
}

/** How long a Submit waits for the freeze before it says what it is waiting on. */
export const SUBMIT_WAIT_MS = 60_000
const POLL_MS = 500

export interface PrWorld {
  readonly store: EventStore
  recipe(project: string): Effect.Effect<Recipe, Error>
  /** The PR's generated description — what a person opens by hand where Lingtai does not follow the remote. */
  describe(project: string, n: number): Effect.Effect<{ title: string; body: string }, Error>
  /** The pr-fix reads, as `readPrFixes` takes them: no `listing`, so a ticket nobody has claimed is not named. */
  readonly prFixes: PrFixReads
  /** `conductorLockHolder`: who conducts, null for nobody. */
  holder(): Promise<string | null>
  now(): number
  sleep(ms: number): Promise<void>
}

const failed = (err: unknown): Error => (err instanceof Error ? err : new Error(String(err)))

/** The board's window: a pr-fix that ended is still the projection's answer for its issue. */
const ALL_TIME_DAYS = 36_500

/** The pr-fix reads over the log's snapshots — Effects only, and no listing: the CLI asks no ticket source. */
const livePrFixReads = (): PrFixReads => ({
  tasks: (project) => readTasksEffect({ project, retentionDays: ALL_TIME_DAYS }).pipe(Effect.mapError(failed)),
  claim: (project, issue) =>
    readThroughSnapshot(eventStore, ticketReducer, ticketStream(project, issue), 'all', {
      snapshots: log.snapshots,
    }).pipe(
      Effect.mapError(failed),
      Effect.map((t) => ({ cutFromPr: t.cutFrom?.pr ?? null, claimedAt: t.claims[0]?.at.toISOString() ?? null })),
    ),
  // The board's own wording of the step (`runStepOf`): `running` while the agent is the live phase, `running · implement` once the step is.
  step: (runId) =>
    readThroughSnapshot(eventStore, attemptReducer, runId, 'all', { snapshots: log.snapshots }).pipe(
      Effect.map(runStepOf),
      Effect.orElseSucceed(() => null),
    ),
})

export function livePrWorld(): PrWorld {
  const ports = livePrPorts(eventStore, () => {})
  return {
    store: eventStore,
    recipe: ports.recipe,
    describe: (project, n) => describePr(ports, project, n),
    prFixes: livePrFixReads(),
    holder: () => conductorLockHolder(),
    now: Date.now,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  }
}

const solo = (project: string, recipe: Recipe): string =>
  `${project} lands on ${recipe.branch.main} itself; there is no PR`

/** What `lingtai pr` reads. */
export interface PrReport {
  readonly code: number
  readonly lines: readonly string[]
  readonly json: Record<string, unknown>
}

/** The view of a waiting PR, as `lingtai pr` and the PR page both read it. A local project's checkout is `repo.remote`, a path. */
const localCheckout = (recipe: Recipe): string | null => {
  const where = prDestinationOf(recipe)
  return where.kind === 'local' ? where.checkout : null
}

const waitViewOf = (state: PrState, project: string, recipe: Recipe) =>
  prWaitOf(state, {
    project,
    checkout: localCheckout(recipe),
    local: localCheckout(recipe) !== null,
    conflictResolutions: ceilingOf(recipe).attempt.conflictResolutions,
  })

/** The catch-up cell of the earlier-PRs table: a wait on a person is the amber `●`. */
const catchUpCell = (state: PrState): string =>
  `${catchUpWaits(state) ? `${symbol.signal()} ` : ''}${catchUpLine(state)}`

const orUnknown = <A>(value: A | null, show: (a: A) => string): string => (value === null ? 'unknown' : show(value))

/** The draft and the open PR, read from the log. Solo is refused by name; a failed read fails. */
export const prReport = (
  project: string,
  world: PrWorld,
  options: { columns?: number | undefined } = {},
): Effect.Effect<PrReport, Error> =>
  Effect.gen(function* () {
    const recipe = yield* world.recipe(project)
    if (modeOf(recipe) !== 'team') {
      const detail = solo(project, recipe)
      return { code: 1, lines: [detail], json: { outcome: 'refused', reason: 'solo', detail } }
    }
    const codeHost = prHostOf(recipe)
    const prs = yield* listPrs(project, world.store)
    const latest = prs[prs.length - 1] ?? null
    const open = openAmong(prs)
    const draft: readonly PrDraftTicket[] = yield* readDraftTickets(project, world.store)

    let description: { title: string; body: string } | null = null
    // Every table is drawn inside a section, which indents it two columns: the width it may take is the terminal's less those.
    const columns = options.columns === undefined ? undefined : Math.max(0, options.columns - 2)
    const blocks: string[][] = []
    const where = recipe.branch.personal ?? recipe.branch.main
    blocks.push(
      section(
        draft.length === 0 ? 'Next PR' : `Next PR  ${draft.length} ticket(s) landed on ${where}`,
        draft.length === 0
          ? [`nothing has landed on ${where} that a PR does not hold`]
          : table(
              ['ID', 'TITLE', 'COMMIT'],
              draft.map((t) => [paint.muted(`#${t.ticket}`), t.title, paint.muted((t.mergeCommit ?? '').slice(0, 7))]),
              { columns },
            ),
      ).split('\n'),
    )
    const ended = latest !== null && (latest.status === 'merged' || latest.status === 'closed') ? latest : null
    const earlier: string[][] = []
    // The first wait the Earlier PRs table shows: its command is the closing `next:`, before any later PR's.
    let earlierNext: string | null = null
    const catchUpNext = (state: PrState): void => {
      if (earlierNext === null && catchUpWaits(state))
        earlierNext = `lingtai pr retry ${project} --pr ${state.host?.number ?? state.n}`
    }
    if (ended !== null && ended.n !== null && ended.ended !== null) {
      const by = ended.ended.how === null ? '' : ended.ended.how === 'host' ? ' as the host reports' : ' by git'
      earlier.push([
        prName(ended, codeHost),
        `${ended.status}${by}`,
        ended.status === 'merged' ? catchUpCell(ended) : '',
        paint.muted(ended.ended.at.toISOString()),
      ])
      if (ended.status === 'merged') catchUpNext(ended)
    }
    // An older merged PR whose catch-up is still owed or waiting is not hidden by a newer PR (#1371): each is named as `prName` names it.
    for (const older of prs) {
      if (older === latest || older.n === null || older.status !== 'merged') continue
      if (catchUpOwed(older) || catchUpWaits(older)) {
        earlier.push([
          prName(older, codeHost),
          'merged',
          catchUpCell(older),
          older.ended === null ? '' : paint.muted(older.ended.at.toISOString()),
        ])
        catchUpNext(older)
      }
    }
    if (earlier.length > 0)
      blocks.push(section('Earlier PRs', table(['PR', 'STATUS', 'CATCH-UP', 'AT'], earlier, { columns })).split('\n'))
    // The board's `fixesFor` guard: only a waiting or in-review PR can be fixed, so nothing else is read.
    const fixing =
      open !== null && (open.status === 'waiting' || open.status === 'in-review')
        ? fixingOf(open, yield* readPrFixes(project, open, { listing: false }, world.prFixes))
        : null
    let next: string | null = null
    if (open !== null && open.n !== null) {
      const view = waitViewOf(open, project, recipe)
      // A wait that is only a pr-fix waiting on the person says so (`countsAsWaiting` holds: `waitsOn` is never set while it moves to In progress).
      const fixingWaits = open.status === 'waiting' && fixing !== null && fixing.waitsOn !== null
      // `waiting` is stored state: it is a wait on a person only by the domain's rule. A red CI with a pr-fix in flight is in progress.
      const waitsOnYou = countsAsWaiting(open, fixing ?? NOT_FIXING)
      const status = fixingWaits ? `fixing #${fixing.waitsOn?.issue} waits on you` : open.status
      const ci = ciView(open)
      const facts: [string, string][] = [
        ['status', `${waitsOnYou ? `${symbol.signal()} ` : ''}${status}`],
        ...(open.prBranch === null ? [] : [['branch', open.prBranch] as [string, string]]),
        ...(open.host === null ? [] : [['url', open.host.url] as [string, string]]),
        ...(ci === null ? [] : [['ci', ci.value] as [string, string]]),
      ]
      const commands: { title: string; lines: string[] }[] = []
      const conflict: string[][] = []
      let conflictUnknown: [string, string][] = []
      if (view !== null) {
        const since = view.since === null ? [] : [['since', paint.muted(view.since.toISOString())] as [string, string]]
        if (view.kind === 'plain') {
          facts.push(...since, ['reason', `${view.step}: ${view.reason}`], ['detail', view.detail])
          if (view.commands.length > 0) commands.push({ title: 'To go on', lines: [...view.commands] })
          next = view.commands[0] ?? null
        } else {
          const outside = view.merging === 'outside' || view.reason.startsWith('outside-')
          const rounds =
            view.roundsUsed === null || view.roundsAllowed === null
              ? 'unknown'
              : `${view.roundsUsed} of ${view.roundsAllowed} spent`
          facts.push(
            ...since,
            ['reason', `${outside ? 'outside' : 'sync'}: ${view.reason}`],
            ['detail', view.detail.split('\n')[0] ?? ''],
            [outside ? 'others pushed' : 'main moved', `${orUnknown(view.mainAhead, String)} commit(s)`],
            ['conflicts', orUnknown(view.paths, (p) => p.join(', '))],
            ['rounds', rounds],
            ...(view.lastRefusal === null
              ? []
              : [['last refusal', `${view.lastRefusal.step}: ${view.lastRefusal.said}`] as [string, string]]),
          )
          if (view.ours === null) conflictUnknown.push(['ours', 'unknown'])
          else
            conflict.push(
              ...view.ours.map((o) => [
                'ours',
                paint.muted(o.mergeCommit.slice(0, 7)),
                `${paint.muted(`#${o.issue}`)} ${o.title}`,
              ]),
            )
          if (view.theirs === null) conflictUnknown.push(['theirs', 'unknown'])
          else
            conflict.push(
              ...view.theirs.map((t) => ['theirs', paint.muted(t.sha.slice(0, 7)), `${t.author}: ${t.subject}`]),
            )
          const offersRounds =
            (view.reason === 'sync-conflict' || view.reason === 'outside-conflict' || view.reason === 'outside-red') &&
            view.commit !== null
          if (offersRounds)
            commands.push({ title: 'Give the agent 3 more rounds', lines: [`lingtai pr rounds ${project}`] })
          commands.push({ title: 'Or resolve it by hand', lines: [...view.commands] })
          next = offersRounds ? `lingtai pr rounds ${project}` : (view.commands[0] ?? null)
        }
      }
      // A fixing wait's command is the ticket's (approve or answer), not one this file can name.
      if (fixingWaits || (open.status === 'waiting' && !waitsOnYou)) next = null
      const steps = prStepRows(inProgressStepNames(), open).map((row) => [
        row.step,
        row.status === 'done'
          ? `${symbol.pass()} done`
          : row.status === 'waiting'
            ? `${waitsOnYou ? `${symbol.signal()} ` : ''}waiting`
            : row.status,
        row.headSha === null ? '' : paint.muted(row.headSha.slice(0, 7)),
      ])
      blocks.push(
        section(prName(open, codeHost), [
          ...keyValues(facts),
          ...(steps.length === 0 ? [] : ['', ...table(['STEP', 'STATE', 'HEAD'], steps, { columns })]),
        ]).split('\n'),
      )
      if (ci !== null && ci.rows.length > 0)
        blocks.push(section('Checks', table(['CHECK', 'STATE', 'LINK'], ci.rows, { columns })).split('\n'))
      if (fixing !== null && (fixing.tickets.length > 0 || fixing.unknown !== null))
        blocks.push(
          section('Fixing', [
            ...(fixing.tickets.length === 0
              ? []
              : table(
                  ['ID', 'TITLE', 'STATE'],
                  fixing.tickets.map((t) => [
                    paint.muted(`#${t.issue}`),
                    t.title,
                    `${t.waitsOnYou ? `${symbol.signal()} ` : ''}${t.word}`,
                  ]),
                  { columns },
                )),
            ...(fixing.unknown === null ? [] : [unknownLine(fixing.unknown)]),
          ]).split('\n'),
        )
      if (conflict.length > 0 || conflictUnknown.length > 0)
        blocks.push(
          section('Conflict', [
            ...(conflict.length === 0 ? [] : table(['SIDE', 'COMMIT', 'WHAT'], conflict, { columns })),
            ...keyValues(conflictUnknown),
          ]).split('\n'),
        )
      for (const c of commands)
        if (c.lines.length > 0)
          blocks.push(
            section(
              c.title,
              c.lines.map((l) => paint.accent(l)),
            ).split('\n'),
          )
      // On a remote Lingtai does not follow, the person opens the PR by hand: the description is theirs to paste.
      const checkout = localCheckout(recipe)
      if (open.status === 'in-review' && prHostOf(recipe) === 'none' && checkout !== null) {
        // A local project: the PR is a branch in the checkout. There is no pull request to paste a description into.
        const merge = mergeCommands(open, checkout)
        blocks.push(
          section(
            `${open.prBranch ?? 'the branch'} is pushed into ${checkout}; merge it into ${open.main ?? 'main'} there (Lingtai sees the merge)`,
            merge.map((c) => paint.accent(c)),
          ).split('\n'),
        )
        next = merge[0] ?? null
      } else if (open.status === 'in-review' && prHostOf(recipe) === 'none') {
        const described = yield* world.describe(project, open.n)
        blocks.push([
          heading(`${open.prBranch ?? 'the branch'} is pushed; open the pull request by hand with`),
          heading(described.title),
          described.body,
        ])
        description = described
      }
    }
    const lines: string[] = [heading(project)]
    for (const block of blocks) lines.push('', ...block)
    // The closing command is the first wait displayed: an earlier PR's catch-up comes before the open PR.
    const closing = earlierNext ?? next
    if (closing !== null) lines.push('', renderNextColon(closing))
    return {
      code: 0,
      lines,
      json: {
        project,
        ended:
          ended === null || ended.ended === null
            ? null
            : {
                n: ended.n,
                name: prName(ended, codeHost),
                status: ended.status,
                how: ended.ended.how,
                host: ended.host,
                at: ended.ended.at.toISOString(),
              },
        draft: draft.map((t) => ({ ticket: t.ticket, title: t.title, mergeCommit: t.mergeCommit })),
        pr:
          open === null
            ? null
            : {
                n: open.n,
                name: prName(open, codeHost),
                status: open.status,
                prBranch: open.prBranch,
                frozenSha: open.frozenSha,
                wait: open.wait,
                waitView: waitViewOf(open, project, recipe),
                host: open.host,
                description,
                steps: prStepRows(inProgressStepNames(), open),
                fixing: (fixing?.tickets ?? []).map((t) => ({
                  issue: t.issue,
                  title: t.title,
                  word: t.word,
                  waitsOnYou: t.waitsOnYou,
                })),
                fixingUnknown: fixing?.unknown ?? null,
              },
      },
    }
  })

/** Submit: refused `solo` / `open-pr` before anything is appended; otherwise appended, and followed to its freeze. */
export const prSubmitVerdict = (
  project: string,
  by: string,
  world: PrWorld,
  waitMs: number = SUBMIT_WAIT_MS,
): Effect.Effect<Answered, Error> =>
  Effect.gen(function* () {
    const recipe = yield* world.recipe(project)
    const mode = modeOf(recipe)
    const subject = project
    if (mode !== 'team') return refusal(1, 'solo', solo(project, recipe), { subject })

    const asked = yield* requestPrSubmit(project, mode, prHostOf(recipe), by, world.store)
    if (asked.kind === 'refused') return refusal(1, asked.reason, asked.detail, { subject })

    const n = asked.n
    const codeHost = prHostOf(recipe)
    const until = world.now() + waitMs
    for (;;) {
      const state = yield* readPr(project, n, world.store)
      if (state !== null && state.status === 'refused' && state.refusal !== null) {
        return refusal(1, state.refusal.reason, state.refusal.detail, { subject })
      }
      if (state !== null && state.status !== 'requested') {
        return {
          code: 0,
          verdict: {
            outcome: 'accepted',
            subject,
            form: 'sentence',
            detail: `${prName(state, codeHost)} — in progress, ${state.prBranch ?? ''} frozen at ${(state.frozenSha ?? '').slice(0, 7)}`,
            extra: {
              project,
              n,
              name: prName(state, codeHost),
              status: state.status,
              prBranch: state.prBranch,
              frozenSha: state.frozenSha,
            },
          },
        } satisfies Answered
      }
      if (world.now() >= until) break
      yield* Effect.promise(() => world.sleep(POLL_MS))
    }

    const holder = yield* Effect.tryPromise({ try: () => world.holder(), catch: (e) => e as Error }).pipe(
      Effect.orElseSucceed(() => 'unknown' as string | null),
    )
    const detail =
      holder === null
        ? 'it is served when a conductor runs: lingtai start, or lingtai run'
        : holder === 'unknown'
          ? 'could not tell whether a conductor is running; lingtai doctor says'
          : `${holder} is freezing it; lingtai pr says when`
    return {
      code: 0,
      verdict: {
        outcome: 'accepted',
        subject,
        form: 'sentence',
        detail: `${prName({ host: null, n, status: 'requested', openedWithoutHost: false }, codeHost)} — ${detail}`,
        extra: { project, n, status: 'requested' },
      },
    } satisfies Answered
  })

/** What git says of a checkout: every root it is one of (a linked worktree is also its main checkout), and `origin`. */
export interface Checkout {
  roots: readonly string[]
  /** The git common directory, absolute: a Lingtai mirror when the checkout is one of its seed worktrees. */
  commonDir?: string | null
  origin: string | null
}

/** What a registered project says of where it lives. */
export interface ProjectFacts {
  project: string
  owner: string | null
  /** The recipe's `repo.remote`; a path only when it starts with `/` or `~`. */
  remote: string | null
}

/** The directory a command was run in: `INIT_CWD` when pnpm set it (it changes into Lingtai's own first), else the cwd. */
export const callerDirectory = (
  env: { readonly INIT_CWD?: string | undefined } = process.env,
  cwd: () => string = () => process.cwd(),
): string => (env.INIT_CWD !== undefined && env.INIT_CWD !== '' ? env.INIT_CWD : cwd())

/** The `owner/repo` a github.com `origin` URL names, in any of its three forms, lower-cased; null for any other host or form. */
export const originSlug = (origin: string): string | null => {
  const m =
    /^(?:https?:\/\/(?:[^/@]+@)?github\.com\/|ssh:\/\/(?:[^/@]+@)?github\.com\/|[^/@\s]+@github\.com:)([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i.exec(
      origin.trim(),
    )
  return m === null ? null : `${m[1]}/${m[2]}`.toLowerCase()
}

/** The path with its symlinks resolved; as given where it does not exist. */
const physicalPath = (path: string): string => {
  try {
    return realpathSync(path)
  } catch {
    return path
  }
}

/** The projects, out of those given, that the checkout is: by path for a local project, by `origin` for a GitHub one. */
export const matchCheckout = (
  checkout: Checkout,
  facts: readonly ProjectFacts[],
  home: string = homedir(),
  mirrorOf: (project: string) => string = (project) => mirrorPathFor(project),
  physical: (path: string) => string = physicalPath,
): string[] => {
  const slug = checkout.origin === null ? null : originSlug(checkout.origin)
  // Git reports physical paths; a registered remote or Lingtai's home may go through a symlink. Compare identities.
  const strip = (p: string): string => physical(p.length > 1 ? p.replace(/\/+$/, '') : p)
  const roots = checkout.roots.map(strip)
  const common = checkout.commonDir === undefined || checkout.commonDir === null ? null : strip(checkout.commonDir)
  return facts.flatMap((f) => {
    // A seed worktree is cut from Lingtai's own mirror of the project, so its common directory is that mirror.
    if (common !== null && common === strip(mirrorOf(f.project))) return [f.project]
    const remote = f.remote
    if (remote !== null && (remote.startsWith('/') || remote.startsWith('~'))) {
      const path = strip(remote.startsWith('~') ? home + remote.slice(1) : remote)
      return roots.includes(path) ? [f.project] : []
    }
    return slug !== null && f.owner !== null && slug === `${f.owner}/${f.project}`.toLowerCase() ? [f.project] : []
  })
}

/** What a command's project is chosen from: the names registered, and which of them the caller's checkout is. */
export interface ProjectPorts {
  registered: () => Effect.Effect<readonly string[], Error>
  /** Of the names given, those matching the caller's checkout. It never fails: not in a checkout is no match. */
  here: (names: readonly string[]) => Effect.Effect<readonly string[]>
}

/** The project a command is about: the one named, else the checkout it is run in, else the only one registered. Anything else is a refusal by name. */
export const chooseProject = (
  given: string | undefined,
  ports: ProjectPorts,
  command = 'pr',
): Effect.Effect<{ project: string } | { refused: Answered }, Error> =>
  Effect.gen(function* () {
    if (given !== undefined) return { project: given }
    const projects = yield* ports.registered()
    if (projects.length <= 1) {
      if (projects.length === 1) return { project: projects[0]! }
      return { refused: refusal(2, 'usage', 'no project is registered — run lingtai add <owner>/<repo>') }
    }
    const matched = yield* ports.here(projects)
    if (matched.length === 1) return { project: matched[0]! }
    return {
      refused: refusal(
        2,
        'usage',
        `name the project: lingtai ${command} <project> (${(matched.length > 1 ? matched : projects).join(', ')})`,
      ),
    }
  })

/** The registered projects' names. */
export const registeredProjects = (): Effect.Effect<readonly string[], Error> =>
  livePrPorts(eventStore, () => {}).projects()

const git = (dir: string, args: string[]) =>
  Effect.try({
    try: () => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(),
    catch: (e) => e,
  })

/** The caller's checkout, or null outside one or where git fails. */
const checkoutOf = (dir: string): Effect.Effect<Checkout | null> =>
  Effect.gen(function* () {
    const top = yield* git(dir, ['rev-parse', '--show-toplevel'])
    const common = yield* git(dir, ['rev-parse', '--git-common-dir']).pipe(Effect.orElseSucceed(() => null))
    const origin = yield* git(dir, ['remote', 'get-url', 'origin']).pipe(Effect.orElseSucceed(() => null))
    const commonDir = common === null ? null : resolve(dir, common)
    return { roots: [top, ...(commonDir === null ? [] : [dirname(commonDir)])], commonDir, origin }
  }).pipe(Effect.orElseSucceed(() => null))

/** The live ports: the log's projects, and the checkout `callerDirectory()` is in. */
export const projectPorts: ProjectPorts = {
  registered: registeredProjects,
  here: (names) =>
    Effect.gen(function* () {
      const checkout = yield* checkoutOf(callerDirectory())
      if (checkout === null) return []
      const states = yield* loadProjectsEffect()
      const facts = yield* Effect.forEach(
        states.filter((s) => s.project !== null && names.includes(s.project)),
        (state) =>
          currentRecipeEffect(state).pipe(
            Effect.map((r) => remoteOf(r.recipe)),
            Effect.orElseSucceed(() => null),
            Effect.map((remote): ProjectFacts => ({ project: state.project!, owner: state.owner, remote })),
          ),
      )
      return matchCheckout(checkout, facts)
    }).pipe(Effect.orElseSucceed((): readonly string[] => [])),
}

type Ask = 'retry' | 'rounds' | 'back'

/** The catch-up of the personal branch with `main` after a merge (#1371): what it came to, or what it is owed. */
export const catchUpLine = (state: PrState): string => {
  const was = state.catchUp
  const personal = state.branch ?? 'the personal branch'
  if (was === null) return 'catch-up owed'
  if (was.outcome === 'caught-up') {
    return was.mergeCommit === null
      ? `already had ${was.mainSha.slice(0, 7)}`
      : `caught up ${personal} with ${state.main ?? 'main'} at ${was.mainSha.slice(0, 7)}`
  }
  // A grant or a retry released the wait: the failure is the history of an attempt now being made, not a state.
  if (was.released) return 'catch-up released; being tried again'
  return was.why === 'conflict' || was.why === 'red' || was.why === 'lost-push'
    ? `catch-up waiting: ${was.why}`
    : 'catch-up owed'
}

/** The sentence for a request nobody has answered in time: who is conducting. */
const unanswered = (holder: string | null, what: string): string =>
  holder === null
    ? `it is served when a conductor runs: lingtai start, or lingtai run`
    : holder === 'unknown'
      ? 'could not tell whether a conductor is running; lingtai doctor says'
      : `${holder} is ${what}; lingtai pr says when`

/**
 * `lingtai pr retry`, `lingtai pr rounds` and `lingtai pr back` (#1314): each is a request on the PR's stream, refused
 * synchronously where the pure transition says so (`@lingtai/project`'s appends — the CLI never writes the event itself),
 * and otherwise waited for as Submit is: the conductor's answer is the first thing on the PR that clears the request.
 */
export const prRequestVerdict = (
  ask: Ask,
  project: string,
  by: string,
  world: PrWorld,
  waitMs: number = SUBMIT_WAIT_MS,
  /** `--pr <n>`: the PR the request is about; absent is the open one, else the latest merged PR waiting on its catch-up. */
  target: number | null = null,
): Effect.Effect<Answered, Error> =>
  Effect.gen(function* () {
    const recipe = yield* world.recipe(project)
    const mode = modeOf(recipe)
    if (mode !== 'team') return refusal(1, 'solo', solo(project, recipe), { subject: project })
    const codeHost = prHostOf(recipe)
    const prs = yield* listPrs(project, world.store)
    const askable = (pr: PrState): boolean => pr.n !== null && (isOpen(pr) || catchUpWaits(pr))
    // `--pr <number>` is the number a person sees: the host's, else `n` (ADR 0131 §10). A failed lookup is the error.
    let alsoMeant: PrState | null = null
    let latest: PrState | null
    if (target !== null) {
      const address = yield* prByAddress(project, String(target), world.store)
      latest = address.kind === 'pr' ? (prs.find((pr) => pr.n === address.n) ?? null) : null
      if (address.kind === 'pr' && address.alsoN !== undefined) {
        alsoMeant = prs.find((pr) => pr.n === address.alsoN) ?? null
      }
      if (latest === null) {
        return refusal(1, 'no-pr', `${project} has no PR ${codeHost === 'github' ? '#' : ''}${target}`, {
          subject: project,
        })
      }
      if (latest.n === null || !askable(latest)) {
        return refusal(1, 'no-pr', `${prName(latest, codeHost)} is ${latest.status}; there is nothing to ${ask}`, {
          subject: project,
        })
      }
    } else {
      latest = openAmong(prs) ?? prs.findLast((pr) => catchUpWaits(pr)) ?? prs[prs.length - 1] ?? null
      if (latest === null || latest.n === null || !askable(latest)) {
        return refusal(1, 'no-pr', `${project} has no PR open`, { subject: project })
      }
    }
    const n = latest.n
    const name = prName(latest, codeHost)
    const subject = `${project} ${name}`
    // The number used to mean another PR: one line, so a script written for the old meaning is not misled silently.
    const also = alsoMeant === null ? '' : ` (\`--pr ${target}\` used to mean ${prName(alsoMeant, codeHost)})`
    const alsoExtra =
      alsoMeant === null || alsoMeant.n === null
        ? {}
        : { alsoMeant: { n: alsoMeant.n, name: prName(alsoMeant, codeHost) } }
    const ref = { project, n, mode, codeHost: prHostOf(recipe) }
    const conflict = latest.wait?.conflict ?? null
    const rounds0 = latest.rounds.length
    const asked: PrRequestAnswer =
      ask === 'retry'
        ? yield* requestPrRetry(ref, { by }, world.store)
        : ask === 'back'
          ? yield* requestPrBack(ref, { by }, world.store)
          : yield* grantPrRounds(
              ref,
              {
                by,
                merging: latest.status === 'merged' ? 'back' : (conflict?.merging ?? 'main'),
                commit: latest.status === 'merged' ? (latest.catchUp?.mainSha ?? '') : (conflict?.commit ?? ''),
              },
              world.store,
            )
    if (asked.kind === 'refused') return refusal(1, 'refused', `${asked.detail}${also}`, { subject, extra: alsoExtra })

    const accepted = (detail: string, status: string | null): Answered => ({
      code: 0,
      verdict: {
        outcome: 'accepted',
        subject,
        form: 'sentence',
        detail: `${detail}${also}`,
        extra: { project, n, name, status, ...alsoExtra },
      },
    })
    const until = world.now() + waitMs
    for (;;) {
      const state = yield* readPr(project, n, world.store)
      if (state !== null) {
        if (ask === 'back' && state.status === 'merged') {
          return refusal(1, 'merged', 'the host had merged it: recorded as merged, not taken back', { subject })
        }
        if (ask === 'back' && state.status === 'closed') {
          return accepted('closed; its tickets are back in Draft, still on the personal branch', state.status)
        }
        if (latest.status === 'merged' && state.status === 'merged') {
          // A merged PR's request is served by the catch-up alone, and it is answered by what the catch-up came to: a round
          // that started, or a record that is no longer the failure the request released. The open PR's rules below read a
          // status and a pending that mean nothing here.
          const was = state.catchUp
          // Only while the record is still the released one: a failure recorded since is the current answer, not the round.
          if (ask === 'rounds' && state.rounds.length > rounds0 && (was === null || was.released)) {
            return accepted('three more rounds given; the agent is resolving', state.status)
          }
          if (was !== null && !was.released) {
            return catchUpWaits(state)
              ? refusal(1, was.why ?? 'catch-up', catchUpLine(state), { subject })
              : accepted(catchUpLine(state), state.status)
          }
        } else if (ask === 'rounds' && (state.rounds.length > rounds0 || state.status !== 'in-progress')) {
          return state.status === 'waiting' && state.wait !== null
            ? accepted(`the agent went again; the PR waits at ${state.wait.step} (${state.wait.reason})`, state.status)
            : accepted('three more rounds given; the agent is resolving', state.status)
        } else if (ask === 'retry' && state.pending === null) {
          if (state.status === 'waiting' && state.wait !== null) {
            return refusal(1, state.wait.reason, state.wait.detail, { subject })
          }
          return accepted('checking again — in progress', state.status)
        }
      }
      if (world.now() >= until) break
      yield* Effect.promise(() => world.sleep(POLL_MS))
    }
    const holder = yield* Effect.tryPromise({ try: () => world.holder(), catch: (e) => e as Error }).pipe(
      Effect.orElseSucceed(() => 'unknown' as string | null),
    )
    return accepted(
      unanswered(holder, ask === 'back' ? 'taking it back' : ask === 'retry' ? 'checking it' : 'resolving it'),
      latest.status === 'merged' ? 'merged' : 'waiting',
    )
  })

/**
 * `lingtai pr summary [<project>] [--file <path>]` (#1318): without `--file` the open PR's summary is printed; with it the
 * file's text replaces the summary — a request on the PR's stream, refused by name where the pure transition says so (a PR
 * merged or closed has nothing open to push to) — and the verdict waits, as Submit does, for the daemon's push: the first
 * `PrDescriptionPushed` after the edit. On a remote that is not GitHub nothing is pushed and the new description is printed.
 */
export const prSummaryVerdict = (
  project: string,
  by: string,
  file: string | null,
  world: PrWorld,
  waitMs: number = SUBMIT_WAIT_MS,
): Effect.Effect<Answered, Error> =>
  Effect.gen(function* () {
    const recipe = yield* world.recipe(project)
    const mode = modeOf(recipe)
    if (mode !== 'team') return refusal(1, 'solo', solo(project, recipe), { subject: project })
    const latest = yield* openPr(project, world.store)
    if (latest === null || latest.n === null)
      return refusal(1, 'no-pr', `${project} has no PR open`, { subject: project })
    const n = latest.n
    const subject = `${project} ${prName(latest, prHostOf(recipe))}`
    const said = (detail: string, extra: Record<string, unknown> = {}, block?: Verdict['block']): Answered => ({
      code: 0,
      verdict: {
        outcome: 'accepted',
        subject,
        form: 'sentence',
        detail,
        ...(block === undefined ? {} : { block }),
        extra: { project, n, ...extra },
      },
    })
    if (file === null) {
      const text = latest.summary?.text ?? null
      return said(
        text === null ? 'no summary has been written yet' : text,
        { summary: text },
        text === null
          ? undefined
          : {
              said: "the open PR's summary",
              heading: 'Summary',
              text,
            },
      )
    }
    const text = yield* Effect.tryPromise({ try: () => readFile(file, 'utf8'), catch: (e) => e as Error })
    // The boundary is taken before the edit is submitted: a daemon that pushes at once has acknowledged after it.
    const after = (yield* readPr(project, n, world.store))?.version ?? 0
    const asked = yield* editPrSummary(
      { project, n, mode, codeHost: prHostOf(recipe) },
      { by, summary: text },
      world.store,
    )
    if (asked.kind === 'refused') return refusal(1, 'refused', asked.detail, { subject })
    // A remote that is not GitHub has nowhere to push: the description is printed for the person to put where it goes.
    if (prHostOf(recipe) === 'none') {
      const described = yield* world.describe(project, n)
      return said(
        `summary replaced; the description is\n\n# ${described.title}\n\n${described.body}`,
        { pushed: false },
        { said: 'summary replaced; the description is below', heading: described.title, text: described.body },
      )
    }
    const until = world.now() + waitMs
    for (;;) {
      const state = yield* readPr(project, n, world.store)
      if (state !== null && !isOpen(state)) {
        return refusal(
          1,
          'ended',
          `${subject} is ${state.status}; the summary was recorded but nothing is open to push to`,
          {
            subject,
          },
        )
      }
      // The push the edit asked for: a `PrDescriptionPushed` after it clears what was owed.
      if (state !== null && state.version > after && !state.descriptionOwed) {
        return said('summary replaced and pushed to GitHub', { pushed: true })
      }
      if (world.now() >= until) break
      yield* Effect.promise(() => world.sleep(POLL_MS))
    }
    const holder = yield* Effect.tryPromise({ try: () => world.holder(), catch: (e) => e as Error }).pipe(
      Effect.orElseSucceed(() => 'unknown' as string | null),
    )
    return said(unanswered(holder, 'pushing it'), { pushed: false })
  })
