/**
 * **The once-an-attempt flaky rerun is spent on its `StepRedone`** (#1825, 0108 §25): the redo's own row is on the log
 * before the wait, and the `ProposalRouted` that names the route is the end-of-walk batch's, which a store may refuse
 * while the release that follows is accepted. A continuation that read the count off the route alone offered the rerun
 * a second time.
 */
import { describe, expect, it } from 'vitest'

import { offerFor, pendingRedoOf, reduceAttempt, type Proposal, type RoutingPolicy } from '../src/index.ts'
import { makeStream } from '../test/support.ts'

const policy: RoutingPolicy = { refusalFixes: 2, newAttempts: 1, conflictResolutions: 2 }
const red: Proposal = { _tag: 'AcceptanceRed', output: 'cases/1.md:12  a step  — it failed' }
const redone = (cause: 'acceptance-flaky' | 'crash') =>
  makeStream('attempt-r1')('StepRedone', { runId: 'r1', step: 'build', rerun: 1, said: 'x', waitMs: 0, cause })

const offered = (events: Parameters<typeof reduceAttempt>[0]) => {
  const run = reduceAttempt(events)
  return offerFor(red, policy, {
    rounds: 0,
    newAttempts: 0,
    stepRedos: run.stepRedos ?? 0,
    casesReruns: run.casesReruns ?? 0,
  }).available.map((c) => c.id)
}

describe('a flaky rerun is spent where its StepRedone is, and not only where its route is', () => {
  it('folding the StepRedone alone spends it, so the second red is not offered `rerun-cases`', () => {
    const run = reduceAttempt([redone('acceptance-flaky')])
    expect(run).toMatchObject({ stepRedos: 1, casesReruns: 1 })
    expect(offered([redone('acceptance-flaky')])).not.toContain('rerun-cases')
  })

  it('is the same count where the route was appended too: the two rows are one rerun', () => {
    const e = makeStream('attempt-r1')
    const row = e('StepRedone', {
      runId: 'r1',
      step: 'build',
      rerun: 1,
      said: 'x',
      waitMs: 0,
      cause: 'acceptance-flaky',
    })
    expect(reduceAttempt([row, row]).casesReruns).toBe(1)
  })

  it('a redo of the build that is not a flaky rerun spends nothing of it', () => {
    expect(reduceAttempt([redone('crash')]).casesReruns).toBeUndefined()
    expect(offered([redone('crash')])).toContain('rerun-cases')
  })

  it('an attempt that has not rerun is offered it', () => {
    expect(offered([])).toContain('rerun-cases')
  })
})

describe('a blocked rerun is spent where its StepRedone is, and not only where its route is (#1826)', () => {
  const blockedRedo = (n: number) =>
    makeStream('attempt-r1')('StepRedone', {
      runId: 'r1',
      step: 'build',
      rerun: n,
      said: 'x',
      waitMs: 0,
      cause: 'acceptance-blocked',
      blocked: n,
    })
  const eight = Array.from({ length: 8 }, (_, i) => blockedRedo(i + 1))
  const ids = (events: Parameters<typeof reduceAttempt>[0], held: number) => {
    const run = reduceAttempt(events)
    return offerFor(red, policy, {
      rounds: 0,
      newAttempts: 0,
      stepRedos: run.stepRedos ?? 0,
      casesReruns: run.casesReruns ?? 0,
      blockedReruns: run.blockedReruns ?? 0,
      blockedHeld: held,
    }).available.map((c) => c.id)
  }

  it('eight StepRedone rows alone, with no route ever appended, leave the count at eight and spend no step redo', () => {
    expect(reduceAttempt(eight)).toMatchObject({ blockedReruns: 8 })
    expect(reduceAttempt(eight).stepRedos).toBeUndefined()
    // so a later transient failure is still offered the flaky rerun (#1826)
    expect(ids(eight, 8)).toContain('rerun-cases')
    expect(reduceAttempt(eight).casesReruns).toBeUndefined()
  })

  it('a continuation that has the eight and none of the lines the lost routes held is offered no ninth', () => {
    expect(ids(eight, 0)).not.toContain('rerun-blocked')
  })

  it('the same rows beside eight held lines still owe the ninth: each was bought by a filed line', () => {
    expect(ids(eight, 8)).toContain('rerun-blocked')
  })

  it('a replayed row is not counted twice', () => {
    expect(reduceAttempt([blockedRedo(1), blockedRedo(1)]).blockedReruns).toBe(1)
  })
})

describe("a landing is the attempt's from its StepRedone, and spends nothing (#1859)", () => {
  const landed = (landing?: string) =>
    makeStream('attempt-r1')('StepRedone', {
      runId: 'r1',
      step: 'build',
      rerun: 0 + 1,
      said: 'x',
      waitMs: 0,
      cause: 'acceptance-landing',
      ...(landing === undefined ? {} : { landing }),
    })

  it('folds its words, spends no step redo and no flaky run, and survives a snapshot', () => {
    const run = reduceAttempt([landed('ruling: a person decides')])
    expect(run.landing).toBe('ruling: a person decides')
    expect(run.stepRedos).toBeUndefined()
    expect(run.casesReruns).toBeUndefined()
    expect(reduceAttempt([landed()]).landing).toBe('')
    expect(reduceAttempt([redone('crash')]).landing).toBeUndefined()
  })

  const ended = (e: ReturnType<typeof makeStream>, plugins: readonly ('run' | 'verify')[], reached: boolean) =>
    e('StepEnded', {
      runId: 'r1',
      outcome: {
        step: 'build',
        round: 0,
        actions: plugins.map((plugin, i) => ({
          plugin,
          name: plugin,
          onSha: 'sha',
          evidence: '',
          yields: 'verdict',
          result:
            i === 0 && !reached
              ? { _tag: 'Completed', assessment: { verdict: 'refused', findings: [] } }
              : plugin === 'verify' && !reached
                ? { _tag: 'NotReached' }
                : { _tag: 'Completed', assessment: { verdict: 'accepted', findings: [] } },
        })),
      },
    })

  it('is kept by a build `pnpm test` stopped before its verify, and spent by the build whose verify ran', () => {
    const e = makeStream('attempt-r1')
    const row = landed('the implementer disputed: x\nruling: line 3 is tooling: down')
    const stopped = reduceAttempt([row, ended(e, ['run', 'verify'], false)])
    expect(stopped.landing).toBe('the implementer disputed: x\nruling: line 3 is tooling: down')
    const verified = reduceAttempt([row, ended(e, ['run', 'verify'], true)])
    expect(verified.landing).toBeUndefined()
  })

  it('is kept by a build whose later `verify` was not reached: `verify: api`, a red `pnpm test`, `verify: web`', () => {
    const e = makeStream('attempt-r1')
    const done = { _tag: 'Completed', assessment: { verdict: 'accepted', findings: [] } }
    const action = (plugin: 'run' | 'verify', result: object) => ({
      plugin,
      name: plugin,
      onSha: 'sha',
      evidence: '',
      yields: 'verdict' as const,
      result: result as never,
    })
    const row = landed('the implementer disputed: x')
    const ended = e('StepEnded', {
      runId: 'r1',
      outcome: {
        step: 'build',
        round: 0,
        actions: [
          action('verify', done),
          action('run', { _tag: 'Completed', assessment: { verdict: 'refused', findings: [] } }),
          action('verify', { _tag: 'NotReached' }),
        ],
      },
    })
    expect(reduceAttempt([row, ended]).landing).toBe('the implementer disputed: x')
  })

  it('is kept by a build whose `verify` ran and landed and a later red `pnpm test` stopped it: the redo is still owed the landing', () => {
    const e = makeStream('attempt-r1')
    const action = (plugin: 'run' | 'verify', verdict: string) => ({
      plugin,
      name: plugin,
      onSha: 'sha',
      evidence: '',
      yields: 'verdict' as const,
      result: { _tag: 'Completed', assessment: { verdict, findings: [] } } as never,
    })
    const row = landed('the implementer disputed: x')
    const ended = e('StepEnded', {
      runId: 'r1',
      outcome: { step: 'build', round: 0, actions: [action('verify', 'accepted'), action('run', 'refused')] },
    })
    expect(reduceAttempt([row, ended]).landing).toBe('the implementer disputed: x')
  })
})

describe('the checks a rerun carries are on its StepRedone, so a stop before the rerun keeps them (#1919)', () => {
  const carried = [{ name: 'test', evidence: 'npm test exited 0', fromSha: 'be79642' }]
  const e = makeStream('attempt-r1')
  const row = () =>
    e('StepRedone', {
      runId: 'r1',
      step: 'build',
      rerun: 1,
      said: 'x',
      waitMs: 0,
      cause: 'acceptance-flaky',
      carried,
    })

  it('folds them from the row alone, and the next StepStarted spends them', () => {
    expect(reduceAttempt([row()]).carried).toEqual(carried)
    expect(reduceAttempt([redone('acceptance-flaky')]).carried).toBeUndefined()
    const started = e('StepStarted', { runId: 'r1', step: 'build', round: 1 })
    expect(reduceAttempt([row(), started]).carried).toBeUndefined()
  })

  it('is a redo a stop left pending, so the next claim has a continuation to hand them to', () => {
    expect(pendingRedoOf([row()])).toEqual({ step: 'build', said: 'x' })
    const started = e('StepStarted', { runId: 'r1', step: 'build', round: 1 })
    expect(pendingRedoOf([row(), started])).toBeNull()
  })

  it('survives the admit and prepared a continuation walks before the build, in the fold and in the pending redo', () => {
    const admit = e('StepStarted', { runId: 'r1', step: 'admit', round: 1 })
    const prepared = e('StepStarted', { runId: 'r1', step: 'prepared', round: 1 })
    expect(reduceAttempt([row(), admit, prepared]).carried).toEqual(carried)
    expect(pendingRedoOf([row(), admit, prepared])).toEqual({ step: 'build', said: 'x' })
    const build = e('StepStarted', { runId: 'r1', step: 'build', round: 1 })
    expect(pendingRedoOf([row(), admit, prepared, build])).toBeNull()
  })

  it('a prepared redo (registry 503) during the continuation replaces neither the carried checks nor the pending redo', () => {
    const admit = e('StepStarted', { runId: 'r1', step: 'admit', round: 1 })
    const prepared = e('StepStarted', { runId: 'r1', step: 'prepared', round: 1 })
    const again = e('StepRedone', {
      runId: 'r1',
      step: 'prepared',
      rerun: 2,
      said: 'registry 503',
      waitMs: 0,
      cause: 'registry-5xx',
    })
    const events = [row(), admit, prepared, again]
    expect(reduceAttempt(events).carried).toEqual(carried)
    expect(pendingRedoOf(events)).toEqual({ step: 'build', said: 'x' })
    const preparedAgain = e('StepStarted', { runId: 'r1', step: 'prepared', round: 1 })
    expect(pendingRedoOf([...events, preparedAgain])).toEqual({ step: 'build', said: 'x' })
    expect(reduceAttempt([...events, preparedAgain]).carried).toEqual(carried)
  })

  it('an unread redo is still spent by the first StepStarted, admit included', () => {
    const unread = e('StepRedone', {
      runId: 'r1',
      step: 'implement',
      rerun: 1,
      said: 'y',
      waitMs: 0,
      cause: 'answer-unreadable',
      unread: true,
    })
    const admit = e('StepStarted', { runId: 'r1', step: 'admit', round: 1 })
    expect(pendingRedoOf([unread])).toEqual({ step: 'implement', said: 'y' })
    expect(pendingRedoOf([unread, admit])).toBeNull()
  })

  it('a build redo that carries nothing is not pending, as before', () => {
    expect(pendingRedoOf([redone('acceptance-flaky')])).toBeNull()
  })
})
