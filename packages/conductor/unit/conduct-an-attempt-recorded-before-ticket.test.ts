/**
 * **An attempt whose recorded recipe predates `ticket:` uses `tickets/<n>/cases.md`** (#1722, 0132 §7): the
 * folder is read from the attempt's own recorded recipe, the default where it has no `ticket:`, and no path an
 * older recording carried is read — not its `verify.cases`, not its `casesPath`, and nothing is asked of git
 * for a file at one.
 *
 * The recording is made old by rewriting what the store hands back for the attempt's own `StepsResolved`: a
 * block that still names `cases` and `scripts`, a `file:` at `design`, and the retired `casesPath` beside it.
 */
import { diffPathspec, DIFF_FLAGS, stepOutcomesOf } from '@lingtai/domain'
import { describe, expect, it } from 'vitest'

import { REVIEWED, fakeGitHub, fakePorts, memoryStore, once, project, runtime, streams } from '../test/one-attempt.ts'

const WITH_BLOCK = (recipe: string) => recipe.replace('steps:', 'verify: {}\nsteps:')

/** The store, with the attempt's `StepsResolved` as an attempt begun before this change recorded it. */
const recordedBefore = (design: unknown[] = [{ name: 'keep the note', file: 'doc/design/{{issue}}.md' }]) => {
  const store = memoryStore()
  const read = store.read.bind(store)
  store.read = async (streamId, fromVersion) =>
    (await read(streamId, fromVersion)).map((e) => {
      if (e.type !== 'StepsResolved') return e
      const data = e.data as { recipe: { steps: Record<string, unknown> } }
      return {
        ...e,
        data: {
          ...data,
          casesPath: 'e2e/cases/{{issue}}.md',
          recipe: {
            ...data.recipe,
            verify: { cases: 'e2e/cases/{{issue}}.md', scripts: 'e2e/tickets/{{issue}}.md' },
            steps: { ...data.recipe.steps, design },
          },
        },
      } as typeof e
    })
  return store
}

const attempt = async (recipe: string, tree: Parameters<typeof fakePorts>[3], design?: unknown[]) => {
  const store = recordedBefore(design)
  await once(
    {
      project,
      client: fakeGitHub([], recipe),
      runtime,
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
  return stepOutcomesOf(run as never).find((o) => o.step === 'implement')!.actions[0]!.result as {
    outcome?: { _tag: string; why?: string }
  }
}

describe('an attempt recorded before ticket:', () => {
  it('guards tickets/7/cases.md in the implement check, and nothing at the recorded path', async () => {
    const touched = await attempt(WITH_BLOCK(REVIEWED), {
      at: 'a'.repeat(40),
      implementerCommits: true,
      changed: () => ['src/fix.ts', 'tickets/7/cases.md'],
    })
    expect(touched.outcome).toMatchObject({ _tag: 'AgentFailed' })
    expect(touched.outcome?.why).toContain('tickets/7/cases.md')

    const old = await attempt(WITH_BLOCK(REVIEWED), {
      at: 'a'.repeat(40),
      implementerCommits: true,
      changed: () => ['e2e/cases/7.md', 'e2e/tickets/7.md'],
    })
    expect(old.outcome).toEqual({ _tag: 'Implemented' })
  })

  it('leaves tickets/7/cases.md out of the review diff, and asks git for no file at a retired path', async () => {
    const gitArgs: string[][] = []
    await attempt(WITH_BLOCK(REVIEWED), { at: 'a'.repeat(40), implementerCommits: true, gitArgs })
    const diffs = gitArgs.filter((a) => a[0] === 'diff' && DIFF_FLAGS.every((f) => a.includes(f)))
    expect(diffs.length).toBeGreaterThan(0)
    for (const argv of diffs) expect(argv.slice(-3)).toEqual(diffPathspec('tickets/7/cases.md'))
    expect(gitArgs.filter((a) => a[0] === 'ls-tree')).toEqual([])
  })

  it("reads the folder from the attempt's own recorded ticket:, not from today's recipe", async () => {
    const changed = () => ['work/7/cases.md']
    const recorded = await attempt(
      WITH_BLOCK(REVIEWED),
      { at: 'a'.repeat(40), implementerCommits: true, changed },
      [{ name: 'keep the note', ticket: 'work/{{issue}}/' }],
    )
    expect(recorded.outcome).toMatchObject({ _tag: 'AgentFailed' })
    expect(recorded.outcome?.why).toContain('work/7/cases.md')
    const defaulted = await attempt(
      WITH_BLOCK(REVIEWED),
      { at: 'a'.repeat(40), implementerCommits: true, changed },
      [{ name: 'keep the note', ticket: null }],
    )
    expect(defaulted.outcome).toEqual({ _tag: 'Implemented' })
  })
})
