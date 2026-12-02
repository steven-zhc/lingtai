import type { GitHub } from '@lingtai/github'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { checkRunState, githubActionsProvider, runsOnPullRequest } from '../src/ci-github-actions.ts'

const files = (workflows: Record<string, string>) =>
  githubActionsProvider({
    github: {} as GitHub,
    git: (args) =>
      Effect.succeed(
        args[0] === 'ls-tree'
          ? {
              code: 0,
              stdout: Object.keys(workflows)
                .map((f) => `.github/workflows/${f}\0`)
                .join(''),
            }
          : { code: 0, stdout: workflows[args[1]!.split('/').pop()!] ?? '' },
      ),
  })
const detect = (workflows: Record<string, string>) =>
  Effect.runPromise(files(workflows).detect({ sha: 'abc', branch: 'b' }))

describe('detect', () => {
  it('on: push only is none', async () => {
    expect(await detect({ 'ci.yml': 'on: push\njobs: {}\n' })).toBe('none')
    expect(await detect({})).toBe('none')
  })
  it('a list or a map naming pull_request is configured', async () => {
    expect(runsOnPullRequest('on: [push, pull_request]\n')).toBe(true)
    expect(runsOnPullRequest('on:\n  pull_request:\n    types: [opened]\n')).toBe(true)
    expect(runsOnPullRequest('on: pull_request_target\n')).toBe(true)
    expect(await detect({ 'a.yml': 'on: push\n', 'b.yaml': 'on: [pull_request]\n' })).toBe('configured')
  })
  it('a file that does not parse counts as configured', () => {
    expect(runsOnPullRequest('on: [unclosed\n')).toBe(true)
  })
})

describe('detect with a non-ASCII workflow name', () => {
  it('reads the raw path from NUL-separated ls-tree output', async () => {
    expect(await detect({ '测试.yml': 'on: pull_request\n' })).toBe('configured')
  })
})

describe('observe', () => {
  const provider = (runs: object[], total: number) =>
    githubActionsProvider({
      github: {
        checkRunsAt: () => Effect.succeed(runs),
        combinedStatusAt: () =>
          Effect.succeed({ total, statuses: total === 0 ? [] : [{ context: 'ci/x', state: 'pending', url: null }] }),
      } as unknown as GitHub,
      git: () => Effect.fail(new Error('unused')),
    })
  it('maps a run and carries its log link as the only artifact', async () => {
    const { checks } = await Effect.runPromise(
      provider(
        [
          {
            name: 't',
            status: 'completed',
            conclusion: 'success',
            url: 'https://x/summary',
            detailsUrl: 'https://x/1',
            startedAt: null,
            completedAt: null,
          },
        ],
        0,
      ).observe('abc'),
    )
    expect(checks).toMatchObject([{ name: 't', state: 'success', artifacts: [{ kind: 'log', url: 'https://x/1' }] }])
  })
  it('total_count 0 adds no check; a pending status is running', async () => {
    expect((await Effect.runPromise(provider([], 0).observe('abc'))).checks).toEqual([])
    expect((await Effect.runPromise(provider([], 1).observe('abc'))).checks).toMatchObject([
      { name: 'ci/x', state: 'running' },
    ])
  })
  it('a completed run with no conclusion is unknown', () => {
    expect(checkRunState({ status: 'completed', conclusion: null })).toBe('unknown')
    expect(checkRunState({ status: 'completed', conclusion: 'weird' })).toBe('unknown')
  })
})

describe('failureOf (#1609)', () => {
  const log = [
    '##[group]Run pnpm test',
    ' FAIL  unit  a.test.ts > a',
    'Error: x',
    ' ❯ a.test.ts:1:2',
    '##[error]Process completed with exit code 1.',
  ].join('\n')
  const annotation = (level: string, path: string, message: string) => ({
    path,
    startLine: 3,
    level,
    title: '',
    message,
  })
  const provider = (over: Partial<Record<'job' | 'annotations' | 'jobLog', unknown>> = {}) =>
    githubActionsProvider({
      github: {
        job: () =>
          Effect.succeed({
            id: 7,
            runId: 1,
            name: 'check',
            conclusion: 'failure',
            steps: [
              { number: 1, name: 'checkout', conclusion: 'success' },
              { number: 2, name: 'test', conclusion: 'failure' },
            ],
          }),
        annotations: () =>
          Effect.succeed([
            annotation('failure', '.github', 'Process completed with exit code 1.'),
            annotation('warning', '.github', 'Node.js 20 actions are deprecated'),
            annotation('warning', '.github/workflows/x.yml', 'a warning of the project'),
            annotation('failure', 'a.test.ts', 'AssertionError'),
          ]),
        jobLog: () => Effect.succeed(log),
        ...over,
      } as unknown as GitHub,
      git: () => Effect.fail(new Error('unused')),
    })

  it('declares it can read logs and defines failureOf', () => {
    const p = provider()
    expect(p.capabilities.canReadLogs).toBe(true)
    expect(p.failureOf).toBeDefined()
    expect('failureExcerpt' in p).toBe(false)
  })

  it('answers null for a check with no id', async () => {
    expect(await Effect.runPromise(provider().failureOf!({ name: 'x', state: 'failure', url: '' }))).toBeNull()
  })

  it('answers the job, step, command, annotations less the noise, and the excerpt', async () => {
    const failure = await Effect.runPromise(
      provider().failureOf!({ id: '7', name: 'check', state: 'failure', url: '' }),
    )
    expect(failure).toMatchObject({ job: 'check', step: 'test', command: 'pnpm test' })
    expect(failure!.annotations).toEqual([
      { path: '.github/workflows/x.yml', line: 3, message: 'a warning of the project' },
      { path: 'a.test.ts', line: 3, message: 'AssertionError' },
    ])
    expect(failure!.excerpt).toContain('FAIL  unit  a.test.ts > a')
  })

  it('fails, never null, for a read that fails and for an empty log', async () => {
    const check = { id: '7', name: 'check', state: 'failure' as const, url: '' }
    const denied = await Effect.runPromise(
      Effect.flip(provider({ jobLog: () => Effect.fail(new Error('403 actions')) }).failureOf!(check)),
    )
    expect(denied.message).toContain('403 actions')
    const timeout = await Effect.runPromise(
      Effect.flip(provider({ job: () => Effect.fail(new Error('timed out')) }).failureOf!(check)),
    )
    expect(timeout.message).toBe('timed out')
    const empty = await Effect.runPromise(Effect.flip(provider({ jobLog: () => Effect.succeed('') }).failureOf!(check)))
    expect(empty.message).toContain('empty')
  })

  it('bounds the whole answer at 4 000 characters when an annotation is large', async () => {
    const big = annotation('failure', 'a.test.ts', 'x'.repeat(5000))
    const f = await Effect.runPromise(
      provider({ annotations: () => Effect.succeed([big]) }).failureOf!({
        id: '7',
        name: 'check',
        state: 'failure',
        url: '',
      }),
    )
    const total =
      f!.annotations.reduce((n, a) => n + a.path.length + a.message.length, 0) +
      f!.excerpt.length +
      f!.job.length +
      (f!.step?.length ?? 0) +
      (f!.command?.length ?? 0)
    expect(total).toBeLessThanOrEqual(4000)
    expect(f!.excerpt).toContain('FAIL')
  })

  it('bounds the answer at 4 000 characters when the step name is huge too', async () => {
    const p = provider({
      job: () =>
        Effect.succeed({
          id: 7,
          runId: 1,
          name: 'check',
          conclusion: 'failure',
          steps: [{ number: 1, name: 's'.repeat(3800), conclusion: 'failure' }],
        }),
      annotations: () => Effect.succeed([annotation('failure', 'a.test.ts', 'x'.repeat(5019))]),
    })
    const f = await Effect.runPromise(p.failureOf!({ id: '7', name: 'check', state: 'failure', url: '' }))
    const total =
      f!.annotations.reduce((n, a) => n + a.path.length + a.message.length, 0) +
      f!.excerpt.length +
      f!.job.length +
      (f!.step?.length ?? 0) +
      (f!.command?.length ?? 0)
    expect(total).toBeLessThanOrEqual(4000)
    expect(f!.excerpt).toContain('FAIL')
  })

  it('observe sets id for a github-actions check run only', async () => {
    const run = (id: number, app: string | null) => ({
      id,
      app,
      name: `r${id}`,
      status: 'completed',
      conclusion: 'failure',
      url: '',
      detailsUrl: '',
      startedAt: null,
      completedAt: null,
    })
    const p = githubActionsProvider({
      github: {
        checkRunsAt: () => Effect.succeed([run(5, 'github-actions'), run(6, 'other-app'), run(7, null)]),
        combinedStatusAt: () =>
          Effect.succeed({ total: 1, statuses: [{ context: 'ci/x', state: 'failure', url: null }] }),
      } as unknown as GitHub,
      git: () => Effect.fail(new Error('unused')),
    })
    const { checks } = await Effect.runPromise(p.observe('abc'))
    expect(checks.map((c) => c.id)).toEqual(['5', undefined, undefined, undefined])
  })
})
