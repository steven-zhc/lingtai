/**
 * What an attempt's build row shows of its acceptance run (#1651): a pure reduce of one `allure-results/` directory
 * (0132 §10). It is type-only towards `task.ts` and imports nothing server-side, so `evidence.tsx` (`'use client'`) can
 * import its types.
 *
 * **One directory is one execution.** A step's screenshot, verdict and reason are the attachments written on that step
 * in that directory, so what a use case shows is never paired with another execution's file by position or by name.
 */

import { caseKeyOf, sentenceOfStep } from '@lingtai/domain'

/**
 * What a step's marks file says (#1998), as the board reads it: a copy of `Marks` in `@lingtai/verify`, which the board
 * does not depend on. `marksOf` below sets aside a file that is not this shape; a unit test holds the copy to the writer.
 */
export interface StepMarks {
  picture: { width: number; height: number }
  says: string
  expected: string | null
  found: string | null
  boxes: { name: string; left: number; top: number; right: number; bottom: number }[]
  compared:
    | null
    | { kind: 'align'; edge: string; by: number }
    | {
        kind: 'space'
        axis: string
        first: number
        second: number
        within: { left: number; top: number; right: number; bottom: number } | null
      }
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const strOrNull = (v: unknown): v is string | null => v === null || typeof v === 'string'
const rectOf = (v: unknown): v is { left: number; top: number; right: number; bottom: number } =>
  isObject(v) && num(v.left) && num(v.top) && num(v.right) && num(v.bottom)

/**
 * A marks file read, or null: text that does not parse, a shape that is wrong, or a box outside its picture. The writer
 * clamps every box to the picture, so one outside it means the file is broken, and the whole file goes with it: its
 * sentence kept without its boxes would read as an element that was not found.
 */
export function marksOf(text: string | null): StepMarks | null {
  if (text === null) return null
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!isObject(raw) || !isObject(raw.picture) || !Array.isArray(raw.boxes)) return null
  const { width, height } = raw.picture
  if (!num(width) || !num(height) || width <= 0 || height <= 0) return null
  if (typeof raw.says !== 'string' || !strOrNull(raw.expected) || !strOrNull(raw.found)) return null
  for (const b of raw.boxes) {
    if (!rectOf(b) || typeof (b as { name?: unknown }).name !== 'string') return null
    if (b.left < 0 || b.top < 0 || b.left >= b.right || b.top >= b.bottom || b.right > width || b.bottom > height)
      return null
  }
  const c = raw.compared
  let compared: StepMarks['compared'] = null
  if (c !== null) {
    if (!isObject(c)) return null
    if (c.kind === 'align' && typeof c.edge === 'string' && num(c.by))
      compared = { kind: 'align', edge: c.edge, by: c.by }
    else if (
      c.kind === 'space' &&
      typeof c.axis === 'string' &&
      num(c.first) &&
      num(c.second) &&
      (c.within === null || rectOf(c.within))
    )
      compared = { kind: 'space', axis: c.axis, first: c.first, second: c.second, within: c.within }
    else return null
  }
  return {
    picture: { width, height },
    says: raw.says,
    expected: raw.expected,
    found: raw.found,
    boxes: raw.boxes as StepMarks['boxes'],
    compared,
  }
}

export interface AcceptanceStep {
  name: string
  status: string
  message: string | null
  /** The line, from the `line` parameter; null for a result written before #1651. */
  line: number | null
  /** The snapshot line of the element a failed `check:` read its value from; null where none was recorded. */
  readFrom: string | null
  /** Why the step could not be tested (#2001), from the `not tested` parameter; null for a result without one. */
  notTested: string | null
  /** This step's own screenshot, as the board route that serves it; null where it is not servable. */
  screenshot: string | null
  /** The marks beside the screenshot (#1998); null where there is no file or it could not be read. */
  marks?: StepMarks | null
  /** A `do:` on an element's picture from before the act, with its marks (#2003); null unless both are there. */
  before?: { screenshot: string | null; marks: StepMarks | null } | null
  /** A `look:` step's observation, read from this step's own attachments. */
  look: { verdict: string; reason: string } | null
}

export interface AcceptanceCase {
  /**
   * This use case's identity within one execution: its line where one was written, else its name and which
   * occurrence of that name it is. Never the name alone: cases may repeat a title (`parseCases` allows it).
   */
  key: string
  name: string
  line: number | null
  status: string
  message: string | null
  start: number
  stop: number
  /** `check:` steps, and how many of them passed. */
  checks: number
  checksPassed: number
  /** Every step, in the order written (#1961): the Use cases view draws one frame for each. */
  steps: AcceptanceStep[]
  /** The step that failed or broke, the first one; null for a passed use case. */
  failed: AcceptanceStep | null
  /** `caseKeyOf` as the refusal's text said it, on a case rebuilt from that text; absent on one read from results. */
  caseKey?: string | null
  /** Every failed step the refusal's text named, on a case rebuilt from it (`failed` is the first of them). */
  failedAll?: AcceptanceStep[]
  /** The `look:` observations, in step order. */
  looks: AcceptanceStep[]
  /** The use case's `trace.zip` as a board route. */
  trace: string | null
  /** Whether the same step failed with the same message in the execution before this one. */
  sameAsBefore: boolean
  /** The `<round>-<k>` of an earlier execution this use case failed in, which the newest passed or did not reach. */
  earlier: string | null
}

export interface AcceptanceView {
  /** The `<round>-<k>` directory this is read from. */
  round: string
  /** How many executions this round has: two means this is the automatic rerun, or another environment's run. */
  executions: number
  cases: AcceptanceCase[]
  /**
   * Use cases that failed in an earlier execution of the round and are not red in the newest: the automatic rerun
   * passing does not retire a failure the refusal may still rest on (`verify-action`'s *red then green*).
   */
  earlierRed: AcceptanceCase[]
  /** Result files that did not parse, with why; said whenever they exist and never drawn as a count of zero. */
  unreadable: { file: string; why: string }[]
  /** Whether the run may still be writing: an unreadable file may then be a half-written one, and is said so. */
  running: boolean
  durationMs: number | null
  /** The sum of the use cases' billed calls; `null` is unknown, never a smaller sum. */
  costUsd: number | null
  /** The earliest date the directory can be removed, ms since epoch; null where no mtime was read. */
  keptUntil: number | null
  /** The directory as one zip, `/api/verify/<runId>/<round>/allure-results.zip`; null where the directory is gone. */
  zip: string | null
  /** The directory is gone: only what the log still holds is said, and `cases` are read back from its refusal text. */
  gone: boolean
  /**
   * The commits the results were written on, short, oldest first: one per execution that recorded one, and the `verify`
   * action's own `onSha` where the directory recorded none. Empty is unknown, never a guess.
   */
  onSha: string[]
  /**
   * Set when these results were written for an earlier commit than the attempt is on now: not this commit's. `onSha`
   * is the commit they ran on and `now` the attempt's head, each null where unknown.
   */
  stale: { round: number; onSha: string | null; now: string | null } | null
  /** The `<round>-<k>` directories `verify/` listed, as read once for this view; the squares' round list starts here (#1962). */
  listed: string[]
}

/** The 7-character short form of a commit, or null where it is unknown: `''`, null and undefined all are. */
export const sha7 = (sha: string | null | undefined): string | null =>
  sha === null || sha === undefined || sha === '' ? null : sha.slice(0, 7)

/** The distinct known short commits of `shas`, in the order first seen. */
export const distinctSha7 = (shas: readonly (string | null | undefined)[]): string[] => {
  const out: string[] = []
  for (const s of shas) {
    const x = sha7(s)
    if (x !== null && !out.includes(x)) out.push(x)
  }
  return out
}

type Param = { name?: unknown; value?: unknown }
type Att = { name?: unknown; source?: unknown }
interface RawStep {
  name?: unknown
  status?: unknown
  statusDetails?: { message?: unknown }
  start?: unknown
  stop?: unknown
  parameters?: Param[]
  attachments?: Att[]
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
/** `v` is absent, or an array of objects; the one way a list in a result file may be written. */
const objectList = (v: unknown): boolean => v === undefined || (Array.isArray(v) && v.every(isObject))
/** What is wrong with the shape of an Allure record, or null: `parameters`, `attachments` and `statusDetails` of it. */
function shapeProblem(r: Record<string, unknown>, where: string): string | null {
  if (!objectList(r.parameters)) return `${where}parameters is not a list of objects`
  if (!objectList(r.attachments)) return `${where}attachments is not a list of objects`
  if (r.statusDetails !== undefined && !isObject(r.statusDetails)) return `${where}statusDetails is not an object`
  return null
}

const str = (v: unknown): string | null => (typeof v === 'string' ? v : null)
const param = (ps: Param[] | undefined, name: string): string | null => {
  const p = (ps ?? []).find((x) => x?.name === name)
  return p === undefined ? null : str(p.value)
}
const lineOf = (ps: Param[] | undefined): number | null => {
  const n = Number(param(ps, 'line'))
  return Number.isInteger(n) && n > 0 ? n : null
}
const attach = (as: Att[] | undefined, name: string): string | null => {
  const a = (as ?? []).find((x) => x?.name === name)
  return a === undefined ? null : str(a.source)
}

const hrefOf = (source: string | null, href: (s: string) => string | null): string | null =>
  source === null ? null : href(source)

/** One `*-result.json`: the use case, or why it is not one. */
export function parseResult(
  text: string,
  readText: (source: string) => string | null,
  href: (source: string) => string | null,
): { ok: true; value: Omit<AcceptanceCase, 'key' | 'sameAsBefore' | 'earlier'> } | { ok: false; why: string } {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (err) {
    return { ok: false, why: err instanceof Error ? err.message : String(err) }
  }
  const r = raw as {
    name?: unknown
    status?: unknown
    statusDetails?: { message?: unknown }
    start?: unknown
    stop?: unknown
    parameters?: Param[]
    steps?: RawStep[]
    attachments?: Att[]
  } | null
  if (
    r === null ||
    typeof r !== 'object' ||
    Array.isArray(r) ||
    typeof r.name !== 'string' ||
    typeof r.status !== 'string'
  )
    return { ok: false, why: 'not an Allure result: it has no name or status' }
  // JSON that parses is not yet a result: a malformed list or entry is this file's own fault, said with its name by the
  // caller, and never an exception that takes every other use case's row down with it.
  if (r.steps !== undefined && !Array.isArray(r.steps)) return { ok: false, why: 'steps is not a list' }
  const rawSteps = r.steps ?? []
  const bad = shapeProblem(r as Record<string, unknown>, '')
  if (bad !== null) return { ok: false, why: bad }
  for (const [i, s] of rawSteps.entries()) {
    if (!isObject(s)) return { ok: false, why: `steps[${i}] is not an object` }
    const sbad = shapeProblem(s, `steps[${i}].`)
    if (sbad !== null) return { ok: false, why: sbad }
  }
  const steps: AcceptanceStep[] = rawSteps.map((s) => {
    const verdict = attach(s.attachments, 'verdict')
    const reason = attach(s.attachments, 'reason')
    const v = verdict === null ? null : readText(verdict)
    const readTextOf = (name: string): string | null => {
      const source = attach(s.attachments, name)
      return source === null ? null : readText(source)
    }
    const beforeOf = (): AcceptanceStep['before'] => {
      const shot = hrefOf(attach(s.attachments, 'before'), href)
      const marks = marksOf(readTextOf('before marks'))
      return shot === null || marks === null ? null : { screenshot: shot, marks }
    }
    return {
      name: str(s.name) ?? '',
      status: str(s.status) ?? 'unknown',
      message: str(s.statusDetails?.message),
      line: lineOf(s.parameters),
      readFrom: param(s.parameters, 'read from'),
      notTested: param(s.parameters, 'not tested'),
      screenshot: hrefOf(attach(s.attachments, 'screenshot'), href),
      marks: marksOf(readTextOf('marks')),
      before: beforeOf(),
      look:
        v === null ? null : { verdict: v.trim(), reason: (reason === null ? null : readText(reason))?.trim() ?? '' },
    }
  })
  const checks = steps.filter((s) => s.name.startsWith('check:'))
  return {
    ok: true,
    value: {
      name: r.name,
      line: lineOf(r.parameters),
      status: r.status,
      message: str(r.statusDetails?.message),
      start: typeof r.start === 'number' ? r.start : 0,
      stop: typeof r.stop === 'number' ? r.stop : 0,
      checks: checks.length,
      checksPassed: checks.filter((s) => s.status === 'passed').length,
      steps,
      failed: steps.find((s) => s.status === 'failed' || s.status === 'broken') ?? null,
      looks: steps.filter((s) => s.look !== null),
      trace: hrefOf(attach(r.attachments, 'trace.zip'), href),
    },
  }
}

/** Use cases in cases order: by `line` where it was written, else by `start`. */
export const inCasesOrder = <T extends { line: number | null; start: number }>(cases: T[]): T[] =>
  [...cases].sort((a, b) => (a.line !== null && b.line !== null ? a.line - b.line : a.start - b.start))

/**
 * Whether `now` failed where `before` did: the same use case, the same step and the same message. The two runs of one
 * cases (0132 §17) failing alike is said once, as *the same both times*.
 */
export function sameFailure(now: AcceptanceCase, before: AcceptanceCase | undefined): boolean {
  if (before === undefined || now.failed === null || before.failed === null) return false
  return (
    now.key === before.key && now.failed.name === before.failed.name && now.failed.message === before.failed.message
  )
}

/** Gives each use case of one execution its `key`, in cases order: a repeated title is told apart by its line or its turn. */
export function keyed<T extends { name: string; line: number | null }>(cases: readonly T[]): (T & { key: string })[] {
  const seen = new Map<string, number>()
  return cases.map((c) => {
    const n = (seen.get(c.name) ?? 0) + 1
    seen.set(c.name, n)
    return { ...c, key: c.line === null ? `${c.name}#${n}` : `${c.line}:${c.name}` }
  })
}

/** The span from the earliest start to the latest stop; null where nothing parsed. */
export const spanOf = (cases: readonly { start: number; stop: number }[]): number | null =>
  cases.length === 0 ? null : Math.max(...cases.map((c) => c.stop)) - Math.min(...cases.map((c) => c.start))

/** `a of b passed`, and which failed: the row's one line. Never `0 of 0` — a view with no use case says what is wrong. */
export function acceptanceLine(v: AcceptanceView): string {
  // Results of an earlier fix round are never drawn as this commit's: the lead says whose they are.
  const lead = v.stale === null ? 'acceptance ' : `acceptance of an earlier commit (round ${v.stale.round}): `
  if (v.gone) return `${lead}${v.stale === null ? 'results ' : ''}removed after thirty days`
  const n = v.cases.length
  if (n === 0)
    return v.stale === null
      ? v.unreadable.length > 0
        ? `${v.unreadable.length} result${v.unreadable.length === 1 ? '' : 's'} could not be read`
        : v.running
          ? 'acceptance running, nothing written yet'
          : 'no result written'
      : `${lead}${v.unreadable.length > 0 ? `${v.unreadable.length} could not be read` : 'no result written'}`
  const bad = [...v.cases.filter((c) => c.status !== 'passed'), ...v.earlierRed]
  const okCount = v.cases.filter((c) => c.status === 'passed').length
  const first = bad[0]
  const where = first?.line == null ? '' : ` at line ${first.failed?.line ?? first.line}`
  const unread = v.unreadable.length > 0 ? ` · ${v.unreadable.length} unreadable` : ''
  if (first === undefined) return `${lead}${okCount} of ${n} passed${unread}`
  const how = first.earlier !== null ? ' red on the first run' : first.status === 'broken' ? ' could not run' : ' red'
  return `${lead}${okCount} of ${n} passed · ${first.name}${how}${where}${unread}`
}

type BuildVerdict = { step?: string; plugin?: string; onSha: string }
const buildOf = <V extends BuildVerdict>(verdicts: readonly V[]): V[] =>
  verdicts.filter((v) => v.step === undefined || v.step.startsWith('build:'))

/**
 * The `build` verdicts that are about the commit the attempt's results are about now: none where a later head has not
 * been built (`headMovedSinceBuild` in `@lingtai/domain`), none where they disagree about the commit (which of them is the newest is not
 * written anywhere), else all of them. The refusal's text is read from these and from nothing older.
 */
export function currentBuildVerdicts<V extends BuildVerdict>(verdicts: readonly V[], headMoved: boolean): V[] {
  const build = buildOf(verdicts)
  return headMoved || build.some((v) => v.onSha !== build[0]?.onSha) ? [] : build
}

/**
 * Whether acceptance results written at `resultsSha` are the attempt's now.
 *
 * Neither the reducer's `headSha` nor the verdicts in `state.steps` is a clock on its own. `headSha` is not moved by a
 * clean base merge (`conduct.ts`'s `mergeBase` returns the new head without telling the reducer, and `StepEnded`
 * records the build's verdicts on it without updating it either), so it is never *required* to equal the results' commit
 * once the build is over. And the verdicts a `StepStarted` leaves in place are the *previous* invocation's: they arrive
 * together at `StepEnded`, so while the build runs they say nothing about what the running one has written.
 *
 * - **Over:** the build's verdicts must not predate a head the attempt produced since (`headMoved`, from
 *   `headMovedSinceBuild` in `@lingtai/domain`: a fixer's round that stopped before the next build leaves the verdicts, and the directory,
 *   on the commit before it); then the results' own recorded commit must be the one a `verify` verdict is about, and
 *   every `build` verdict must be about that same commit (a build command that failed on a merged head makes the
 *   directory an earlier one).
 * - **Running:** the verdicts are the last build's, so they prove nothing; only the reducer's head can say, and only by
 *   being equal. A head that differs (or is unknown) leaves the results labelled as an earlier commit's, which is the
 *   safe reading.
 *
 * `resultsSha` is null for a directory that recorded none (never this commit's), and undefined where there is no
 * directory, which only the verdicts can speak for.
 */
export function onThisCommit(input: {
  verdicts: readonly BuildVerdict[]
  headSha: string | null
  /** Whether the `build` step is running now. */
  running: boolean
  /** Whether a head was produced after the last `build` ended: see `headMovedSinceBuild`. */
  headMoved: boolean
  resultsSha: string | null | undefined
}): boolean {
  const build = buildOf(input.verdicts)
  const verified = (sha: string): boolean => build.some((v) => v.plugin === 'verify' && v.onSha === sha)
  const agree = (sha: string): boolean => build.every((v) => v.onSha === sha)
  if (input.resultsSha === null) return false
  if (input.running) return input.resultsSha !== undefined && input.headSha === input.resultsSha
  if (input.headMoved) return false
  if (input.resultsSha === undefined) {
    const sha = build.find((v) => v.plugin === 'verify')?.onSha
    return sha !== undefined && agree(sha)
  }
  return verified(input.resultsSha) && agree(input.resultsSha)
}

// ---- The Use cases view's rows (#1961) -----------------------------------------------------------------------------

/** The kind a step's name begins with: `given`, `do`, `check`, `look`, else `step`. */
export type StepKind = 'given' | 'do' | 'check' | 'look' | 'step'

const KINDS = ['given', 'do', 'check', 'look'] as const
export function stepKindOf(name: string): StepKind {
  const k = KINDS.find((x) => name.startsWith(`${x}:`))
  return k ?? 'step'
}
/** A step's sentence: its name without the kind's prefix. */
const sentenceOf = (name: string): string => name.replace(/^(given|do|check|look):\s*/, '')

/**
 * One step as the row draws it. A `page` step is a frame (a thumbnail where it has an image); a `seed` step is a label,
 * because a `given:` runs a seed and not the page, so the screenshot it carries is a blank one and is never drawn.
 */
export type StepRow =
  | {
      kind: 'page'
      /** `do`, `check` or `look`. */
      step: StepKind
      line: number | null
      sentence: string
      /** The caption: kind, line number and sentence, and a `look:`'s verdict. */
      caption: string
      /** The screenshot as a board route; null for a step that has none. */
      href: string | null
      /** The frame when there is no image: *not reached*, or why none was taken. */
      frame: 'image' | 'not-reached' | 'no-screenshot'
      /** The failed step: a red border. Never a `look:`, whose verdict is not a failure (0132 §9). */
      red: boolean
      /** The step could not be tested (#2001): its use case starts unfolded though its pill is green. */
      notTested: boolean
      /** What the check read (*got "…"*) or the reason there is no image; null where nothing is to be said. */
      note: string | null
      /**
       * What the lightbox opens for this step: the picture before the act where there is one, else the screenshot, with
       * its marks and the step's own verdict for the pill. Null where there is no image.
       */
      open: {
        href: string
        caption: string
        pill: 'passed' | 'failed' | 'not tested'
        marks: StepMarks | null
        after: string | null
      } | null
    }
  | {
      kind: 'seed'
      line: number | null
      sentence: string
      /** Ticked, crossed, or neither: a seed that could not be declared is the environment's (the hold colour). */
      mark: 'ok' | 'failed' | 'broken' | 'skipped'
      /** Why it did not take. */
      note: string | null
    }

export interface UseCaseModel {
  key: string
  name: string
  line: number | null
  pill: 'red' | 'green' | 'could not run'
  /** A green use case is one line until opened; one that was red on the first run is not folded. */
  folded: boolean
  /** *red on the first run, not on the rerun*, said where the use case is green and was red earlier. */
  earlierRed: string | null
  /** The use case's own message where no step carries it. */
  message: string | null
  rows: StepRow[]
  trace: string | null
}

const gotLine = (m: string | null): string | null => (m === null || m === '' ? null : m)

/** One step as a row. Pure; the kind and the status decide the frame, never the screenshot's presence alone. */
export function rowOf(s: AcceptanceStep): StepRow {
  const kind = stepKindOf(s.name)
  const sentence = sentenceOf(s.name)
  if (kind === 'given')
    return {
      kind: 'seed',
      line: s.line,
      sentence,
      mark:
        s.status === 'passed' ? 'ok' : s.status === 'failed' ? 'failed' : s.status === 'skipped' ? 'skipped' : 'broken',
      note: s.status === 'passed' ? null : gotLine(s.message),
    }
  const untested = s.status === 'skipped' && s.notTested !== null
  const notReached = s.status === 'skipped' && !untested
  const frame = notReached ? 'not-reached' : s.screenshot === null ? 'no-screenshot' : 'image'
  const look = s.look === null ? null : `${s.look.verdict}${s.look.reason === '' ? '' : `: ${s.look.reason}`}`
  const where = s.line === null ? '' : ` ${s.line}`
  // A red step's caption carries what the check read, so the lightbox says it too.
  const read = kind !== 'look' && s.status === 'failed' ? gotLine(s.message) : null
  const caption = `${kind === 'step' ? 'step' : kind}${where} · ${sentence}${look === null ? '' : ` — ${look}`}${read === null ? '' : ` — ${read}`}`
  const href = notReached ? null : s.screenshot
  const before = s.before ?? null
  const openHref = before?.screenshot ?? href
  return {
    kind: 'page',
    step: kind,
    line: s.line,
    sentence,
    caption,
    href,
    open:
      openHref === null
        ? null
        : {
            href: openHref,
            caption,
            pill: untested ? 'not tested' : s.status === 'passed' ? 'passed' : 'failed',
            marks: before === null ? (s.marks ?? null) : before.marks,
            // The picture after the act, where the open one is the page before it.
            after: before === null ? null : href,
          },
    frame,
    red: kind !== 'look' && s.status === 'failed',
    notTested: untested,
    note: notReached
      ? 'not reached'
      : untested
        ? s.notTested
        : kind === 'look'
          ? null
          : s.status === 'passed'
            ? frame === 'no-screenshot'
              ? 'no screenshot'
              : null
            : (gotLine(s.message) ?? (frame === 'no-screenshot' ? 'no screenshot' : null)),
  }
}

/** One use case of the view as the page draws it. `earlier` is the earlier execution's red copy, where there is one. */
export function useCaseOf(c: AcceptanceCase, earlier: AcceptanceCase | undefined): UseCaseModel {
  const pill = c.status === 'passed' ? 'green' : c.status === 'failed' ? 'red' : 'could not run'
  // Where the results are gone, the refusal's text gives the failed step and nothing else: that one row, with what it read.
  const kept = c.failed ?? null
  const all = c.steps.length === 0 && kept !== null ? [rowOf(kept)] : c.steps.map(rowOf)
  const earlierRed = pill === 'green' && earlier !== undefined ? 'red on the first run, not on the rerun' : null
  return {
    key: c.key,
    name: c.name,
    line: c.line,
    pill,
    folded: pill === 'green' && earlierRed === null && !all.some((r) => r.kind === 'page' && r.notTested),
    earlierRed,
    message: [...c.steps, ...(kept === null ? [] : [kept])].some((s) => s.message === c.message) ? null : c.message,
    rows: all,
    trace: c.trace,
  }
}

/** Every use case of a view, in cases order; a use case that was red only in an earlier execution follows them. */
export function useCasesOf(v: AcceptanceView): UseCaseModel[] {
  const earlier = new Map(v.earlierRed.map((c) => [c.key, c]))
  const now = new Set(v.cases.map((c) => c.key))
  return [
    ...v.cases.map((c) => useCaseOf(c, earlier.get(c.key))),
    ...v.earlierRed.filter((c) => !now.has(c.key)).map((c) => useCaseOf(c, undefined)),
  ]
}

/** The `<round>-<k>` directory's round, or null. */
export const roundOf = (dir: string): number | null => {
  const n = Number(dir.split('-')[0])
  return Number.isInteger(n) ? n : null
}

/** The view's facts line: *attempt 2 · round 5 · on 958bb34*, then what the view knows besides. */
export function useCasesFacts(v: AcceptanceView, attempt: number): string {
  const round = roundOf(v.round)
  return [
    `attempt ${attempt}`,
    round === null ? null : `round ${round}`,
    v.onSha.length === 0 ? null : `on ${v.onSha.join(', then ')}`,
    v.executions > 1 ? 'after a rerun' : null,
  ]
    .filter((x): x is string => x !== null)
    .join(' · ')
}

/** What the view says besides its use cases: gone, stale, still writing, unreadable. Each is one sentence. */
export function useCasesNotes(v: AcceptanceView): { tone: 'hold' | 'no' | 'muted'; text: string }[] {
  const notes: { tone: 'hold' | 'no' | 'muted'; text: string }[] = []
  if (v.gone)
    notes.push({
      tone: 'muted',
      text:
        v.cases.length > 0
          ? "The results were removed after thirty days; the use cases below are read from the refusal's text."
          : 'The results were removed after thirty days.',
    })
  if (v.stale !== null)
    notes.push({
      tone: 'muted',
      text: `These results are of round ${v.stale.round}${v.stale.onSha === null ? '' : `, on ${v.stale.onSha}`} — an earlier commit than this one${v.stale.now === null ? '' : ` (${v.stale.now})`}.`,
    })
  if (v.running && !v.gone)
    notes.push({ tone: 'muted', text: 'The run is still writing; this is what is there so far.' })
  for (const u of v.unreadable)
    notes.push({
      tone: 'no',
      text: `${u.file} could not be read${v.running ? ' yet (the run is still writing it)' : ''}: ${u.why}`,
    })
  return notes
}

/** What a lightbox opens: one use case's page steps that have an image, each with its caption. */
export function lightboxOf(m: UseCaseModel): LightboxEntry[] {
  return lightboxOfRows(m.rows)
}

export type OpenImage = NonNullable<Extract<StepRow, { kind: 'page' }>['open']>

/** One picture the arrow keys walk: its row in the list, and whether it is the page before the act or the page after. */
export type LightboxEntry = Omit<OpenImage, 'after'> & { row: number; side: 'before' | 'after' }

/**
 * The images of a row list in step order: what the arrow keys walk, and the only list of them. A `do:` with a before
 * picture is two entries, the page before with its marks, then the page after, unmarked.
 */
export const lightboxOfRows = (rows: readonly StepRow[]): LightboxEntry[] =>
  rows.flatMap((r, row): LightboxEntry[] => {
    if (r.kind !== 'page' || r.href === null || r.open === null) return []
    const { after, ...open } = r.open
    if (after === null) return [{ ...open, row, side: 'after' }]
    return [
      { ...open, row, side: 'before' },
      { ...open, href: after, marks: null, row, side: 'after' },
    ]
  })

export interface Rect {
  left: number
  top: number
  width: number
  height: number
}

/** The part of a thumbnail a picture can fill: its 160 × 100 border box less the 2 px border of a failed step. */
const THUMB = { w: 156, h: 96 }

/** The part of the picture a thumbnail shows, in the picture's own pixels; null where there is nothing to look at. */
export function cropOf(marks: StepMarks | null, frame = THUMB, pad = 12): Rect | null {
  if (marks === null || marks.boxes.length === 0) return null
  const { width: pw, height: ph } = marks.picture
  const l = Math.max(0, Math.min(...marks.boxes.map((b) => b.left)) - pad)
  const t = Math.max(0, Math.min(...marks.boxes.map((b) => b.top)) - pad)
  const r = Math.min(pw, Math.max(...marks.boxes.map((b) => b.right)) + pad)
  const b = Math.min(ph, Math.max(...marks.boxes.map((x) => x.bottom)) + pad)
  let w = r - l
  let h = b - t
  const ratio = frame.w / frame.h
  // Grow to the frame's shape, but never past the picture's edge, and never below what holds the boxes.
  if (w / h < ratio) w = Math.min(Math.max(w, h * ratio), pw)
  else h = Math.min(Math.max(h, w / ratio), ph)
  const left = Math.min(Math.max(0, (l + r) / 2 - w / 2), pw - w)
  const top = Math.min(Math.max(0, (t + b) / 2 - h / 2), ph - h)
  return { left, top, width: w, height: h }
}

/** A crop drawn inside a frame, contained and centred: the scale, the part it fills, and where the whole picture lies. */
export function fitOf(
  crop: Rect,
  picture: { width: number; height: number },
  frame = THUMB,
): { scale: number; inner: Rect; img: Rect } {
  const scale = Math.min(frame.w / crop.width, frame.h / crop.height)
  const width = crop.width * scale
  const height = crop.height * scale
  const inner = { left: (frame.w - width) / 2, top: (frame.h - height) / 2, width, height }
  // `img` is relative to `inner`, which clips it.
  const img = {
    left: -crop.left * scale,
    top: -crop.top * scale,
    width: picture.width * scale,
    height: picture.height * scale,
  }
  return { scale, inner, img }
}

type Side = 'above' | 'below' | 'right' | 'left'

/**
 * Where a label sits: its own side where it fits, else the first that does, else `under` (the list below the picture).
 * `size` is the label's width and height in the picture's pixels, so the caller says how large the picture is drawn.
 */
export function placeOf(
  label: { x: number; y: number; at: Side },
  box: { left: number; top: number; right: number; bottom: number },
  picture: { width: number; height: number },
  size: { w: number; h: number },
  taken: readonly Side[] = [],
): Side | 'under' {
  const rectOf = (at: Side) => {
    // Its own side is where the label was put; another is anchored to that side of the box.
    const { x, y } = at === label.at ? label : anchorOf(box, at)
    switch (at) {
      case 'above':
        return { l: x, t: y - size.h, r: x + size.w, b: y }
      case 'below':
      case 'right':
        return { l: x, t: y, r: x + size.w, b: y + size.h }
      case 'left':
        return { l: x - size.w, t: y, r: x, b: y + size.h }
    }
  }
  const fits = (at: Side) => {
    // A side of the box another label already moved to would put the two at one point.
    if (at !== label.at && taken.includes(at)) return false
    const q = rectOf(at)
    const inside = q.l >= 0 && q.t >= 0 && q.r <= picture.width && q.b <= picture.height
    const covers = q.l < box.right && q.r > box.left && q.t < box.bottom && q.b > box.top
    return inside && !covers
  }
  const order: Side[] = [label.at, ...(['above', 'below', 'right', 'left'] as const).filter((a) => a !== label.at)]
  return order.find(fits) ?? 'under'
}

/** The point a label is anchored at when it sits on this side of its box. */
export function anchorOf(
  box: { left: number; top: number; right: number; bottom: number },
  at: Side,
): { x: number; y: number } {
  switch (at) {
    case 'above':
      return { x: box.left, y: box.top }
    case 'below':
      return { x: box.left, y: box.bottom }
    case 'right':
      return { x: box.right, y: box.top }
    case 'left':
      return { x: box.left, y: box.top }
  }
}

/** The enlarged view of a small difference, in the picture's pixels: only an `align` of under 8 px and over 0 has one. */
export function zoomOf(marks: StepMarks | null, side = 40): Rect | null {
  const c = marks?.compared
  if (marks == null || c == null || c.kind !== 'align' || !(c.by > 0 && c.by < 8) || marks.boxes.length === 0)
    return null
  const { width: pw, height: ph } = marks.picture
  const vertical = c.edge === 'left' || c.edge === 'right' || c.edge === 'center'
  const at = (b: StepMarks['boxes'][number]) =>
    vertical
      ? c.edge === 'left'
        ? b.left
        : c.edge === 'right'
          ? b.right
          : (b.left + b.right) / 2
      : c.edge === 'top'
        ? b.top
        : c.edge === 'bottom'
          ? b.bottom
          : (b.top + b.bottom) / 2
  const along = marks.boxes.map(at)
  const mid = (Math.min(...along) + Math.max(...along)) / 2
  // Across the other axis: centred where the boxes come nearest (the middle of the gap, or of their overlap).
  const lo = marks.boxes.map((b) => (vertical ? b.top : b.left))
  const hi = marks.boxes.map((b) => (vertical ? b.bottom : b.right))
  const other = (Math.max(...lo) + Math.min(...hi)) / 2
  const w = Math.min(side, vertical ? pw : ph)
  const h = Math.min(side, vertical ? ph : pw)
  const clamp = (v: number, size: number, max: number) => Math.min(Math.max(0, v - size / 2), max - size)
  return vertical
    ? { left: clamp(mid, w, pw), top: clamp(other, h, ph), width: w, height: h }
    : { left: clamp(other, h, pw), top: clamp(mid, w, ph), width: h, height: w }
}

/**
 * One square per acceptance round on a use case's title line (#1962). Everything it says is decided here, from what the
 * disk and the log gave: colour, title and dashed outline, never a pixel.
 */
export interface Square {
  round: number
  /** `hollow` is a use case that did not run, did not exist, or whose round could not be read: never red. */
  state: 'green' | 'red' | 'hollow'
  /** Results written on an earlier commit than the round's own `verify` ran on. */
  dashed: boolean
  title: string
}

/** What one lower round's newest execution gave, statuses only; `read` is null where nothing could be read, and `why` says so. */
export interface RoundRead {
  round: number
  read: { cases: { name: string; status: string }[]; unreadable: number } | null
  why: string
  dashed: boolean
}

/** What the page streams in: the lower rounds' reads, or a sentence where the read itself failed. */
export type RoundSquares = { rounds: RoundRead[] } | { problem: string }

/** A `<round>-<k>` directory name's round and execution, or null for any other name (`VERIFY_ROUND`). */
const roundDir = (name: string): { round: number; k: number } | null => {
  const m = /^(\d+)-(\d+)$/.exec(name)
  return m === null ? null : { round: Number(m[1]), k: Number(m[2]) }
}

/**
 * The rounds an attempt ran acceptance in, oldest first: a listed directory, or a round the log says acceptance ran in
 * (`logged`). A round whose directory expired is still there, so the count stays true.
 */
export function roundsOf(listed: readonly string[], logged: readonly number[]): number[] {
  const all = new Set(logged)
  for (const name of listed) {
    const d = roundDir(name)
    if (d !== null) all.add(d.round)
  }
  return [...all].sort((a, b) => a - b)
}

/** The newest execution's directory name of `round` among `listed` (the highest `k`, as `readAcceptance` picks), or null. */
export function newestExecutionOf(listed: readonly string[], round: number): string | null {
  let best: { name: string; k: number } | null = null
  for (const name of listed) {
    const d = roundDir(name)
    if (d !== null && d.round === round && (best === null || d.k > best.k)) best = { name, k: d.k }
  }
  return best === null ? null : best.name
}

/**
 * Whether a lower round's results are of an earlier commit: its newest execution recorded `recorded`, and the log says
 * `logged` is what its `verify` ran on. Where the log says nothing it is not dashed (empty is unknown, never a guess);
 * where the directory recorded no commit it never was this round's.
 */
export const staleRound = (recorded: string | null, logged: string | null): boolean =>
  sha7(logged) === null ? false : sha7(recorded) !== sha7(logged)

/** Each use case's name and which occurrence of that name it is, in order: `a#1`, `b#1`, `a#2`. Never the name alone. */
export const nameKeys = (cases: readonly { name: string }[]): string[] => {
  const seen = new Map<string, number>()
  return cases.map((c) => {
    const n = (seen.get(c.name) ?? 0) + 1
    seen.set(c.name, n)
    return `${c.name}#${n}`
  })
}

const stateOf = (status: string): Square['state'] =>
  status === 'passed' ? 'green' : status === 'failed' ? 'red' : 'hollow'
const saysOf = (status: string): string =>
  status === 'passed'
    ? 'passed'
    : status === 'failed'
      ? 'failed'
      : status === 'broken'
        ? 'could not run'
        : 'did not run'

/**
 * One use case's squares over `rounds`, oldest first. `key` is its `name#n` (`nameKeys`); `top` is the round the page
 * already read, whose colour comes from the view and whose dashed outline is `view.stale`. A use case absent from a lower
 * round's newest execution is hollow, *did not exist yet*, or *could not be read* where an unreadable file may have held it.
 */
export function squaresOf(input: {
  key: string
  rounds: readonly number[]
  top: { round: number; status: string | null; dashed: boolean; gone?: boolean }
  lower: readonly RoundRead[]
}): Square[] {
  const lowerOf = new Map(input.lower.map((r) => [r.round, r]))
  return input.rounds.map((round): Square => {
    const label = `round ${round}`
    if (round === input.top.round) {
      const { status, dashed } = input.top
      const note = dashed ? ' (on an earlier commit)' : ''
      // Cases read back from a refusal's text are not an execution's result: the directory is gone, and the square says so.
      if (input.top.gone === true) return { round, state: 'hollow', dashed, title: `${label}: results removed${note}` }
      if (status === null) return { round, state: 'hollow', dashed, title: `${label}: no result${note}` }
      return { round, state: stateOf(status), dashed, title: `${label}: ${saysOf(status)}${note}` }
    }
    const r = lowerOf.get(round)
    if (r === undefined) return { round, state: 'hollow', dashed: false, title: `${label}: results removed` }
    if (r.read === null) return { round, state: 'hollow', dashed: false, title: `${label}: ${r.why}` }
    const note = r.dashed ? ' (on an earlier commit)' : ''
    const keys = nameKeys(r.read.cases)
    const at = keys.indexOf(input.key)
    if (at < 0) {
      const why = r.read.unreadable > 0 ? 'could not be read' : 'did not exist yet'
      return { round, state: 'hollow', dashed: r.dashed, title: `${label}: ${why}${note}` }
    }
    const status = r.read.cases[at]!.status
    return { round, state: stateOf(status), dashed: r.dashed, title: `${label}: ${saysOf(status)}${note}` }
  })
}

/**
 * What the squares need of each use case the view lists, in `useCasesOf`'s order: its `name#n` and its status in the top
 * round, which the view itself read. A use case that was red only in an earlier execution of the round has none in the newest.
 */
export function squareSlotsOf(v: AcceptanceView): { key: string; status: string | null }[] {
  const now = new Set(v.cases.map((c) => c.key))
  const all = [
    ...v.cases.map((c) => ({ name: c.name, status: v.gone ? null : (c.status as string | null) })),
    ...v.earlierRed.filter((c) => !now.has(c.key)).map((c) => ({ name: c.name, status: null as string | null })),
  ]
  const keys = nameKeys(all)
  return all.map((c, i) => ({ key: keys[i]!, status: c.status }))
}

/**
 * Whether the very step a blocked line names still fails in these results (#1991): the use case by its title and, where
 * the line carries one, by its `caseKey` (a same-titled case with other words is another case); and in it the step at
 * `stepIndex` that failed or broke and whose sentence is the blocked one. Where the results have no step at that place
 * (fewer steps, or no index) in a case of the same key, any step of the case is looked at. A case whose steps are gone (results expired, rebuilt
 * from the refusal's text) is held to the failed step that text kept. A case's own status is not asked: another step of
 * it may be the one that is red now.
 */
export const stillBlocked = (
  b: { useCase: string; sentence: string; stepIndex: number; caseKey?: string },
  cases: readonly (Pick<AcceptanceCase, 'name' | 'steps'> &
    Partial<Pick<AcceptanceCase, 'failed' | 'caseKey' | 'failedAll'>>)[],
): boolean => {
  const red = (s: AcceptanceStep | null | undefined): boolean =>
    s != null && (s.status === 'failed' || s.status === 'broken') && sentenceOfStep(s.name).includes(b.sentence)
  return cases.some((c) => {
    if (c.name !== b.useCase) return false
    const wanted = b.caseKey ?? ''
    const inRange = b.stepIndex >= 0 && b.stepIndex < c.steps.length
    // A case with steps is always held to the key: a shorter same-titled case is another case, not the shortened one.
    if (wanted !== '') {
      const own = c.steps.length > 0 ? caseKeyOf(c) : (c.caseKey ?? null)
      if (own !== null && own !== wanted) return false
    }
    if (c.steps.length === 0) return (c.failedAll ?? [c.failed]).some(red)
    return inRange ? red(c.steps[b.stepIndex]) : c.steps.some((s) => red(s))
  })
}
