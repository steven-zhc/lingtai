/** `lingtai seed` has run, write, merge, drop and list, and the old spelling under `verify` is gone (#1748). */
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

const allNever: Partial<Runners> = {
  seedRun: never('seed run'),
  seedWrite: never('seed write'),
  seedMerge: never('seed merge'),
  seedDrop: never('seed drop'),
  seedList: never('seed list'),
  verify: never('verify run'),
}

describe('lingtai seed, with its five verbs', () => {
  it('reaches seedRun with a sentence', async () => {
    const seen: unknown[] = []
    const runners: Partial<Runners> = { ...allNever, seedRun: (o) => (seen.push(o), Effect.succeed(0)) }
    const a = await capture(['seed', 'run', 'admins exist', '--name', 'admins'], runners)
    expect(a.code).toBe(0)
    expect(seen).toEqual([
      { sentence: 'admins exist', name: 'admins', env: null, project: null, keep: false, here: false },
    ])
  })

  it('runs a seed for the sentence "list": a verb is no collision any more', async () => {
    const seen: unknown[] = []
    const runners: Partial<Runners> = { ...allNever, seedRun: (o) => (seen.push(o), Effect.succeed(0)) }
    expect((await capture(['seed', 'run', 'list'], runners)).code).toBe(0)
    expect(seen).toEqual([{ sentence: 'list', name: null, env: null, project: null, keep: false, here: false }])
  })

  it('reaches seedWrite with `write "<sentence>"`', async () => {
    const seen: unknown[] = []
    const runners: Partial<Runners> = { ...allNever, seedWrite: (o) => (seen.push(o), Effect.succeed(0)) }
    const a = await capture(['seed', 'write', 'admins exist', '--env', 'web'], runners)
    expect(a.code).toBe(0)
    expect(seen).toEqual([{ sentence: 'admins exist', env: 'web', project: null }])
  })

  it('reaches seedMerge and seedDrop with the name', async () => {
    const merged: unknown[] = []
    const dropped: unknown[] = []
    const runners: Partial<Runners> = {
      ...allNever,
      seedMerge: (o) => (merged.push(o), Effect.succeed(0)),
      seedDrop: (o) => (dropped.push(o), Effect.succeed(0)),
    }
    expect((await capture(['seed', 'merge', 'admins'], runners)).code).toBe(0)
    expect((await capture(['seed', 'drop', 'admins', '--project', 'p'], runners)).code).toBe(0)
    expect(merged).toEqual([{ name: 'admins', project: null }])
    expect(dropped).toEqual([{ name: 'admins', project: 'p' }])
  })

  it('reaches seedList, with and without --project', async () => {
    const seen: unknown[] = []
    const runners: Partial<Runners> = { ...allNever, seedList: (o) => (seen.push(o), Effect.succeed(0)) }
    expect((await capture(['seed', 'list'], runners)).code).toBe(0)
    expect((await capture(['seed', 'list', '--project', 'p'], runners)).code).toBe(0)
    expect((await capture(['seed', 'list', '--here'], runners)).code).toBe(0)
    expect(seen).toEqual([
      { project: null, json: false, here: false },
      { project: 'p', json: false, here: false },
      { project: null, json: false, here: true },
    ])
  })

  it('prints the usage and exits 2 with no verb', async () => {
    const a = await capture(['seed'], allNever)
    expect(a.code).toBe(2)
    expect(a.err).toContain('lingtai seed run')
    expect(a.err).toContain('lingtai seed list')
  })
})

describe('the old spelling, under verify, which is gone', () => {
  it('is refused as any unknown subcommand is, and reaches no runner', async () => {
    const old = await capture(['verify', 'seed', 'x'], allNever)
    const unknown = await capture(['verify', 'bogus'], allNever)
    expect(old.code).toBe(unknown.code)
    expect(old.code).not.toBe(0)
  })
})
