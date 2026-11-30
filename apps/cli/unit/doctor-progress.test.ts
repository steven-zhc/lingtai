/** `lingtai doctor` while it runs (#716): the step in flight, the time each took, and when the line is drawn. */
import type { Runtime } from '@lingtai/agent'
import type { StoreChoice } from '@lingtai/env'
import type { LogQueries } from '@lingtai/event-store'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import type { Projection } from '@lingtai/projector'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  type DoctorProgress,
  type DoctorReach,
  type DoctorReport,
  runDoctor as runDoctorEffect,
  tally,
} from '../src/doctor.ts'
import { doctorProgress, type Spinner } from '../src/steps.ts'
import { fakeSandbox } from '../test/sandbox-fakes.ts'

// `runDoctor` is an Effect; these tests read the report it yields.
const runDoctor = (...a: Parameters<typeof runDoctorEffect>) => Effect.runPromise(runDoctorEffect(...a))

const wroteSqlite = (): StoreChoice => ({
  store: 'sqlite',
  path: '<unused>',
  where: 'config.yml',
  from: '<home>/config.yml',
})

const signedInRuntime = {
  capabilities: { id: 'claude-code' },
  checkAuth: async () => ({ state: 'signed-in', loggedIn: true, detail: 'signed in' }),
} as unknown as Runtime

const reach: DoctorReach = {
  status: () => Effect.succeed(null),
  pause: () => Effect.succeed(null),
  lags: () => Effect.succeed([]),
  shapes: (p: Projection) => Effect.succeed({ projection: p.name, matched: [], absent: [], drift: [] }),
  lockHolder: () => Effect.succeed(null),
  orphans: () => Effect.succeed([]),
  diskSpace: () => Effect.succeed({ listing: { items: [], unreadable: [] }, free: 100 * 1024 ** 3 }),
  titles: () => Effect.succeed([]),
  settings: () => Effect.succeed(null),
  runtimes: () => [signedInRuntime],
  sea: () => ({ can: true }),
  bun: () => Effect.succeed({ answered: '1.3.6\n' }),
  ...fakeSandbox(),
  recipe: () => {
    throw new Error('no project is registered')
  },
  agentEnv: () => {
    throw new Error('no project is registered')
  },
}

const queries: LogQueries = {
  projectStreams: async () => [],
  endedWithoutEndActions: async () => [],
  typeCounts: () => createMemoryEventStore().typeCounts(),
  rowsOfType: async () => [],
  unconvergedUpdates: async () => [],
  subscriberFailures: async () => [],
}

describe('runDoctor reports its steps (#716)', () => {
  it('a check that rejects ends the report with its own error, after a start and no end', async () => {
    const seen: DoctorProgress[] = []
    await expect(
      runDoctor(
        {},
        () => undefined,
        wroteSqlite,
        queries,
        async () => [],
        {
          ...reach,
          status: () => Effect.die(new Error('beacon gone')),
          onProgress: (p) => seen.push(p),
        },
      ),
    ).rejects.toThrow('beacon gone')
    const daemon = seen.filter((p) => p.label === 'the daemon')
    expect(daemon.map((p) => p.phase)).toEqual(['start'])
  })

  it('starts and ends every step in turn, grows `done` by the rows it pushed, and stamps every row', async () => {
    const seen: DoctorProgress[] = []
    const report = await runDoctor(
      {},
      () => undefined,
      wroteSqlite,
      queries,
      async () => [],
      {
        ...reach,
        onProgress: (p) => seen.push(p),
      },
    )

    expect(seen.length).toBeGreaterThan(0)
    for (let i = 0; i < seen.length; i += 2) {
      const [start, end] = [seen[i]!, seen[i + 1]!]
      expect(start.phase).toBe('start')
      expect(end).toMatchObject({ label: start.label, phase: 'end' })
      expect(end.done).toBeGreaterThanOrEqual(start.done)
      if (i > 0) expect(start.done).toBe(seen[i - 1]!.done)
    }
    expect(seen.at(-1)!.done).toBe(report.results.length)
    expect(report.results.every((r) => typeof r.ms === 'number')).toBe(true)
  })
})

describe('doctorProgress', () => {
  const saved = {
    NO_COLOR: process.env['NO_COLOR'],
    FORCE_COLOR: process.env['FORCE_COLOR'],
    TERM: process.env['TERM'],
  }
  // `coloured` believes TERM=dumb ahead of FORCE_COLOR, so the inherited value must not decide these.
  beforeEach(() => {
    vi.useFakeTimers()
    process.env['TERM'] = 'xterm-256color'
  })
  afterEach(() => {
    vi.useRealTimers()
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  })

  function drive(how: { stdout: boolean; stderr: boolean; json?: boolean }): string[] {
    const calls: string[] = []
    const spinner: Spinner = {
      start: (m) => calls.push(`start ${m}`),
      message: (m) => calls.push(`message ${m}`),
      clear: () => calls.push('clear'),
    }
    const p = doctorProgress({
      stdout: { isTTY: how.stdout },
      stderr: { isTTY: how.stderr },
      json: how.json ?? false,
      spinner: () => spinner,
    })
    p.onProgress({ label: 'GitHub', phase: 'start', done: 23 })
    vi.advanceTimersByTime(500)
    p.onProgress({ label: 'GitHub', phase: 'end', done: 24 })
    p.clear()
    return calls
  }

  it('draws on a terminal, in colour, and clears', () => {
    delete process.env['NO_COLOR']
    process.env['FORCE_COLOR'] = '1'
    expect(drive({ stdout: true, stderr: true })).toEqual([
      'start checking GitHub · 23 done',
      'message checking GitHub · 24 done',
      'clear',
    ])
  })

  it('draws nothing when stderr is not a terminal, even under FORCE_COLOR', () => {
    process.env['FORCE_COLOR'] = '1'
    expect(drive({ stdout: true, stderr: false })).toEqual([])
  })

  it('draws nothing when stdout is piped', () => {
    process.env['FORCE_COLOR'] = '1'
    expect(drive({ stdout: false, stderr: true })).toEqual([])
  })

  it('draws nothing under --json or NO_COLOR', () => {
    process.env['FORCE_COLOR'] = '1'
    expect(drive({ stdout: true, stderr: true, json: true })).toEqual([])
    delete process.env['FORCE_COLOR']
    process.env['NO_COLOR'] = '1'
    expect(drive({ stdout: true, stderr: true })).toEqual([])
  })
})

describe('lingtai doctor through runCli (#716)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.doUnmock('../src/doctor.ts')
    vi.doUnmock('../src/install.ts')
    vi.doUnmock('../src/steps.ts')
  })

  async function run(
    argv: string[],
    read: (o?: { onProgress?: (p: DoctorProgress) => void }) => Promise<DoctorReport>,
    clear = vi.fn(),
  ) {
    vi.resetModules()
    vi.doMock('../src/doctor.ts', async (orig) => ({
      ...(await orig<typeof import('../src/doctor.ts')>()),
      doctorReportEffect: (o?: { onProgress?: (p: DoctorProgress) => void }) => Effect.promise(() => read(o as never)),
    }))
    vi.doMock('../src/install.ts', async (orig) => ({
      ...(await orig<typeof import('../src/install.ts')>()),
      releaseCheck: () => Effect.succeed({ name: 'release: newest', status: 'ok' as const, detail: 'current' }),
    }))
    vi.doMock('../src/steps.ts', async (orig) => ({
      ...(await orig<typeof import('../src/steps.ts')>()),
      doctorProgress: () => ({ onProgress: () => {}, clear }),
    }))
    const { runCli } = await import('../test/cli.ts')
    let out = ''
    vi.spyOn(process.stdout, 'write').mockImplementation((t: unknown) => ((out += String(t)), true))
    vi.spyOn(console, 'log').mockImplementation((...a: unknown[]) => void (out += `${a.join(' ')}\n`))
    vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void (out += `${a.join(' ')}\n`))
    const code = await runCli(['node', 'lingtai', ...argv])
    return { code, out }
  }

  const timed = async (): Promise<DoctorReport> => {
    const rs: DoctorReport['results'] = [
      { name: 'node: at or above the floor', status: 'ok', detail: 'v22', ms: 1234 },
      { name: 'packages load under Node', status: 'ok', detail: 'loaded', ms: 3 },
    ]
    return { results: rs, ...tally(rs) }
  }

  it('--verbose shows each row’s time, and --json carries ms', async () => {
    process.env['NO_COLOR'] = '1'
    const text = await run(['doctor', '--verbose'], timed)
    expect(text.out).toContain('node: at or above the floor 1.2s')
    expect(text.out).toContain('packages load under Node <0.1s')
    const json = await run(['doctor', '--json'], timed)
    const checks = JSON.parse(json.out).checks as { name: string; ms?: number }[]
    expect(checks.map((c) => c.ms)).toEqual([1234, 3, expect.any(Number)])
    delete process.env['NO_COLOR']
  })

  it('clears the line when a check throws, and exits 1', async () => {
    const clear = vi.fn()
    const { code } = await run(
      ['doctor'],
      async () => {
        throw new Error('no store')
      },
      clear,
    )
    expect(clear).toHaveBeenCalledTimes(1)
    expect(code).toBe(1)
  })
})
