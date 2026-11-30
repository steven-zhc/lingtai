/**
 * The project segment's layout (#1565): an address naming a project this machine does not know throws Next's not-found,
 * a registered or on-board name renders its children, and a read that fails renders them too.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  readRegistered: vi.fn(),
  onBoardProjects: vi.fn(),
}))

vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))
vi.mock('../src/lib/locks.ts', () => ({ readRegistered: h.readRegistered }))
vi.mock('../src/lib/board.ts', () => ({ onBoardProjects: h.onBoardProjects }))

import ProjectLayout from '../src/app/p/[project]/layout.tsx'

const render = (project: string) => ProjectLayout({ params: Promise.resolve({ project }), children: 'kids' })

beforeEach(() => {
  h.readRegistered.mockReset().mockResolvedValue([{ project: 'a' }, { project: 'b' }, { project: null }])
  h.onBoardProjects.mockReset().mockResolvedValue(['gone'])
})

describe('ProjectLayout', () => {
  it('throws not-found for a name that is neither registered nor on the board', async () => {
    await expect(render('xxd')).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('renders its children for a registered name, without asking the board', async () => {
    expect(await render('a')).toBe('kids')
    expect(h.onBoardProjects).not.toHaveBeenCalled()
  })

  it('decodes the name before comparing', async () => {
    h.readRegistered.mockResolvedValue([{ project: 'my proj' }])
    expect(await render('my%20proj')).toBe('kids')
  })

  it('renders its children for a name that does not decode, leaving the page to answer it', async () => {
    expect(await render('%')).toBe('kids')
    expect(h.readRegistered).not.toHaveBeenCalled()
  })

  it('renders its children for a name only the board has', async () => {
    expect(await render('gone')).toBe('kids')
  })

  it('renders its children when the registered read throws', async () => {
    h.readRegistered.mockRejectedValue(new Error('refused'))
    expect(await render('xxd')).toBe('kids')
  })

  it('renders its children when the board read throws', async () => {
    h.onBoardProjects.mockRejectedValue(new Error('down'))
    expect(await render('xxd')).toBe('kids')
  })
})
