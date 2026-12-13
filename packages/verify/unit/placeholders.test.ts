import { describe, expect, it } from 'vitest'

import { expand, paramRefusals, parsePortValue, placeholderRefusals } from '../src/placeholders.ts'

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

describe('{param:<name>}', () => {
  const vars = { dir: '/run', ports: { web: 8080 }, params: { project: 'my shop', note: "it's {run:dir}" } }
  it('expands raw by default, and as one shell word in a command', () => {
    expect(expand('x {param:project} {port:web}', vars)).toBe('x my shop 8080')
    expect(expand('x {param:project}', vars, { quoteParams: true })).toBe("x 'my shop'")
    expect(expand('x {param:note}', vars, { quoteParams: true })).toBe("x 'it'\\''s {run:dir}'")
  })
  it('is one pass: a value that reads {run:dir} stays that text', () => {
    expect(expand('{param:note}', vars)).toBe("it's {run:dir}")
  })
  it('leaves a param it does not know, and any params-less caller, alone', () => {
    expect(expand('{param:other}', vars)).toBe('{param:other}')
    expect(expand('{param:project}', { dir: '/run', ports: {} })).toBe('{param:project}')
  })
  it('paramRefusals names each undeclared param, and placeholderRefusals does not see it', () => {
    expect(paramRefusals('{param:a} {param:b}', ['a'])).toEqual([
      "{param:b} names a param that the seed's `params` does not declare",
    ])
    expect(placeholderRefusals('{param:a}', new Set())).toEqual([])
  })
})
