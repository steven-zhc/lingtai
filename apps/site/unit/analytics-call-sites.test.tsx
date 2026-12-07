import { afterEach, describe, expect, it, vi } from 'vitest'

import { setSink } from '@/lib/analytics'

// No DOM environment here, so the hooks are stubbed and the component functions
// are called directly: the handlers they build are the production call sites.
const effects: Array<() => void | (() => void)> = []
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useState: (initial: unknown) => [initial, vi.fn()],
  useRef: () => ({ current: null }),
  useEffect: (fn: () => void | (() => void)) => void effects.push(fn),
}))

import { ReadToEnd } from '../src/app/analytics'
import { CopyCommand } from '../src/app/copy-command'

afterEach(() => {
  setSink(null)
  effects.length = 0
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const words = { label: 'l', copy: 'copy', copied: 'copied', announce: 'a' }

function copyButton() {
  const root = CopyCommand({ command: 'x', copy: words }) as {
    props: { children: Array<{ type?: string; props?: { onClick?: () => Promise<void> } }> }
  }
  const button = root.props.children.find((child) => child?.type === 'button')
  return button!.props!.onClick!
}

describe('CopyCommand', () => {
  it('sends install_command_copied when the copy happened', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('navigator', { clipboard: { writeText: async () => {} } })
    const seen: unknown[] = []
    setSink((name, props) => seen.push([name, props]))
    await copyButton()()
    expect(seen).toEqual([['install_command_copied', {}]])
  })
  it('sends nothing when the copy failed', async () => {
    vi.stubGlobal('navigator', {
      clipboard: {
        writeText: async () => {
          throw new Error('no')
        },
      },
    })
    const seen: unknown[] = []
    setSink((name) => seen.push(name))
    await copyButton()()
    expect(seen).toEqual([])
  })
})

describe('ReadToEnd', () => {
  it('sends doc_read_to_end once, with the slug and language, when the marker is seen', () => {
    let callback: (entries: Array<{ isIntersecting: boolean }>) => void = () => {}
    const disconnect = vi.fn()
    vi.stubGlobal('document', { getElementById: () => ({}) })
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(cb: typeof callback) {
          callback = cb
        }
        observe() {}
        disconnect = disconnect
      },
    )
    const seen: unknown[] = []
    setSink((name, props) => seen.push([name, props]))
    ReadToEnd({ slug: 'concepts', lang: 'zh' })
    for (const effect of effects) effect()
    callback([{ isIntersecting: false }])
    expect(seen).toEqual([])
    callback([{ isIntersecting: true }])
    expect(seen).toEqual([['doc_read_to_end', { slug: 'concepts', lang: 'zh' }]])
    expect(disconnect).toHaveBeenCalled()
  })
})

describe('the repository link', () => {
  it('is the one the click classifier recognises', async () => {
    const { REPO } = await import('../src/app/chrome')
    const { REPO_URL } = await import('@/lib/analytics')
    expect(REPO).toBe(REPO_URL)
  })
})
