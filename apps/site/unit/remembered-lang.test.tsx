import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  path: '/',
  effects: [] as { run: () => void; deps: unknown[] }[],
}))

vi.mock('next/navigation', () => ({ usePathname: () => state.path }))
vi.mock('react', async (orig) => ({
  ...(await orig<typeof import('react')>()),
  useEffect: (run: () => void, deps: unknown[]) => state.effects.push({ run, deps }),
}))

import { RememberedLang } from '@/app/lang-switch'
import { LANG_KEY } from '@/lib/lang'

describe('RememberedLang on client navigation', () => {
  const store = new Map<string, string>()
  const replace = vi.fn()
  beforeEach(() => {
    state.effects = []
    store.clear()
    replace.mockReset()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    })
  })

  const render = (path: string, search = '') => {
    state.path = path
    vi.stubGlobal('location', { pathname: path, search, replace })
    RememberedLang()
    return state.effects[state.effects.length - 1]!
  }

  it('re-runs when the path changes, so docs → / reads the stored choice without a remount', () => {
    store.set(LANG_KEY, 'zh')
    const docs = render('/docs/tutorial/')
    docs.run()
    expect(replace).not.toHaveBeenCalled()
    const home = render('/')
    expect(home.deps).not.toEqual(docs.deps)
    home.run()
    expect(replace).toHaveBeenCalledWith('/zh/')
  })

  it('stores the choice the link carried', () => {
    render('/zh/', '?lang=zh').run()
    expect(store.get(LANG_KEY)).toBe('zh')
  })
})
