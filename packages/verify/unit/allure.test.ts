import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { type UseCaseOutcome, fsResultWriter, prepareResultsDir, toAllure } from '../src/index.ts'

const outcome: UseCaseOutcome = {
  name: 'UC1',
  line: 3,
  status: 'failed',
  message: 'got "a", want = "b"',
  trace: new Uint8Array([1, 2]),
  start: 1,
  stop: 5,
  steps: [
    {
      line: 4,
      name: 'do: open /x',
      status: 'passed',
      message: null,
      screenshot: new Uint8Array([3]),
      start: 1,
      stop: 2,
    },
    {
      line: 5,
      name: 'look: x',
      status: 'skipped',
      message: 'not run before #1643',
      screenshot: null,
      start: 2,
      stop: 2,
    },
  ],
}

describe('toAllure', () => {
  it('is one result with a step per line, a screenshot per step that ran, and the trace', () => {
    let n = 0
    const { result, files } = toAllure(outcome, 'e2e/a.md', () => `id${++n}`)
    expect(result.steps).toHaveLength(2)
    expect(result.steps[0]!.attachments[0]).toMatchObject({ source: 'id1-attachment.png', type: 'image/png' })
    expect(result.steps[1]!.attachments).toEqual([])
    expect(result.attachments[0]).toMatchObject({ name: 'trace.zip', type: 'application/zip' })
    expect(result.statusDetails).toEqual({ message: 'got "a", want = "b"' })
    expect(files.map((f) => f.name).sort()).toEqual(['id1-attachment.png', 'id2-result.json', 'id3-attachment.zip'])
  })
  it('keeps one historyId per script and use case, so repeated runs line up', () => {
    const a = toAllure(outcome, 'e2e/a.md', () => 'x').result.historyId
    expect(toAllure(outcome, 'e2e/a.md', () => 'y').result.historyId).toBe(a)
    expect(toAllure(outcome, 'e2e/b.md', () => 'y').result.historyId).not.toBe(a)
  })
})

describe('the results directory', () => {
  it('is written to, and refused once it holds results', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'verify-allure-'))
    try {
      const results = await Effect.runPromise(prepareResultsDir(dir))
      await Effect.runPromise(fsResultWriter(results, 'e2e/a.md')(outcome))
      expect((await readdir(results)).length).toBe(3)
      const json = (await readdir(results)).find((f) => f.endsWith('-result.json'))!
      expect(JSON.parse(await readFile(join(results, json), 'utf8')).name).toBe('UC1')
      await expect(Effect.runPromise(prepareResultsDir(dir))).rejects.toThrow()
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
