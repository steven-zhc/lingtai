import { describe, expect, it } from 'vitest'

import { MISSING, redirectToViewer, serveViewerFile, type ViewerFs } from '../src/lib/trace-viewer.ts'

/** A fake directory: `{ '/v': ['index.html'], '/v/assets': ['a.js'] }`; anything else is absent. */
function fake(dirs: Record<string, string[]>): ViewerFs {
  const gone = () => Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
  return {
    readdir: async (p) => {
      const names = dirs[p]
      if (!names) throw gone()
      return names.map((name) => ({ name, isFile: () => !name.endsWith('/') }))
    },
    readFile: async (p) => {
      const at = p.lastIndexOf('/')
      if (!dirs[p.slice(0, at)]?.includes(p.slice(at + 1))) throw gone()
      return new TextEncoder().encode(`bytes of ${p}`)
    },
  }
}

describe('redirectToViewer', () => {
  it('sends /trace to /trace/index.html and keeps the query', () => {
    const res = redirectToViewer('http://localhost:3000/trace?trace=http%3A%2F%2Fx%2Fa.zip')
    expect([res.status, res.headers.get('location')]).toEqual([307, '/trace/index.html?trace=http%3A%2F%2Fx%2Fa.zip'])
  })
})

describe('serveViewerFile', () => {
  const at = () => '/v'
  const fs = fake({ '/v': ['index.html', 'secret.key'], '/v/assets': ['a.js'] })

  it('names playwright-core when it cannot be resolved', async () => {
    const res = await serveViewerFile(['index.html'], () => null, fs)
    expect([res.status, await res.text()]).toEqual([404, MISSING])
  })

  it('names playwright-core when the directory has no viewer', async () => {
    const res = await serveViewerFile(['index.html'], at, fake({ '/v': ['other.html'] }))
    expect([res.status, await res.text()]).toEqual([404, MISSING])
  })

  it('serves what the directory lists, with its type', async () => {
    const html = await serveViewerFile(['index.html'], at, fs)
    expect([html.status, html.headers.get('content-type')]).toEqual([200, 'text/html; charset=utf-8'])
    const js = await serveViewerFile(['assets', 'a.js'], at, fs)
    expect([js.status, js.headers.get('content-type')]).toEqual([200, 'text/javascript; charset=utf-8'])
  })

  it('refuses a path not on the list, and a listed file of an unknown type', async () => {
    for (const path of [['secret.key'], ['..', 'x'], ['assets'], ['assets', '..', 'secret.key'], ['nope.js']]) {
      expect((await serveViewerFile(path, at, fs)).status).toBe(404)
    }
  })
})
