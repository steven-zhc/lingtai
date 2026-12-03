/**
 * What the board serves of a run's acceptance results (#1650, 0132 §10): one file of
 * `runs/<project>/<runId>/verify/<round>/allure-results/`, and that directory as one zip.
 *
 * The guard is three patterns and nothing else. Next has decoded a route parameter once already, so `%2F` arrives as
 * `/` and `%252F` as `%2F`: neither character is in any pattern below. **Never `decodeURIComponent` here** — that is
 * the second decode `/api/run/[runId]` does. Every refusal is the same 404 as a missing file.
 */
import { join } from 'node:path'
import { crc32 } from 'node:zlib'

/** `attemptStream`'s `pass-{uuid}`. */
const RUN_ID = /^pass-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
/** `claimDir`'s `<round>-<k>`; it also keeps `verify/groups/` out of reach. */
const ROUND = /^\d+-\d+$/
/** A file Allure wrote: `<uuid>-attachment.png`, `<uuid>-attachment.zip`, `<uuid>-result.json`. */
const NAME = /^[A-Za-z0-9_-]+\.(png|zip|json)$/

const TYPES: Record<string, string> = { png: 'image/png', zip: 'application/zip', json: 'application/json' }

/** The content type of a servable file name, or null when the name is not one. */
export function fileType(name: string): string | null {
  const m = NAME.exec(name)
  return m ? (TYPES[m[1] as string] ?? null) : null
}

/** What a route asks of the disk. The real one is `node:fs/promises`; a test hands in a fake. */
export interface VerifyIo {
  /** `~/.lingtai`, from `stateDir()`. */
  home: string
  readdir(path: string): Promise<readonly { name: string; isDirectory(): boolean }[]>
  /** Never follows a link. */
  lstat(path: string): Promise<{ isFile(): boolean; isDirectory(): boolean }>
  readFile(path: string): Promise<Uint8Array>
}

const absent = (err: unknown): boolean => {
  const code = (err as { code?: unknown } | null)?.code
  return code === 'ENOENT' || code === 'ENOTDIR'
}

/** Only *absent* is null; an unreadable path throws, so no route answers success for evidence it could not read. */
async function orNull<A>(f: () => Promise<A>): Promise<A | null> {
  try {
    return await f()
  } catch (err) {
    if (absent(err)) return null
    throw err
  }
}

const notFound = (): Response => new Response('not found', { status: 404, headers: { 'Cache-Control': 'no-store' } })

/**
 * The run's `allure-results/` for `round`: found by walking `runs/*`, since the URL names no project. Project names
 * come off the disk and nothing from the URL becomes one. Every level must be a real directory, so a link at the run,
 * `verify`, the round or `allure-results` is not followed.
 */
async function resultsDir(io: VerifyIo, runId: string, round: string): Promise<string | null> {
  const runs = join(io.home, 'runs')
  const projects = await orNull(() => io.readdir(runs))
  for (const project of projects ?? []) {
    if (!project.isDirectory()) continue
    let path = join(runs, project.name)
    let found = true
    for (const part of [runId, 'verify', round, 'allure-results']) {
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

export async function serveVerifyFile(io: VerifyIo, runId: string, round: string, name: string): Promise<Response> {
  const type = RUN_ID.test(runId) && ROUND.test(round) ? fileType(name) : null
  if (type === null) return notFound()
  const dir = await resultsDir(io, runId, round)
  if (dir === null) return notFound()
  const path = join(dir, name)
  const st = await orNull(() => io.lstat(path))
  if (st === null || !st.isFile()) return notFound()
  const body = await orNull(() => io.readFile(path))
  if (body === null) return notFound()
  return new Response(new Uint8Array(body), { headers: { 'Content-Type': type, 'Cache-Control': 'no-store' } })
}

/**
 * The directory as one zip, for `npx allure open`. It reads no name from the URL, so the file allow-list does not
 * apply to its contents: every regular file, the `.txt` verdicts included. A file gone between the listing and the read
 * (a run still writing, a sweep) is skipped.
 */
export async function serveVerifyZip(io: VerifyIo, runId: string, round: string): Promise<Response> {
  if (!RUN_ID.test(runId) || !ROUND.test(round)) return notFound()
  const dir = await resultsDir(io, runId, round)
  if (dir === null) return notFound()
  const listed = await orNull(() => io.readdir(dir))
  if (listed === null) return notFound()
  const entries: ZipEntry[] = []
  for (const { name } of [...listed].sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const path = join(dir, name)
    const st = await orNull(() => io.lstat(path))
    if (st === null || !st.isFile()) continue
    const data = await orNull(() => io.readFile(path))
    if (data !== null) entries.push({ name, data })
  }
  return new Response(new Uint8Array(zip(entries)), {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${runId}-${round}-allure-results.zip"`,
      'Cache-Control': 'no-store',
    },
  })
}

export interface ZipEntry {
  name: string
  data: Uint8Array
}

/** A zip of `entries`, stored rather than deflated: the screenshots and traces in it are compressed already. */
export function zip(entries: readonly ZipEntry[]): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const { name, data } of entries) {
    const nameBytes = Buffer.from(name, 'utf8')
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4) // version needed
    local.writeUInt16LE(0x0800, 6) // flags: UTF-8 names
    local.writeUInt16LE(0, 8) // method: stored
    local.writeUInt16LE(0, 10) // time
    local.writeUInt16LE(0x21, 12) // date: 1980-01-01
    local.writeUInt32LE(crc32(data), 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(data.length, 22)
    local.writeUInt16LE(nameBytes.length, 26)
    local.writeUInt16LE(0, 28)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(20, 4) // version made by
    local.copy(central, 6, 4, 30) // needed … extra length: the same fields, in the same order
    central.writeUInt32LE(offset, 42)
    locals.push(local, nameBytes, Buffer.from(data))
    centrals.push(central, nameBytes)
    offset += 30 + nameBytes.length + data.length
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(centralSize, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, ...centrals, end])
}
