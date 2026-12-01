import { RUNTIME_SANDBOX_FACTS } from '@lingtai/agent/sandbox-facts'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  addClaudeTokenAsk,
  claudeTokenCommand,
  echoLine,
  maskTokens,
  obtainClaudeToken,
  type ClaudeTokenWorld,
  type SetupTokenRun,
} from '../src/claude-token.ts'
import { claudeTokenRow } from '../src/doctor.ts'
import { askTokenFor, machineSetup } from '../src/machine-askers.ts'

const FAKE = 'sk-ant-oat01-FAKE_TOKEN_must_not_appear_0123456789'
const PATH = '/h/.lingtai/config.yml'
const sandboxed = { runtime: { agent: 'claude-code' }, steps: {}, sandbox: { enabled: true } } as never

function world(
  opts: {
    chunks?: string[]
    ended?: SetupTokenRun
    pasted?: string | null
    file?: string | null
    env?: NodeJS.ProcessEnv
    interactive?: boolean
    choice?: string
  } = {},
) {
  const logs: string[] = []
  const asked: string[] = []
  const state = { file: opts.file ?? null, writes: 0 }
  const w: ClaudeTokenWorld = {
    ask: (_p, shape) => {
      asked.push(shape?.message ?? '')
      if (shape?.choices !== undefined) return Promise.resolve(opts.choice ?? 'run')
      return Promise.resolve(opts.pasted === undefined ? null : opts.pasted)
    },
    log: (line) => logs.push(line),
    run: (onChunk) => {
      for (const c of opts.chunks ?? []) onChunk(c)
      return Promise.resolve(opts.ended ?? { code: 0 })
    },
    machine: {
      read: () => state.file,
      write: (_p, t) => {
        state.file = t
        state.writes += 1
      },
    },
    path: PATH,
    env: opts.env ?? {},
    interactive: opts.interactive ?? true,
  }
  return { w, logs, asked, state }
}

/** The machine list's token entry, run the way `init` and `add` run it once a recipe is final (#1522). */
const askClaudeTokenForRecipe = (w: ClaudeTokenWorld, recipe: never, flags: Record<string, string> = {}) =>
  askTokenFor(
    machineSetup(
      {
        ...w,
        app: () => Effect.succeed({ configured: false }),
        ghStatus: () => Effect.succeed({ ok: false, reason: 'missing', detail: 'gh is not installed' } as never),
        recipes: () => Effect.succeed([]),
      },
      { githubRequired: false },
    ),
    w,
    flags,
    recipe,
  )

const go = <A>(e: Effect.Effect<A, unknown>) => Effect.runPromise(e)
const everything = (x: { logs: string[]; asked: string[]; state: { file: string | null } }, skipFile = true) =>
  JSON.stringify([x.logs, x.asked, skipFile ? null : x.state.file])

describe('claude setup-token spawner', () => {
  it('one match, even split across chunks: written, echoed masked, never unmasked', async () => {
    const x = world({ chunks: ['signing in\nyour token: sk-ant-oat', `01-${FAKE.slice(13)}\nbye`] })
    await go(askClaudeTokenForRecipe(x.w, sandboxed))
    expect(x.state.file).toContain(FAKE)
    expect(everything(x)).not.toContain(FAKE)
    expect(x.logs.some((l) => l.includes('(hidden)'))).toBe(true)
    expect(x.logs).toContain('bye')
  })

  it.each([
    ['zero matches', { chunks: ['nothing here\n'] }],
    ['two matches', { chunks: [`${FAKE}\nsk-ant-oat01-SECOND\n`] }],
    ['a non-zero exit', { chunks: [`${FAKE}\n`], ended: { code: 1 } as SetupTokenRun }],
    ['a missing binary', { ended: { missing: true } as SetupTokenRun }],
  ])('%s falls back to the paste prompt', async (_n, o) => {
    const x = world({ ...o, pasted: null })
    await go(askClaudeTokenForRecipe(x.w, sandboxed))
    expect(x.asked.some((m) => m.includes('leave empty to skip'))).toBe(true)
    expect(x.state.writes).toBe(0)
    expect(everything(x)).not.toContain(FAKE)
  })

  it('a pasted token is written and never shown', async () => {
    const x = world({ ended: { missing: true }, pasted: FAKE })
    await go(askClaudeTokenForRecipe(x.w, sandboxed))
    expect(x.state.file).toContain(FAKE)
    expect(everything(x)).not.toContain(FAKE)
  })

  it('a real-looking run is echoed once per line, without the advice, and the token is still captured', async () => {
    const welcome = ['Welcome to Claude Code v2.1.331', ' This will guide you through long-lived auth token setup']
    const box = '╭──────────╮\n│ Paste code here │\n╰──────────╯'
    const frames = ['·', '✢', '✳', '✶', '✻', '✽']
    const chunks = [
      '\x1b[2K\x1b[1A' + welcome.join('\n') + '\n',
      welcome.join('\n') + "\n Browser didn't open? Use the URL below to sign in (c to copy)\n",
      'https://claude.ai/oauth/authorize?x=1\n Paste code here if prompted\n',
      box + welcome[0] + '\n' + welcome[1] + '\n',
      ...frames.map((f) => ` ${f} Finishing sign-in…${welcome[0]}\n${welcome[1]}\n`),
      ' ✔ Long-lived authentication token created\n Your OAuth token (valid for 1 year):\r\n',
      ` sk-ant-oat`,
      `01-${FAKE.slice(13)}\n Store this token securely. You won't be able to see it again.\n`,
      ' Use this token by setting: export CLAUDE_CODE_OAUTH_TOKEN=<token>\n',
      ' You can revoke it later at https://claude.ai/settings/claude-code\n',
    ]
    const x = world({ chunks })
    await go(askClaudeTokenForRecipe(x.w, sandboxed))
    const text = x.logs.join('\n')
    const count = (s: string) => x.logs.filter((l) => l.includes(s)).length
    expect(count('Welcome to Claude Code')).toBe(1)
    expect(count('https://claude.ai/oauth/authorize')).toBe(1)
    expect(count('Paste code here if prompted')).toBe(1)
    expect(count('Paste code here')).toBe(2)
    expect(count('Finishing sign-in')).toBe(1)
    expect(text).not.toMatch(/export CLAUDE_CODE_OAUTH_TOKEN|Store this token securely/)
    expect(text).toContain('Long-lived authentication token created')
    expect(text).toContain('revoke it later')
    expect(x.state.file).toContain(FAKE)
    expect(x.logs.some((l) => /sk-ant-oat01-(?!…\(hidden\))/.test(l))).toBe(false)
    expect(everything(x)).not.toContain(FAKE)
  })

  it('echoLine masks again after control characters are removed', () => {
    const out = echoLine(`x sk-ant-oat01-ab\x1b[0m\rcd tail`, new Set())
    expect(out?.includes('\x1b') || out?.includes('\r')).toBe(false)
    expect(out).not.toContain('abcd')
    expect(echoLine(`sk-ant-oat01-ab\x1b[1Acd`, new Set())).not.toContain('abcd')
  })

  it('echoLine strips a CSI with a private prefix whole, never leaving its parameters as text', () => {
    expect(echoLine('\u001b[>4m\u001b[<u', new Set())).toBeNull()
    expect(echoLine('done\u001b[>4m\u001b[<u', new Set())).toBe('done')
    for (const seq of ['\u001b[?2004l', '\u001b[2K', '\u001b[1;2H', '\u001b]0;title\u0007', '\u009b>4;2m'])
      expect(echoLine(`${seq}`, new Set())).toBeNull()
  })

  it('echoLine still masks a token beside a private-prefix CSI', () => {
    const out = echoLine(`\u001b[>4m${FAKE}\u001b[<u`, new Set())
    expect(out).toBe('sk-ant-oat01-…(hidden)')
    const glued = echoLine(`\u001b[${FAKE}`, new Set())
    expect(glued).not.toContain('ant-oat01-FAKE')
    expect(glued).not.toContain('FAKE_TOKEN')
  })

  it('maskTokens hides every run', () => {
    expect(maskTokens(`a ${FAKE} b ${FAKE}`)).toBe('a sk-ant-oat01-…(hidden) b sk-ant-oat01-…(hidden)')
  })
})

describe('the add flows ask exactly when needed', () => {
  it('skipping prints the refusal sentence once', async () => {
    const x = world({ ended: { missing: true }, pasted: '' })
    await go(askClaudeTokenForRecipe(x.w, sandboxed))
    expect(x.logs.filter((l) => l.includes('will be refused until the token is set'))).toHaveLength(1)
    expect(x.logs.join('\n')).toContain('lingtai token claude')
  })

  it.each([
    ['no sandbox', { runtime: { agent: 'claude-code' }, steps: {} }, {}],
    ['sandbox off', { runtime: { agent: 'claude-code' }, steps: {}, sandbox: { enabled: false } }, {}],
    ['no claude-code', { runtime: { agent: 'codex' }, steps: {}, sandbox: { enabled: true } }, {}],
  ])('does not ask: %s', async (_n, recipe, o) => {
    const x = world(o)
    await go(askClaudeTokenForRecipe(x.w, recipe as never))
    expect(x.asked).toEqual([])
    expect(x.logs).toEqual([])
  })

  it.each([
    ['environment set', { env: { LINGTAI_CLAUDE_OAUTH_TOKEN: 'x' } }],
    ['file set', { file: `claude:\n  oauth_token: ${FAKE}\n` }],
  ])('a token that is set is shown as set and kept: %s', async (_n, o) => {
    const x = world({ ...o, choice: 'keep' })
    await go(askClaudeTokenForRecipe(x.w, sandboxed))
    expect(x.state.writes).toBe(0)
    expect(everything(x)).not.toContain(FAKE)
  })

  it('--claude-token keep with no token set is refused by name, and skip is a skip', async () => {
    const kept = world()
    await go(askClaudeTokenForRecipe(kept.w, sandboxed, { 'claude-token': 'keep' }))
    expect(kept.logs.join('\n')).toContain('--claude-token keep, but no token is set')
    const skipped = world()
    await go(askClaudeTokenForRecipe(skipped.w, sandboxed, { 'claude-token': 'skip' }))
    expect(skipped.asked).toEqual([])
    expect(skipped.state.writes).toBe(0)
  })

  it('an unreadable file is said and the add goes on', async () => {
    const x = world({ file: `claude: [\n  oauth_token: ${FAKE}\n` })
    await go(askClaudeTokenForRecipe(x.w, sandboxed))
    expect(x.asked).toEqual([])
    expect(x.logs).toHaveLength(1)
    expect(everything(x)).not.toContain(FAKE)
  })

  it('without a terminal it skips and says so', async () => {
    const x = world({ interactive: false })
    await go(askClaudeTokenForRecipe(x.w, sandboxed))
    expect(x.asked).toEqual([])
    expect(x.logs.join('\n')).toContain('will be refused until the token is set')
  })
})

describe('lingtai token claude', () => {
  it('keep changes nothing, and a set token is never shown', async () => {
    const x = world({ file: `claude:\n  oauth_token: ${FAKE}\n`, choice: 'keep' })
    expect(await go(claudeTokenCommand(x.w))).toBe(0)
    expect(x.state.writes).toBe(0)
    expect(everything(x)).not.toContain(FAKE)
  })

  it('replace writes the new token, and doctor reads it as set', async () => {
    const x = world({
      file: `claude:\n  oauth_token: old\n`,
      choice: 'replace',
      ended: { missing: true },
      pasted: FAKE,
    })
    expect(await go(claudeTokenCommand(x.w))).toBe(0)
    expect(x.state.file).toContain(FAKE)
    expect(everything(x)).not.toContain(FAKE)
    const row = await go(claudeTokenRow(() => Effect.succeed(x.state.file?.includes(FAKE) === true)))
    expect(row.detail).toBe('set')
  })

  it('says the environment wins when the variable is exported', async () => {
    const x = world({
      env: { LINGTAI_CLAUDE_OAUTH_TOKEN: 'e' },
      choice: 'replace',
      ended: { missing: true },
      pasted: FAKE,
    })
    await go(claudeTokenCommand(x.w))
    expect(x.logs.join('\n')).toContain('a run reads it before the file')
  })

  it('prints its steps before the run-or-skip question, and obtainClaudeToken(world, false) prints them too', async () => {
    const first = RUNTIME_SANDBOX_FACTS['claude-code'].credentialSteps!.lines[0]!
    const x = world({ ended: { missing: true }, pasted: '' })
    const order: string[] = []
    const asked = x.w.ask
    x.w.ask = (p, shape) => {
      order.push(`ask:${shape?.message ?? ''}`)
      return asked(p, shape)
    }
    const log = x.w.log
    x.w.log = (line) => {
      order.push(`log:${line}`)
      log(line)
    }
    await go(claudeTokenCommand(x.w))
    expect(order.findIndex((l) => l.includes(first))).toBeGreaterThanOrEqual(0)
    expect(order.findIndex((l) => l.includes(first))).toBeLessThan(
      order.findIndex((l) => l.includes('setup-token` now')),
    )
    const y = world({ ended: { missing: true }, pasted: '' })
    await go(obtainClaudeToken(y.w, false))
    expect(y.logs.join('\n')).toContain(first)
  })

  it('keep prints no steps, replace prints them, no terminal prints them and then refuses', async () => {
    const first = RUNTIME_SANDBOX_FACTS['claude-code'].credentialSteps!.lines[0]!
    const file = `claude:\n  oauth_token: ${FAKE}\n`
    const kept = world({ file, choice: 'keep' })
    await go(claudeTokenCommand(kept.w))
    expect(kept.logs.join('\n')).not.toContain(first)
    const replaced = world({ file, choice: 'replace', ended: { missing: true }, pasted: '' })
    await go(claudeTokenCommand(replaced.w))
    expect(replaced.logs.join('\n')).toContain(first)
    const none = world({ interactive: false })
    expect(await go(claudeTokenCommand(none.w))).toBe(1)
    expect(none.logs[0]).toContain(first)
    expect(none.logs.at(-1)).toContain('needs a terminal')
  })

  it('refuses without a terminal, and on an unreadable file', async () => {
    expect(await go(claudeTokenCommand(world({ interactive: false }).w))).toBe(1)
    expect(await go(claudeTokenCommand(world({ file: 'a: [\n' }).w))).toBe(1)
  })
})

describe('skipping before the sign-in starts', () => {
  it('choosing skip never spawns the child and prints the sentence once', async () => {
    let ran = false
    const x = world({ choice: 'skip' })
    x.w.run = () => {
      ran = true
      return Promise.resolve({ code: 0 })
    }
    await go(askClaudeTokenForRecipe(x.w, sandboxed))
    expect(ran).toBe(false)
    expect(x.logs.filter((l) => l.includes('will be refused until the token is set'))).toHaveLength(1)
  })

  it('a whitespace-only exported variable is still not usable, and the person is asked', async () => {
    const x = world({
      env: { LINGTAI_CLAUDE_OAUTH_TOKEN: '   ' },
      file: `claude:\n  oauth_token: ${FAKE}\n`,
      ended: { missing: true },
      pasted: FAKE,
    })
    await go(askClaudeTokenForRecipe(x.w, sandboxed))
    expect(x.logs.join('\n')).toContain('a run reads it before the file')
  })
})

describe('addClaudeTokenAsk — the one machine question `lingtai add` asks (#1567)', () => {
  const TOKEN_LINE = `sk-ant-oat01-${'a'.repeat(24)}`
  const run = (
    opts: Parameters<typeof world>[0] & { flags?: Record<string, string>; recipe?: never; unreadable?: boolean },
  ) => {
    const x = world(opts)
    if (opts.unreadable === true)
      x.w.machine = {
        ...x.w.machine,
        read: () => {
          throw new Error('unreadable')
        },
      }
    const shapes: { message?: string; command?: string; kept?: string; defaultValue?: string }[] = []
    const inner = x.w.ask
    x.w.ask = (p, shape) => {
      if (shape !== undefined) shapes.push(shape)
      return inner(p, shape)
    }
    const done = go(
      addClaudeTokenAsk({ ...x.w, kept: 'Nothing was written' })(opts.recipe ?? sandboxed, opts.flags ?? {}),
    )
    return { ...x, shapes, done }
  }

  it('says why in one line and asks, yes as the default; no runs nothing and says it once', async () => {
    const r = run({ choice: 'no' })
    await r.done
    expect(r.logs[0]).toContain('needs a long-lived token, and none is set')
    expect(r.shapes[0]).toMatchObject({ defaultValue: 'yes', command: 'lingtai add', kept: 'Nothing was written' })
    expect(r.shapes).toHaveLength(1)
    expect(r.logs.filter((l) => l.includes('will be refused until the token is set'))).toHaveLength(1)
    expect(r.state.writes).toBe(0)
  })

  it('yes runs the sign-in and saves the token', async () => {
    const r = run({ choice: 'yes', chunks: [`${TOKEN_LINE}\n`] })
    await r.done
    expect(r.state.writes).toBe(1)
    expect(r.logs.some((l) => l.startsWith('saved claude.oauth_token in'))).toBe(true)
    expect(r.logs.join('\n')).not.toContain(TOKEN_LINE)
  })

  it('yes falling back to an empty paste is a skip, and the paste prompt names `lingtai add`', async () => {
    const r = run({ choice: 'yes', ended: { missing: true }, pasted: '' })
    await r.done
    expect(r.state.writes).toBe(0)
    expect(r.shapes.at(-1)).toMatchObject({ secret: true, command: 'lingtai add', kept: 'Nothing was written' })
    expect(r.logs.at(-1)).toContain('will be refused until the token is set')
  })

  it.each([
    ['no terminal', { interactive: false }],
    ['--defaults', { flags: { defaults: 'true' } }],
    ['an unreadable file', { file: null, unreadable: true }],
    ['a token in the file', { file: `claude:\n  oauth_token: ${TOKEN_LINE}\n` }],
    ['a token in the environment', { env: { LINGTAI_CLAUDE_OAUTH_TOKEN: TOKEN_LINE } }],
  ])('asks and logs nothing with %s', async (_n, o) => {
    const r = run(o as Parameters<typeof run>[0])
    await r.done
    expect(r.logs).toEqual([])
    expect(r.shapes).toEqual([])
  })

  it('asks nothing where the sandbox is off', async () => {
    const r = run({ recipe: { runtime: { agent: 'claude-code' }, steps: {}, sandbox: { enabled: false } } as never })
    await r.done
    expect(r.logs).toEqual([])
    expect(r.shapes).toEqual([])
  })
})
