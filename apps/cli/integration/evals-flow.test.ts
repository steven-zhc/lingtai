/**
 * `pnpm evals <eval> --full` (#2014) over a scratch git repository: the files and git are real, the model and the
 * browser are fakes. It shows a full run saved under `results/`, a changed tracked file refused by name, and an
 * untracked file in a new folder named on its own line. Not run in a pass: it starts `git` and writes files.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { Eval, Grader } from '@lingtai/evals/define'
import type { Browser, Model } from '@lingtai/verify'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { Case } from '../src/evals/cases.ts'
import {
  type EvalsDeps,
  evalsMain,
  gitCommitAdoption,
  gitDirty,
  gitHead,
  gitLiveAtHead,
  gitLiveEverNamed,
  nodeFs,
} from '../src/evals/run.ts'

const grader: Grader<unknown, unknown, unknown> = {
  kind: 'code',
  version: 1,
  items: { answer: { passed: 'ok', short: 'answer' } },
  grade: (q) =>
    Effect.succeed([
      { item: 'answer', reason: 'r', result: q.actual === q.expected ? ('pass' as const) : ('fail' as const) },
    ]),
}
const ev: Eval<unknown, unknown, unknown> = {
  name: 'layout',
  prompt: { file: 'p.ts', function: 'f', samples: [{ label: 'one', text: 'S' }], answerForm: { type: 'object' } },
  runtime: { agent: 'claude-code', model: 'claude-prod-1', modelAt: 'x' },
  parse: (input, expected) => ({ input, expected }),
  scenario: () => 'align',
  run: (_input, ctx) =>
    ctx.model
      .ask({ prompt: 'P', schema: { type: 'object' }, model: 'claude-prod-1', signal: ctx.signal, callId: ctx.stamp })
      .pipe(Effect.map((a) => [a.answer])),
  dryAnswer: (expected) => expected,
}
const cases: Case<unknown, unknown>[] = ['a', 'b'].map((n, k) => ({
  scenario: 'align',
  case: n,
  name: `align/${n}`,
  input: { n },
  expected: 'yes',
  why: 'w',
  heldOut: k === 1,
  from: undefined,
}))

let root: string
let home: string
const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim()

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'evals-flow-'))
  home = mkdtempSync(join(tmpdir(), 'evals-home-'))
  for (const c of cases) {
    mkdirSync(join(root, `evals/layout/cases/${c.scenario}/${c.case}`), { recursive: true })
    writeFileSync(join(root, `evals/layout/cases/${c.scenario}/${c.case}/page.html`), `<p>${c.case}</p>`)
  }
  writeFileSync(join(root, 'code.ts'), 'export {}\n')
  git('init', '-q')
  git('config', 'user.name', 'x')
  git('config', 'user.email', 'x@example.invalid')
  git('config', 'commit.gpgsign', 'false')
  git('add', '-A')
  git('commit', '-qm', 'start')
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
  rmSync(home, { recursive: true, force: true })
})

const full = () => {
  const out: string[] = []
  const model: Model = { ask: () => Effect.succeed({ answer: 'yes', costUsd: 0.01, failure: null }) }
  const browser: Browser = { useCase: () => Effect.die('no page') }
  const deps: EvalsDeps = {
    evalsDir: join(root, 'evals'),
    list: () => Effect.succeed(['layout']),
    load: () => Effect.succeed({ name: 'layout', ev, grader }),
    read: () => Effect.succeed({ cases, refused: [], found: cases.map((c) => c.name) }),
    launch: () => Effect.succeed(browser),
    serve: () => Effect.succeed('http://x'),
    installed: () => Effect.succeed(true),
    out: (l) => void out.push(l),
    signal: new AbortController().signal,
    real: {
      now: () => new Date('2027-01-05T09:30:00Z'),
      head: gitHead,
      dirty: gitDirty,
      liveAtHead: gitLiveAtHead,
      liveEverNamed: gitLiveEverNamed,
      commitAdoption: gitCommitAdoption,
      evalsDir: join(root, 'evals'),
      home,
      userHome: '/nonexistent',
      fs: nodeFs,
      makeModel: () => Effect.succeed(model),
    },
  }
  return Effect.runPromise(evalsMain(['layout', '--full'], deps)).then((code) => ({ code, out: out.join('\n') }))
}

describe('a full run on a scratch repository', () => {
  it('is saved under results/, with the commit HEAD had when it began', async () => {
    const r = await full()
    expect(r.code).toBe(0)
    const json = JSON.parse(readFileSync(join(root, 'evals/layout/results/2027-01-05-0930.json'), 'utf8')) as {
      kind: string
      commit: string
    }
    expect(json).toMatchObject({ kind: 'full', commit: git('rev-parse', 'HEAD').slice(0, 9) })
    expect(existsSync(join(root, 'evals/layout/results/2027-01-05-0930.md'))).toBe(true)
    // What it wrote is not a change: the next full run is not refused for it.
    expect(git('status', '--porcelain', '--', ':(exclude,glob)evals/*/results/**')).toBe('')
  })

  it('refuses a changed tracked file by name, and makes no call and no file', async () => {
    writeFileSync(join(root, 'code.ts'), 'export const x = 1\n')
    const r = await full()
    expect(r.code).toBe(1)
    expect(r.out).toContain(' M code.ts')
    expect(existsSync(join(root, 'evals/layout/results'))).toBe(false)
  })

  it('names an untracked file of a new folder on its own line', async () => {
    mkdirSync(join(root, 'new/dir'), { recursive: true })
    writeFileSync(join(root, 'new/dir/one.ts'), 'x')
    writeFileSync(join(root, 'new/dir/two.ts'), 'x')
    const r = await full()
    expect(r.code).toBe(1)
    expect(r.out).toContain('?? new/dir/one.ts')
    expect(r.out).toContain('?? new/dir/two.ts')
  })

  it('does not count a file under results/ or live.json', async () => {
    mkdirSync(join(root, 'evals/layout/results'), { recursive: true })
    writeFileSync(join(root, 'evals/layout/results/2020-01-01-0000.md'), 'old')
    writeFileSync(join(root, 'evals/layout/live.json'), '{}')
    expect((await full()).code).toBe(0)
  })
})
