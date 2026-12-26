import { join } from 'node:path'

import {
  lastAcceptanceRound,
  readEvidenceOfRed,
  spentIn,
  verifiedOnSha,
  VERIFY_KEEP_MS,
  VERIFY_NAME,
  VERIFY_ROUND,
} from '@lingtai/domain'

import {
  type AcceptanceCase,
  type AcceptanceView,
  distinctSha7,
  inCasesOrder,
  keyed,
  newestExecutionOf,
  parseResult,
  type RoundRead,
  sameFailure,
  spanOf,
  staleRound,
} from './acceptance-view.ts'
import type { VerifyIo } from './verify-files.ts'

/**
 * The disk half of an attempt's acceptance block (#1651). It is called by `loadAttemptTab` and by no other loader, so
 * the layout's `loadTask` never reads the disk per attempt (0118 §2: only the chosen attempt is sent).
 *
 * It reads through the injected `VerifyIo` that #1650's routes use, never follows a link, and treats only *absent* as
 * null: a read that fails for any other reason throws, and the caller says so rather than drawing nothing.
 */

const absent = (err: unknown): boolean => {
  const code = (err as { code?: unknown } | null)?.code
  return code === 'ENOENT' || code === 'ENOTDIR'
}
async function orNull<A>(f: () => Promise<A>): Promise<A | null> {
  try {
    return await f()
  } catch (err) {
    if (absent(err)) return null
    throw err
  }
}

const dirNames = async (io: VerifyIo, path: string): Promise<{ name: string; isDirectory(): boolean }[] | null> =>
  orNull(() => io.readdir(path)).then((l) => (l === null ? null : [...l]))

/** `runs/<project>/<runId>/verify`, found as #1650 finds a run: by walking the projects, never from the URL. */
async function verifyDirOf(io: VerifyIo, runId: string): Promise<string | null> {
  const runs = join(io.home, 'runs')
  for (const project of (await dirNames(io, runs)) ?? []) {
    if (!project.isDirectory()) continue
    let path = join(runs, project.name)
    let found = true
    for (const part of [runId, 'verify']) {
      path = join(/*turbopackIgnore: true*/ path, part)
      const st = await orNull(() => io.lstat(path))
      if (st === null || !st.isDirectory()) {
        found = false
        break
      }
    }
    if (found) return path
  }
  return null
}

/**
 * Whether the run's `verify/` holds a round's `allure-results/` right now (#1961): the one fact the log cannot prove, since
 * a model call, a completed `verify` action and a results directory are three different things. One walk to the run's
 * directory and one listing of it, asked of the attempts whose log shows a `build` and of no other; **only an absent path is no**: any other failure (EACCES, EIO) throws, so the caller says so rather than hiding results that are there.
 */
export async function resultsExist(io: VerifyIo, runId: string): Promise<boolean> {
  const verify = await verifyDirOf(io, runId)
  if (verify === null) return false
  for (const d of (await dirNames(io, verify)) ?? []) {
    if (!d.isDirectory() || !VERIFY_ROUND.test(d.name)) continue
    const st = await orNull(() => io.lstat(join(/*turbopackIgnore: true*/ verify, d.name, 'allure-results')))
    if (st !== null && st.isDirectory()) return true
  }
  return false
}

const decode = (b: Uint8Array): string => new TextDecoder().decode(b)

interface Execution {
  cases: AcceptanceCase[]
  unreadable: { file: string; why: string }[]
  newest: number
}

/** One `<round>-<k>/allure-results/`: every regular file read once, and each result parsed against this directory's own. */
async function readExecution(
  io: VerifyIo,
  dir: string,
  route: string,
  /** Whether the `.txt` attachments are read: the squares need statuses only (#1962). */
  withText = true,
): Promise<Execution | null> {
  const results = join(dir, 'allure-results')
  const st = await orNull(() => io.lstat(results))
  if (st === null || !st.isDirectory()) return null
  const listed = await dirNames(io, results)
  if (listed === null) return null
  let newest = st.mtimeMs ?? 0
  const texts = new Map<string, string>()
  const resultFiles: string[] = []
  for (const { name } of [...listed].sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const path = join(results, name)
    const f = await orNull(() => io.lstat(path))
    if (f === null || !f.isFile()) continue
    newest = Math.max(newest, f.mtimeMs ?? 0)
    if (name.endsWith('-result.json')) resultFiles.push(name)
    else if (withText && name.endsWith('.txt')) {
      const body = await orNull(() => io.readFile(path))
      if (body !== null) texts.set(name, decode(body))
    }
  }
  const cases: Omit<AcceptanceCase, 'key' | 'sameAsBefore' | 'earlier'>[] = []
  const unreadable: { file: string; why: string }[] = []
  for (const file of resultFiles) {
    const body = await orNull(() => io.readFile(join(results, file)))
    if (body === null) continue
    const parsed = parseResult(
      decode(body),
      (source) => texts.get(source) ?? null,
      (source) => (VERIFY_NAME.test(source) ? `${route}/${source}` : null),
    )
    // A file that does not parse is said by name whether or not the step is still running: while it runs the file may
    // be half written, and the view says so (`running`), but a result is never left out of what is reported.
    if (parsed.ok) cases.push(parsed.value)
    else unreadable.push({ file, why: parsed.why })
  }
  return {
    cases: keyed(inCasesOrder(cases)).map((c) => ({ ...c, sameAsBefore: false, earlier: null })),
    unreadable,
    newest,
  }
}

/** The use cases the refusal's text names, read back: what a page can still say once the results are gone. */
function casesOfEvidence(text: string | null): AcceptanceCase[] {
  const byCase = new Map<string, AcceptanceCase>()
  for (const l of text === null ? [] : readEvidenceOfRed(text)) {
    const key = `${l.useCaseLine}:${l.useCase}`
    if (byCase.has(key)) continue
    const own = l.step === l.useCase && l.stepLine === l.useCaseLine
    byCase.set(key, {
      key,
      name: l.useCase,
      line: l.useCaseLine,
      status: 'failed',
      message: own ? l.message : null,
      start: 0,
      stop: 0,
      checks: 0,
      checksPassed: 0,
      steps: [],
      failed: own
        ? null
        : {
            name: l.step,
            status: 'failed',
            message: l.message,
            line: l.stepLine,
            readFrom: null,
            screenshot: null,
            look: null,
          },
      looks: [],
      trace: null,
      sameAsBefore: false,
      earlier: null,
    })
  }
  return inCasesOrder([...byCase.values()])
}

/**
 * The newest execution of the attempt's highest round, as the block draws it, and the failures of its earlier
 * executions that the newest does not repeat (a red first run whose rerun passed is still what the refusal rests on).
 *
 * Every unparsable result of every execution is said by name, and never drawn as `0 of 0`. Results of a round that was not
 * written for the commit the attempt is on carry `stale`. Where the directory is gone, the use cases come from the
 * refusal's text (`evidence`, the current build verdict's) where it has them.
 *
 * Null when the attempt never ran acceptance; `gone` when the log shows it did and the directory is absent.
 */
export async function readAcceptance(
  io: VerifyIo,
  input: {
    runId: string
    events: readonly { type: string; data: unknown }[]
    /** Whether the `build` step is running now. */
    running: boolean
    /**
     * Whether results written at a commit are the attempt's now: `sha` is the commit the results directory recorded
     * (`commit`), null where it recorded none, and undefined where there is no directory to ask. It is the commit that
     * settles it and never the round number, which a person's rounds and a clean base merge each move apart from the head.
     */
    onThisCommit: (sha: string | null | undefined) => boolean
    /** The attempt's head, the one the page says as `head …`; null where unknown. */
    head?: string | null
    /** The current build verdict's evidence, which holds the refusal's use case lines; null where there is none. */
    evidence: string | null
  },
): Promise<AcceptanceView | null> {
  // Where the newest execution's directory recorded no commit, the `verify` action of that round's `build` outcome says it,
  // but only once the step has ended: while it runs, the round's last outcome is a previous invocation's, not this one's.
  const ranOn = (round: number): string | null => (input.running ? null : verifiedOnSha(input.events, round))
  const staleOf = (round: number, sha: string | null | undefined, shown: string | null): AcceptanceView['stale'] =>
    input.onThisCommit(sha) ? null : { round, onSha: shown, now: distinctSha7([input.head])[0] ?? null }
  const goneView = (round: number, executions: number, stale?: AcceptanceView['stale']): AcceptanceView => {
    const onSha = distinctSha7([ranOn(round)])
    const staled = stale === undefined ? staleOf(round, undefined, onSha[0] ?? null) : stale
    return {
      round: `${round}`,
      executions,
      cases: staled === null ? casesOfEvidence(input.evidence) : [],
      earlierRed: [],
      unreadable: [],
      running: input.running,
      durationMs: null,
      costUsd: spentIn(input.events, round),
      keptUntil: null,
      zip: null,
      gone: true,
      onSha,
      stale: staled,
      listed: [],
    }
  }
  const verify = await verifyDirOf(io, input.runId)
  const dirs = verify === null ? [] : ((await dirNames(io, verify)) ?? [])
  const rounds = dirs
    .filter((d) => d.isDirectory() && VERIFY_ROUND.test(d.name))
    .map((d) => {
      const [r, k] = d.name.split('-').map(Number) as [number, number]
      return { name: d.name, r, k }
    })
  if (rounds.length === 0) {
    const last = lastAcceptanceRound(input.events)
    // No round to name: the evidence is only ever of a verdict about this head, so it is this commit's.
    if (last === null) return casesOfEvidence(input.evidence).length === 0 ? null : goneView(0, 0, null)
    return goneView(last, 0)
  }
  const top = Math.max(...rounds.map((x) => x.r))
  const mine = rounds.filter((x) => x.r === top).sort((a, b) => a.k - b.k)
  const latest = mine[mine.length - 1]!
  const routeOf = (name: string) => `/api/verify/${input.runId}/${name}`
  const route = routeOf(latest.name)
  const now = await readExecution(io, join(/*turbopackIgnore: true*/ verify!, latest.name), route)
  const earlier: { name: string; ex: Execution }[] = []
  for (const e of mine.slice(0, -1)) {
    const ex = await readExecution(io, join(/*turbopackIgnore: true*/ verify!, e.name), routeOf(e.name))
    if (ex !== null) earlier.push({ name: e.name, ex })
  }
  if (now === null) return goneView(top, mine.length)
  // The commit the newest execution wrote its results at; a directory that recorded none is of an unknown commit.
  const recorded = await orNull(() => io.readFile(join(verify!, latest.name, 'commit')))
  const sha = recorded === null ? null : decode(recorded).trim() || null
  const recordedBy: (string | null)[] = []
  for (const e of mine) {
    const body = e === latest ? recorded : await orNull(() => io.readFile(join(verify!, e.name, 'commit')))
    recordedBy.push(body === null ? null : decode(body).trim() || null)
  }
  // Only the newest execution is the one the round's last `verify` action ran: an earlier one's own file is all it has.
  // That fallback is for what is said; whether the results are this commit's is settled by the directory's own record.
  const newestSha = sha ?? ranOn(top)
  const onSha = distinctSha7([...recordedBy.slice(0, -1), newestSha])
  const before = earlier[earlier.length - 1]?.ex ?? null
  const cases = now.cases.map((c) => ({
    ...c,
    sameAsBefore: sameFailure(
      c,
      before?.cases.find((b) => b.key === c.key),
    ),
  }))
  // A use case red in an earlier execution and not red in the newest: the newest's own line (red) already says the rest.
  const stillRed = new Set(cases.filter((c) => c.status !== 'passed').map((c) => c.key))
  const lost = new Map<string, AcceptanceCase>()
  for (const { name, ex } of earlier)
    for (const c of ex.cases)
      if (c.status === 'failed' || c.status === 'broken') {
        if (!stillRed.has(c.key)) lost.set(c.key, { ...c, earlier: name })
      } else lost.delete(c.key)
  return {
    round: latest.name,
    executions: mine.length,
    cases,
    earlierRed: inCasesOrder([...lost.values()]),
    unreadable: [
      ...earlier.flatMap(({ name, ex }) => ex.unreadable.map((u) => ({ ...u, file: `${name}/${u.file}` }))),
      ...now.unreadable,
    ],
    running: input.running,
    durationMs: spanOf(cases),
    costUsd: spentIn(input.events, top),
    keptUntil: now.newest === 0 ? null : now.newest + VERIFY_KEEP_MS,
    zip: `${route}/allure-results.zip`,
    gone: false,
    onSha,
    stale: staleOf(top, sha, distinctSha7([newestSha])[0] ?? null),
    listed: rounds.map((x) => x.name),
  }
}

/**
 * The rounds the log says ran acceptance in (#1962): a `build` outcome whose `verify` action ran on a commit
 * (`verifiedOnSha`), or an acceptance call's `RunSpent`. A round whose `verify` was not reached or never started is none.
 */
export function loggedRounds(events: readonly { type: string; data: unknown }[]): number[] {
  const candidates = new Set<number>()
  const spent = new Set<number>()
  for (const e of events) {
    const d = e.data as {
      for?: { _tag?: unknown; round?: unknown }
      outcome?: { step?: unknown; round?: unknown }
    } | null
    if (e.type === 'RunSpent' && d?.for?._tag === 'Acceptance' && typeof d.for.round === 'number')
      spent.add(d.for.round)
    if (e.type === 'StepEnded' && d?.outcome?.step === 'build' && typeof d.outcome.round === 'number')
      candidates.add(d.outcome.round)
  }
  return [...new Set([...spent, ...[...candidates].filter((r) => verifiedOnSha(events, r) !== null)])].sort(
    (a, b) => a - b,
  )
}

/**
 * The rounds below the top one, each read for its newest execution's result statuses only (#1962): one `lstat` and one read
 * per `-result.json`, never an attachment. Read in parallel, and one round's failure stays in its own `why`: the promise
 * this makes never rejects for a round, so one unreadable directory does not hide the others.
 */
export async function readRoundSquares(
  io: VerifyIo,
  input: {
    runId: string
    events: readonly { type: string; data: unknown }[]
    /** The `<round>-<k>` names `verify/` listed, as `readAcceptance` returned them. */
    listed: readonly string[]
    rounds: readonly number[]
    /** The round the page already read; it is not read again. */
    top: number
  },
): Promise<RoundRead[]> {
  const verify = await verifyDirOf(io, input.runId)
  return Promise.all(
    input.rounds
      .filter((round) => round !== input.top)
      .map(async (round): Promise<RoundRead> => {
        const gone = { round, read: null, why: 'results removed', dashed: false }
        try {
          const name = newestExecutionOf(input.listed, round)
          if (verify === null || name === null) return gone
          const dir = join(/*turbopackIgnore: true*/ verify, name)
          const ex = await readExecution(io, dir, '', false)
          if (ex === null) return { ...gone, why: 'no results were written' }
          const body = await orNull(() => io.readFile(join(dir, 'commit')))
          const recorded = body === null ? null : decode(body).trim() || null
          return {
            round,
            read: {
              cases: ex.cases.map((c) => ({ name: c.name, status: c.status })),
              unreadable: ex.unreadable.length,
            },
            why: '',
            dashed: staleRound(recorded, verifiedOnSha(input.events, round)),
          }
        } catch (err) {
          return {
            round,
            read: null,
            why: `could not be read: ${err instanceof Error ? err.message : String(err)}`,
            dashed: false,
          }
        }
      }),
  )
}
