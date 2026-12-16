import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { STEP_TABLE } from '../src/cases.ts'
import { parseCases } from '../src/cases.ts'
import { type Page, ACTION_WORDS, PAGE_ACTIONS, PageError } from '../src/ports.ts'
import type { Model, ModelAnswer } from '../src/ports.ts'
import type { UseCaseOutcome } from '../src/result.ts'
import { ACT_SCHEMA, ACT_SYSTEM, runCases } from '../src/run.ts'
import { makeTabs } from '../src/tabs.ts'
import { translationPrompt } from '../src/translation.ts'

const enumOf = (): string[] => (ACT_SCHEMA['properties'] as { action: { enum: string[] } }).action.enum

describe('the one list of actions', () => {
  it('ACT_SCHEMA lists exactly the page actions, each with words', () => {
    expect(enumOf()).toEqual([...PAGE_ACTIONS])
    expect(Object.keys(ACTION_WORDS).sort()).toEqual([...enumOf()].sort())
  })

  it('STEP_TABLE’s do: row lists exactly ACT_SCHEMA’s actions, and refuses an upload as not built yet', () => {
    const row = STEP_TABLE.split('\n').find((l) => l.startsWith('- `do: <instruction>`'))!
    for (const a of enumOf()) expect(row).toContain(ACTION_WORDS[a as keyof typeof ACTION_WORDS])
    expect(row).not.toMatch(/Not a key chord|hover, second tab/)
    expect(row).toContain('Not an upload (not built yet)')
  })

  it('the translation’s rules list exactly the same actions, and refuse an upload as not built yet', () => {
    const prompt = translationPrompt('1. do: x', [1])
    for (const a of enumOf()) expect(prompt).toContain(ACTION_WORDS[a as keyof typeof ACTION_WORDS])
    expect(prompt).toContain('an upload is not built yet')
  })

  it('the act prompt names every action and when a ref may be null', () => {
    for (const a of enumOf()) expect(ACT_SYSTEM).toContain(a)
    expect(ACT_SYSTEM).toContain('ref is null')
  })
})

const SNAP = '- heading "Merged" [ref=e1]\n- link "PR 2" [ref=e2]'

function run(act: unknown, actFails?: string) {
  const log: string[] = []
  const page: Page = {
    goto: (u) => Effect.sync(() => void log.push(`goto ${u}`)),
    setViewport: () => Effect.void,
    snapshot: () => Effect.succeed(SNAP),
    url: () => 'http://x/',
    textContent: () => Effect.succeed({ text: '', href: '' }),
    act: (ref, action, value) => {
      log.push(`act ${action} ${ref} ${value}`)
      return actFails === undefined ? Effect.void : Effect.fail(new PageError({ message: actFails }))
    },
    screenshot: () => Effect.succeed(new Uint8Array([1])),
    addCookies: () => Effect.void,
  }
  const model: Model = {
    ask: () => Effect.succeed({ answer: act, costUsd: 0, failure: null } satisfies ModelAnswer),
  }
  const r = parseCases('## a\n- do: open /x\n- do: something')
  if (!r.ok) throw new Error('bad cases')
  const written: UseCaseOutcome[] = []
  return Effect.runPromise(
    runCases(r.useCases, {
      browser: {
        useCase: (_n, body) =>
          body(page).pipe(Effect.map((value) => ({ value, trace: new Uint8Array([9]), traceError: null }))),
      },
      model,
      spent: () => Effect.void,
      stash: (b, ext) => Effect.succeed({ source: `s.${ext}`, path: `/tmp/s.${ext}` }),
      write: (o) => Effect.sync(() => void written.push(o)),
      base: 'http://x',
      signal: new AbortController().signal,
      runStamp: 't',
    }),
  ).then((summary) => ({ summary, log, status: summary.results[0]!.status, steps: written[0]?.steps }))
}

describe('a do: step carries out each action the model picks', () => {
  it('scroll to a direction on an element', async () => {
    const r = await run({ ref: 'e2', action: 'scroll', value: 'right', reason: 'r' })
    expect(r.status).toBe('passed')
    expect(r.log).toContain('act scroll e2 right')
  })

  it('scroll the page itself: a null ref and a direction', async () => {
    const r = await run({ ref: null, action: 'scroll', value: 'down', reason: 'r' })
    expect(r.status).toBe('passed')
    expect(r.log).toContain('act scroll null down')
  })

  it('scroll naming neither an element nor a direction fails before the page is touched', async () => {
    const r = await run({ ref: null, action: 'scroll', value: '', reason: 'r' })
    expect(r.status).toBe('failed')
    expect(r.log.some((l) => l.startsWith('act'))).toBe(false)
  })

  it('press a key chord on the page with a null ref', async () => {
    const r = await run({ ref: null, action: 'press', value: 'ControlOrMeta+K', reason: 'r' })
    expect(r.status).toBe('passed')
    expect(r.log).toContain('act press null ControlOrMeta+K')
  })

  it('press on an element', async () => {
    const r = await run({ ref: 'e1', action: 'press', value: 'Enter', reason: 'r' })
    expect(r.log).toContain('act press e1 Enter')
  })

  it('hover an element', async () => {
    const r = await run({ ref: 'e2', action: 'hover', value: '', reason: 'r' })
    expect(r.status).toBe('passed')
    expect(r.log).toContain('act hover e2 ')
  })

  it('tab names no element, even when the model gave one', async () => {
    const r = await run({ ref: 'e2', action: 'tab', value: '', reason: 'r' })
    expect(r.status).toBe('passed')
    expect(r.log).toContain('act tab null ')
  })

  it('a click with a null ref is still “no element”', async () => {
    const r = await run({ ref: null, action: 'click', value: '', reason: 'nothing matches' })
    expect(r.status).toBe('failed')
    expect(r.log.some((l) => l.startsWith('act'))).toBe(false)
  })

  it('a page error from an action fails the step with its message', async () => {
    const r = await run({ ref: null, action: 'tab', value: '', reason: 'r' }, 'no tab was opened since the last open')
    expect(r.status).toBe('failed')
    expect(JSON.stringify(r.steps)).toContain('tab on the page: no tab was opened since the last open')
  })
})

describe('tabs', () => {
  const tab = (name: string) => {
    const t = { name, closed: false, isClosed: () => t.closed, close: () => Promise.resolve(void (t.closed = true)) }
    return t
  }

  it('with no tab opened, a switch finds none', () => {
    const tabs = makeTabs(tab('first'))
    expect(tabs.switchToNewest()).toBeNull()
  })

  it('switches to the newest opened tab, and a second switch to it is a no-op', () => {
    const first = tab('first')
    const a = tab('a')
    const b = tab('b')
    const tabs = makeTabs(first)
    tabs.opened(a)
    tabs.opened(b)
    expect(tabs.switchToNewest()).toEqual({ from: first, to: b })
    expect(tabs.current()).toBe(b)
    expect(tabs.switchToNewest()).toEqual({ from: b, to: b })
  })

  it('skips a closed newest tab', () => {
    const first = tab('first')
    const a = tab('a')
    const b = tab('b')
    const tabs = makeTabs(first)
    tabs.opened(a)
    tabs.opened(b)
    b.closed = true
    expect(tabs.switchToNewest()?.to).toBe(a)
  })

  it('an open closes the opened tabs, returns to the first, and leaves none to switch to', async () => {
    const first = tab('first')
    const a = tab('a')
    const tabs = makeTabs(first)
    tabs.opened(a)
    tabs.switchToNewest()
    expect(await tabs.reset()).toBe(first)
    expect(tabs.current()).toBe(first)
    expect(a.closed).toBe(true)
    expect(tabs.switchToNewest()).toBeNull()
  })

  it('a failed switch leaves the current tab where it was', () => {
    const first = tab('first')
    const tabs = makeTabs(first)
    tabs.switchToNewest()
    expect(tabs.current()).toBe(first)
  })

  it('a tab opened is taken once, so the step that opened it moves the case there', () => {
    const tabs = makeTabs(tab('first'))
    expect(tabs.takeOpened()).toBe(false)
    tabs.opened(tab('a'))
    expect(tabs.takeOpened()).toBe(true)
    expect(tabs.takeOpened()).toBe(false)
  })

  it('an open forgets a tab not yet taken', async () => {
    const tabs = makeTabs(tab('first'))
    tabs.opened(tab('a'))
    await tabs.reset()
    expect(tabs.takeOpened()).toBe(false)
  })
})
