import { describe, expect, it } from 'vitest'

import { expand, parsePortValue, placeholderRefusals } from '../src/placeholders.ts'

describe('expand', () => {
  it('fills {run:dir} and each {port:<name>} wherever they appear', () => {
    expect(
      expand('serve {port:web} {run:dir}/db {port:web} {port:api}', { dir: '/r', ports: { web: 1, api: 2 } }),
    ).toBe('serve 1 /r/db 1 2')
  })
  it('leaves any other {…} alone, which is shell text', () => {
    expect(expand('echo ${HOME} {other} {{issue}} {port:x}', { dir: '/r', ports: {} })).toBe(
      'echo ${HOME} {other} {{issue}} {port:x}',
    )
  })
})

describe('parsePortValue', () => {
  it.each([
    ['free', { want: 'free', tcp: false }],
    ['free/tcp', { want: 'free', tcp: true }],
    [8080, { want: 8080, tcp: false }],
    ['5432/tcp', { want: 5432, tcp: true }],
  ])('reads %s', (value, want) => expect(parsePortValue(value)).toEqual(want))
  it.each(['', 'auto', 'random', 80, 70000, '12/tcp/tcp', 'x/tcp'])('refuses %s', (value) =>
    expect(typeof parsePortValue(value)).toBe('string'),
  )
})

describe('placeholderRefusals', () => {
  const declared = new Set(['web'])
  it('accepts the two placeholders and other braces', () => {
    expect(placeholderRefusals('{run:dir} {port:web} {x} ${HOME}', declared)).toEqual([])
  })
  it('leaves a shell variable named run alone', () => {
    expect(placeholderRefusals('run=server.js; node "${run}" {run}', declared)).toEqual([])
  })
  it('refuses {tmp}, a bare {port}, {run:other} and an undeclared port', () => {
    const said = placeholderRefusals('{tmp} {port} {run:x} {port:api}', declared)
    expect(said).toHaveLength(4)
    expect(said[0]).toContain('{run:dir}')
    expect(said[1]).toContain('{port:<name>}')
    expect(said[3]).toContain('{port:api}')
  })
})

describe('a {param:<name>}', () => {
  it('is no placeholder: params reach a seed as environment variables, so expand and placeholderRefusals leave it alone', () => {
    expect(expand('x {param:project} {port:web}', { dir: '/run', ports: { web: 8080 } })).toBe('x {param:project} 8080')
    expect(placeholderRefusals('{param:a}', new Set())).toEqual([])
  })
})
