/**
 * The summary card `init` and `add` end on (0121 §1), as a pure function of
 * facts. It reads no file and runs no doctor: everything arrives on `facts`.
 * `setup-end.ts` prints it.
 */
import { paint } from '@lingtai/env/colour'
import {
  type Recipe,
  assigneeOf,
  ceilingOf,
  branchOf,
  isBuiltInJudge,
  kindsOf,
  modeOf,
  remoteOf,
  ticketSourceOf,
} from '@lingtai/recipe'
import { atOnceText, attemptsAtOnce, ceilingReadOf, type AtOnce, type CeilingRead } from '@lingtai/recipe/settings'
import {
  DISCUSS_REMEDIES,
  NONE_USABLE_SENTENCE,
  SETUP_GROUPS,
  formatTrialTime,
  type RuntimeFound,
  type SetupRow,
} from '@lingtai/setup'

import type { DoctorReport } from './doctor.ts'
import type { IssueTakes } from './next-steps.ts'
import { heading, keyValues, symbol, under } from './output.ts'

interface CardAgent {
  agent: string
  model: string | null
}

/** The half of the card the recipe answers, read back from the recipe as written. */
export interface CardRecipe {
  /** The checkout's top level. */
  code: string
  base: string
  remote: string | null
  tickets: 'db' | 'github'
  kinds: readonly string[]
  writer: CardAgent | null
  reviewer: CardAgent | null
  checks: readonly string[]
  approves: boolean
  /** The `judge:` declared for `findings` and how many times findings go back to it, from the recipe as written; `null` where none is declared. */
  findingsJudge: { judge: string; rounds: number } | null
  /** Set only for a team project, read from the recipe as written: who it takes issues for, and the branch it works on. */
  team?: { login: string | null; personal: string }
  /** Who the queue takes issues for, whatever the mode: what the first-ticket step assigns. */
  takes: IssueTakes
  /** How many attempts of this recipe may run at once under a ceiling read, by the one rule (`attemptsAtOnce`). */
  atOnceFor: (ceiling: CeilingRead) => AtOnce
}

export { ceilingReadOf }

/** The rule `assigneeSkip` applies (`discover.ts`): team mode is always `mine`, solo is the recipe's `take`. */
export function issueTakeOf(recipe: Recipe): IssueTakes {
  const rule = assigneeOf(recipe)
  return { take: modeOf(recipe) === 'team' ? 'mine' : (rule?.take ?? 'all'), login: rule?.login ?? null }
}

export interface SetupCardFacts {
  command: 'init' | 'add'
  /** Absent where there is no project yet (`init --project github`). */
  project?: string
  /** The project was already registered. */
  updated: boolean
  home: string
  /** This run created `config.yml`. */
  homeIsNew: boolean
  /** For the `~` substitution — passed in, so a test never depends on the real `$HOME`. */
  userHome: string
  runtimes: readonly RuntimeFound[]
  machine: readonly SetupRow[]
  rows?: readonly SetupRow[]
  next?: string
  /** How many attempts may run at once, shown in *limits*; absent and the card is unchanged (#1555). */
  atOnce?: AtOnce
  /** The labels the queue reads, made at `add` (#1486); absent on `init`, whose card is unchanged. */
  labels?: LabelsOutcome
  recipePath?: string
  /**
   * What a change in this run left where it was, and what the person does about it (#1474): each is a sentence
   * and, where there is one, the command. A change never touches the person's commits to make itself fit.
   */
  leftBehind?: readonly LeftBehind[]
}

export interface LeftBehind {
  what: string
  command?: string
}

/**
 * Types only from `doctor.ts`: `init.ts` must never reach it statically (an eager log read breaks a fresh machine).
 * `toFix` is `toFixSummary(report)`, taken by whoever has the real report.
 */
export type ReadyInput =
  | { report: Pick<DoctorReport, 'ok' | 'notChecked' | 'deferred'>; toFix: { problems: number; warnings: number } }
  | { threw: string }

function agentOf(actions: readonly Record<string, unknown>[] | undefined): CardAgent | null {
  const action = (actions ?? []).find((a) => typeof a['agent'] === 'string')
  if (action === undefined) return null
  const model = action['model']
  return { agent: String(action['agent']), model: typeof model === 'string' && model !== '' ? model : null }
}

function findingsJudgeOf(
  proposed: readonly Record<string, unknown>[] | undefined,
  rounds: number,
): { judge: string; rounds: number } | null {
  const entry = (proposed ?? []).find(
    (a) => a['when'] === 'findings' && typeof a['judge'] === 'string' && !isBuiltInJudge(a['judge']),
  )
  return entry === undefined ? null : { judge: String(entry['judge']), rounds }
}

/** A recipe already resolved, read the way `summariseRecipe` reads it. */
export function cardRecipe(recipe: Recipe, code: string): CardRecipe {
  const steps = recipe.steps as unknown as Record<string, readonly Record<string, unknown>[] | undefined>
  return {
    code,
    base: branchOf(recipe),
    remote: remoteOf(recipe),
    tickets: ticketSourceOf(recipe),
    kinds: kindsOf(recipe),
    takes: issueTakeOf(recipe),
    atOnceFor: (ceiling) => attemptsAtOnce(recipe, ceiling),
    writer: agentOf(steps['implement']),
    reviewer: agentOf(steps['review']),
    checks: (steps['build'] ?? []).filter((a) => typeof a['run'] === 'string').map((a) => String(a['run'])),
    findingsJudge: findingsJudgeOf(steps['proposed'], ceilingOf(recipe).attempt.refusalFixes),
    approves: (steps['proposed'] ?? []).some((a) => 'human' in a),
    ...(modeOf(recipe) === 'team'
      ? { team: { login: assigneeOf(recipe)?.login ?? null, personal: branchOf(recipe) } }
      : {}),
  }
}

export { formatTrialTime }

function tilde(path: string, userHome: string): string {
  if (userHome === '' || userHome === '/') return path
  if (path === userHome) return '~'
  return path.startsWith(`${userHome}/`) ? `~${path.slice(userHome.length)}` : path
}

function agentsRow(runtimes: readonly RuntimeFound[]): string {
  // A runtime that did not start is told in words: no glyph means "failed" without saying the probe could not be read.
  const state = (r: RuntimeFound): string =>
    r.state === 'signed-in' ? symbol.pass() : r.state === 'did-not-start' ? 'did not start' : symbol.fail()
  return runtimes.map((r) => `${r.id} ${state(r)}`).join('  ')
}

type Row = readonly [label: string, value: string, notes?: readonly string[]]

/** One `SetupRow` as a drawn row: the list and the card both go through this, so they cannot drift (0125 §9). */
const rowOf = (r: SetupRow): Row => [r.label, r.text, r.notes ?? []]

export interface DrawnGroup {
  title: string
  rows: readonly Row[]
}

/**
 * The one drawing of a group of rows (0125 §9): a title, then each row's label padded to one column, groups a blank
 * line apart. The column is the widest label of the groups handed in, plus two.
 */
export function drawGroups(groups: readonly DrawnGroup[]): string[] {
  // One `keyValues` call over every group, so the value column is shared; each note is a row with an empty key.
  const pairsOf = (g: DrawnGroup): (readonly [string, string])[] =>
    g.rows.flatMap(([label, value, notes]): (readonly [string, string])[] => [
      [label, value],
      ...(notes ?? []).map((n): readonly [string, string] => ['', paint.muted(n)]),
    ])
  const lines = keyValues(groups.flatMap(pairsOf))
  let at = 0
  return groups.flatMap((g, i) => {
    const slice = lines.slice(at, (at += pairsOf(g).length))
    return [...(i === 0 ? [] : ['']), g.title, ...under(slice)]
  })
}

/** The rows the card and the list derive from facts, not from answers, by group (0125 §9). A missing fact is no row. */
export type DerivedRows = Partial<Record<SetupRow['group'], Row[]>>

/** What the list can say before the write — what `add` will make; it can never say `made`. */
export interface LabelsWill {
  will: readonly string[]
}

/** What the card says after it: what was made, what could not be, what was already there. */
export interface LabelsOutcome {
  slug: string
  created: readonly string[]
  missing: readonly { name: string; why: 'denied' | 'unchecked' }[]
  existed?: readonly string[]
}

export interface DerivedFacts {
  atOnce?: AtOnce
  labels?: LabelsWill | LabelsOutcome
}

/** A word safe to paste into a shell: bare when it needs no quoting, else single-quoted. */
function shellQuote(word: string): string {
  return /^[A-Za-z0-9_./:@%+=,-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`
}

/** The one place `at once` and `labels` are worded, called by the list and the card alike (#1580). */
export function derivedRows(facts: DerivedFacts): DerivedRows {
  const out: DerivedRows = {}
  if (facts.atOnce !== undefined) out.limits = [['at once', atOnceText(facts.atOnce)]]
  const labels = facts.labels
  if (labels === undefined) return out
  const rows: Row[] = []
  if ('will' in labels) {
    if (labels.will.length > 0) rows.push(['labels', `makes ${labels.will.join(', ')} where missing`])
  } else {
    if (labels.created.length > 0) rows.push(['labels', `made ${labels.created.join(', ')}`])
    for (const m of labels.missing) {
      rows.push([
        'labels',
        `${m.name} could not be ${m.why === 'denied' ? 'made' : 'checked'} — gh label create ${shellQuote(m.name)} --repo ${shellQuote(labels.slug)}`,
      ])
    }
    const existed = labels.existed ?? []
    if (rows.length === 0 && existed.length > 0) rows.push(['labels', `${existed.join(', ')} — already there`])
  }
  if (rows.length > 0) out.tickets = rows
  return out
}

/** The groups of `rows`, in the order both drawings share and with no group left empty. */
function groupsOf(rows: readonly SetupRow[], derived: DerivedRows = {}): DrawnGroup[] {
  return SETUP_GROUPS.map(({ group, title }) => ({
    title,
    rows: [...rows.filter((r) => r.group === group).map(rowOf), ...(derived[group] ?? [])],
  })).filter((g) => g.rows.length > 0)
}

/** The list shown before `use this setup?`: the card's rows, drawn by the card's function. */
export function previewLines(rows: readonly SetupRow[], derived: DerivedRows = {}): string[] {
  return drawGroups(groupsOf(rows, derived))
}

/** The card: a heading, then the groups of `SETUP_GROUPS` (this machine, this project, each attempt, tickets, limits) a blank line apart, one fact a row. No closing line — that is `renderReadyLine`. */
export function renderSetupCard(facts: SetupCardFacts): string {
  const { userHome } = facts
  const home = `${tilde(facts.home, userHome)}${facts.homeIsNew ? '  new' : ''}`
  const groups: { title: string; rows: Row[] }[] = [
    {
      title: 'this machine',
      rows: [
        ['home', home],
        ['agents', agentsRow(facts.runtimes)],
        ...facts.machine.map((r): Row => [r.label, r.text]),
      ],
    },
  ]
  if (facts.rows !== undefined) {
    const derived = derivedRows({
      ...(facts.atOnce === undefined ? {} : { atOnce: facts.atOnce }),
      ...(facts.labels === undefined ? {} : { labels: facts.labels }),
    })
    // Where no discussion runtime is usable, what to do next is signing one in, so `next` names the three commands (#1616).
    const noDiscussRuntime = facts.rows.some((r) => r.id === 'discuss' && r.text.endsWith(NONE_USABLE_SENTENCE))
    const next = noDiscussRuntime ? DISCUSS_REMEDIES.join(' · ') : facts.next
    const extra = (group: SetupRow['group']): Row[] => [
      ...(group === 'attempt' && next !== undefined ? [['next', next] as Row] : []),
      ...(derived[group] ?? []),
    ]
    for (const { group, title } of SETUP_GROUPS) {
      if (group === 'machine') continue
      const rows = [...facts.rows.filter((r) => r.group === group).map(rowOf), ...extra(group)]
      if (rows.length > 0) groups.push({ title, rows })
    }
  }
  if (facts.leftBehind !== undefined && facts.leftBehind.length > 0) {
    const rows: Row[] = facts.leftBehind.flatMap((l): Row[] => [
      ['left', l.what],
      ...(l.command === undefined ? [] : [['run', l.command] as const]),
    ])
    groups.splice(Math.min(2, groups.length), 0, { title: 'left behind', rows })
  }
  const unchanged = facts.updated && ![...facts.machine, ...(facts.rows ?? [])].some((r) => r.changed)
  const firstTeam =
    !facts.updated && facts.rows?.some((r) => r.id === 'mode' && r.text === 'team') && facts.project !== undefined
  const top = firstTeam
    ? `${symbol.pass()} ${facts.project} added — team`
    : `${heading(facts.command)}${facts.project === undefined ? '' : `  ${facts.project}`}${unchanged ? `  ${paint.muted('unchanged')}` : ''}`
  return [top, '', ...drawGroups(groups)].join('\n')
}

/** The line the card closes on: ready, ready with warnings, or not ready — never `✓ ready` for a failure or a doctor that threw. */
export function renderReadyLine(input: ReadyInput, recipePath?: string): string {
  const tail = recipePath === undefined ? null : `recipe: ${recipePath}`
  const end = tail === null ? '' : ` · ${tail}`
  if ('threw' in input) return `${symbol.fail()} not ready — doctor did not finish (${input.threw})${end}`
  const { problems, warnings } = input.toFix
  if (problems > 0) return `${symbol.fail()} not ready${end}`
  if (warnings > 0) return `${symbol.pass()} ready · ${warnings} ${warnings === 1 ? 'warning' : 'warnings'}${end}`
  const { notChecked, deferred } = input.report
  return `${symbol.pass()} ready — doctor: all ${input.report.ok} passed · ${notChecked} not checked here · ${deferred} not implemented yet${end}`
}
