/** The summary's own launch, and that the exam keeps production's (#2016). Nothing here starts a process. */
import { createRuntime } from '@lingtai/agent'
import { runnableEnv } from '@lingtai/agent-env'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@lingtai/agent', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@lingtai/agent')>()),
  createRuntime: vi.fn(() => ({ capabilities: {}, run: () => undefined })),
}))

const { SUMMARY_ENV, examRuntime, summaryRuntime } = await import('../src/evals/run.ts')

describe('the summary’s launch', () => {
  const argv = () => {
    const runtime = summaryRuntime('claude')
    const spawned = runtime.invocation!({
      runId: 'r',
      cwd: '/x',
      settingsPath: '/x/settings.json',
      env: {},
      limits: { wallMs: 1000 },
      model: 'claude-sonnet-5-6',
      outputSchema: { type: 'object' },
    } as never)
    return spawned.args
  }

  it('is tool-free, reads no user settings, and carries a one-line system prompt', () => {
    const args = argv()
    const at = (flag: string) => args.indexOf(flag)
    expect(args.slice(at('--tools'), at('--tools') + 2)).toEqual(['--tools', ''])
    expect(args.slice(at('--setting-sources'), at('--setting-sources') + 2)).toEqual([
      '--setting-sources',
      'project,local',
    ])
    expect(args).toContain('--strict-mcp-config')
    const prompt = args[at('--system-prompt') + 1]!
    expect(prompt.length).toBeGreaterThan(0)
    expect(prompt).not.toContain('\n')
    expect(args.filter((a) => a === '--tools')).toHaveLength(1)
  })

  it('runs under the default permission mode, as a tool-free run does', () => {
    expect(argv().join(' ')).not.toContain('bypassPermissions')
  })

  it('turns prompt caching off and keeps the login', () => {
    expect(SUMMARY_ENV).toEqual({ DISABLE_PROMPT_CACHING: '1' })
    expect(runnableEnv(SUMMARY_ENV)).toMatchObject({ DISABLE_PROMPT_CACHING: '1' })
  })
})

describe('the exam’s launch', () => {
  it('still goes through createRuntime(claude-code, tools none)', () => {
    examRuntime()
    expect(createRuntime).toHaveBeenCalledWith('claude-code', { tools: 'none' })
  })
})
