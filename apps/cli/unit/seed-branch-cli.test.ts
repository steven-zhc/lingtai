/** `verify seed` keeps its positional sentence and gains `new`, `merge` and `drop` (#1705). */
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { type Runners } from '../src/cli.ts'
import { runCli } from '../test/cli.ts'

async function capture(args: string[], runners: Partial<Runners> = {}): Promise<{ code: number; err: string }> {
  let err = ''
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true)
  vi.spyOn(process.stderr, 'write').mockImplementation((t: string | Uint8Array) => ((err += String(t)), true))
  vi.spyOn(console, 'log').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void (err += `${a.join(' ')}\n`))
  const code = await runCli(['node', 'lingtai', ...args], runners)
  return { code, err }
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

const never = (what: string) => () => Effect.die(new Error(`${what} was not expected`))

describe('lingtai verify seed, with its subcommands', () => {
  it('still reaches verifySeed with a sentence', async () => {
    const seen: unknown[] = []
    const runners: Partial<Runners> = {
      verifySeed: (o) => (seen.push(o), Effect.succeed(0)),
      seedNew: never('seed new'),
      seedMerge: never('seed merge'),
      seedDrop: never('seed drop'),
    }
    const a = await capture(['verify', 'seed', 'admins exist', '--name', 'admins'], runners)
    expect(a.code).toBe(0)
    expect(seen).toEqual([{ sentence: 'admins exist', name: 'admins', env: null, project: null, keep: false }])
  })

  it('reaches seedNew with `new "<sentence>"`', async () => {
    const seen: unknown[] = []
    const runners: Partial<Runners> = {
      verifySeed: never('verify seed'),
      seedNew: (o) => (seen.push(o), Effect.succeed(0)),
    }
    const a = await capture(['verify', 'seed', 'new', 'admins exist', '--env', 'web'], runners)
    expect(a.code).toBe(0)
    expect(seen).toEqual([{ sentence: 'admins exist', env: 'web', project: null }])
  })

  it('reaches seedMerge and seedDrop with the name', async () => {
    const merged: unknown[] = []
    const dropped: unknown[] = []
    const runners: Partial<Runners> = {
      verifySeed: never('verify seed'),
      seedMerge: (o) => (merged.push(o), Effect.succeed(0)),
      seedDrop: (o) => (dropped.push(o), Effect.succeed(0)),
    }
    expect((await capture(['verify', 'seed', 'merge', 'admins'], runners)).code).toBe(0)
    expect((await capture(['verify', 'seed', 'drop', 'admins', '--project', 'p'], runners)).code).toBe(0)
    expect(merged).toEqual([{ name: 'admins', project: null }])
    expect(dropped).toEqual([{ name: 'admins', project: 'p' }])
  })
})
