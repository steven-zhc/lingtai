/**
 * **The reviewed diff leaves out the attempt's own acceptance script** (#1712, 0132 §7): the argv the review's
 * `diff` port sends ends in a literal exclude for `verify.cases`, and is the same as before where the attempt has
 * no block. The fixer's brief is read with the whole diff.
 */
import { DIFF_FLAGS, diffPathspec } from '@lingtai/domain'
import { describe, expect, it } from 'vitest'

import { REVIEWED, fakeGitHub, fakePorts, memoryStore, once, project, runtime } from '../test/one-attempt.ts'

const WITH_BLOCK = (recipe: string) => recipe.replace('steps:', 'verify: { cases: "e2e/cases/{{issue}}.md" }\nsteps:')

const diffsOf = async (recipe: string) => {
  const store = memoryStore()
  const gitArgs: string[][] = []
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
    fakePorts([], store, false, { at: 'a'.repeat(40), implementerCommits: true, gitArgs }),
  )
  return gitArgs.filter((a) => a[0] === 'diff' && DIFF_FLAGS.every((f) => a.includes(f)))
}

describe("the review reads a diff without the attempt's acceptance script", () => {
  it("ends the diff argv with a literal exclude of the attempt's own path", async () => {
    const diffs = await diffsOf(WITH_BLOCK(REVIEWED))
    expect(diffs.length).toBeGreaterThan(0)
    for (const argv of diffs) expect(argv.slice(-3)).toEqual(diffPathspec('e2e/cases/7.md'))
  })

  it('is the whole diff, as before, with no verify block', async () => {
    const diffs = await diffsOf(REVIEWED)
    expect(diffs.length).toBeGreaterThan(0)
    for (const argv of diffs) expect(argv).not.toContain('--')
  })
})
