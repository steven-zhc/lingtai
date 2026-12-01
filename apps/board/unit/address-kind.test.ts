/** What an address inside a project asked for (#1574): one test per kind, and the segments that do not parse. */
import { describe, expect, it } from 'vitest'

import { addressKind } from '../src/lib/address-kind.ts'

describe('addressKind', () => {
  it.each([
    ['/p/x/ticket/abc', { kind: 'ticket-number', project: 'x' }],
    ['/p/x/ticket/0', { kind: 'ticket-number', project: 'x' }],
    ['/p/x/ticket/abc/attempt/2', { kind: 'ticket-number', project: 'x' }],
    ['/p/x/ticket/3/attempt/abc', { kind: 'attempt-segment', project: 'x', n: 3 }],
    ['/p/x/ticket/3/attempt/0', { kind: 'attempt-segment', project: 'x', n: 3 }],
    ['/p/x/ticket/3/attempt/9', { kind: 'attempt', project: 'x', n: 3, attempt: 9 }],
    ['/p/x/ticket/3/sandbox', { kind: 'sandbox', project: 'x', n: 3, attempt: null }],
    ['/p/x/ticket/3', { kind: 'ticket', project: 'x', n: 3 }],
    ['/p/x/ticket/3/history', { kind: 'ticket', project: 'x', n: 3 }],
    ['/p/x/ticket', { kind: 'other', project: 'x' }],
    ['/p/x/ticket/3/attempt/1/more', { kind: 'other', project: 'x' }],
    ['/p/x/pr/4', { kind: 'other', project: 'x' }],
    ['/p/a%20b/ticket/3', { kind: 'ticket', project: 'a b', n: 3 }],
  ])('%s', (path, kind) => {
    expect(addressKind(path)).toEqual(kind)
  })

  it('reads the sandbox attempt from the query', () => {
    expect(addressKind('/p/x/ticket/3/sandbox', '?attempt=9')).toEqual({
      kind: 'sandbox',
      project: 'x',
      n: 3,
      attempt: 9,
    })
    expect(addressKind('/p/x/ticket/3/sandbox', '?attempt=zero')).toMatchObject({ attempt: null })
  })

  it('is null outside /p/<project>', () => {
    expect(addressKind(null)).toBeNull()
    expect(addressKind('/setup')).toBeNull()
  })
})
