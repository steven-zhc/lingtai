/**
 * Experiment 023: can a run wrapped the way the conductor wraps an agent reach one test environment's port, and
 * nothing else on loopback, and can it start Chromium?
 *
 * Wraps with Lingtai's own `Sandbox.wrap` and the real srt, as
 * `packages/sandbox/integration/acceptance.test.ts` does. Two HTTP servers listen in this process, outside the
 * sandbox: ENV (the test environment) and OTHER (a stand-in for the board on :17820, which must stay unreachable).
 *
 *   node doc/research/test-env-for-agents/023/probe.ts <out-dir> [--loopback]
 *
 * `--loopback` initialises srt with `network.allowLocalBinding: true`, which Lingtai's `instanceConfig` never sets.
 * PLAYWRIGHT_DIR names a directory holding `node_modules/playwright`, for the browser cases.
 */
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

import { Effect, Layer, ManagedRuntime } from 'effect'

import { Host, Sandbox, Srt, type HostFacts, type WrapInput } from '../../../../packages/sandbox/src/index.ts'
import { SandboxFsLive, srtPort } from '../../../../packages/sandbox/src/live.ts'
import { SandboxLayer } from '../../../../packages/sandbox/src/sandbox.ts'

const out = process.argv[2]
const loopback = process.argv.includes('--loopback')
const playwrightDir = process.env['PLAYWRIGHT_DIR']
if (!out) throw new Error('usage: probe.ts <out-dir> [--loopback]')
await mkdir(out, { recursive: true })

interface Ran {
  readonly code: number | null
  readonly out: string
  readonly err: string
  readonly ms: number
}

const run = (argv: readonly string[], env: Readonly<Record<string, string>>): Promise<Ran> =>
  new Promise((resolve, reject) => {
    const started = Date.now()
    const [cmd, ...args] = argv
    const child = spawn(cmd!, args, { env: { ...env }, shell: false, stdio: ['ignore', 'pipe', 'pipe'] })
    let o = ''
    let e = ''
    child.stdout.on('data', (d: Buffer) => (o += d.toString()))
    child.stderr.on('data', (d: Buffer) => (e += d.toString()))
    child.on('error', reject)
    child.on('close', (code) => resolve({ code, out: o, err: e, ms: Date.now() - started }))
  })

const listen = (marker: string): Promise<{ server: Server; port: number }> =>
  new Promise((resolve) => {
    const server = createServer((_req, res) => {
      res.setHeader('content-type', 'text/html')
      res.end(`<!doctype html><title>${marker}</title><h1>${marker}</h1>`)
    })
    server.listen(0, '127.0.0.1', () => {
      const a = server.address()
      resolve({ server, port: typeof a === 'object' && a ? a.port : 0 })
    })
  })

const env = await listen('ENV')
const other = await listen('OTHER')

const root = await realpath(await mkdtemp(join(homedir(), '.lingtai-023-')))
const home = join(root, 'home')
const state = join(home, '.lingtai')
const worktree = join(root, 'worktree')
const mirror = join(state, 'repos', 'probe.git')
await mkdir(worktree, { recursive: true })
await mkdir(join(mirror, 'objects'), { recursive: true })
await mkdir(join(mirror, 'hooks'), { recursive: true })
await writeFile(join(mirror, 'config'), '[core]\n')
const tmp = await mkdtemp(join(root, 'tmp-'))
const path = (process.env['PATH'] ?? '').split(delimiter).filter((p) => p.startsWith('/'))
const host: HostFacts = {
  platform: process.platform,
  home,
  tmpdir: tmp,
  tmpdirReal: undefined,
  stateDir: state,
  pnpmHome: undefined,
  pathRaw: path.join(delimiter),
  path,
}

const srt = loopback
  ? {
      ...srtPort,
      initialize: (config: unknown) => {
        const c = config as { network?: Record<string, unknown> }
        return srtPort.initialize({ ...c, network: { ...c.network, allowLocalBinding: true } })
      },
    }
  : srtPort

const runtime = ManagedRuntime.make(
  SandboxLayer.pipe(Layer.provide(Layer.mergeAll(Layer.succeed(Srt, srt), SandboxFsLive, Layer.succeed(Host, host)))),
)
const sandbox = await runtime.runPromise(
  Effect.gen(function* () {
    return yield* Sandbox
  }),
)

const browserEnv: Record<string, string> = playwrightDir
  ? {
      PLAYWRIGHT_DIR: playwrightDir,
      PLAYWRIGHT_BROWSERS_PATH: join(homedir(), 'Library', 'Caches', 'ms-playwright'),
      DEBUG: 'pw:browser',
    }
  : {}

type Extra = Pick<WrapInput, 'project_additions'>

const wrapped = (command: readonly string[], extra: Extra, caseEnv: Record<string, string>) =>
  Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const w = yield* sandbox.wrap({
          project: 'probe',
          worktree,
          mirror,
          command: [...command],
          env: { PATH: host.path.join(delimiter), HOME: host.home, TMPDIR: host.tmpdir, ...browserEnv, ...caseEnv },
          ...extra,
        })
        const ran = yield* Effect.promise(() => run(w.argv, w.env))
        const refused = yield* sandbox.refusedConnections(w)
        // srt passes its proxy variables inside the argv (`env K=V …`), not in the returned env.
        const noProxy = /NO_PROXY=(\S+)/.exec(w.argv.join(' '))?.[1] ?? null
        return { ...ran, refused, noProxy }
      }),
    ),
  )

/** `viaProxy`: `--noproxy ''` overrides srt's NO_PROXY, so a loopback URL goes through srt's proxy too. */
const curl = (url: string, how: 'default' | 'viaProxy' = 'default') => [
  'curl',
  '-sS',
  ...(how === 'viaProxy' ? ['--noproxy', ''] : []),
  '--max-time',
  '10',
  '-w',
  '\n%{http_code}',
  url,
]
const tcp = (port: number) => [
  process.execPath,
  '-e',
  `const s=require('net').connect(${port},'127.0.0.1');s.on('connect',()=>{console.log('connected');s.end()});s.on('error',(e)=>{console.log(e.code);process.exit(1)})`,
]

const browser = join(import.meta.dirname, 'browser.mjs')
const chromium = (url: string, name: string) => [process.execPath, browser, url, join(tmp, `${name}.png`)]
const single = { BROWSER_ARGS: '--single-process' }
const proxied = { ...single, VIA_PROXY: '1' }

interface Case {
  readonly name: string
  readonly command: readonly string[]
  readonly extra?: Extra
  readonly env?: Record<string, string>
}
const adds = (...network: string[]): Extra => ({ project_additions: { network } })
const E = env.port
const O = other.port
const cases: Case[] = [
  { name: 'control: ENV unwrapped is reachable', command: [] },
  // A. Loopback as srt leaves it: NO_PROXY sends it direct, and Seatbelt decides.
  { name: 'A1 curl ENV 127.0.0.1, no addition', command: curl(`http://127.0.0.1:${E}/`) },
  { name: 'A2 curl ENV localhost, adds "localhost"', command: curl(`http://localhost:${E}/`), extra: adds('localhost') },
  { name: 'A3 tcp ENV, no addition', command: tcp(E) },
  { name: 'A4 tcp OTHER, no addition', command: tcp(O) },
  // B. Loopback forced through srt's proxy, which reads the allowlist (an entry may carry a port).
  { name: 'B1 curl ENV via proxy, no addition', command: curl(`http://localhost:${E}/`, 'viaProxy') },
  {
    name: 'B2 curl ENV via proxy, adds "localhost:ENV"',
    command: curl(`http://localhost:${E}/`, 'viaProxy'),
    extra: adds(`localhost:${E}`),
  },
  {
    name: 'B3 curl OTHER via proxy, adds "localhost:ENV"',
    command: curl(`http://localhost:${O}/`, 'viaProxy'),
    extra: adds(`localhost:${E}`),
  },
  {
    name: 'B4 curl OTHER via proxy, adds "localhost"',
    command: curl(`http://localhost:${O}/`, 'viaProxy'),
    extra: adds('localhost'),
  },
  {
    name: 'B5 curl ENV as 127.0.0.1 via proxy, adds "localhost:ENV"',
    command: curl(`http://127.0.0.1:${E}/`, 'viaProxy'),
    extra: adds(`localhost:${E}`),
  },
  ...(playwrightDir
    ? [
        // C. Chromium.
        { name: 'C1 chromium about:blank', command: chromium('about:blank', 'c1') },
        { name: 'C2 chromium about:blank, --single-process', command: chromium('about:blank', 'c2'), env: single },
        { name: 'C3 chromium ENV direct, --single-process', command: chromium(`http://127.0.0.1:${E}/`, 'c3'), env: single },
        {
          name: 'C4 chromium ENV via proxy, adds "localhost:ENV"',
          command: chromium(`http://localhost:${E}/`, 'c4'),
          extra: adds(`localhost:${E}`),
          env: proxied,
        },
        {
          name: 'C5 chromium OTHER via proxy, adds "localhost:ENV"',
          command: chromium(`http://localhost:${O}/`, 'c5'),
          extra: adds(`localhost:${E}`),
          env: proxied,
        },
      ]
    : []),
]

const results: unknown[] = []
const tail = (s: string, n: number) => s.trim().split('\n').slice(-n).join('\n')
for (const c of cases) {
  const r =
    c.command.length === 0
      ? { ...(await run(curl(`http://127.0.0.1:${E}/`), { PATH: host.path.join(delimiter) })), refused: null, noProxy: null }
      : await wrapped(c.command, c.extra ?? {}, c.env ?? {})
  const ok = r.code === 0
  const err = tail(r.err.replace(/^.*pw:browser.*\[err\] /gm, ''), ok ? 3 : 30)
  results.push({ name: c.name, ok, code: r.code, ms: r.ms, out: tail(r.out, 6), err, refused: r.refused, noProxy: r.noProxy })
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${c.name}  (${r.ms} ms)\n     ${tail(r.out, 2).replace(/\n/g, ' | ')}`)
}

await writeFile(
  join(out, loopback ? 'loopback.json' : 'default.json'),
  JSON.stringify({ loopback, platform: process.platform, ports: { env: E, other: O }, results }, null, 2),
)
await runtime.dispose()
env.server.close()
other.server.close()
await rm(root, { recursive: true, force: true })
