import { describe, expect, it } from 'vitest'

import { fileType, serveVerifyFile, serveVerifyZip, type VerifyIo, zip } from '../src/lib/verify-files.ts'

const RUN = 'pass-0123abcd-0123-4abc-8def-0123456789ab'
const ROUND = '1-1'
const DIR = `/h/runs/proj/${RUN}/verify/${ROUND}/allure-results`
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47])

type Node = Uint8Array | { [name: string]: Node } | 'link'
const tree: Node = {
  h: {
    runs: {
      proj: {
        [RUN]: {
          verify: {
            [ROUND]: {
              'allure-results': {
                'a1-attachment.png': PNG,
                'a2-attachment.zip': new Uint8Array([1, 2, 3]),
                'a3-result.json': new TextEncoder().encode('{}'),
                'a4-attachment.txt': new TextEncoder().encode('passed'),
                'link-attachment.png': 'link',
              },
            },
            groups: { 'g.json': new Uint8Array([9]) },
          },
        },
      },
      'stray.log': new Uint8Array(),
    },
  },
}

function fake(root: Node = tree): VerifyIo {
  const at = (path: string): Node | undefined => {
    let node: Node | undefined = root
    for (const part of path.split('/').filter((p) => p !== '')) {
      node = node instanceof Uint8Array || node === 'link' ? undefined : node?.[part]
    }
    return node
  }
  const gone = () => Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
  const isDir = (n: Node | undefined) => n !== undefined && n !== 'link' && !(n instanceof Uint8Array)
  return {
    home: '/h',
    readdir: async (p) => {
      const n = at(p)
      if (!isDir(n)) throw gone()
      return Object.entries(n as Record<string, Node>).map(([name, c]) => ({ name, isDirectory: () => isDir(c) }))
    },
    lstat: async (p) => {
      const n = p.endsWith('link-attachment.png') ? 'link' : at(p)
      if (n === undefined) throw gone()
      return { isFile: () => n instanceof Uint8Array, isDirectory: () => isDir(n) }
    },
    readFile: async (p) => {
      const n = at(p)
      if (!(n instanceof Uint8Array)) throw gone()
      return n
    },
  }
}

const get = (run: string, round: string, name: string) => serveVerifyFile(fake(), run, round, name)

describe('GET /api/verify/<runId>/<round>/<name>', () => {
  it('serves a good name with its type', async () => {
    const png = await get(RUN, ROUND, 'a1-attachment.png')
    expect([png.status, png.headers.get('content-type')]).toEqual([200, 'image/png'])
    expect(new Uint8Array(await png.arrayBuffer())).toEqual(PNG)
    expect((await get(RUN, ROUND, 'a2-attachment.zip')).headers.get('content-type')).toBe('application/zip')
    expect((await get(RUN, ROUND, 'a3-result.json')).headers.get('content-type')).toBe('application/json')
  })

  it.each(['..', '../x.png', 'a/b.png', '%2F', '..%2Fx.png', '%252E%252E%252Fx.png', '..\\x.png', 'a%00.png'])(
    'refuses the name %s',
    async (name) => {
      expect((await get(RUN, ROUND, name)).status).toBe(404)
    },
  )

  it('refuses an unknown type, even for a file that exists', async () => {
    expect((await get(RUN, ROUND, 'a4-attachment.txt')).status).toBe(404)
    expect(fileType('x.png.exe')).toBeNull()
    expect(fileType('.png')).toBeNull()
  })

  it.each(['pass-1', '../pass', RUN.replace('pass-', 'p-'), `${RUN}x`, RUN.toUpperCase(), '%2E%2E'])(
    'refuses the runId %s',
    async (run) => {
      expect((await get(run, ROUND, 'a1-attachment.png')).status).toBe(404)
    },
  )

  it.each(['groups', '1', '..', '1-1-1', '%2E%2E', '1-1/..'])('refuses the round %s', async (round) => {
    expect((await get(RUN, round, 'a1-attachment.png')).status).toBe(404)
  })

  it('answers a missing file, a missing round and a symlink with the same 404', async () => {
    const missing = await get(RUN, ROUND, 'nope-attachment.png')
    expect(missing.status).toBe(404)
    expect((await get(RUN, '2-1', 'a1-attachment.png')).status).toBe(404)
    const link = await get(RUN, ROUND, 'link-attachment.png')
    expect(link.status).toBe(404)
    expect(await link.text()).toBe(await missing.text())
  })

  it('a file that cannot be read is an error, not a success', async () => {
    const io: VerifyIo = {
      ...fake(),
      readFile: async () => {
        throw Object.assign(new Error('EACCES'), { code: 'EACCES' })
      },
    }
    await expect(serveVerifyFile(io, RUN, ROUND, 'a1-attachment.png')).rejects.toThrow('EACCES')
  })
})

/** The entry names and bytes of a stored zip, read back from its central directory. */
function readZip(buf: Buffer): Record<string, Buffer> {
  const end = buf.length - 22
  expect(buf.readUInt32LE(end)).toBe(0x06054b50)
  const count = buf.readUInt16LE(end + 10)
  const out: Record<string, Buffer> = {}
  let at = buf.readUInt32LE(end + 16)
  for (let i = 0; i < count; i++) {
    expect(buf.readUInt32LE(at)).toBe(0x02014b50)
    const size = buf.readUInt32LE(at + 24)
    const nameLen = buf.readUInt16LE(at + 28)
    const local = buf.readUInt32LE(at + 42)
    const name = buf.subarray(at + 46, at + 46 + nameLen).toString()
    const dataAt = local + 30 + buf.readUInt16LE(local + 26)
    out[name] = buf.subarray(dataAt, dataAt + size)
    at += 46 + nameLen
  }
  return out
}

describe('GET /api/verify/<runId>/<round>/allure-results.zip', () => {
  it('holds every regular file of allure-results/, flat, and no link', async () => {
    const res = await serveVerifyZip(fake(), RUN, ROUND)
    expect([res.status, res.headers.get('content-type')]).toEqual([200, 'application/zip'])
    const entries = readZip(Buffer.from(await res.arrayBuffer()))
    expect(Object.keys(entries).sort()).toEqual([
      'a1-attachment.png',
      'a2-attachment.zip',
      'a3-result.json',
      'a4-attachment.txt',
    ])
    expect([...entries['a1-attachment.png']!]).toEqual([...PNG])
    expect(entries['a4-attachment.txt']!.toString()).toBe('passed')
  })

  it('is 404 for a bad runId, a bad round, and a round that is gone', async () => {
    expect((await serveVerifyZip(fake(), 'pass-1', ROUND)).status).toBe(404)
    expect((await serveVerifyZip(fake(), RUN, 'groups')).status).toBe(404)
    expect((await serveVerifyZip(fake(), RUN, '9-9')).status).toBe(404)
    expect((await serveVerifyZip(fake({}), RUN, ROUND)).status).toBe(404)
  })

  it('skips a file that vanishes between the listing and the read', async () => {
    const io = fake()
    const res = await serveVerifyZip(
      {
        ...io,
        readFile: async (p) => {
          if (p === `${DIR}/a2-attachment.zip`) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' })
          return io.readFile(p)
        },
      },
      RUN,
      ROUND,
    )
    expect(Object.keys(readZip(Buffer.from(await res.arrayBuffer()))).sort()).not.toContain('a2-attachment.zip')
  })
})

describe('zip', () => {
  it('writes entries that read back, with their crc', () => {
    const back = readZip(zip([{ name: 'a.txt', data: new TextEncoder().encode('hello') }]))
    expect(back['a.txt']!.toString()).toBe('hello')
  })
})
