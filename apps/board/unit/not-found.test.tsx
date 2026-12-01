/** The 404 page (#1573): the title from the address and the registry, and the list a failed read replaces with a sentence. */
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ path: null as string | null, readRegistered: vi.fn() }))

vi.mock('next/headers', () => ({ headers: async () => ({ get: () => h.path }) }))
vi.mock('next/server', () => ({ connection: async () => {} }))
vi.mock('../src/lib/locks.ts', () => ({ readRegistered: h.readRegistered }))

import NotFound from '../src/app/not-found.tsx'

const page = async () => renderToStaticMarkup(await NotFound())

beforeEach(() => {
  h.path = null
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

  it('says nothing about a project when the address names a registered one', async () => {
    h.path = '/p/alpha/ticket/99'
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
})
