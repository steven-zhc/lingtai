/**
 * The git an `acceptance:` keep runs (#1646). **The argv is the claim**: that the real commit touches only that path
 * is a claim about real git, and only `pnpm test:integration` checks it, so what is pinned here is what the commit
 * is *asked* to be.
 */
import { Effect, Result } from 'effect'
import { describe, expect, it } from 'vitest'

import { acceptanceSubject, makeKeep, makeWhoWrote } from '../src/keep-port.ts'
import type { GitHere } from '../src/kept-run-port.ts'

type Answer = Result.Result<string, { detail: string }>

/** Records every argv; `answers` picks a command's answer by its first word, and everything else succeeds. */
function fakeGit(answers: Record<string, Answer> = {}) {
  const argv: string[][] = []
  const git: GitHere = (args) => {
    argv.push(args)
    return Effect.succeed(answers[args[0]!] ?? Result.succeed(args[0] === 'rev-parse' ? `${'c'.repeat(40)}\n` : ''))
  }
  return { git, argv }
}

const write = () => Effect.succeed(Result.succeed(undefined) as Result.Result<void, { detail: string }>)
const PATH = 'e2e/tickets/58.md'

describe('keeping the script', () => {
  it('adds, checks the index and commits with --only on that one path', async () => {
    const { git, argv } = fakeGit({ diff: Result.fail({ detail: 'differs' }) })
    const keep = makeKeep({ git, write, message: acceptanceSubject('58'), guardDirty: true })
    const kept = await Effect.runPromise(keep({ path: PATH, document: 'x' }))
    expect(argv).toEqual([
      ['status', '--porcelain', '--ignored', '--untracked-files=all', '--', PATH],
      ['add', '-f', '--', PATH],
      ['diff', '--cached', '--quiet', '--', PATH],
      ['commit', '-m', 'test(acceptance): the script for #58', '--only', '--', PATH],
      ['rev-parse', 'HEAD'],
    ])
    expect(kept).toEqual({ at: PATH, head: 'c'.repeat(40) })
  })

  it('makes no commit when the file is what was already committed', async () => {
    const { git, argv } = fakeGit()
    const kept = await Effect.runPromise(makeKeep({ git, write, message: 'm' })({ path: PATH, document: 'x' }))
    expect(argv.map((a) => a[0])).toEqual(['add', 'diff', 'rev-parse'])
    expect('head' in kept).toBe(true)
  })

  it('refuses a path with changes nobody committed, and writes nothing', async () => {
    const { git, argv } = fakeGit({ status: Result.succeed(` M ${PATH}\n`) })
    let wrote = false
    const keep = makeKeep({
      git,
      write: () =>
        Effect.sync(() => ((wrote = true), Result.succeed(undefined) as Result.Result<void, { detail: string }>)),
      message: 'm',
      guardDirty: true,
    })
    const kept = await Effect.runPromise(keep({ path: PATH, document: 'x' }))
    expect('notKept' in kept).toBe(true)
    expect(wrote).toBe(false)
    expect(argv).toEqual([['status', '--porcelain', '--ignored', '--untracked-files=all', '--', PATH]])
  })

  it('refuses an untracked script under a gitignored directory, which status shows only as ignored', async () => {
    const { git, argv } = fakeGit({ status: Result.succeed(`!! ${PATH}\n`) })
    let wrote = false
    const keep = makeKeep({
      git,
      write: () =>
        Effect.sync(() => ((wrote = true), Result.succeed(undefined) as Result.Result<void, { detail: string }>)),
      message: 'm',
      guardDirty: true,
    })
    const kept = await Effect.runPromise(keep({ path: PATH, document: 'x' }))
    expect('notKept' in kept).toBe(true)
    expect(wrote).toBe(false)
    expect(argv.map((a) => a[0])).toEqual(['status'])
  })

  it('a refused commit is not kept', async () => {
    const { git } = fakeGit({
      diff: Result.fail({ detail: 'differs' }),
      commit: Result.fail({ detail: 'hook said no' }),
    })
    const kept = await Effect.runPromise(makeKeep({ git, write, message: 'm' })({ path: PATH, document: 'x' }))
    expect(kept).toEqual({ notKept: 'git commit refused it: hook said no' })
  })
})

describe('who wrote the script', () => {
  const IN_HEAD = Result.succeed(`${PATH}\n`)
  const ask = (log: Answer, tree: Answer = IN_HEAD) =>
    Effect.runPromise(makeWhoWrote(fakeGit({ log, 'ls-tree': tree }).git, '58')(PATH))

  it('nobody where the path has no history', async () => {
    expect(await ask(Result.succeed(''))).toEqual({ _tag: 'nobody' })
  })
  it('nobody where the last commit that touched the path deleted it', async () => {
    expect(await ask(Result.succeed('chore: drop the script'), Result.succeed(''))).toEqual({ _tag: 'nobody' })
    expect(await ask(Result.succeed('test(acceptance): the script for #58'), Result.succeed(''))).toEqual({
      _tag: 'nobody',
    })
  })
  it('unreadable where the tree cannot be read', async () => {
    expect(await ask(Result.succeed('x'), Result.fail({ detail: 'bad HEAD' }))).toEqual({
      _tag: 'unreadable',
      detail: 'bad HEAD',
    })
  })
  it("ours on the action's own subject, exactly", async () => {
    expect(await ask(Result.succeed('test(acceptance): the script for #58\n'))).toEqual({ _tag: 'ours' })
  })
  it("a person on any other subject, including another ticket's", async () => {
    expect(await ask(Result.succeed('test(acceptance): the script for #59'))).toEqual({ _tag: 'a-person' })
    expect(await ask(Result.succeed('fix: my own specification'))).toEqual({ _tag: 'a-person' })
  })
  it('unreadable, and never nobody, where git fails', async () => {
    expect(await ask(Result.fail({ detail: 'boom' }))).toEqual({ _tag: 'unreadable', detail: 'boom' })
  })
  it('asks git whether the path is in HEAD, then for the last commit that touched that path only', async () => {
    const { git, argv } = fakeGit({ 'ls-tree': Result.succeed(`${PATH}\n`) })
    await Effect.runPromise(makeWhoWrote(git, '58')(PATH))
    expect(argv).toEqual([
      ['ls-tree', '--name-only', 'HEAD', '--', PATH],
      ['log', '-1', '--format=%s', '--', PATH],
    ])
  })
})
