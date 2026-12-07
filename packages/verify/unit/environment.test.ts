/** The pure part of an environment (#1644, #1695): the base taken from `ready`, the tail, and the ports taken. */
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { type Probe, Tail, addressesOf, baseOf, runDirParent, takePorts, tailOf } from '../src/environment.ts'

/** A `bind` that hands out 50000, 50001, … and refuses the numbers in `held`; it records what is open. */
const fakeBind = (held: number[]) => {
  let next = 50_000
  const open = new Set<number>()
  const bind = (port: number): Effect.Effect<Probe, Error> => {
    const n = port === 0 ? next++ : port
    if (held.includes(n) || open.has(n)) return Effect.fail(new Error(`EADDRINUSE ${n}`))
    open.add(n)
    return Effect.succeed({ port: n, close: () => Promise.resolve(void open.delete(n)) })
  }
  return { bind, open }
}

describe('takePorts', () => {
  it('gives two free names two different ports and holds none of them afterwards', async () => {
    const { bind, open } = fakeBind([])
    const { ports: taken, release } = await Effect.runPromise(takePorts({ a: 'free', b: 'free/tcp' }, bind, () => {}))
    expect(taken['a']!.port).not.toBe(taken['b']!.port)
    expect(taken['b']!.tcp).toBe(true)
    // still held until the caller releases: nothing else can take them while setup runs
    expect(open.size).toBe(2)
    await Effect.runPromise(release)
    expect(open.size).toBe(0)
  })

  it('replaces a held number with a free port and says so', async () => {
    const { bind } = fakeBind([8080])
    const lines: string[] = []
    const { ports: taken } = await Effect.runPromise(
      takePorts({ web: 8080, db: '5432/tcp' }, bind, (l) => lines.push(l)),
    )
    expect(taken['web']!.port).not.toBe(8080)
    expect(taken['db']).toEqual({ port: 5432, tcp: true })
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatch(/^port web: 8080 is held.*, using \d+$/)
  })

  it('moves a second wanted number off one an earlier name already holds', async () => {
    const { bind } = fakeBind([])
    const { ports: taken } = await Effect.runPromise(takePorts({ a: 8080, b: 8080 }, bind, () => {}))
    expect(taken['a']!.port).toBe(8080)
    expect(taken['b']!.port).not.toBe(8080)
  })

  it('refuses a value that is not a port', async () => {
    const { bind } = fakeBind([])
    await expect(Effect.runPromise(takePorts({ a: 'auto' }, bind, () => {}))).rejects.toThrow(/ports\.a/)
  })
})

describe('baseOf', () => {
  it('is the origin of an http(s) URL', () => {
    expect(baseOf('http://127.0.0.1:4100/health?x=1')).toBe('http://127.0.0.1:4100')
  })
  it('is null for anything else', () => {
    expect(baseOf('tcp://x:1')).toBeNull()
    expect(baseOf('nonsense')).toBeNull()
  })
})

describe('Tail', () => {
  it('keeps the last lines', () => {
    const t = new Tail()
    t.push('a\nb\n\nc\n')
    expect(t.tail(2)).toBe('b\nc')
    expect(tailOf('x\n\ny')).toBe('x\ny')
  })
})

describe('addressesOf', () => {
  it('gives a numeric host as itself, bracketing IPv6', async () => {
    expect(await Effect.runPromise(addressesOf('127.0.0.1'))).toContain('127.0.0.1')
    expect(await Effect.runPromise(addressesOf('[::1]'))).toContain('[::1]')
  })
  it('resolves a name to the numeric addresses lsof prints, not the name', async () => {
    const found = await Effect.runPromise(addressesOf('localhost'))
    expect(found).toContain('127.0.0.1')
  })
  it('is empty-handed rather than failing for a name that does not resolve', async () => {
    expect(await Effect.runPromise(addressesOf('nonexistent.invalid'))).toEqual([])
  })
})

describe('runDirParent', () => {
  it('moves a run directory out of what srt makes writable for every run, and leaves any other TMPDIR alone', () => {
    expect(runDirParent('/tmp/claude')).toBe('/tmp')
    expect(runDirParent('/private/tmp/claude/x')).toBe('/tmp')
    expect(runDirParent('/tmp/claudeish')).toBe('/tmp/claudeish')
    expect(runDirParent('/var/folders/ab/T')).toBe('/var/folders/ab/T')
  })
})
