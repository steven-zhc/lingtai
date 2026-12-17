/** `verify run` through `@effect/cli` (#1685): what its flag parsing hands `verifyRun`, and the refusal behind it. */
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { type Runners } from '../src/cli.ts'
import { runCli } from '../test/cli.ts'

async function capture(
  args: string[],
  runners: Partial<Runners> = {},
): Promise<{ code: number; out: string; err: string }> {
  let out = ''
  let err = ''
  vi.spyOn(process.stdout, 'write').mockImplementation((t: string | Uint8Array) => ((out += String(t)), true))
  vi.spyOn(process.stderr, 'write').mockImplementation((t: string | Uint8Array) => ((err += String(t)), true))
  vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void (out += `${a.join(' ')}\n`))
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void (err += `${a.join(' ')}\n`))
  const code = await runCli(['node', 'lingtai', ...args], runners)
  return { code, out, err }
}

const saved = process.env['NO_COLOR']
beforeEach(() => {
  process.env['NO_COLOR'] = '1'
})
afterEach(() => {
  vi.restoreAllMocks()
  if (saved === undefined) delete process.env['NO_COLOR']
  else process.env['NO_COLOR'] = saved
})

function recording<T>(): { seen: T[]; run: (request: T) => Effect.Effect<number> } {
  const seen: T[] = []
  return { seen, run: (request) => (seen.push(request), Effect.succeed(0)) }
}

describe('lingtai verify run', () => {
  it('keeps off unless --keep is written, and passes the other flags through', async () => {
    const r = recording<Parameters<Runners['verify']>[0]>()
    const codes = [
      (await capture(['verify', 'run', 's.md', '--base', 'http://x'], { verify: r.run })).code,
      (await capture(['verify', 'run', 's.md', '--env', 'web'], { verify: r.run })).code,
      (await capture(['verify', 'run', 's.md', '--env', 'web', '--keep'], { verify: r.run })).code,
      (await capture(['verify', 'run', 's.md', '--base', 'http://x', '--keep=false'], { verify: r.run })).code,
    ]
    expect(codes).toEqual([0, 0, 0, 0])
    const base = { cases: 's.md', base: null, env: null, project: null, here: false, seed: null, out: null }
    expect(r.seen).toEqual([
      { ...base, base: 'http://x', keep: false },
      { ...base, env: 'web', keep: false },
      { ...base, env: 'web', keep: true },
      { ...base, base: 'http://x', keep: false },
    ])
  })

  it('still refuses --keep with --base, exit 2', async () => {
    const a = await capture(['verify', 'run', '/nonexistent.md', '--base', 'http://x', '--keep'])
    expect(a.code).toBe(2)
    expect(a.err).toContain('--project, --keep and --here are for --env')
  })
})
