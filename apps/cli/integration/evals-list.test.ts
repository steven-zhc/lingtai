/**
 * `listEvals` on a real folder (#1995): an eval whose `entry.ts` cannot be read is a failure, never an eval that is
 * not there. Needs a filesystem that honours directory modes, so it is skipped for root and on Windows.
 */
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Effect } from 'effect'
import { afterEach, describe, expect, it } from 'vitest'

import { evalsMain, listEvals } from '../src/evals/run.ts'

const enforced = process.platform !== 'win32' && process.getuid?.() !== 0
const made: string[] = []

afterEach(async () => {
  for (const d of made.splice(0)) {
    await chmod(join(d, 'locked'), 0o755).catch(() => undefined)
    await rm(d, { recursive: true, force: true })
  }
})

const twoEvals = async (): Promise<string> => {
  const root = await mkdtemp(join(tmpdir(), 'evals-list-'))
  made.push(root)
  for (const name of ['open', 'locked']) {
    await mkdir(join(root, name), { recursive: true })
    await writeFile(join(root, name, 'entry.ts'), '')
  }
  await mkdir(join(root, 'no-entry'))
  return root
}

describe.skipIf(!enforced)('listEvals on a folder it cannot read into', () => {
  it('lists an eval that has an entry and leaves out a folder that has none', async () => {
    const root = await twoEvals()
    expect(await Effect.runPromise(listEvals(root))).toEqual(['locked', 'open'])
  })

  it('fails, naming the file, where one eval folder is denied', async () => {
    const root = await twoEvals()
    await chmod(join(root, 'locked'), 0o000)
    const failed = await Effect.runPromise(listEvals(root).pipe(Effect.flip))
    expect(failed.message).toContain(join(root, 'locked', 'entry.ts'))
  })

  it('exits 1 on --dry without grading the other eval', async () => {
    const root = await twoEvals()
    await chmod(join(root, 'locked'), 0o000)
    const out: string[] = []
    const code = await Effect.runPromise(
      evalsMain(['--dry'], {
        evalsDir: root,
        launch: () => Effect.die('no browser'),
        serve: () => Effect.die('no server'),
        out: (l) => void out.push(l),
        signal: new AbortController().signal,
        installed: () => Effect.succeed(true),
      }),
    )
    expect(code).toBe(1)
    expect(out.join('\n')).toContain('entry.ts')
    expect(out.join('\n')).not.toContain('对')
  })
})
