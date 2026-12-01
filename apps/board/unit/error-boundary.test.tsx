/**
 * The error boundary (#1573): the asking state machine under fake timers, what each state draws, and that no page pays.
 * The route is stubbed with `fetch`; `error.tsx` itself needs the app router, so the controller and the view are tested.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { askLog, RETRY_MS, watchLog } from '../src/app/error-ask.ts'
import { BoundaryView, commitOf, copyText, detailsOf } from '../src/app/error-view.tsx'

const answering = (body: unknown, ok = true) =>
  vi.fn(async () => ({ ok, json: async () => body }) as unknown as Response) as unknown as typeof fetch

const flush = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('askLog', () => {
  it('reads only the route’s own words as readable or unreadable', async () => {
    expect(await askLog(answering({ readable: true }))).toBe('readable')
    expect(await askLog(answering({ readable: false }))).toBe('unreadable')
  })
  it('reads a rejected fetch, a non-200 and a stranger body as cannot tell', async () => {
    expect(await askLog(vi.fn().mockRejectedValue(new Error('x')) as unknown as typeof fetch)).toBe('unknown')
    expect(await askLog(answering({ readable: false }, false))).toBe('unknown')
    expect(await askLog(answering({}))).toBe('unknown')
  })
})

describe('watchLog', () => {
  const run = (answers: Array<'readable' | 'unreadable' | 'unknown'>) => {
    const ask = vi.fn(async () => answers.shift() ?? 'unreadable')
    const onFirst = vi.fn()
    const onRecovered = vi.fn()
    const stop = watchLog({ ask, onFirst, onRecovered })
    return { ask, onFirst, onRecovered, stop }
  }

  it('readable → the 500, asked once and never again', async () => {
    const w = run(['readable'])
    await flush()
    expect(w.onFirst).toHaveBeenCalledWith('broke')
    await vi.advanceTimersByTimeAsync(RETRY_MS * 3)
    expect(w.ask).toHaveBeenCalledTimes(1)
  })

  it('the route cannot be reached → the 500, never the 503', async () => {
    const w = run(['unknown'])
    await flush()
    expect(w.onFirst).toHaveBeenCalledWith('broke')
  })

  it('unreadable → the 503, one more ask at 30 s and none before, then recovery', async () => {
    const w = run(['unreadable', 'readable'])
    await flush()
    expect(w.onFirst).toHaveBeenCalledWith('unreadable')
    await vi.advanceTimersByTimeAsync(RETRY_MS - 1)
    expect(w.ask).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(w.ask).toHaveBeenCalledTimes(2)
    expect(w.onRecovered).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(RETRY_MS * 3)
    expect(w.ask).toHaveBeenCalledTimes(2)
  })

  it('keeps asking every 30 s while the log stays down, or the route cannot be told', async () => {
    const w = run(['unreadable', 'unreadable', 'unknown'])
    await flush()
    await vi.advanceTimersByTimeAsync(RETRY_MS * 3)
    expect(w.ask).toHaveBeenCalledTimes(4)
    expect(w.onRecovered).not.toHaveBeenCalled()
  })

  it('stops on unmount: no timer fires after it', async () => {
    const w = run(['unreadable'])
    await flush()
    w.stop()
    await vi.advanceTimersByTimeAsync(RETRY_MS * 3)
    expect(w.ask).toHaveBeenCalledTimes(1)
  })
})

describe('BoundaryView', () => {
  const view = (state: 'asking' | 'broke' | 'unreadable', copied: 'idle' | 'copied' | 'failed' = 'idle') =>
    renderToStaticMarkup(
      <BoundaryView
        state={state}
        project="alpha"
        address="/p/alpha/ticket?x=1"
        time="2026-11-30T10:00:00.000Z"
        digest="4821"
        commit="688f592"
        copied={copied}
        onCopyDetails={() => {}}
        onCopyDoctor={() => {}}
        onReload={() => {}}
        onTryAgain={() => {}}
      />,
    )

  it('the 500 carries the digest and the board’s commit in the facts, with Reload and Copy details', () => {
    const out = view('broke')
    for (const part of [
      'This page broke',
      'error · 500',
      'Reload',
      'Copy details',
      'digest 4821',
      'board 688f592',
      '/p/alpha/ticket?x=1',
    ])
      expect(out).toContain(part)
    expect(out).not.toContain('disabled')
  })

  it('draws the minimal bar for the project in the address, with no health dot', () => {
    for (const state of ['broke', 'unreadable'] as const) {
      const out = view(state)
      expect(out).toContain('href="/p/alpha/ticket"')
      expect(out).toContain('>alpha</a>')
      expect(out).not.toContain('Search')
      expect(out).not.toContain('Report')
    }
  })

  it('a missing clipboard or a refused write is false, never a throw', async () => {
    expect(await copyText(undefined, 'x')).toBe(false)
    expect(await copyText({ writeText: () => Promise.reject(new Error('no')) }, 'x')).toBe(false)
    expect(
      await copyText(
        {
          writeText: () => {
            throw new Error('sync')
          },
        },
        'x',
      ),
    ).toBe(false)
    expect(await copyText({ writeText: async () => {} }, 'x')).toBe(true)
  })

  it('the 503 says the log cannot be read, with Try again and Copy lingtai doctor', () => {
    const out = view('unreadable')
    for (const part of ['Lingtai cannot read its log', 'unavailable · 503', 'Try again', 'Copy lingtai doctor'])
      expect(out).toContain(part)
  })

  it('draws the 500 layout with its buttons disabled while asking', () => {
    const out = view('asking')
    expect(out).toContain('This page broke')
    expect(out.match(/disabled/g)).toHaveLength(2)
  })

  it('says a copy that was refused in place', () => {
    expect(view('broke', 'failed')).toContain('Could not copy')
  })

  it('copies address, time, digest and commit as four lines', () => {
    const text = detailsOf({ address: '/a', time: 't', digest: 'd', commit: 'c' })
    expect(text.split('\n')).toEqual(['address /a', 'time t', 'digest d', 'board c'])
    expect(commitOf('688f592abcdef')).toBe('688f592')
    expect(commitOf(undefined)).toBe('dev')
  })
})

describe('no page pays for the log check', () => {
  const SRC = new URL('../src/', import.meta.url).pathname
  const files = (dir: string): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : [],
    )

  it('names /api/log in the ask and nowhere else but its own route', () => {
    const named = files(SRC).filter((f) => readFileSync(f, 'utf8').includes('/api/log'))
    expect(named.map((f) => f.slice(SRC.length)).sort()).toEqual(['app/error-ask.ts'])
  })

  it('is asked from error.tsx alone: the proxy and every layout never call it', () => {
    for (const f of files(SRC).filter((f) => /layout\.tsx$|proxy\.ts$/.test(f)))
      expect(readFileSync(f, 'utf8'), f).not.toMatch(/api\/log|askLog|watchLog/)
    expect(readFileSync(join(SRC, 'app/error.tsx'), 'utf8')).toMatch(/watchLog/)
  })
})
