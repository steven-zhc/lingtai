/** The pure part of an environment (#1644): expansion, the base taken from `ready`, the tail. Spawning is integration. */
import { describe, expect, it } from 'vitest'

import { Tail, baseOf, expand, tailOf } from '../src/environment.ts'

describe('expand', () => {
  it('fills {tmp} and {port} wherever they appear', () => {
    expect(expand('serve --port {port} --data {tmp}/db {port}', { tmp: '/t', port: 4100 })).toBe(
      'serve --port 4100 --data /t/db 4100',
    )
  })
  it('leaves any other {…} alone, which is shell text', () => {
    expect(expand('echo ${HOME} {other} {{issue}}', { tmp: '/t', port: 1 })).toBe('echo ${HOME} {other} {{issue}}')
  })
})

describe('baseOf', () => {
  it('is the origin of the ready URL', () => {
    expect(baseOf('http://127.0.0.1:4100/health?x=1')).toBe('http://127.0.0.1:4100')
  })
  it('is null for what is not an http URL', () => {
    expect(baseOf('tcp://x:1')).toBeNull()
    expect(baseOf('nonsense')).toBeNull()
  })
})

describe('the tail', () => {
  it('keeps the last lines and drops blanks', () => {
    const lines = Array.from({ length: 100 }, (_, i) => `line ${i}`).join('\n\n')
    const out = tailOf(lines, 40).split('\n')
    expect(out).toHaveLength(40)
    expect(out.at(-1)).toBe('line 99')
  })
  it('is bounded', () => {
    const t = new Tail()
    for (let i = 0; i < 5_000; i += 1) t.push(`${'x'.repeat(100)} ${i}\n`)
    expect(t.tail(1)).toContain('4999')
  })
})
