import { userInfo } from 'node:os'

/**
 * `lingtai backlog` — the minor findings passing gates raised, and the two
 * decisions a person makes about each (`#137`,
 * [0038](../../../doc/decisions-archive/0038-a-finding-buys-an-agent-before-it-buys-your-attention.md)
 * §5).
 *
 * The board has the same page. This exists because **#129** and **#130** are
 * one complaint — a decision that can only be made in a browser is half a
 * decision — and both doors call the same `acceptFinding` and `declineFinding`.
 *
 * **One key per command.** There is no `accept --all`, and no filter that
 * accepts what it matches: a batch accept that means *all of them* is the rule
 * 0038 refused to write, typed at a terminal instead.
 */
import { HOLD_LABEL, acceptFindingEffect, declineFindingEffect, githubTicketStore, prHostOf } from '@lingtai/conductor'
import { projectClientEffect } from '@lingtai/conductor/filter'
import { prName } from '@lingtai/domain'
import { hasGitHubAuth } from '@lingtai/env'
import { paint } from '@lingtai/env/colour'
import { eventStore } from '@lingtai/event-store'
import { listPrs, readProjectEffect } from '@lingtai/project'
import { type BacklogEntry, readBacklogEffect, readLagEffect, readTasksEffect, subjectOf } from '@lingtai/projector'
import { kindsOf } from '@lingtai/recipe/settings'
import { Cause, Effect } from 'effect'

import { noteConductor } from './conductor-note.ts'
import { type Thing, section, symbol, things } from './output.ts'
import { livePrPorts } from './pr-ports.ts'

const USAGE = `lingtai backlog [project] [--all]
lingtai backlog accept <project> <key> --kind <kind> [--unheld]
lingtai backlog accept <project> <key>     open the issue of one already accepted
lingtai backlog decline <project> <key> --reason <why>`

/** The hold an accepted ticket carries unless the person says otherwise. */

/**
 * Flags whose value is prose. `--reason style only` is one reason, not a reason
 * and a stray word — which would otherwise be refused as a list of keys.
 */
const PROSE = new Set(['reason'])

/** Exported for the test. */
export function split(args: string[]): { positional: string[]; flags: Record<string, string> } {
  const positional: string[] = []
  const flags: Record<string, string> = {}
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (!a.startsWith('--')) {
      positional.push(a)
      continue
    }
    if (PROSE.has(a.slice(2))) {
      const words: string[] = []
      while (i + 1 < args.length && !args[i + 1]!.startsWith('--')) words.push(args[++i]!)
      flags[a.slice(2)] = words.join(' ')
      continue
    }
    const next = args[i + 1]
    if (next === undefined || next.startsWith('--')) flags[a.slice(2)] = ''
    else {
      flags[a.slice(2)] = next
      i++
    }
  }
  return { positional, flags }
}

function oneLine(text: string, n = 120): string {
  const said = text.replace(/\s+/g, ' ').trim()
  return said.length > n ? `${said.slice(0, n - 1)}…` : said
}

/**
 * One entry, as a listing shows it. Exported for the test.
 *
 * `title` is what the board calls the ticket this finding was raised against.
 * The backlog does not hold it — a `FindingRaised` names the issue by number —
 * so it is passed in from `task_view`, and `null` when no card answers for it.
 * A bare `#49` in a listing is a lookup and not a fact (#258), so without a
 * title the line says what the number *is* instead of standing it on its own.
 *
 * `prName` is what a person calls the PR a resolution finding was raised on (ADR 0131 §10), read by the listing and
 * passed in for the same reason; `null` is a stream the log no longer holds, said so and never named by Lingtai's `n`.
 */
export function describeEntry(e: BacklogEntry, title: string | null = null, prNamed: string | null = null): Thing {
  const where = e.line === null ? e.file : `${e.file}:${e.line}`
  const subject = subjectOf(e)
  const ticket =
    subject.kind === 'pr'
      ? `raised resolving ${prNamed ?? `a PR of ${e.project} that the log no longer holds`}'s merge with main`
      : subject.kind === 'unknown'
        ? 'unknown subject'
        : title === null
          ? `raised while working ${paint.muted(`#${subject.issue}`)}`
          : `${paint.muted(`#${subject.issue}`)} ${oneLine(title, 60)}`
  const facts: [string, string][] = [
    ['ticket', ticket],
    ['where', where],
    ['fails when', oneLine(e.failureScenario)],
    ['from', `${e.step}:${e.action} in ${paint.muted(e.runId)} at seq ${paint.muted(e.raisedSeq)}`],
  ]
  if (e.status === 'accepted' && e.proposedRef === null) {
    facts.push([
      'decided',
      `accepted as ${e.kind} by ${e.decidedBy}; no issue is recorded yet — ` +
        `${paint.accent(`lingtai backlog accept ${e.project} ${e.key}`)} opens it, or finds the one already opened`,
    ])
  }
  if (e.status === 'accepted' && e.proposedRef !== null) {
    facts.push(['decided', `accepted by ${e.decidedBy} → ${e.proposedUrl ?? e.proposedRef}`])
  }
  if (e.status === 'declined') facts.push(['decided', `declined by ${e.decidedBy}: ${oneLine(e.reason ?? '')}`])
  return { name: e.key, sentence: oneLine(e.claim), facts }
}

export interface BacklogListOptions {
  project?: string | undefined
  all?: boolean
}

/** One entry with the title of the ticket it names, which the backlog itself does not hold. */
export interface ListedEntry {
  entry: BacklogEntry
  title: string | null
  /** The PR a resolution finding names, as a person calls it; null for any other subject or a stream with no events. */
  prName?: string | null
}

export interface BacklogListing {
  project: string | null
  all: boolean
  entries: ListedEntry[]
  /** Present only when `finding_backlog` is behind the log, or its lag could not be read: the listing may be older than the log. */
  behind?: string
}

/**
 * A failure of any kind — typed or defect — settled into its message; an
 * interruption passes. What a `try { await … } catch` was.
 */
const settleMessage = <A, E>(
  self: Effect.Effect<A, E>,
): Effect.Effect<{ ok: true; value: A } | { ok: false; why: string }> =>
  Effect.matchCauseEffect(self, {
    onSuccess: (value) => Effect.succeed({ ok: true as const, value }),
    onFailure: (cause) =>
      Cause.hasInterruptsOnly(cause)
        ? Effect.failCause(cause as Cause.Cause<never>)
        : Effect.succeed({ ok: false as const, why: (Cause.squash(cause) as Error).message }),
  })

type ReadLag = typeof readLagEffect

/** The PR names of the project's PRs, read once: a failed read fails the listing, never *no PR*. */
const readPrNames = (project: string): Effect.Effect<ReadonlyMap<number, string>, Error> =>
  Effect.gen(function* () {
    const prs = yield* listPrs(project, eventStore)
    const recipe = yield* livePrPorts(eventStore, () => {}).recipe(project)
    const codeHost = prHostOf(recipe)
    const names = new Map<number, string>()
    for (const pr of prs) if (pr.n !== null) names.set(pr.n, prName(pr, codeHost))
    return names
  })

/** Reads the listing; the rendering and the document below are pure over it. */
export const readBacklogListing = (
  options: BacklogListOptions = {},
  deps: { readLag?: ReadLag; prNames?: typeof readPrNames } = {},
): Effect.Effect<BacklogListing, Error> =>
  Effect.gen(function* () {
    const { project } = options
    const all = options.all === true
    let behind: string | undefined
    // Lag first, rows second (as the board's `currentSpend` does): a conductor
    // that reduces between the two makes the rows newer than the lag that certifies
    // them, where the other order would certify stale rows as current. This reads
    // and never reduces — the conductor lock's holder is the only writer (0100 §13).
    const lagRead = yield* settleMessage((deps.readLag ?? readLagEffect)('finding_backlog'))
    if (lagRead.ok) {
      if (Number(lagRead.value.lag) > 0) behind = `finding_backlog is ${lagRead.value.lag} behind`
    } else {
      behind = `finding_backlog's lag could not be read: ${lagRead.why}`
    }

    // An accepted entry whose issue is not recorded is listed with the open ones:
    // something is still owed on it.
    const entries = (yield* readBacklogEffect({ project })).filter(
      (e) => all || e.status === 'open' || (e.status === 'accepted' && e.proposedRef === null),
    )
    const base = { project: project ?? null, all, ...(behind === undefined ? {} : { behind }) }
    if (entries.length === 0) return { ...base, entries: [] }

    // The one column the backlog does not hold: what each ticket it names is
    // called. Over the whole history rather than the board's retention window,
    // because a finding outlives the run that raised it; and caught rather than
    // thrown, because a listing without titles is still a listing.
    const tasks = yield* readTasksEffect({ retentionDays: 36_500, ...(project === undefined ? {} : { project }) }).pipe(
      Effect.catchCause((cause) =>
        Cause.hasInterruptsOnly(cause) ? Effect.failCause(cause as Cause.Cause<never>) : Effect.succeed([]),
      ),
    )
    const titles = new Map(tasks.map((t) => [`${t.project}#${t.issue}`, t.title] as const))
    // The PRs the entries name are read once per project; a failed read fails the listing.
    const namesOf = new Map<string, ReadonlyMap<number, string>>()
    for (const entry of entries) {
      if (entry.pr === null || namesOf.has(entry.project)) continue
      namesOf.set(entry.project, yield* (deps.prNames ?? readPrNames)(entry.project))
    }
    return {
      ...base,
      entries: entries.map((entry) => ({
        entry,
        title: entry.issue === null ? null : (titles.get(`${entry.project}#${entry.issue}`) ?? null),
        prName: entry.pr === null ? null : (namesOf.get(entry.project)?.get(entry.pr.n) ?? null),
      })),
    }
  })

/** One section per project, `describeEntry`'s lines inside it. */
export function renderBacklog(listing: BacklogListing): string[] {
  const lines: string[] = []
  // A fact the old listing opened with; it stays a line of its own, ahead of the sections.
  if (listing.behind !== undefined) lines.push(`the backlog may be behind: ${listing.behind}`)
  if (listing.entries.length === 0) {
    lines.push(listing.all ? 'the backlog is empty' : 'nothing open in the backlog')
    return lines
  }
  const byProject = new Map<string, ListedEntry[]>()
  for (const l of listing.entries) byProject.set(l.entry.project, [...(byProject.get(l.entry.project) ?? []), l])
  let first = true
  for (const [project, listed] of byProject) {
    if (!first) lines.push('')
    first = false
    lines.push(section(project, things(listed.map((l) => describeEntry(l.entry, l.title, l.prName ?? null)))))
  }
  // Drawn here, not by `renderNextColon`: that one's label is plain, and the other commands that call it are not this ticket's.
  if (!listing.all) {
    lines.push('', `${paint.muted('next:')} ${paint.accent('lingtai backlog accept <project> <key> --kind <kind>')}`)
  }
  return lines
}

/** The `--json` body. `behind` is there only when the lag is over 0 or unreadable, never `null`. */
export function backlogJson(listing: BacklogListing): Record<string, unknown> {
  return {
    project: listing.project,
    all: listing.all,
    entries: listing.entries.map(({ entry, title }) => ({
      ...entry,
      raisedAt: entry.raisedAt.toISOString(),
      decidedAt: entry.decidedAt === null ? null : entry.decidedAt.toISOString(),
      title,
    })),
    ...(listing.behind === undefined ? {} : { behind: listing.behind }),
  }
}

const list = (project: string | undefined, all: boolean, log: (line: string) => void): Effect.Effect<number, Error> =>
  Effect.gen(function* () {
    for (const line of renderBacklog(yield* readBacklogListing({ project, all }))) log(line)
    return 0
  })

export interface BacklogDecision {
  verb: 'accept' | 'decline'
  project: string
  key: string
  /** Positionals after the key: any at all is refused, one key at a time. */
  extra?: readonly string[]
  kind?: string | undefined
  unheld?: boolean
  reason?: string | undefined
}

/**
 * Says the conductor's answer, and what the CLI knows that the conductor does
 * not. A finding raised moments ago may not be reduced yet, and `readEntry`
 * reads the row (`packages/conductor/src/backlog.ts`), so *no backlog entry*
 * can mean *not reduced*: when `finding_backlog` is behind, say so. Matched on
 * the sentence because the conductor gives no reason code, and its wording is
 * not this ticket's to change.
 */
const finish = (
  r: { ok: boolean; detail: string },
  log: (line: string) => void,
  lagOf: ReadLag = readLagEffect,
): Effect.Effect<number> =>
  Effect.gen(function* () {
    log(`${r.ok ? symbol.pass() : symbol.fail()} ${r.detail}`)
    if (!r.ok && r.detail.startsWith('no backlog entry ')) {
      // A refusal that already explains itself does not grow a second failure.
      const lagRead = yield* settleMessage(lagOf('finding_backlog'))
      if (lagRead.ok && Number(lagRead.value.lag) > 0) {
        log(`finding_backlog is ${lagRead.value.lag} behind; it reduces when a conductor runs`)
      }
    }
    if (r.ok) yield* noteConductor(log)
    return r.ok ? 0 : 1
  })

/** `accept` and `decline`, once they have been parsed — by `split` here or by `@effect/cli` in `cli.ts`. */
export const decideFinding = (decision: BacklogDecision, log = console.log): Effect.Effect<number, unknown> =>
  Effect.gen(function* () {
    const { verb, project, key } = decision
    if ((decision.extra ?? []).length > 0) {
      log(`${symbol.fail()} one key at a time — a backlog entry is decided by a person reading it, not by a list`)
      return 2
    }
    const by = `human:${userInfo().username}`

    if (verb === 'decline') {
      const reason = decision.reason ?? ''
      if (!reason.trim()) {
        log(
          `${symbol.fail()} lingtai backlog decline needs --reason <why> — a decline nobody can explain gets asked again`,
        )
        return 2
      }
      const r = yield* declineFindingEffect({ project, key, by, reason })
      return yield* finish(r, log)
    }

    // No --kind is refused by `acceptFinding` when the entry is open, and not
    // needed when it is already accepted: the log says what the issue carries.
    const kind = decision.kind
    if (!hasGitHubAuth()) {
      log(
        `${symbol.fail()} no GitHub App configured — write github: in ~/.lingtai/config.yml (the /setup/github-app page on the board writes it), see doc/decisions/0114-a-github-app-not-a-token.md`,
      )
      return 1
    }
    const state = yield* readProjectEffect(project)
    if (!state?.owner) {
      log(`${symbol.fail()} no project named "${project}" — run lingtai add <owner>/<repo> first`)
      return 1
    }
    // The recipe on the base branch decides which kinds the queue sees, so it
    // is read here rather than trusted from the flag. `client` carries a `db`
    // project's own ticket verbs (`projectClient`, #383), so `githubTicketStore`
    // writes the finding wherever this project's tickets actually live.
    const { client, resolved } = yield* projectClientEffect(state)
    const r = yield* acceptFindingEffect({
      project,
      key,
      by,
      kind,
      kinds: kindsOf(resolved.recipe),
      labels: decision.unheld ? [] : [HOLD_LABEL],
      tickets: githubTicketStore(client),
    })
    return yield* finish(r, log)
  })

export const BACKLOG_USAGE = USAGE

export const backlogCommand = (args: string[], log = console.log): Effect.Effect<number, unknown> =>
  Effect.gen(function* () {
    const [sub, ...rest] = args

    if (sub === 'accept' || sub === 'decline') {
      const { positional, flags } = split(rest)
      const [project, key, ...extra] = positional
      if (!project || !key) {
        log(USAGE)
        return 2
      }
      return yield* decideFinding(
        { verb: sub, project, key, extra, kind: flags['kind'], unheld: 'unheld' in flags, reason: flags['reason'] },
        log,
      )
    }

    if (sub === 'help' || sub === '--help') {
      log(USAGE)
      return 0
    }

    const { positional, flags } = split(sub === undefined ? [] : [sub, ...rest])
    if (positional.length > 1) {
      log(USAGE)
      return 2
    }
    return yield* list(positional[0], 'all' in flags, log)
  })
