import { describe, expect, it } from 'vitest'

import { PORT_ROWS, portFailureOf, portKind, type PortSeen } from '../src/failure/index.ts'

const seen = (s: Partial<PortSeen> & { port?: PortSeen['port'] }): PortSeen => ({ port: 'github', ...s })

describe('portKind', () => {
  it('names every row once', () => {
    const names = PORT_ROWS.map((r) => r.name)
    expect(new Set(names).size).toBe(names.length)
  })

  it.each([
    ['timed-out', seen({ port: 'gh', timedOut: true, killed: true }), 'transient'],
    ['errno-ECONNRESET', seen({ errno: 'ECONNRESET' }), 'transient'],
    ['errno-ETIMEDOUT', seen({ errno: 'ETIMEDOUT' }), 'transient'],
    ['errno-EAI_AGAIN', seen({ errno: 'EAI_AGAIN' }), 'transient'],
    ['errno-ECONNREFUSED', seen({ errno: 'ECONNREFUSED' }), 'transient'],
    ['errno-UND_ERR_SOCKET', seen({ errno: 'UND_ERR_SOCKET' }), 'transient'],
    ['errno-UND_ERR_CONNECT_TIMEOUT', seen({ errno: 'UND_ERR_CONNECT_TIMEOUT' }), 'transient'],
    ['server-error', seen({ status: 503 }), 'transient'],
    ['sqlite-busy', seen({ port: 'store', sqliteCode: 'SQLITE_BUSY' }), 'transient'],
    ['sqlite-busy', seen({ port: 'store', sqliteCode: 'SQLITE_LOCKED' }), 'transient'],
    ['postgres-connection', seen({ port: 'store', sqlState: '08006' }), 'transient'],
    ['postgres-connection', seen({ port: 'store', sqlState: '57P01' }), 'transient'],
    ['postgres-connection', seen({ port: 'store', sqlState: '08000' }), 'transient'],
    [
      'index-lock',
      seen({ port: 'git', text: "fatal: Unable to create '/r/.git/index.lock': File exists." }),
      'transient',
    ],
    [
      'unreachable',
      seen({ port: 'git', text: "fatal: unable to access 'https://x/': Could not resolve host" }),
      'transient',
    ],
    [
      'remote-error',
      seen({ port: 'git', text: ' ! [remote rejected] main -> main (Service Unavailable)' }),
      'transient',
    ],
    ['killed', seen({ port: 'gh', killed: true }), 'lasting'],
    ['token-expired', seen({ status: 401, text: 'The installation token has expired' }), 'lasting'],
    ['unauthorised', seen({ status: 401, text: 'Bad credentials' }), 'lasting'],
    ['unauthorised-app', seen({ auth: 'app', status: 401, text: 'Bad credentials' }), 'lasting'],
    ['unauthorised-gh', seen({ auth: 'gh', status: 401, text: 'Bad credentials' }), 'lasting'],
    ['unauthorised-gh', seen({ port: 'gh', status: 401 }), 'lasting'],
    ['forbidden-app', seen({ auth: 'app', status: 403, text: 'Resource not accessible by integration' }), 'lasting'],
    ['forbidden-gh', seen({ auth: 'gh', status: 403, text: 'Resource not accessible by integration' }), 'lasting'],
    ['forbidden', seen({ status: 403, text: 'Resource not accessible by integration' }), 'lasting'],
    ['gh-missing', seen({ port: 'gh', errno: 'ENOENT' }), 'lasting'],
    ['git-missing', seen({ port: 'git', errno: 'ENOENT' }), 'lasting'],
    ['gh-signed-out', seen({ port: 'gh', exitCode: 4 }), 'lasting'],
    ['sqlite-cantopen', seen({ port: 'store', sqliteCode: 'SQLITE_CANTOPEN' }), 'lasting'],
  ] as const)('%s', (row, s, kind) => {
    const a = portKind(s)
    expect(a.row).toBe(row)
    expect(a.kind).toBe(kind)
    if (kind === 'lasting') expect(a.repair === null).toBe(row === 'killed')
  })

  it('repairs the credential that failed, never the other one', () => {
    expect(portKind(seen({ auth: 'app', status: 401 })).repair).not.toMatch(/gh auth/)
    expect(portKind(seen({ auth: 'gh', status: 403, text: 'Resource not accessible' })).repair).not.toMatch(/App/)
    expect(portKind(seen({ port: 'store', sqliteCode: 'SQLITE_CANTOPEN' })).repair).toMatch(/lingtai\.db/)
    expect(portKind(seen({ port: 'store', sqliteCode: 'SQLITE_CANTOPEN' })).repair).not.toMatch(/database:/)
  })

  it('answers unknown for an empty PortSeen, an unmatched exit and ENOTFOUND', () => {
    for (const s of [seen({}), seen({ port: 'gh', exitCode: 1 }), seen({ errno: 'ENOTFOUND' })]) {
      expect(portKind(s)).toEqual({ kind: 'unknown', row: null, repair: null, retryAfter: null })
    }
  })

  it('does not read a push rejection as transient', () => {
    expect(
      portKind(seen({ port: 'git', text: ' ! [rejected] main -> main (fetch first)\nCould not resolve host' })).kind,
    ).toBe('unknown')
  })

  it('reads retryAfter only on a 5xx', () => {
    expect(portKind(seen({ status: 503, retryAfter: 5 })).retryAfter).toBe(5)
    expect(portKind(seen({ errno: 'ECONNRESET', retryAfter: 5 })).retryAfter).toBeNull()
    expect(portKind(seen({ status: 401, retryAfter: 5 })).retryAfter).toBeNull()
  })

  it('throws on a rate limit (D1)', () => {
    expect(() => portKind(seen({ status: 429 }))).toThrow(/rate limit/)
    expect(() => portKind(seen({ status: 403, ratelimitRemaining: 0 }))).toThrow(/rate limit/)
    expect(() => portKind(seen({ status: 403, text: 'API rate limit exceeded' }))).toThrow(/rate limit/)
  })
})

describe('portFailureOf', () => {
  const f = { kind: 'lasting', row: 'forbidden', repair: 'x', retries: 0 }
  it('finds the fields on an error, two causes deep, and on a PortSpent shape', () => {
    expect(portFailureOf(Object.assign(new Error('a'), f))).toEqual(f)
    expect(
      portFailureOf(new Error('a', { cause: new Error('b', { cause: Object.assign(new Error('c'), f) }) })),
    ).toEqual(f)
    expect(portFailureOf({ failure: f, cause: new Error('z') })).toEqual(f)
    expect(portFailureOf(new Error('plain'))).toBeNull()
    expect(portFailureOf(undefined)).toBeNull()
  })
})
