import type { CommandOutcome, RunCommandOptions } from '@lingtai/actions'
import type { StepAction } from '@lingtai/recipe'
import { Effect, Fiber } from 'effect'
import { describe, expect, it } from 'vitest'

import { CLIENT_GRACE_MS, askCommand, askable, askedBrief, askedRun } from '../src/asked-run.ts'
import { buildCommands, renderPrompt, renderPromptParts } from '../src/prompt.ts'

const action = (value: Record<string, unknown>) => value as unknown as StepAction

const build = [
  action({ name: 'test', run: 'pnpm test', timeout: '5m', env: ['MONGO_URL'] }),
  action({ name: 'lint', run: 'pnpm lint', timeout: '2m' }),
  action({ name: 'review', agent: 'claude-code' }),
]
const steps = {
  build,
  proposed: [action({ name: 'smoke', run: 'pnpm smoke' })],
  merge: [action({ name: 'land-check', run: 'pnpm land' })],
}

const CARRY = ['PATH', 'HOME', 'TMPDIR', 'LANG', 'USER', 'LOGNAME']
const envFor = (declared: readonly string[]) =>
  Object.fromEntries([...CARRY, ...declared].map((name) => [name, `v:${name}`]))

const outcome = (over: Partial<CommandOutcome> = {}): CommandOutcome => ({
  ok: true,
  evidence: 'pnpm test exited 0 in 1.0s',
  timedOut: false,
  durationMs: 1_000,
  exitCode: 0,
  ...over,
})

function recorder(result: CommandOutcome = outcome()) {
  const seen: RunCommandOptions[] = []
  return { seen, command: (options: RunCommandOptions) => Effect.sync(() => (seen.push(options), result)) }
}

describe('askedRun (#1848)', () => {
  it('runs a declared action as the build would, and returns its exit code and output', async () => {
    const { seen, command } = recorder(outcome({ ok: false, exitCode: 3, evidence: 'tail of the output' }))
    const reply = await Effect.runPromise(askedRun({ cwd: '/work/tree', build, envFor, command })('test'))
    expect(reply).toEqual({ ran: true, exitCode: 3, timedOut: false, output: 'tail of the output' })
    expect(seen).toHaveLength(1)
    expect(seen[0]).toMatchObject({
      run: 'pnpm test',
      cwd: '/work/tree',
      ownGroup: true,
      timeoutMs: 300_000,
    })
    expect(Object.keys(seen[0]!.env).sort()).toEqual([...CARRY, 'MONGO_URL'].sort())
    expect(Object.keys(seen[0]!.env).some((name) => name.startsWith('LINGTAI_'))).toBe(false)
  })

  it('gives an action with no timeout the recipe default of 15m, and nothing declared', async () => {
    const { seen, command } = recorder()
    const bare = [action({ name: 'lint', run: 'pnpm lint' })]
    await Effect.runPromise(askedRun({ cwd: '/w', build: bare, envFor, command })('lint'))
    expect(seen[0]!.timeoutMs).toBe(900_000)
    expect(Object.keys(seen[0]!.env).sort()).toEqual([...CARRY].sort())
  })

  it.each(['smoke', 'land-check', 'review', 'pnpm test', 'nope'])(
    'refuses %s, lists what may be asked, runs nothing',
    async (name) => {
      const { seen, command } = recorder()
      const reply = await Effect.runPromise(askedRun({ cwd: '/w', build, envFor, command })(name))
      expect(reply).toMatchObject({ ran: false })
      expect((reply as { reason: string }).reason).toContain('test, lint')
      expect(seen).toEqual([])
    },
  )

  it('says so when the project declares none', async () => {
    const { seen, command } = recorder()
    const reply = await Effect.runPromise(askedRun({ cwd: '/w', build: [], envFor, command })('test'))
    expect((reply as { reason: string }).reason).toContain('declares no command you can ask for')
    expect(seen).toEqual([])
  })

  it('interrupting it interrupts the command', async () => {
    let interrupted = false
    const command = () =>
      Effect.never.pipe(
        Effect.onInterrupt(() => Effect.sync(() => void (interrupted = true))),
        Effect.as(outcome()),
      )
    const fiber = Effect.runFork(askedRun({ cwd: '/w', build, envFor, command })('test'))
    await Effect.runPromise(Effect.yieldNow)
    await Effect.runPromise(Fiber.interrupt(fiber))
    expect(interrupted).toBe(true)
  })
})

describe('the brief (#1848)', () => {
  const wiring = { socketPath: '/tmp/lingtai/a b.sock', runId: 'run-1', hookBinary: '/opt/bin/lingtai-hook' }

  it('names only build: actions, each with the command that asks and its own bound', () => {
    expect(askable(build).map((a) => a.name)).toEqual(['test', 'lint'])
    const brief = askedBrief(build, wiring)
    expect(brief).toContain(
      `LINGTAI_HOOK_SOCKET='/tmp/lingtai/a b.sock' LINGTAI_HOOK_RUN_ID=run-1 LINGTAI_HOOK_RUN_TIMEOUT_MS=${300_000 + CLIENT_GRACE_MS} /opt/bin/lingtai-hook run test`,
    )
    expect(brief).toContain('LINGTAI_HOOK_RUN_TIMEOUT_MS=150000 /opt/bin/lingtai-hook run lint')
    expect(brief).not.toContain('smoke')
    expect(brief).toContain('does not tell you the command did not run')
    expect(brief).not.toContain('means nothing ran')
  })

  it('says there is nothing to ask for when there is nothing', () => {
    expect(askedBrief([], wiring)).toContain('this project declares no command you can ask for')
  })

  it("offers every declared name whatever its limit, because the limit is one runtime's", () => {
    const slow = [action({ name: 'e2e', run: 'pnpm e2e', timeout: '30m' }), action({ name: 'unit', run: 'pnpm test' })]
    const brief = askedBrief(slow, wiring)
    for (const a of askable(slow)) expect(brief).toContain(askCommand(wiring, a))
    expect(brief).toContain(`LINGTAI_HOOK_RUN_TIMEOUT_MS=${900_000 + CLIENT_GRACE_MS} /opt/bin/lingtai-hook run unit`)
    expect(brief).not.toContain('Not askable')
  })

  it('reaches the implement brief beside the bar, and the bar still comes from all three steps', () => {
    const asked = askedBrief(steps.build, wiring)
    const rendered = renderPromptParts('{{body}}', { number: 1, title: 't', body: 'b' }, buildCommands(steps), '', '', {
      asked,
    })
      .map((part) => (typeof part === 'string' ? part : part.text))
      .join('')
    expect(rendered).toContain('Commands you can ask Lingtai to run')
    expect(rendered).toContain(askCommand(wiring, askable(steps.build)[0]!))
    expect(rendered).toContain('pnpm smoke')
    const without = renderPrompt('{{body}}', { number: 1, title: 't', body: 'b' }, buildCommands(steps), '', '')
    expect(without).not.toContain('Commands you can ask')
  })
})
