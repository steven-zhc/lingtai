import { join } from 'node:path'

import { VERIFY_KEEP_MS, VERIFY_NAME, VERIFY_ROUND } from '@lingtai/domain'

import {
  type AcceptanceCase,
  type AcceptanceView,
  inScriptOrder,
  parseResult,
  sameFailure,
  spanOf,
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

/** What the attempt's own log says of its acceptance calls in one round: the cost, and whether there were any. */
export function spentIn(events: readonly { type: string; data: unknown }[], round: number): number | null {
  let sum = 0
  let seen = false
  for (const e of events) {
    if (e.type !== 'RunSpent') continue
    const d = e.data as { for?: { _tag?: string; round?: number }; costUsd?: number | null } | null
    if (d?.for?._tag !== 'Acceptance' || d.for.round !== round) continue
    seen = true
    if (typeof d.costUsd !== 'number') return null
    sum += d.costUsd
  }
  return seen ? sum : null
}

/** The highest round the log shows an acceptance call for, or null: the proof a directory once existed. */
export function lastAcceptanceRound(events: readonly { type: string; data: unknown }[]): number | null {
  let last: number | null = null
  for (const e of events) {
    if (e.type !== 'RunSpent') continue
    const d = e.data as { for?: { _tag?: string; round?: number } } | null
    if (d?.for?._tag === 'Acceptance' && typeof d.for.round === 'number') last = Math.max(last ?? 0, d.for.round)
  }
  return last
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
      path = join(path, part)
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

const decode = (b: Uint8Array): string => new TextDecoder().decode(b)

interface Execution {
  cases: AcceptanceCase[]
  unreadable: { file: string; why: string }[]
  newest: number
}

/** One `<round>-<k>/allure-results/`: every regular file read once, and each result parsed against this directory's own. */
async function readExecution(io: VerifyIo, dir: string, running: boolean, route: string): Promise<Execution | null> {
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
    else if (name.endsWith('.txt')) {
      const body = await orNull(() => io.readFile(path))
      if (body !== null) texts.set(name, decode(body))
    }
  }
  const cases: AcceptanceCase[] = []
  const unreadable: { file: string; why: string }[] = []
  for (const file of resultFiles) {
    const body = await orNull(() => io.readFile(join(results, file)))
    if (body === null) continue
    const parsed = parseResult(
      decode(body),
      (source) => texts.get(source) ?? null,
      (source) => (VERIFY_NAME.test(source) ? `${route}/${source}` : null),
    )
    // A file that does not parse while its step is running may be half written: it is skipped, and the next refresh
    // reads it. Otherwise it is said by name.
    if (parsed.ok) cases.push({ ...parsed.value, sameAsBefore: false })
    else if (!running) unreadable.push({ file, why: parsed.why })
  }
  return { cases: inScriptOrder(cases), unreadable, newest }
}

/**
 * The newest execution of the attempt's highest round, as the block draws it.
 *
 * Only that directory is drawn. Its earlier siblings are the same round's other executions (the automatic rerun of
 * §17, or another environment's), counted in `execution` and compared only to say a failure was the same both times:
 * an earlier directory is never rendered as a result of its own, so an unreadable one cannot appear as `0 of 0`.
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
  },
): Promise<AcceptanceView | null> {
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
    if (last === null) return null
    return {
      round: `${last}`,
      executions: 0,
      cases: [],
      unreadable: [],
      running: input.running,
      durationMs: null,
      costUsd: spentIn(input.events, last),
      keptUntil: null,
      zip: null,
      gone: true,
    }
  }
  const top = Math.max(...rounds.map((x) => x.r))
  const mine = rounds.filter((x) => x.r === top).sort((a, b) => a.k - b.k)
  const latest = mine[mine.length - 1]!
  const route = `/api/verify/${input.runId}/${latest.name}`
  const now = await readExecution(io, join(verify!, latest.name), input.running, route)
  const before =
    mine.length > 1 ? await readExecution(io, join(verify!, mine[mine.length - 2]!.name), true, route) : null
  const cases = (now?.cases ?? []).map((c) => ({
    ...c,
    sameAsBefore: sameFailure(
      c,
      before?.cases.find((b) => b.name === c.name),
    ),
  }))
  return {
    round: latest.name,
    executions: mine.length,
    cases,
    unreadable: now?.unreadable ?? [],
    running: input.running,
    durationMs: spanOf(cases),
    costUsd: spentIn(input.events, top),
    keptUntil: now === null || now.newest === 0 ? null : now.newest + VERIFY_KEEP_MS,
    zip: now === null ? null : `${route}/allure-results.zip`,
    gone: now === null,
  }
}
