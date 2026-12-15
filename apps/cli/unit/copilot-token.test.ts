import { RUNTIME_SANDBOX_FACTS } from '@lingtai/agent/sandbox-facts'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { type CopilotTokenWorld, copilotTokenCommand } from '../src/copilot-token.ts'

const GOOD = 'github_pat_SENTINEL_good_0123456789'
const CLASSIC = 'ghp_SENTINEL_classic_0123456789'
const PATH = '/h/.lingtai/config.yml'

function world(
  opts: {
    pasted?: string | null
    file?: string | null
    env?: NodeJS.ProcessEnv
    interactive?: boolean
    choice?: string
    browser?: string
    opens?: boolean
  } = {},
) {
  const logs: string[] = []
  const asked: string[] = []
  /** Everything said and asked, in order. */
  const transcript: string[] = []
  const opened: string[] = []
  const state = { file: opts.file ?? null, writes: 0 }
  const w: CopilotTokenWorld = {
    ask: (_p, shape) => {
      asked.push(shape?.message ?? '')
      transcript.push(`ask:${shape?.message ?? ''}`)
      if (shape?.message?.includes('browser')) return Promise.resolve(opts.browser ?? 'yes')
      if (shape?.choices !== undefined) return Promise.resolve(opts.choice ?? 'keep')
      return Promise.resolve(opts.pasted === undefined ? null : opts.pasted)
    },
    log: (line) => {
      logs.push(line)
      transcript.push(`log:${line}`)
    },
    open: (url) => {
      opened.push(url)
      return Promise.resolve(opts.opens ?? true)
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
  return { w, logs, asked, state, transcript, opened }
}

const go = (w: CopilotTokenWorld) => Effect.runPromise(copilotTokenCommand(w))
const heard = (x: { logs: string[]; asked: string[] }) => JSON.stringify([x.logs, x.asked])

const STEPS = RUNTIME_SANDBOX_FACTS.copilot.credentialSteps!
const at = (t: string[], part: string) => t.findIndex((l) => l.includes(part))

describe('lingtai token copilot', () => {
  beforeEach(() => {
    vi.stubEnv('NO_COLOR', '1')
    vi.stubEnv('FORCE_COLOR', '')
    vi.stubEnv('TERM', 'xterm-256color')
  })
  afterEach(() => vi.unstubAllEnvs())

  it('prints the steps, then offers the browser, then shows the hidden prompt', async () => {
    const x = world({ pasted: GOOD })
    expect(await go(x.w)).toBe(0)
    const steps = at(x.transcript, STEPS.lines[0]!)
    const browser = at(x.transcript, 'open it in your browser')
    const prompt = at(x.transcript, 'ask:a fine-grained')
    expect(steps).toBeGreaterThanOrEqual(0)
    expect(steps).toBeLessThan(browser)
    expect(browser).toBeLessThan(prompt)
    expect(x.transcript.join('\n')).toContain(STEPS.url)
    expect(x.opened).toEqual([STEPS.url])
  })

  it('no, or a world that cannot open a browser, prints the URL and still reaches the prompt', async () => {
    const no = world({ pasted: GOOD, browser: 'no' })
    expect(await go(no.w)).toBe(0)
    expect(no.opened).toEqual([])
    expect(no.logs.join('\n')).toContain(`open ${STEPS.url}`)
    const failed = world({ pasted: GOOD, opens: false })
    expect(await go(failed.w)).toBe(0)
    expect(failed.logs.join('\n')).toContain(`no browser could be opened here — open ${STEPS.url}`)
    expect(failed.asked.at(-1)).toContain('github_pat_…')
  })

  it('keep prints no steps; replace prints them', async () => {
    const file = 'copilot:\n  github_token: github_pat_SENTINEL_old\n'
    const kept = world({ file, choice: 'keep' })
    await go(kept.w)
    expect(kept.logs.join('\n')).not.toContain(STEPS.lines[0]!)
    const replaced = world({ file, choice: 'replace', pasted: GOOD })
    await go(replaced.w)
    expect(replaced.logs.join('\n')).toContain(STEPS.lines[0]!)
  })

  it('without a terminal prints the steps, then refuses, and opens nothing', async () => {
    const x = world({ interactive: false })
    expect(await go(x.w)).toBe(1)
    expect(x.logs[0]).toContain('token copilot')
    expect(x.logs[2]).toContain(STEPS.lines[0]!)
    expect(x.logs.at(-1)).toContain('✗ this needs a terminal')
    expect(x.opened).toEqual([])
    expect(x.asked).toEqual([])
  })

  it('saves a github_pat_ value and never says it', async () => {
    const x = world({ pasted: ` ${GOOD} ` })
    expect(await go(x.w)).toBe(0)
    expect(x.state.file).toContain(GOOD)
    expect(heard(x)).not.toContain('SENTINEL')
  })

  it('refuses a classic token with exit 1 and writes nothing', async () => {
    const x = world({ pasted: CLASSIC })
    expect(await go(x.w)).toBe(1)
    expect(x.state.writes).toBe(0)
    expect(x.logs.join('\n')).toContain('a classic token, which Copilot ignores')
    expect(heard(x)).not.toContain('SENTINEL')
  })

  it('an empty answer is a skip', async () => {
    const x = world({ pasted: '' })
    expect(await go(x.w)).toBe(0)
    expect(x.state.writes).toBe(0)
  })

  it('needs a terminal', async () => {
    const x = world({ interactive: false })
    expect(await go(x.w)).toBe(1)
  })

  it('keeps or replaces a token already set, and says when the environment wins', async () => {
    const file = 'copilot:\n  github_token: github_pat_SENTINEL_old\n'
    const kept = world({ file, choice: 'keep', pasted: GOOD })
    expect(await go(kept.w)).toBe(0)
    expect(kept.state.writes).toBe(0)
    const replaced = world({
      file,
      choice: 'replace',
      pasted: GOOD,
      env: { LINGTAI_COPILOT_GITHUB_TOKEN: 'x' },
    })
    expect(await go(replaced.w)).toBe(0)
    expect(replaced.state.file).toContain(GOOD)
    expect(replaced.state.file).not.toContain('SENTINEL_old')
    expect(replaced.logs.join('\n')).toContain('LINGTAI_COPILOT_GITHUB_TOKEN is set')
    expect(heard(replaced)).not.toContain('SENTINEL')
  })

  it('an unparseable file is refused naming the path only', async () => {
    const x = world({ file: 'copilot: [\n  github_pat_SENTINEL_older: : :\n' })
    expect(await go(x.w)).toBe(1)
    expect(x.state.writes).toBe(0)
    expect(heard(x)).not.toContain('SENTINEL')
  })
})
