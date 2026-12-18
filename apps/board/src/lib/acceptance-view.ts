/**
 * What an attempt's build row shows of its acceptance run (#1651): a pure reduce of one `allure-results/` directory
 * (0132 §10). It is type-only towards `task.ts` and imports nothing server-side, so `evidence.tsx` (`'use client'`) can
 * import its types.
 *
 * **One directory is one execution.** A step's screenshot, verdict and reason are the attachments written on that step
 * in that directory, so what a use case shows is never paired with another execution's file by position or by name.
 */

export interface AcceptanceStep {
  name: string
  status: string
  message: string | null
  /** The line, from the `line` parameter; null for a result written before #1651. */
  line: number | null
  /** The snapshot line of the element a failed `check:` read its value from; null where none was recorded. */
  readFrom: string | null
  /** This step's own screenshot, as the board route that serves it; null where it is not servable. */
  screenshot: string | null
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
  /** The step that failed or broke, the first one; null for a passed use case. */
  failed: AcceptanceStep | null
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

/**
 * The commit the last `build` outcome of `round` says its `verify` action ran on: the fallback for a results directory
 * that recorded none. A `verify` that was not reached or never started has an `onSha` and no results, so it says nothing.
 */
export function verifiedOnSha(events: readonly { type: string; data: unknown }[], round: number): string | null {
  let found: string | null = null
  for (const e of events) {
    if (e.type !== 'StepEnded') continue
    const o = (e.data as { outcome?: { step?: unknown; round?: unknown; actions?: unknown } } | null)?.outcome
    if (o?.step !== 'build' || o.round !== round || !Array.isArray(o.actions)) continue
    found = null
    for (const a of o.actions as { plugin?: unknown; onSha?: unknown; result?: { _tag?: unknown } }[]) {
      const tag = a?.result?._tag
      if (a?.plugin !== 'verify' || tag === 'NotReached' || tag === 'NeverStarted') continue
      if (typeof a.onSha === 'string') found = sha7(a.onSha) ?? found
    }
  }
  return found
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
    return {
      name: str(s.name) ?? '',
      status: str(s.status) ?? 'unknown',
      message: str(s.statusDetails?.message),
      line: lineOf(s.parameters),
      readFrom: param(s.parameters, 'read from'),
      screenshot: hrefOf(attach(s.attachments, 'screenshot'), href),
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
