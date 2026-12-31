/**
 * The footer's tip (#1992): the page's kind from its path, a pick that honours its
 * condition, a refresh that keeps the tip, and each key tied to the function that reads it.
 */
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { Footer } from '../src/app/footer.tsx'
import { keyAction } from '../src/app/use-case-row.tsx'
import { dayReading } from '../src/lib/day-spend.ts'
import { goKey, isHashKey, isOpenKey, paletteKey } from '../src/lib/search.ts'
import { TIPS, kindOf, nextTip, pickTip } from '../src/lib/tips.ts'

vi.mock('next/navigation', () => ({ usePathname: () => '/' }))

const yes = () => true
const no = () => false
const ids = (kind: Parameters<typeof pickTip>[0], has: (s: string) => boolean) => {
  const seen = new Set<string>()
  let x = 7
  const lcg = () => (x = (x * 16807) % 2147483647) / 2147483647
  for (let i = 0; i < 300; i++) {
    const t = pickTip(kind, has, lcg)
    if (t !== null) seen.add(t.id)
  }
  return seen
}

describe('kindOf', () => {
  it.each([
    ['/', 'board'],
    ['/p/x/ticket', 'board'],
    ['/p/x/pr', 'prs'],
    ['/p/x/pr/12', 'prs'],
    ['/p/x/pr/next', 'prs'],
    ['/p/x/recipe', 'prs'],
    ['/p/x/ticket/5', 'ticket'],
    ['/p/x/ticket/5/attempt/2', 'ticket'],
    ['/p/x/ticket/5/use-cases', 'usecases'],
    ['/p/x/ticket/landed', 'other'],
    ['/report', 'report'],
    ['/landed', 'other'],
    ['/backlog', 'other'],
    ['/p/x/backlog', 'other'],
  ] as const)('%s is %s', (path, kind) => {
    expect(kindOf(path)).toBe(kind)
  })
})

describe('pickTip', () => {
  it('never picks a tip whose condition is not met', () => {
    const all = ids('board', no)
    expect(all.has('go-s')).toBe(false)
    expect(all.has('go-p')).toBe(false)
    expect(ids('usecases', no).has('pictures')).toBe(false)
    expect(ids('board', yes).has('go-s')).toBe(true)
    expect(ids('usecases', yes).has('pictures')).toBe(true)
  })
  it('never offers a page a tip about something it does not have', () => {
    expect(ids('report', yes)).toEqual(new Set(['search', 'hash', 'newtab', 'dates']))
    expect(ids('other', yes)).toEqual(new Set(['search', 'hash', 'newtab']))
  })
  it('gives a fixed tip for a fixed random', () => {
    const a = pickTip('report', yes, () => 0.1)
    expect(pickTip('report', yes, () => 0.1)).toBe(a)
    expect(a?.id).toBe('dates')
    expect(pickTip('report', yes, () => 0.9)?.id).not.toBe('dates')
  })
})

describe('nextTip', () => {
  it('keeps the held tip on the same path and never picks again', () => {
    const first = nextTip(null, '/', () => TIPS[0] ?? null)
    const pick = vi.fn(() => TIPS[1] ?? null)
    expect(nextTip(first, '/', pick)).toBe(first)
    expect(pick).not.toHaveBeenCalled()
    expect(nextTip(first, '/report', pick).tip).toBe(TIPS[1])
  })
})

describe('Footer on the server', () => {
  it('draws no tip', () => {
    const html = renderToStaticMarkup(
      <Footer
        day={dayReading(
          {
            reportedRuns: 0,
            estimatedRuns: 0,
            fetchedRuns: 0,
            unknownWhy: [],
            unknownUsage: [],
            reportedCents: 0,
            estimatedCents: 0,
            unknown: 0,
          },
          200,
        )}
        landed={1}
        lags={[]}
        home={{ path: '/h', shown: '~/h' }}
      />,
    )
    expect(html).not.toContain('class="tip"')
    for (const t of TIPS)
      for (const p of t.parts) if (typeof p === 'string' && p.trim().length > 8) expect(html).not.toContain(p.trim())
  })
})

describe('each key does what its tip says', () => {
  const body = { tag: 'BODY', editable: false }
  const key = (k: string, extra = {}) => ({ key: k, ...extra })
  const verify: Record<string, () => void> = {
    'mod-k': () => {
      expect(isOpenKey(key('k', { metaKey: true }), true)).toBe(true)
      expect(isOpenKey(key('k', { ctrlKey: true }), false)).toBe(true)
    },
    '#': () => expect(isHashKey(key('#'), body)).toBe(true),
    'mod-enter': () => {
      const r = [{ href: '/x' }] as never
      for (const m of [{ metaKey: true }, { ctrlKey: true }])
        expect(paletteKey({ selected: 0 }, r, key('Enter', m)).effect).toEqual({ go: '/x', newTab: true })
    },
    'g t': () => expect(go('t')).toEqual({ go: 't' }),
    'g p': () => expect(go('p')).toEqual({ go: 'p' }),
    'g s': () => expect(go('s')).toEqual({ go: 's' }),
    ArrowLeft: () => expect(keyAction('ArrowLeft')).toBe('prev'),
    ArrowRight: () => expect(keyAction('ArrowRight')).toBe('next'),
    Escape: () => expect(keyAction('Escape')).toBe('close'),
  }
  const go = (second: string) => {
    const armed = goKey({ armedAt: null }, key('g'), body, 0)
    return goKey(armed.state, key(second), body, 100).effect
  }
  it('has a check for every key a tip names', () => {
    for (const t of TIPS) for (const k of t.keys) expect(verify[k], `${t.id}: ${k}`).toBeDefined()
  })
  it.each(Object.keys(verify))('%s', (k) => verify[k]?.())
})
