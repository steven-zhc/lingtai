/**
 * **Commits that change the ticket's acceptance script make the outcome `AgentFailed`** (0108 §21, #1647), in the
 * first run and in a fix round. The path is the attempt's own recipe's `verify.cases`, expanded for the ticket.
 */
import type { Runtime } from '@lingtai/agent'
import { stepOutcomesOf } from '@lingtai/domain'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  JUDGED,
  RECIPE,
  fakeGitHub,
  fakePorts,
  memoryStore,
  once,
  onceOnTestClock,
  project,
  refusingRuntime,
  streams,
  runtime,
  type FakeTree,
} from '../test/one-attempt.ts'

const SCRIPT = 'e2e/cases/7.md'
const WITH_BLOCK = (recipe: string) => recipe.replace('steps:', 'verify: { cases: "e2e/cases/{{issue}}.md" }\nsteps:')

const firstImplement = async (recipe: string, changed: FakeTree['changed'], using: Runtime = runtime) => {
  const store = memoryStore()
  await once(
    {
      project,
      client: fakeGitHub([], recipe),
      runtime: using,
      issue: 7,
      hookBinary: '/tmp/fake/lingtai-hook',
      prompt: 'fix {{issue}}',
      merge: false,
      home: '/tmp/fake-home',
      store,
    },
    fakePorts([], store, false, { at: 'a'.repeat(40), implementerCommits: true, changed }),
  )
  const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
  return stepOutcomesOf(run as never).find((o) => o.step === 'implement')!.actions[0]!.result as {
    outcome?: { _tag: string; why?: string }
  }
}

describe('an implementer that commits the acceptance script, in the first run', () => {
  it('is AgentFailed, naming the file, when a commit touches it', async () => {
    const r = await firstImplement(WITH_BLOCK(RECIPE), () => ['src/fix.ts', SCRIPT])
    expect(r.outcome).toMatchObject({ _tag: 'AgentFailed' })
    expect(r.outcome?.why).toContain(SCRIPT)
  })

  it('is AgentFailed when the script was only renamed (the list names it)', async () => {
    const r = await firstImplement(WITH_BLOCK(RECIPE), () => [`./${SCRIPT}`])
    expect(r.outcome).toMatchObject({ _tag: 'AgentFailed' })
  })

  it('is AgentFailed, failing closed, when the file list cannot be read', async () => {
    const r = await firstImplement(WITH_BLOCK(RECIPE), () => 'fail')
    expect(r.outcome).toMatchObject({
      _tag: 'AgentFailed',
      why: expect.stringContaining('could not list the changed files'),
    })
  })

  it('is AgentFailed with the seed named when a commit edits a seed', async () => {
    const r = await firstImplement(WITH_BLOCK(RECIPE), () => ['e2e/seeds/account/accounts.sql'])
    expect(r.outcome).toMatchObject({ _tag: 'AgentFailed' })
    expect(r.outcome?.why).toContain('the seed e2e/seeds/account/accounts.sql under verify.seeds')
  })

  it('refuses the seeds directory the attempt recorded, not the default', async () => {
    const recipe = WITH_BLOCK(RECIPE).replace('verify: {', 'verify: { seeds: "fixtures/seeds",')
    const r = await firstImplement(recipe, () => ['fixtures/seeds/a.sql'])
    expect(r.outcome).toMatchObject({ _tag: 'AgentFailed' })
    const ok = await firstImplement(recipe, () => ['e2e/seeds/a.sql', 'fixtures/seeds-old/a.sql'])
    expect(ok.outcome).toEqual({ _tag: 'Implemented' })
  })

  it('keeps its outcome when no commit touches the script', async () => {
    const r = await firstImplement(WITH_BLOCK(RECIPE), () => ['src/fix.ts'])
    expect(r.outcome).toEqual({ _tag: 'Implemented' })
  })

  it('keeps its outcome when the recipe has no verify block, whatever the list says', async () => {
    const r = await firstImplement(RECIPE, () => [SCRIPT])
    expect(r.outcome).toEqual({ _tag: 'Implemented' })
  })
})

describe('an implementer that commits the acceptance script and then hits its turn limit', () => {
  it('is AgentFailed with the file named, not the generic abnormal ending', async () => {
    const outOfTurns = {
      ...runtime,
      run: () =>
        Effect.succeed({
          exitCode: 1,
          turns: 9,
          durationMs: 1000,
          costUsd: 1,
          failure: { kind: 'out-of-turns', detail: 'limit' },
          text: null,
          sessionId: 'sess',
        }),
    } as unknown as Runtime
    const r = await firstImplement(WITH_BLOCK(RECIPE), () => [SCRIPT], outOfTurns)
    expect(r.outcome).toMatchObject({ _tag: 'AgentFailed' })
    expect(r.outcome?.why).toContain(SCRIPT)
  })
})

describe('a fix round that commits the acceptance script', () => {
  const round = async (recipeIn: string, changed: FakeTree['changed']) => {
    const store = memoryStore()
    const tree: FakeTree = { at: 'a'.repeat(40), implementerCommits: true, changed }
    const fixer: Runtime = {
      ...refusingRuntime,
      run: (request) => {
        if (!request.runId.includes(':fix:')) return refusingRuntime.run(request)
        tree.at = 'c'.repeat(40)
        return refusingRuntime.run(request)
      },
    }
    await onceOnTestClock(
      {
        project,
        client: fakeGitHub([], recipeIn),
        runtime: fixer,
        issue: 7,
        hookBinary: '/tmp/fake/lingtai-hook',
        prompt: 'fix {{issue}}',
        merge: false,
        home: '/tmp/fake-home',
        store,
      },
      fakePorts([], store, false, tree),
    )
    const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
    return stepOutcomesOf(run as never).filter((o) => o.step === 'implement' && o.round > 0)
  }

  it('is AgentFailed, naming the file, measured from the round start', async () => {
    const ends = await round(WITH_BLOCK(JUDGED), (from) => (from === 'b'.repeat(40) ? [SCRIPT] : undefined))
    expect(ends[0]!.actions[0]!.result).toMatchObject({ outcome: { _tag: 'AgentFailed' } })
    expect(JSON.stringify(ends[0]!.actions[0]!.result)).toContain(SCRIPT)
  })

  it('is AgentFailed, naming the seed, measured from the round start', async () => {
    const ends = await round(WITH_BLOCK(JUDGED), (from) => (from === 'b'.repeat(40) ? ['e2e/seeds/a.sql'] : undefined))
    expect(ends[0]!.actions[0]!.result).toMatchObject({ outcome: { _tag: 'AgentFailed' } })
    expect(JSON.stringify(ends[0]!.actions[0]!.result)).toContain('e2e/seeds/a.sql')
  })

  it('is AgentFailed, failing closed, when the list cannot be read', async () => {
    const ends = await round(WITH_BLOCK(JUDGED), (from) => (from === 'b'.repeat(40) ? 'fail' : undefined))
    expect(ends[0]!.actions[0]!.result).toMatchObject({ outcome: { _tag: 'AgentFailed' } })
  })

  it('is untouched with no verify block', async () => {
    const ends = await round(JUDGED, (from) => (from === 'b'.repeat(40) ? [SCRIPT] : undefined))
    expect(JSON.stringify(ends[0]?.actions[0]?.result ?? {})).not.toContain(SCRIPT)
  })
})
