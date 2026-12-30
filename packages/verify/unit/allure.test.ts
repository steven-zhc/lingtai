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
      message: 'not run before #1642',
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
  it('attaches a step’s marks as json beside its screenshot, and a step with none is what it was', () => {
    const marks = {
      picture: { width: 1, height: 1 },
      says: 's',
      expected: null,
      found: null,
      boxes: [],
      compared: null,
    }
    const withMarks: UseCaseOutcome = {
      ...outcome,
      steps: [{ ...outcome.steps[0]!, marks }, outcome.steps[1]!],
    }
    let n = 0
    const a = toAllure(withMarks, 'e2e/a.md', () => `id${++n}`)
    expect(a.result.steps[0]!.attachments.map((x) => x.name)).toEqual(['screenshot', 'marks'])
    expect(a.result.steps[0]!.attachments[1]).toMatchObject({ type: 'application/json', source: 'id2-attachment.json' })
    expect(a.files.find((f) => f.name === 'id2-attachment.json')!.content).toBe(JSON.stringify(marks))
    let m = 0
    const plain = toAllure(outcome, 'e2e/a.md', () => `id${++m}`)
    expect(JSON.stringify(plain.result.steps)).not.toContain('marks')
    expect(plain.files.map((f) => f.name).sort()).toEqual([
      'id1-attachment.png',
      'id2-result.json',
      'id3-attachment.zip',
    ])
  })
  it('attaches before and its marks last, and a step with none is byte for byte what it was', () => {
    const marks = {
      picture: { width: 1, height: 1 },
      says: 'b',
      expected: null,
      found: null,
      boxes: [],
      compared: null,
    }
    const withBefore: UseCaseOutcome = {
      ...outcome,
      steps: [{ ...outcome.steps[0]!, before: { screenshot: new Uint8Array([7]), marks } }, outcome.steps[1]!],
    }
    let n = 0
    const a = toAllure(withBefore, 'e2e/a.md', () => `id${++n}`)
    expect(a.result.steps[0]!.attachments.map((x) => x.name)).toEqual(['screenshot', 'before', 'before marks'])
    expect(a.result.steps[0]!.attachments[1]).toMatchObject({ type: 'image/png' })
    expect(a.result.steps[0]!.attachments[2]).toMatchObject({ type: 'application/json' })
    expect(a.files.find((f) => f.name === a.result.steps[0]!.attachments[2]!.source)!.content).toBe(
      JSON.stringify(marks),
    )
    let m = 0
    let k = 0
    const plain = toAllure(outcome, 'e2e/a.md', () => `id${++m}`)
    const same = toAllure({ ...outcome, steps: outcome.steps.map((s) => ({ ...s })) }, 'e2e/a.md', () => `id${++k}`)
    expect(JSON.stringify(plain.result)).toBe(JSON.stringify(same.result))
    expect(plain.result.steps[0]!.attachments).toEqual([
      { name: 'screenshot', source: 'id1-attachment.png', type: 'image/png' },
    ])
    expect(plain.files.find((f) => f.name === 'id1-attachment.png')!.content).toEqual(new Uint8Array([3]))
    expect(plain.result.steps[0]).toMatchObject({ name: 'do: open /x', status: 'passed' })
    expect(JSON.stringify(plain.result.steps)).not.toContain('"name":"before')
  })
  it('keeps one historyId per cases and use case, so repeated runs line up', () => {
    const a = toAllure(outcome, 'e2e/a.md', () => 'x').result.historyId
    expect(toAllure(outcome, 'e2e/a.md', () => 'y').result.historyId).toBe(a)
    expect(toAllure(outcome, 'e2e/b.md', () => 'y').result.historyId).not.toBe(a)
  })
})

describe('a look: step', () => {
  const looked: UseCaseOutcome = {
    ...outcome,
    status: 'passed',
    message: null,
    trace: null,
    steps: [
      {
        line: 5,
        name: 'look: x',
        status: 'passed',
        message: null,
        screenshot: null,
        look: {
          verdict: 'NO',
          reason: 'it is plain',
          model: 'sonnet',
          screenshotPath: '/res/shot-attachment.png',
          screenshotSource: 'shot-attachment.png',
        },
        start: 1,
        stop: 2,
      },
    ],
  }
  it('is passed, with the screenshot by its source and the verdict and reason as text, and writes no second PNG', () => {
    let n = 0
    const { result, files } = toAllure(looked, 'e2e/a.md', () => `id${++n}`)
    expect(result.status).toBe('passed')
    const step = result.steps[0]!
    expect(step.status).toBe('passed')
    expect(step.attachments).toEqual([
      { name: 'screenshot', source: 'shot-attachment.png', type: 'image/png' },
      { name: 'verdict', source: 'id1-attachment.txt', type: 'text/plain' },
      { name: 'reason', source: 'id2-attachment.txt', type: 'text/plain' },
    ])
    const names = files.map((f) => f.name)
    expect(names).not.toContain('shot-attachment.png')
    expect(names.some((f) => f.endsWith('.png'))).toBe(false)
    expect(files.find((f) => f.name === 'id1-attachment.txt')!.content).toBe('NO')
    expect(files.find((f) => f.name === 'id2-attachment.txt')!.content).toBe('it is plain')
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

describe('toAllure, what the board draws (#1651)', () => {
  it('writes each step’s line and the element a failed check read from, and the use case’s line', () => {
    const o: UseCaseOutcome = {
      ...outcome,
      steps: [{ ...outcome.steps[0]!, readFrom: 'heading "Open"' }, { ...outcome.steps[1]! }],
    }
    const { result } = toAllure(o, 'x.uc', () => 'id')
    expect(result.parameters).toEqual([{ name: 'line', value: '3' }])
    expect(result.steps?.[0]?.parameters).toEqual([
      { name: 'line', value: '4' },
      { name: 'read from', value: 'heading "Open"' },
    ])
    expect(result.steps?.[1]?.parameters).toEqual([{ name: 'line', value: '5' }])
  })
})
