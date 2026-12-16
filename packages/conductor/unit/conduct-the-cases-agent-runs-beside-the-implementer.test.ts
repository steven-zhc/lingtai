/**
 * **`implement` starts the implementer and the cases agent together** (0132 §7, #1752): the implementer is not shown
 * the cases, the cases agent is shown the ticket and no worktree, and Lingtai commits the cases alone — after the
 * implementer's last commit, as the step's head — once both have finished. Where the cases agent does not finish,
 * `implement` stops for a person as the environment and buys no fix round.
 */
import type { Runtime } from '@lingtai/agent'
import { stepOutcomesOf } from '@lingtai/domain'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  RECIPE,
  fakeGitHub,
  fakePorts,
  memoryStore,
  once,
  project,
  runtime,
  streams,
  type FakeTree,
} from '../test/one-attempt.ts'

const RECIPE_WITH_BOTH = RECIPE.replace(
  'steps: {}',
  `verify: {}
steps:
  implement:
    - name: build it
      agent: claude-code
      prompt: build it
    - name: cases
      acceptance: claude-code`,
)

const CASES = ['# 7: a race in the importer', '', '## it shows', 'do: open /x', 'check: the heading = "Hi"', ''].join(
  '\n',
)

const done = {
  exitCode: 0,
  turns: 3,
  durationMs: 10,
  costUsd: 0.1,
  failure: null,
  sessionId: 'sess',
}

interface Seen {
  trace: string[]
  prompts: { id: string; cwd: string; prompt: string }[]
}

/** One runtime for both agents: the cases agent by its id (`…:implement:cases`), the check by `:check`. */
function runtimeOf(seen: Seen, casesText: string, holdUp: Promise<void>, casesAnswered: () => void): Runtime {
  return {
    ...runtime,
    run: (request: { runId: string; cwd: string; prompt: string }) =>
      Effect.promise((): Promise<unknown> => {
        seen.prompts.push({ id: request.runId, cwd: request.cwd, prompt: request.prompt })
        if (request.runId.endsWith(':implement:cases:check')) {
          return Promise.resolve({
            ...done,
            text: null,
            structured: {
              refused: [],
              steps: [
                { line: 4, step: 'do: open /x' },
                { line: 5, step: 'check: the heading = "Hi"' },
              ],
            },
          })
        }
        if (request.runId.includes(':implement:cases')) {
          seen.trace.push('cases agent started')
          return Promise.resolve({ ...done, text: casesText }).then(
            (r) => (seen.trace.push('cases agent answered'), casesAnswered(), r),
          )
        }
        seen.trace.push('implementer started')
        // The implementer ends only after the cases agent has answered, so neither has ended before both started.
        return holdUp.then(
          () => (
            seen.trace.push('implementer ended'),
            { ...done, text: 'done\n```outcome\n{"outcome": "Implemented"}\n```' }
          ),
        )
      }),
  } as unknown as Runtime
}

const attempt = async (casesText: string, recipe = RECIPE_WITH_BOTH) => {
  const store = memoryStore()
  const seen: Seen = { trace: [], prompts: [] }
  let release: () => void = () => {}
  const holdUp = new Promise<void>((resolve) => {
    release = resolve
  })
  // Settles when the cases agent has answered, which is what the implementer is held for — never a length of time.
  let answered: () => void = () => {}
  const casesAnswered = new Promise<void>((resolve) => {
    answered = resolve
  })
  const tree: FakeTree = { at: 'a'.repeat(40), implementerCommits: true, gitArgs: [] }
  const ports = fakePorts([], store, false, tree)
  const git = ports.repo.git
  let beforeCommit = tree.at
  const withCommits = {
    ...ports,
    repo: {
      ...ports.repo,
      git: (args: readonly string[]) => {
        // A staged difference, so the keep commits; the commit is recorded in the order the run made it.
        if (args[0] === 'diff' && args.includes('--cached')) return Effect.fail(ports.repo.git(['__refuse__']) as never)
        // The keep names the commit's parent: the head it started from, which the fixture's one answer cannot say.
        if (args[0] === 'rev-parse' && args[1]?.endsWith('^')) return Effect.succeed(beforeCommit)
        if (args[0] === 'commit') {
          seen.trace.push(`commit ${args[2]}`)
          beforeCommit = tree.at
          tree.at = 'd'.repeat(40)
        }
        return git(args as never)
      },
    },
  } as unknown as typeof ports
  const running = once(
    {
      project,
      client: fakeGitHub([], recipe),
      runtime: runtimeOf(seen, casesText, holdUp, answered),
      issue: 7,
      hookBinary: '/tmp/fake/lingtai-hook',
      prompt: 'fix {{issue}}',
      merge: false,
      home: '/tmp/fake-home',
      store,
    },
    withCommits,
  )
  // Let the cases agent get as far as it can before the implementer is released.
  await casesAnswered
  release()
  const result = await running
  const [, run] = [...streams(store)].find(([id]) => id.startsWith('pass-'))!
  return { seen, run, tree, result }
}

describe('implement with an agent and an acceptance entry', () => {
  it('starts both before either has ended, never shows the implementer the cases, and commits them last', async () => {
    const { seen, run } = await attempt(CASES)
    expect(seen.trace.indexOf('cases agent answered')).toBeLessThan(seen.trace.indexOf('implementer ended'))
    expect(seen.trace.indexOf('implementer started')).toBeLessThan(seen.trace.indexOf('implementer ended'))
    // The cases commit is after the implementer ended, under the subject Lingtai's own cases carry.
    expect(seen.trace.at(-1)).toBe('commit test(acceptance): the cases for #7')
    expect(seen.trace.indexOf('commit test(acceptance): the cases for #7')).toBeGreaterThan(
      seen.trace.indexOf('implementer ended'),
    )
    // The implementer's brief holds nothing of what the cases agent wrote.
    const implementer = seen.prompts.find((p) => !p.id.includes(':implement:cases'))!
    expect(implementer.prompt).not.toContain('it shows')
    expect(implementer.prompt).not.toContain('check: the heading')
    // The cases agent never ran in the worktree the implementer was writing in.
    for (const p of seen.prompts.filter((p) => p.id.includes(':implement:cases'))) {
      expect(p.cwd).not.toContain('/tmp/fake/pass-')
    }
    // The step's head is the cases commit: the acceptance action's own head.
    const implement = stepOutcomesOf(run as never).find((o) => o.step === 'implement')!
    const acceptance = implement.actions.find((a) => a.plugin === 'acceptance')!
    expect(acceptance.result).toMatchObject({ _tag: 'Drafted', head: 'd'.repeat(40) })
    expect(implement.actions.map((a) => a.plugin)).toEqual(['agent', 'acceptance'])
  })

  it('a cases agent that twice writes cases that do not parse stops implement for a person, buys no round, and commits nothing', async () => {
    const { seen, result, run } = await attempt('this is not a cases file')
    expect(seen.trace.some((t) => t.startsWith('commit'))).toBe(false)
    expect(result).toMatchObject({ ok: 'held', step: 'implement' })
    expect(JSON.stringify(result)).toContain('EnvironmentFailed')
    const implement = stepOutcomesOf(run as never).filter((o) => o.step === 'implement')
    // One implement, and no fix round after it.
    expect(implement).toHaveLength(1)
    expect(seen.prompts.some((p) => p.id.includes(':fix:'))).toBe(false)
  })
})
