import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * **The base check's question is built from a project and its recipe, with no attempt in scope** (#1206, 0122 §2).
 * Over a fake `Repo` and the memory store: no git, no srt. It runs on the host whatever the pass decided for its
 * agents (0127 §15, #1843), so the question takes no decision and no `Sandbox`.
 */
import type { CommandOutcome, RunCommandOptions } from '@lingtai/actions'
import { integrationStream } from '@lingtai/domain'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { Effect } from 'effect'
import { describe, expect, it, vi } from 'vitest'

import { baseCheckQuestion, createBaseCheck, UNSANDBOXED } from '../src/base-check.ts'
import { Repo } from '../src/ports.ts'

const SHA = 'c'.repeat(40)

const recipe = {
  steps: {
    admit: [],
    build: [{ name: 'test', run: 'pnpm test', env: [], timeout: '1m' }],
    prepared: [{ name: 'install', run: 'pnpm install', env: [], timeout: '2m' }],
  },
  env: { refuseHosts: [], plantAt: '.env.local' },
  repo: { submodules: false },
  runtime: { agent: 'claude-code' },
} as never

const env = { merged: { A: '1' }, values: { A: '1' } } as never

const gitCalls: { args: string[]; cwd: string | undefined }[] = []
const fakeRepo = {
  git: (args: string[], opts: { cwd?: string }) => {
    gitCalls.push({ args, cwd: opts.cwd })
    return Effect.succeed('')
  },
} as never

const build = () =>
  baseCheckQuestion({
    project: 'proj',
    base: 'main',
    baseSha: SHA,
    recipe,
    action: 'test',
    env,
    home: '/home/h',
    checkId: 'look-1',
    signal: new AbortController().signal,
    token: undefined,
    gitEnv: undefined,
  }).pipe(Effect.provideService(Repo, fakeRepo), Effect.runPromise)

const ran: CommandOutcome = { ok: false, evidence: 'boom', timedOut: false, durationMs: 1, exitCode: 1 }

async function askOf(spawns: RunCommandOptions[] = []) {
  const built = await build()
  if ('notBuilt' in built) throw new Error(built.notBuilt)
  const store = createMemoryEventStore()
  const check = createBaseCheck({
    store,
    run: (o) => {
      spawns.push(o)
      return Effect.succeed(o.run === 'pnpm test' ? ran : { ...ran, ok: true, exitCode: 0 })
    },
    worktreePath: (project, sha7, id) => join(tmpdir(), 'base-check-question', `${project}-${sha7}-${id}`),
    note: () => {},
  })
  const answer = await Effect.runPromise(check.ask(built.question))
  const events = await store.read(integrationStream('proj', 'main'))
  return { built, answer, events }
}

describe('baseCheckQuestion', () => {
  it('builds a question that asks and records under unsandboxed, with no attempt', async () => {
    const spawns: RunCommandOptions[] = []
    const { built, answer, events } = await askOf(spawns)
    expect(answer).toMatchObject({ verdict: 'red', boundary: UNSANDBOXED })
    expect(events.map((e) => (e.data as { boundary?: string }).boundary)).toEqual([UNSANDBOXED])
    // No wrap is built, and so nothing is observed of a sandbox and nothing is spawned wrapped.
    expect(built).not.toHaveProperty('observed')
    expect(built).toHaveProperty('question')
    expect('question' in built && built.question).not.toHaveProperty('sandbox')
    expect(spawns.length).toBeGreaterThan(0)
    for (const spawn of spawns) expect(spawn).not.toHaveProperty('wrapped')
  })

  // The question's input carries no decision and no `Sandbox`, so a refused decision and a host with no
  // `Sandbox` service reach this function exactly as an unsandboxed one does: built, and run on the host.
  it.each(['a refused decision', 'no Sandbox service'])('is built and runs unsandboxed under %s', async () => {
    const spawns: RunCommandOptions[] = []
    const { built, answer } = await askOf(spawns)
    expect(built).not.toHaveProperty('notBuilt')
    expect(answer).toMatchObject({ verdict: 'red', boundary: UNSANDBOXED, from: 'ran' })
    for (const spawn of spawns) expect(spawn).not.toHaveProperty('wrapped')
  })

  it('does not answer from a red recorded under a sandbox fingerprint', async () => {
    const built = await build()
    if ('notBuilt' in built) throw new Error(built.notBuilt)
    const store = createMemoryEventStore()
    await store.append(integrationStream('proj', 'main'), 0, [
      {
        type: 'BaseChecked',
        actor: 'conductor',
        data: {
          base: 'main',
          baseSha: SHA,
          command: 'pnpm test',
          boundary: 'fp-policy',
          ok: false,
          exitCode: 1,
          durationMs: 1,
          evidence: 'red under the wrap',
          runId: 'old',
        },
      } as never,
    ])
    const spawns: RunCommandOptions[] = []
    const check = createBaseCheck({
      store,
      run: (o) => {
        spawns.push(o)
        return Effect.succeed({ ...ran, ok: true, exitCode: 0 })
      },
      worktreePath: (project, sha7, id) => join(tmpdir(), 'base-check-question', `${project}-${sha7}-${id}`),
      note: () => {},
    })
    const answer = await Effect.runPromise(check.ask(built.question))
    expect(answer).toMatchObject({ verdict: 'green', boundary: UNSANDBOXED, from: 'ran' })
    expect(spawns.length).toBeGreaterThan(0)
  })

  it('cuts at the mirror, not at an attempt’s worktree', async () => {
    gitCalls.length = 0
    const built = await build()
    if ('notBuilt' in built) throw new Error(built.notBuilt)
    const cutting = vi.fn()
    cutting()
    await Effect.runPromise(
      Effect.promise(() => built.question.tree.cut('/wt/proj/base-ccccccc-look-1', SHA)).pipe(
        Effect.provideService(Repo, fakeRepo),
      ),
    )
    expect(gitCalls[0]!.args).toEqual(['worktree', 'add', '--force', '--detach', '/wt/proj/base-ccccccc-look-1', SHA])
    expect(gitCalls[0]!.cwd).toContain('proj')
    expect(built.question.runId).toBe('look-1')
  })

  it('refuses a build action that is not a run:', async () => {
    const built = await baseCheckQuestion({
      project: 'proj',
      base: 'main',
      baseSha: SHA,
      recipe,
      action: 'nope',
      env,
      home: '/home/h',
      checkId: 'x',
      signal: new AbortController().signal,
      token: undefined,
      gitEnv: undefined,
    }).pipe(Effect.provideService(Repo, fakeRepo), Effect.runPromise)
    expect(built).toEqual({ notBuilt: 'not a run: action in the recipe' })
  })
})
