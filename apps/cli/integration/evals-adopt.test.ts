/**
 * `pnpm evals <eval> --adopt` (#2017) over a scratch git repository: git and the files are real. It shows the commit
 * holds this eval's `live.json` and `results/` and leaves another eval's staged result staged, and that a first
 * adoption whose commit a hook refused is made by the same command again, and so is `--adopt none`. Not run in a pass:
 * it starts `git` and writes files.
 */
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { promptHashOf } from '@lingtai/evals/adopt'
import type { Eval, Grader } from '@lingtai/evals/define'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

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
  items: {},
  grade: () => Effect.succeed([]),
}
const ev: Eval<unknown, unknown, unknown> = {
  name: 'layout',
  prompt: { file: 'p.ts', function: 'f', samples: [{ label: 'one', text: 'S' }], answerForm: { type: 'object' } },
  runtime: { agent: 'claude-code', model: 'claude-prod-1', modelAt: 'x' },
  parse: (input, expected) => ({ input, expected }),
  scenario: () => 'align',
  run: () => Effect.succeed([]),
  dryAnswer: (expected) => expected,
}

const RUN = '2027-01-05-0930'
let root: string
const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' }).trim()

const result = JSON.stringify({
  format: 2,
  run: RUN,
  eval: 'layout',
  kind: 'full',
  ended: 'finished',
  model: 'claude-prod-1',
  prompt: { hash: promptHashOf(ev.prompt) },
  grader: { kind: 'code', version: 1 },
  cases: [],
  commit: 'abc123456',
  live: null,
  advice: null,
})

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'evals-adopt-'))
  mkdirSync(join(root, 'evals/layout/results'), { recursive: true })
  mkdirSync(join(root, 'evals/other/results'), { recursive: true })
  writeFileSync(join(root, 'code.ts'), 'export {}\n')
  git('init', '-q')
  git('config', 'user.name', 'x')
  git('config', 'user.email', 'x@example.invalid')
  git('config', 'commit.gpgsign', 'false')
  git('add', '-A')
  git('commit', '-qm', 'start', '--allow-empty')
  // A new result that is not committed yet, and another eval's result that is staged.
  writeFileSync(join(root, `evals/layout/results/${RUN}.json`), result)
  writeFileSync(join(root, `evals/layout/results/${RUN}.md`), '# report\n')
  writeFileSync(join(root, 'evals/other/results/x.json'), '{}\n')
  git('add', 'evals/other/results/x.json')
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const adopt = (...args: string[]) => {
  const out: string[] = []
  const deps: EvalsDeps = {
    evalsDir: join(root, 'evals'),
    list: () => Effect.succeed(['layout']),
    load: () => Effect.succeed({ name: 'layout', ev, grader }),
    launch: () => Effect.die('no browser'),
    serve: () => Effect.die('no server'),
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
      home: join(root, 'home'),
      userHome: '/nonexistent',
      fs: nodeFs,
      makeModel: () => Effect.die('no model'),
    },
  }
  return Effect.runPromise(evalsMain(['layout', ...args], deps)).then((code) => ({ code, out: out.join('\n') }))
}

const hook = (script: string) => {
  const path = join(root, '.git/hooks/pre-commit')
  writeFileSync(path, script)
  chmodSync(path, 0o755)
}

describe('--adopt on a scratch repository', () => {
  it("commits this eval's live.json and results and leaves another eval's staged result staged", async () => {
    expect((await adopt('--adopt', RUN)).code).toBe(0)
    expect(git('log', '-1', '--format=%s')).toBe(`evals(layout): adopt ${RUN}`)
    expect(git('show', '--name-only', '--format=', 'HEAD').split('\n').sort()).toEqual([
      'evals/layout/live.json',
      `evals/layout/results/${RUN}.json`,
      `evals/layout/results/${RUN}.md`,
    ])
    expect(git('diff', '--cached', '--name-only')).toBe('evals/other/results/x.json')
  })

  it('makes the commit a hook refused with the same command again', async () => {
    hook('#!/bin/sh\necho "hook says no" >&2\nexit 1\n')
    const first = await adopt('--adopt', RUN)
    expect(first.code).toBe(1)
    expect(first.out).toContain('hook says no')
    expect(existsSync(join(root, 'evals/layout/live.json'))).toBe(true)
    hook('#!/bin/sh\nexit 0\n')
    expect((await adopt('--adopt', RUN)).code).toBe(0)
    expect(git('log', '-1', '--format=%s')).toBe(`evals(layout): adopt ${RUN}`)
    expect(JSON.parse(readFileSync(join(root, 'evals/layout/live.json'), 'utf8'))).toMatchObject({ run: RUN })
  })

  it('removes live.json with --adopt none, and a refused commit is made by the same command again', async () => {
    expect((await adopt('--adopt', RUN)).code).toBe(0)
    hook('#!/bin/sh\nexit 1\n')
    expect((await adopt('--adopt', 'none')).code).toBe(1)
    expect(existsSync(join(root, 'evals/layout/live.json'))).toBe(false)
    hook('#!/bin/sh\nexit 0\n')
    expect((await adopt('--adopt', 'none')).code).toBe(0)
    expect(git('log', '-1', '--format=%s')).toBe('evals(layout): adopt none')
    expect(git('ls-tree', 'HEAD', '--', 'evals/layout/live.json')).toBe('')
  })

  it('says nothing to commit, and exits 0, where HEAD has what would be written', async () => {
    expect((await adopt('--adopt', RUN)).code).toBe(0)
    const again = await adopt('--adopt', RUN)
    expect(again.code).toBe(0)
    expect(again.out).toContain('Nothing to commit')
    const none = await adopt('--adopt', 'none')
    expect(none.code).toBe(0)
    const noneAgain = await adopt('--adopt', 'none')
    expect(noneAgain.out).toContain('Nothing to commit')
  })

  it('says nothing to commit where HEAD has the run but a different live.json is staged', async () => {
    expect((await adopt('--adopt', RUN)).code).toBe(0)
    writeFileSync(join(root, 'evals/layout/live.json'), '{"x":1}\n')
    git('add', 'evals/layout/live.json')
    writeFileSync(join(root, 'evals/layout/live.json'), '{"x":2}\n')
    const again = await adopt('--adopt', RUN)
    expect(again.code).toBe(0)
    expect(again.out).toContain('Nothing to commit')
    expect(git('diff', '--cached', '--name-only', 'HEAD', '--', 'evals/layout')).toBe('')
  })

  it('turns a second --adopt away while the lock is held, and leaves the file alone', async () => {
    mkdirSync(join(root, '.git/lingtai-adopt.lock'))
    const held = await adopt('--adopt', RUN)
    expect(held.code).toBe(1)
    expect(held.out).toContain('another --adopt is running')
    expect(existsSync(join(root, 'evals/layout/live.json'))).toBe(false)
  })
})
