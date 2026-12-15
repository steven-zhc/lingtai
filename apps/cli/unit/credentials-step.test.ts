import type { CredentialRuntime, CredentialState } from '@lingtai/setup'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { claudeTokenFlow } from '../src/claude-token.ts'
import { codexLoginFlow } from '../src/codex-token.ts'
import { type CredentialsWorld, credentialsStep } from '../src/credentials-step.ts'
import { stripColour, symbol } from '../src/output.ts'

const recipe = (agent: string, sandbox: boolean, steps: Record<string, unknown[]> = {}) =>
  ({ runtime: { agent }, steps, sandbox: { enabled: sandbox } }) as never

/** A world whose flows record that they ran, and change what the next read of that state answers. */
function world(
  initial: Partial<Record<CredentialRuntime, CredentialState>>,
  opts: {
    interactive?: boolean
    answers?: Record<string, string>
    afterFlow?: Partial<Record<CredentialRuntime, CredentialState>>
    interruptIn?: CredentialRuntime
    failIn?: CredentialRuntime
  } = {},
) {
  const states = { ...initial }
  const events: string[] = []
  const shapes: { message: string; command?: string | undefined; kept?: string | undefined }[] = []
  const w: CredentialsWorld = {
    interactive: opts.interactive ?? true,
    command: 'lingtai init',
    log: (line) => events.push(`log: ${line}`),
    ask: (_prompt, shape) => {
      shapes.push({ message: shape?.message ?? '', command: shape?.command, kept: shape?.kept })
      events.push(`ask: ${shape?.message}`)
      const key = Object.keys(opts.answers ?? {}).find((k) => shape?.message.includes(k))
      return Promise.resolve(key === undefined ? (shape?.defaultValue ?? '') : opts.answers![key]!)
    },
    ports: Object.fromEntries(
      (['claude-code', 'copilot', 'codex'] as const).map((r) => [
        r,
        {
          state: () =>
            Effect.sync(() => {
              events.push(`read ${r}`)
              return states[r] ?? 'set'
            }),
          flow: (fw: { interrupted: () => Error }) =>
            Effect.gen(function* () {
              events.push(`flow ${r}`)
              if (opts.interruptIn === r) return yield* Effect.fail(fw.interrupted())
              if (opts.failIn === r) return yield* Effect.fail(new Error('boom'))
              if (opts.afterFlow?.[r] !== undefined) states[r] = opts.afterFlow[r]!
            }),
        },
      ]),
    ) as unknown as CredentialsWorld['ports'],
  }
  return { w, events, shapes }
}

const flowsRun = (events: string[]) => events.filter((e) => e.startsWith('flow '))
const asks = (events: string[]) => events.filter((e) => e.startsWith('ask: '))
const go = (e: Effect.Effect<boolean, unknown>) => Effect.runPromise(e)

describe('the credentials step (#1613)', () => {
  it('offers each missing credential once, in runtimesOf order, and runs the flow on the default yes', async () => {
    const x = world({ copilot: 'missing', codex: 'missing', 'claude-code': 'missing' })
    const r = recipe('copilot', true, {
      build: [{ agent: 'codex' }],
      review: [{ agent: 'copilot' }, { agent: 'claude-code' }],
    })
    await go(credentialsStep(x.w)(r, {}))
    expect(asks(x.events)).toHaveLength(3)
    expect(flowsRun(x.events)).toEqual(['flow copilot', 'flow codex', 'flow claude-code'])
  })

  it('asks yes / no with yes as the default, naming the command a Ctrl+C reruns, and saying the recipe is kept', async () => {
    const x = world({ copilot: 'missing' })
    await go(credentialsStep(x.w)(recipe('copilot', true), {}))
    expect(x.shapes[0]).toMatchObject({ command: 'lingtai init' })
    expect(x.shapes[0]!.kept).toContain('lingtai token copilot')
    expect(x.shapes[0]!.kept).toContain('recipe is written')
    expect(x.shapes[0]!.kept).not.toContain('Nothing was written')
  })

  it('a no runs nothing and the others are still offered', async () => {
    const x = world({ copilot: 'missing', codex: 'missing' }, { answers: { Copilot: 'no' } })
    await go(credentialsStep(x.w)(recipe('copilot', true, { build: [{ agent: 'codex' }] }), {}))
    expect(flowsRun(x.events)).toEqual(['flow codex'])
  })

  it('a flow that fails leaves the next runtime still offered, and says nothing more itself', async () => {
    const x = world({ copilot: 'missing', codex: 'missing' }, { afterFlow: {} })
    await go(credentialsStep(x.w)(recipe('copilot', true, { build: [{ agent: 'codex' }] }), {}))
    expect(flowsRun(x.events)).toEqual(['flow copilot', 'flow codex'])
    expect(x.events.filter((e) => e.startsWith('log: '))).toHaveLength(2)
  })

  it('a classic ghp_ Copilot token is offered like a missing one, after one line saying why', async () => {
    const x = world({ copilot: 'classic' })
    await go(credentialsStep(x.w)(recipe('copilot', true), {}))
    const lines = x.events.filter((e) => e.startsWith('log: ') || e.startsWith('ask: '))
    expect(lines[0]).toContain('classic `ghp_` token, which Copilot ignores')
    expect(lines[1]).toContain('ask: ')
    expect(flowsRun(x.events)).toEqual(['flow copilot'])
  })

  it('a set credential is not asked about, and nothing offers to replace it', async () => {
    const x = world({ 'claude-code': 'set', copilot: 'set', codex: 'set' })
    await go(
      credentialsStep(x.w)(recipe('claude-code', true, { build: [{ agent: 'copilot' }, { agent: 'codex' }] }), {}),
    )
    expect(asks(x.events)).toEqual([])
    expect(flowsRun(x.events)).toEqual([])
  })

  it('an unknown state is said once and never offered; the rest go on', async () => {
    const x = world({
      copilot: { unknown: '/h/config.yml could not be read, so copilot.github_token is unknown' },
      codex: 'missing',
    })
    await go(credentialsStep(x.w)(recipe('copilot', true, { build: [{ agent: 'codex' }] }), {}))
    expect(x.events.filter((e) => e.includes('copilot.github_token is unknown'))).toHaveLength(1)
    expect(flowsRun(x.events)).toEqual(['flow codex'])
  })

  it('an unknown Codex sign-in (empty sentence) says nothing at all', async () => {
    const x = world({ codex: { unknown: '' } })
    await go(credentialsStep(x.w)(recipe('codex', false), {}))
    expect(x.events.filter((e) => e.startsWith('log: '))).toEqual([])
    expect(flowsRun(x.events)).toEqual([])
  })

  it('re-reads before the flow and skips it where another setup has set it meanwhile', async () => {
    const x = world({ copilot: 'missing' })
    let reads = 0
    const port = x.w.ports.copilot
    x.w.ports.copilot = { ...port, state: () => Effect.sync(() => (reads++ === 0 ? 'missing' : 'set')) }
    await go(credentialsStep(x.w)(recipe('copilot', true), {}))
    expect(asks(x.events)).toEqual([])
  })

  it.each([
    ['sandbox off, claude-code', recipe('claude-code', false)],
    ['sandbox off, copilot', recipe('copilot', false)],
  ])('asks about nothing a recipe does not need: %s', async (_n, r) => {
    const x = world({ 'claude-code': 'missing', copilot: 'missing' })
    await go(credentialsStep(x.w)(r, {}))
    expect(asks(x.events)).toEqual([])
  })

  it('Codex is needed with the sandbox off', async () => {
    const x = world({ codex: 'missing' })
    await go(credentialsStep(x.w)(recipe('codex', false), {}))
    expect(flowsRun(x.events)).toEqual(['flow codex'])
  })

  it.each([
    ['no terminal', { interactive: false }, {}],
    ['--defaults', {}, { defaults: 'true' }],
  ])('asks and reads nothing with %s', async (_n, opts, flags) => {
    const x = world({ copilot: 'missing', codex: 'missing' }, opts)
    await go(credentialsStep(x.w)(recipe('copilot', true, { build: [{ agent: 'codex' }] }), flags))
    expect(x.events).toEqual([])
  })

  it('a Ctrl+C in a flow stops the step with that error: later runtimes are not offered', async () => {
    const x = world({ copilot: 'missing', codex: 'missing' }, { interruptIn: 'copilot' })
    await expect(
      go(credentialsStep(x.w)(recipe('copilot', true, { build: [{ agent: 'codex' }] }), {})),
    ).rejects.toThrow(/lingtai token copilot/)
    expect(asks(x.events)).toHaveLength(1)
  })

  it('a flow that fails with an Effect error leaves the later runtimes offered and the step finishing', async () => {
    const x = world({ copilot: 'missing', codex: 'missing' }, { failIn: 'copilot' })
    const ran = await go(credentialsStep(x.w)(recipe('copilot', true, { build: [{ agent: 'codex' }] }), {}))
    expect(ran).toBe(true)
    expect(flowsRun(x.events)).toEqual(['flow copilot', 'flow codex'])
    const failure = x.events.find((e) => e.includes('could not be set up: boom'))
    expect(failure).toBeDefined()
    expect(failure).toContain('lingtai token copilot')
    // The glyph is the failure's colour; the words after it are plain (0121 §2), and plain mode drops only the escapes.
    expect(stripColour(failure ?? '')).toMatch(/^log: ✗ the Copilot token could not be set up: boom/)
    expect(failure?.startsWith(`log: ${symbol.fail()} `)).toBe(true)
  })

  it('rechecks after the answer, so a sign-in finished during the question starts no flow', async () => {
    const x = world({ copilot: 'missing' })
    let answered = false
    x.w.ports.copilot = {
      ...x.w.ports.copilot,
      state: () => Effect.sync(() => (answered ? 'set' : 'missing')),
    }
    const ask = x.w.ask
    x.w.ask = (prompt, shape) => {
      // Another terminal finishes its sign-in while this one waits for the answer.
      answered = true
      return ask(prompt, shape)
    }
    const ran = await go(credentialsStep(x.w)(recipe('copilot', true), {}))
    expect(ran).toBe(false)
    expect(flowsRun(x.events)).toEqual([])
  })

  it('answers whether a flow ran', async () => {
    expect(await go(credentialsStep(world({ copilot: 'set' }).w)(recipe('copilot', true), {}))).toBe(false)
    expect(await go(credentialsStep(world({ copilot: 'missing' }).w)(recipe('copilot', true), {}))).toBe(true)
  })
})

describe('a child ended by a signal is an interrupt, not a failed flow (#1613)', () => {
  const log: string[] = []
  const fake = {
    ask: () => Promise.resolve(''),
    log: (l: string) => void log.push(l),
    interactive: true,
    status: () => Effect.succeed({ state: 'signed-out' as const, detail: '' }),
    login: () => Promise.resolve({ code: null, signal: 'SIGINT' }),
  }
  it('Codex: with an interrupt handed in the flow fails with it; without one it is an ordinary failure', async () => {
    await expect(
      Effect.runPromise(codexLoginFlow({ ...fake, interrupted: () => new Error('stopped') })),
    ).rejects.toThrow('stopped')
    expect(await Effect.runPromise(codexLoginFlow(fake))).toBe(1)
  })
  it('Claude: the signal fails the flow instead of falling back to a paste prompt', async () => {
    let asked = 0
    const w = {
      ask: () => {
        asked++
        return Promise.resolve('')
      },
      log: () => {},
      run: () => Promise.resolve({ code: null, signal: 'SIGINT' }),
      machine: {} as never,
      path: '/x/config.yml',
      env: {},
      interactive: true,
      interrupted: () => new Error('stopped'),
    }
    await expect(Effect.runPromise(claudeTokenFlow(w))).rejects.toThrow('stopped')
    expect(asked).toBe(0)
  })
})
