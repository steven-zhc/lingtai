/** The 404 page (#1573): the title from the address and the registry, and the list a failed read replaces with a sentence. */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  path: null as string | null,
  search: null as string | null,
  readRegistered: vi.fn(),
  read: vi.fn(),
  github: vi.fn(() => {
    throw new Error('GitHub was asked')
  }),
}))

vi.mock('next/headers', () => ({
  headers: async () => ({ get: (k: string) => (k === 'x-lingtai-search' ? h.search : h.path) }),
}))
vi.mock('next/server', () => ({ connection: async () => {} }))
vi.mock('../src/lib/locks.ts', () => ({ readRegistered: h.readRegistered }))
vi.mock('@lingtai/event-store', () => ({ eventStore: { read: h.read } }))
vi.mock('@lingtai/github', () => new Proxy({}, { get: () => h.github }))
vi.mock('@lingtai/conductor/filter', () => new Proxy({}, { get: () => h.github }))

// The click's write is `rememberProject`'s own test; here only which choice each link carries is read.
vi.mock('../src/app/project-link.tsx', () => ({
  ProjectLink: ({
    choice,
    href,
    className,
    children,
  }: {
    choice?: string
    href: string
    className?: string
    children: unknown
  }) => createElement('a', { className, href, 'data-choice': choice ?? '' }, children as string),
}))

import NotFound from '../src/app/not-found.tsx'

const page = async () => renderToStaticMarkup(await NotFound())

beforeEach(() => {
  h.path = null
  h.search = null
  h.read.mockReset().mockResolvedValue([])
  h.github.mockClear()
  h.readRegistered.mockReset().mockResolvedValue([{ project: 'alpha' }, { project: 'beta' }, { project: null }])
})

describe('NotFound', () => {
  it('names an unknown project and links each registered one', async () => {
    h.path = '/p/does-not-exist/ticket'
    const out = await page()
    expect(out).toContain('No project called does-not-exist')
    expect(out).toContain('href="/p/alpha/ticket"')
    expect(out).toContain('href="/p/beta/ticket"')
    expect(out).toContain('All projects')
    expect(out).toContain('href="/?all"')
    expect(out).toContain('href="/setup"')
  })

  it('draws each listed project as a remembered choice of that project (#1608)', async () => {
    h.path = '/p/gone'
    const out = await page()
    expect(out).toContain('data-choice="alpha">alpha')
    expect(out).toContain('data-choice="beta">beta')
  })

  it('says nothing about a project when the address names a registered one', async () => {
    h.path = '/p/alpha/pr/99'
    expect(await page()).toContain('Nothing at this address')
  })

  it('says nothing about a project when it saw no address, or none under /p/', async () => {
    expect(await page()).toContain('Nothing at this address')
    h.path = '/elsewhere'
    expect(await page()).toContain('Nothing at this address')
  })

  it('still names the project when the registry cannot be read, and says the list could not be', async () => {
    h.path = '/p/gone/ticket'
    h.readRegistered.mockRejectedValue(new Error('down'))
    const out = await page()
    expect(out).toContain('No project called gone')
    expect(out).toContain('The list of projects could not be read.')
  })

  it('says so when no project is registered', async () => {
    h.path = '/p/gone'
    h.readRegistered.mockResolvedValue([])
    expect(await page()).toContain('No project is registered on this machine.')
  })

  describe('inside a registered project (#1574)', () => {
    const event = (seq: number, type: string, data: object) => ({
      streamId: 'ticket-alpha-3',
      seq,
      type,
      version: 1,
      at: new Date(2026, 0, 1, 0, seq),
      data,
    })
    const claimed = (n: number) =>
      Array.from({ length: n }, (_, i) =>
        event(i + 1, 'TicketClaimed', { runId: `run-${i + 1}`, worker: 'conductor:1', title: null, kind: null }),
      )
    const href = (out: string) => /class="btn pri" href="([^"]*)"/.exec(out)?.[1]
    // `reduceTicket` is the domain's own fold; the stream here is the events it reads claims from.
    const withClaims = (n: number) => h.read.mockResolvedValue(claimed(n))

    it('a ticket number that does not parse: no log read, the project tickets', async () => {
      h.path = '/p/alpha/ticket/abc'
      const out = await page()
      expect(out).toContain('No ticket at this address')
      expect(out).toContain('Ticket numbers are whole numbers from 1.')
      expect(href(out)).toBe('/p/alpha/ticket')
      expect(h.read).not.toHaveBeenCalled()
    })

    it('an attempt segment that does not parse: the ticket', async () => {
      h.path = '/p/alpha/ticket/3/attempt/x'
      withClaims(2)
      const out = await page()
      expect(out).toContain('No attempt at this address')
      expect(out).toContain('Ticket #3 has 2 attempts.')
      expect(href(out)).toBe('/p/alpha/ticket/3')
    })

    it('an attempt the ticket does not have', async () => {
      h.path = '/p/alpha/ticket/3/attempt/9'
      withClaims(2)
      const out = await page()
      expect(out).toContain('alpha has no attempt 9 of ticket #3')
      expect(out).toContain('Ticket #3 has 2 attempts.')
      expect(href(out)).toBe('/p/alpha/ticket/3')
      expect(h.read).toHaveBeenCalledTimes(1)
    })

    it('says attempt, singular, for one', async () => {
      h.path = '/p/alpha/ticket/3/attempt/9'
      withClaims(1)
      expect(await page()).toContain('Ticket #3 has 1 attempt.')
    })

    it('the sandbox names its attempt from the query, and sends to the sandbox when none is named', async () => {
      h.path = '/p/alpha/ticket/3/sandbox'
      h.search = '?attempt=9'
      withClaims(2)
      expect(await page()).toContain('alpha has no attempt 9 of ticket #3')
      h.search = null
      const out = await page()
      expect(out).toContain('Nothing on ticket #3')
      expect(href(out)).toBe('/p/alpha/ticket/3/sandbox')
    })

    it('a ticket whose stream is gone: the log has nothing, the project tickets', async () => {
      h.path = '/p/alpha/ticket/3/history'
      const out = await page()
      expect(out).toContain('Nothing on ticket #3')
      expect(out).toContain('The log has nothing on ticket #3.')
      expect(href(out)).toBe('/p/alpha/ticket')
    })

    it('a ticket with no attempts yet: the ticket', async () => {
      h.path = '/p/alpha/ticket/3/attempt/1'
      h.read.mockResolvedValue([
        event(1, 'TicketDiscovered', {
          project: 'alpha',
          source: 'github-issue',
          externalRef: '3',
          title: 't',
          kind: 'bug',
          labels: [],
        }),
      ])
      const out = await page()
      expect(out).toContain('Ticket #3 has no attempts yet.')
      expect(href(out)).toBe('/p/alpha/ticket/3')
    })

    it('an attempt started since: opens it rather than saying the ticket has it', async () => {
      h.path = '/p/alpha/ticket/3/attempt/2'
      withClaims(2)
      const out = await page()
      expect(out).toContain('alpha has no attempt 2 of ticket #3')
      expect(out).toContain('Attempt 2 has started since')
      expect(href(out)).toBe('/p/alpha/ticket/3/attempt/2')
    })

    it('a log that cannot be read is a sentence and never "does not exist"', async () => {
      h.path = '/p/alpha/ticket/3/attempt/9'
      h.read.mockRejectedValue(new Error('down'))
      const out = await page()
      expect(out).toContain('alpha has no attempt 9 of ticket #3')
      expect(out).toContain('The log could not be read.')
      expect(href(out)).toBe('/p/alpha/ticket')
    })

    it('any other address stays as it was', async () => {
      h.path = '/p/alpha/pr/4'
      const out = await page()
      expect(out).toContain('Nothing at this address')
      expect(href(out)).toBe('/?all')
      expect(h.read).not.toHaveBeenCalled()
    })

    it('never asks GitHub, for any kind', async () => {
      const fetch = vi.fn()
      vi.stubGlobal('fetch', fetch)
      withClaims(2)
      for (const path of [
        '/p/alpha/ticket/abc',
        '/p/alpha/ticket/3/attempt/x',
        '/p/alpha/ticket/3/attempt/9',
        '/p/alpha/ticket/3/sandbox',
        '/p/alpha/ticket/3/history',
        '/p/alpha/pr/4',
      ]) {
        h.path = path
        await page()
      }
      expect(fetch).not.toHaveBeenCalled()
      expect(h.github).not.toHaveBeenCalled()
      vi.unstubAllGlobals()
    })
  })
})
