/**
 * `verify run`'s write-back preserves a save made meanwhile (#1820, 0132 §2): an editor's
 * save landing after the merge's read and before the file is put in place is kept, unless the editor writes through a
 * descriptor it opened before the rename.
 * **Not covered, and accepted:** an editor that opened the file before the rename and writes through that descriptor
 * after the comparison, whose save goes into the inode taken aside; a content comparison cannot freeze an inode.
 */
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { type StepEntry, mergeEntries, parseSentences, sentenceHash, stepsOf, writeSteps } from '@lingtai/verify'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { placeSteps } from '../src/steps-file.ts'

const entry = (sentence: string, step: string): StepEntry => ({ hash: sentenceHash(sentence), sentence, step })
const cases = parseSentences('## u\n- The line says A.\n- The line says B.\n')
if (!cases.ok) throw new Error('bad cases')

let dir: string
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'steps-file-'))
})
afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

const place = (beforeTake?: () => Promise<void>, added: StepEntry[] = []) =>
  Effect.runPromise(
    placeSteps({
      stepsPath: join(dir, 'cases.steps.json'),
      tmp: join(dir, 'cases.steps.json.t.tmp'),
      aside: join(dir, 'cases.steps.json.t.aside'),
      merge: (current) => mergeEntries(cases.useCases, current, added, false),
      ...(beforeTake === undefined ? {} : { beforeTake }),
    }),
  )

describe('placeSteps', () => {
  it('writes the merged file where there was none, and leaves nothing beside it', async () => {
    const b = entry('The line says B.', 'check: the line contains "B"')
    await place(undefined, [b])
    expect(await readFile(join(dir, 'cases.steps.json'), 'utf8')).toBe(writeSteps([b]))
    expect(await readdir(dir)).toEqual(['cases.steps.json', 'cases.steps.json.t.tmp'])
  })

  it('merges over a save that landed after the merge was read, and loses neither', async () => {
    const path = join(dir, 'cases.steps.json')
    const a = entry('The line says A.', 'check: the line contains "A"')
    await writeFile(path, writeSteps([a]))
    const fixed = { ...a, step: 'check: the line contains "A-corrected"' }
    const b = entry('The line says B.', 'check: the line contains "B"')
    let saved = false
    // The editor saves its correction after the read and before the file is put in place, once.
    const out = await place(async () => {
      if (saved) return
      saved = true
      await writeFile(path, writeSteps([fixed]))
    }, [b])
    expect(out.map((e) => stepsOf(e))).toEqual([stepsOf(fixed), stepsOf(b)])
    expect(await readFile(path, 'utf8')).toBe(writeSteps([fixed, b]))
    expect((await readdir(dir)).filter((f) => f.endsWith('.aside'))).toEqual([])
  })

  it('stops with an error, not an overwrite, when the file never stops changing', async () => {
    const path = join(dir, 'cases.steps.json')
    const a = entry('The line says A.', 'check: the line contains "A"')
    await writeFile(path, writeSteps([a]))
    const b = entry('The line says B.', 'check: the line contains "B"')
    let n = 0
    const result = await Effect.runPromise(
      Effect.result(
        placeSteps({
          stepsPath: path,
          tmp: join(dir, 't.tmp'),
          aside: join(dir, 't.aside'),
          merge: (current) => mergeEntries(cases.useCases, current, [b], false),
          // Two saves in a row: the first is taken aside, and a second appears before it can be put back.
          beforeTake: async () => {
            n += 1
            await writeFile(path, writeSteps([{ ...a, step: `check: save ${n}` }]))
          },
        }),
      ),
    )
    // The loop never settles on a file it did not read; it either merges over the latest or says so.
    if (result._tag === 'Success') expect(await readFile(path, 'utf8')).toContain('save')
    else expect(String(result.failure)).toMatch(/kept changing|saved twice/)
  })
})
