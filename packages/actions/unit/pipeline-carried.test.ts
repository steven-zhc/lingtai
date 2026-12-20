/**
 * `PipelineOptions.carried` (#1919): a `run:` check that already passed on this head is recorded as passed at its own
 * index and never called, and the first action carrying each name consumes the entry.
 */
import { describe, expect, it } from 'vitest'

import { type Action, type ActionContext, type ActionResult } from '../src/action.ts'
import { runActionPipeline } from '../test/promise-actions.ts'

const context: ActionContext = { runId: 'pass-abc', onSha: 'a'.repeat(40), cwd: '/tmp/wt', env: {} }
const PASSED: ActionResult = { verdict: 'passed', evidence: 'ran', findings: [] }

const recording = (name: string, calls: string[]): Action => ({
  name,
  kind: 'run',
  yields: 'verdict',
  run: async () => (calls.push(name), PASSED),
})

describe('runActionPipeline with a carried check', () => {
  it('records it passed at its own index, says where it was carried from, and does not call it', async () => {
    const calls: string[] = []
    const result = await runActionPipeline({
      step: 'build',
      actions: [recording('test', calls), recording('acceptance', calls)],
      context,
      emit: () => {},
      carried: [{ name: 'test', evidence: 'npm test exited 0', fromSha: 'be79642' }],
    })
    expect(calls).toEqual(['acceptance'])
    expect(result.results.map((r) => [r.action, r.verdict])).toEqual([
      ['test', 'passed'],
      ['acceptance', 'passed'],
    ])
    expect(result.results[0]!.evidence).toBe(
      "carried from be79642 — it passed on this head before the judge's rerun: npm test exited 0",
    )
    expect(result.results[0]!.clipped).toBeUndefined()
  })

  it('is consumed by the first action of each name only', async () => {
    const calls: string[] = []
    const result = await runActionPipeline({
      step: 'build',
      actions: [recording('test', calls), recording('test', calls)],
      context,
      emit: () => {},
      carried: [{ name: 'test', evidence: 'ok', fromSha: 'be79642' }],
    })
    expect(calls).toEqual(['test'])
    expect(result.results[0]!.evidence).toMatch(/^carried from be79642/)
    expect(result.results[1]!.evidence).toBe('ran')
  })

  it('does not nest a second "carried from" sentence', async () => {
    const result = await runActionPipeline({
      step: 'build',
      actions: [recording('test', [])],
      context,
      emit: () => {},
      carried: [{ name: 'test', evidence: 'carried from be79642 — it passed: ok', fromSha: 'be79642' }],
    })
    expect(result.results[0]!.evidence).toBe('carried from be79642 — it passed: ok')
  })
})
