/**
 * The git an `acceptance:` keep runs (#1646). **The argv is the claim**: that the real commit touches only that path
 * is a claim about real git, and only `pnpm test:integration` checks it, so what is pinned here is what the commit
 * is *asked* to be.
 */
import { Effect, Result } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  acceptanceRoundSubject,
  acceptanceSubject,
  changedFilesBesidesOurs,
  isAcceptanceSubject,
  makeKeep,
  makeRoundChange,
  makeWhoWrote,
} from '../src/keep-port.ts'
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
const PATH = 'tickets/58/cases.md'

describe('keeping the cases', () => {
  it('adds, checks the index and commits with --only on that one path', async () => {
    const { git, argv } = fakeGit({ diff: Result.fail({ detail: 'differs' }) })
    const keep = makeKeep({ git, write, message: acceptanceSubject('58'), guardDirty: true })
    const kept = await Effect.runPromise(keep({ path: PATH, document: 'x' }))
    expect(argv).toEqual([
      ['status', '--porcelain', '--ignored', '--untracked-files=all', '--', PATH],
      ['add', '-f', '--', PATH],
      ['diff', '--cached', '--quiet', '--', PATH],
      ['commit', '-m', 'test(acceptance): the cases for #58', '--only', '--', PATH],
      ['rev-parse', 'HEAD'],
    ])
    expect(kept).toEqual({ at: PATH, head: 'c'.repeat(40) })
  })

  it('keeps the translation in the same commit as the cases, under one subject', async () => {
    const { git, argv } = fakeGit({ diff: Result.fail({ detail: 'differs' }) })
    const STEPS = 'tickets/58/cases.steps.json'
    const keep = makeKeep({ git, write, message: acceptanceSubject('58') })
    await Effect.runPromise(keep({ path: PATH, document: 'x', also: [{ path: STEPS, document: '[]\n' }] }))
    expect(argv.find((a) => a[0] === 'add')).toEqual(['add', '-f', '--', PATH, STEPS])
    expect(argv.filter((a) => a[0] === 'commit')).toEqual([
      ['commit', '-m', 'test(acceptance): the cases for #58', '--only', '--', PATH, STEPS],
    ])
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

  it('refuses an untracked cases under a gitignored directory, which status shows only as ignored', async () => {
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

  it('a translation committed after it was read leaves the path clean and is not written over', async () => {
    // The status answers clean (the correction is committed); only the text read at the write tells it from the one the entries were made over.
    const { git } = fakeGit({ diff: Result.fail({ detail: 'differs' }) })
    const STEPS = 'tickets/58/cases.steps.json'
    const wrote: string[] = []
    const keep = makeKeep({
      git,
      write: (path) =>
        Effect.sync(() => (wrote.push(path), Result.succeed(undefined) as Result.Result<void, { detail: string }>)),
      read: (path) => Effect.succeed(path === STEPS ? '[{"corrected":true}]\n' : 'cases\n'),
      message: 'm',
      guardDirty: true,
    })
    const kept = await Effect.runPromise(
      keep({
        path: PATH,
        document: 'x',
        over: 'cases\n',
        also: [{ path: STEPS, document: '[]\n', over: '[{"stale":true}]\n' }],
      }),
    )
    expect('notKept' in kept && kept.notKept).toContain(STEPS)
    expect(wrote).toEqual([])
  })

  it('cases committed by a person after they were read are not written over either', async () => {
    const { git } = fakeGit({ diff: Result.fail({ detail: 'differs' }) })
    const wrote: string[] = []
    const keep = makeKeep({
      git,
      write: (path) =>
        Effect.sync(() => (wrote.push(path), Result.succeed(undefined) as Result.Result<void, { detail: string }>)),
      read: () => Effect.succeed('a person wrote this\n'),
      message: 'm',
      guardDirty: true,
    })
    const kept = await Effect.runPromise(keep({ path: PATH, document: 'x', over: 'cases as read\n' }))
    expect('notKept' in kept).toBe(true)
    expect(wrote).toEqual([])
  })

  /** A worktree file store: what a write puts there is what a later read sees. */
  const store = (initial: string) => {
    let text = initial
    return {
      write: (_p: string, t: string) =>
        Effect.sync(() => ((text = t), Result.succeed(undefined) as Result.Result<void, { detail: string }>)),
      read: () => Effect.sync(() => text),
      save: (t: string) => void (text = t),
    }
  }

  it('a commit made after the last read, before the add, is not written over; a path it left is put back', async () => {
    const heads = ['a'.repeat(40), 'b'.repeat(40)]
    const argv: string[][] = []
    const git: GitHere = (args) => {
      argv.push(args)
      if (args[0] === 'rev-parse') return Effect.succeed(Result.succeed(`${heads.shift() ?? 'b'.repeat(40)}\n`))
      return Effect.succeed(args[0] === 'diff' ? Result.fail({ detail: 'differs' }) : Result.succeed(''))
    }
    const fs = store('cases\n')
    const keep = makeKeep({ git, write: fs.write, read: fs.read, message: 'm', guardDirty: true })
    const kept = await Effect.runPromise(keep({ path: PATH, document: 'x', over: 'cases\n' }))
    expect('notKept' in kept && kept.notKept).toContain('history moved')
    expect(argv.some((a) => a[0] === 'commit' || a[0] === 'add')).toBe(false)
    // Taken from HEAD as git sees it, never from a sha observed earlier.
    expect(argv).toContainEqual(['reset', '-q', 'HEAD', '--', PATH])
    expect(argv).toContainEqual(['restore', '--source=HEAD', '--worktree', '--', PATH])
  })

  it('a save made after the keep wrote is not erased by the put back', async () => {
    const heads = ['a'.repeat(40), 'b'.repeat(40)]
    const argv: string[][] = []
    const fs = store('cases\n')
    const git: GitHere = (args) => {
      argv.push(args)
      if (args[0] === 'rev-parse') {
        fs.save('a person saved this\n')
        return Effect.succeed(Result.succeed(`${heads.shift() ?? 'b'.repeat(40)}\n`))
      }
      return Effect.succeed(Result.succeed(''))
    }
    const keep = makeKeep({ git, write: fs.write, read: fs.read, message: 'm', guardDirty: true })
    await Effect.runPromise(keep({ path: PATH, document: 'x', over: 'cases\n' }))
    expect(argv.some((a) => a[0] === 'reset' || a[0] === 'restore')).toBe(false)
  })

  it('a commit that lands between the add and ours is undone by compare-and-swap, and nothing is kept', async () => {
    const A = 'a'.repeat(40)
    const OURS = 'd'.repeat(40)
    const PERSONS = 'b'.repeat(40)
    const argv: string[][] = []
    const fs = store('cases\n')
    let nonce = ''
    const git: GitHere = (args) => {
      argv.push(args)
      const asked = args.join(' ')
      if (args[0] === 'commit') nonce = args[4]!
      if (asked === 'rev-parse HEAD')
        return Effect.succeed(Result.succeed(`${argv.filter((x) => x.join(' ') === asked).length < 3 ? A : OURS}\n`))
      if (asked === `rev-parse ${OURS}^`) return Effect.succeed(Result.succeed(`${PERSONS}\n`))
      if (args[0] === 'log') return Effect.succeed(Result.succeed(`m\n\n${nonce}\n`))
      return Effect.succeed(args[0] === 'diff' ? Result.fail({ detail: 'differs' }) : Result.succeed(''))
    }
    const keep = makeKeep({ git, write: fs.write, read: fs.read, message: 'm', guardDirty: true })
    const kept = await Effect.runPromise(keep({ path: PATH, document: 'x', over: 'cases\n' }))
    expect('notKept' in kept && kept.notKept).toContain('history moved')
    expect(argv).toContainEqual(['update-ref', 'HEAD', PERSONS, OURS])
    expect(argv).toContainEqual(['reset', '-q', 'HEAD', '--', PATH])
  })

  it('a person’s commit on top of ours is never undone', async () => {
    const A = 'a'.repeat(40)
    const K = 'd'.repeat(40)
    const P = 'e'.repeat(40)
    const argv: string[][] = []
    const fs = store('cases\n')
    const git: GitHere = (args) => {
      argv.push(args)
      const asked = args.join(' ')
      if (asked === 'rev-parse HEAD')
        return Effect.succeed(Result.succeed(`${argv.filter((x) => x.join(' ') === asked).length < 3 ? A : P}\n`))
      if (asked === `rev-parse ${P}^`) return Effect.succeed(Result.succeed(`${K}\n`))
      if (args[0] === 'log') return Effect.succeed(Result.succeed('a correction by a person\n'))
      return Effect.succeed(args[0] === 'diff' ? Result.fail({ detail: 'differs' }) : Result.succeed(''))
    }
    const keep = makeKeep({ git, write: fs.write, read: fs.read, message: 'm', guardDirty: true })
    const kept = await Effect.runPromise(keep({ path: PATH, document: 'x', over: 'cases\n' }))
    expect('notKept' in kept).toBe(true)
    expect(argv.some((a) => a[0] === 'update-ref' || a[0] === 'reset' || a[0] === 'restore')).toBe(false)
  })

  it('keeps when the history did not move', async () => {
    const { git, argv } = fakeGit({ diff: Result.fail({ detail: 'differs' }) })
    const keep = makeKeep({ git, write, read: () => Effect.succeed('cases\n'), message: 'm', guardDirty: true })
    const kept = await Effect.runPromise(keep({ path: PATH, document: 'x', over: 'cases\n' }))
    expect('head' in kept).toBe(true)
    expect(argv.some((a) => a[0] === 'update-ref')).toBe(false)
  })

  it('writes where every file still holds what the document was made over, absent included', async () => {
    const { git } = fakeGit({ diff: Result.fail({ detail: 'differs' }) })
    const STEPS = 'tickets/58/cases.steps.json'
    const keep = makeKeep({
      git,
      write,
      read: (path) => Effect.succeed(path === STEPS ? null : 'cases\n'),
      message: 'm',
      guardDirty: true,
    })
    const kept = await Effect.runPromise(
      keep({ path: PATH, document: 'x', over: 'cases\n', also: [{ path: STEPS, document: '[]\n', over: null }] }),
    )
    expect('head' in kept).toBe(true)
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

describe('who wrote the cases', () => {
  const blob = (oid: string) => Result.succeed(`100644 blob ${oid}\t${PATH}\n`)
  const OURS = '647'.padEnd(40, '0')
  const RESTORE = `${'aed'.padEnd(40, '0')}\0test(acceptance): restore #58's cases, which the implementer does not edit`
  const DROP = `${'248'.padEnd(40, '0')}\0test(acceptance): drop the browser cases for #58's diagram`
  const FIRST = `${OURS}\0test(acceptance): the cases for #58`
  const lines = (...l: string[]) => Result.succeed(`${l.join('\n')}\n`)

  /** `trees` answers `ls-tree` by its tree-ish (`HEAD` or a sha); `log` answers the walk. Records every argv. */
  function fake(log: Answer, trees: Record<string, Answer>) {
    const argv: string[][] = []
    const git: GitHere = (args) => {
      argv.push(args)
      if (args[0] === 'log') return Effect.succeed(log)
      return Effect.succeed(trees[args[1]!] ?? Result.succeed(''))
    }
    return { git, argv }
  }
  const ask = (log: Answer, trees: Record<string, Answer>) =>
    Effect.runPromise(makeWhoWrote(fake(log, trees).git, '58')(PATH))

  it('nobody where the path has no history', async () => {
    expect(await ask(Result.succeed(''), { HEAD: blob('a') })).toEqual({ _tag: 'nobody' })
  })
  it('nobody where HEAD lacks the path, whoever touched it last', async () => {
    expect(await ask(lines(`${'b'.repeat(40)}\0chore: drop the cases`), {})).toEqual({ _tag: 'nobody' })
    expect(await ask(lines(FIRST), { [OURS]: blob('a') })).toEqual({ _tag: 'nobody' })
  })
  it('unreadable, and never nobody, where any of the three reads fails', async () => {
    const boom = Result.fail({ detail: 'boom' })
    expect(await ask(boom, { HEAD: blob('a') })).toEqual({ _tag: 'unreadable', detail: 'boom' })
    expect(await ask(lines(FIRST), { HEAD: boom, [OURS]: blob('a') })).toEqual({ _tag: 'unreadable', detail: 'boom' })
    expect(await ask(lines(FIRST), { HEAD: blob('a'), [OURS]: boom })).toEqual({ _tag: 'unreadable', detail: 'boom' })
  })
  it('ours where HEAD holds the blob of the commit with the cases subject', async () => {
    expect(await ask(lines(FIRST), { HEAD: blob('a'), [OURS]: blob('a') })).toEqual({ _tag: 'ours' })
  })
  it("ours after an implementer's drop and restore (#1809): the last subject is not Lingtai's, the content is", async () => {
    expect(await ask(lines(RESTORE, DROP, FIRST), { HEAD: blob('a'), [OURS]: blob('a') })).toEqual({ _tag: 'ours' })
  })
  it('a person where an implementer subject came with other content', async () => {
    expect(await ask(lines(RESTORE, DROP, FIRST), { HEAD: blob('b'), [OURS]: blob('a') })).toEqual({
      _tag: 'a-person',
    })
  })
  it("a person where a person edited after Lingtai's commit", async () => {
    const edit = `${'c'.repeat(40)}\0fix: my own specification`
    expect(await ask(lines(edit, FIRST), { HEAD: blob('b'), [OURS]: blob('a') })).toEqual({ _tag: 'a-person' })
  })
  it("a person where a person reverted a round's edit, because the reference is the round's commit", async () => {
    const round = `${'d'.repeat(40)}\0test(acceptance): the cases for #58, round 2`
    const revert = `${'c'.repeat(40)}\0revert: the round`
    expect(await ask(lines(revert, round, FIRST), { HEAD: blob('a'), ['d'.repeat(40)]: blob('b') })).toEqual({
      _tag: 'a-person',
    })
  })
  it('a person where HEAD moved on after the log was walked, because HEAD is read last', async () => {
    expect(await ask(lines(FIRST), { HEAD: blob('b'), [OURS]: blob('a') })).toEqual({ _tag: 'a-person' })
  })
  it("a person on another ticket's subject, and where no subject passes", async () => {
    const other = `${'e'.repeat(40)}\0test(acceptance): the cases for #59`
    expect(await ask(lines(other), { HEAD: blob('a') })).toEqual({ _tag: 'a-person' })
    expect(await ask(lines(`${'e'.repeat(40)}\0fix: my own specification`), { HEAD: blob('a') })).toEqual({
      _tag: 'a-person',
    })
  })
  it('compares content and not mode', async () => {
    const exec = Result.succeed(`100755 blob a\t${PATH}\n`)
    expect(await ask(lines(FIRST), { HEAD: exec, [OURS]: blob('a') })).toEqual({ _tag: 'ours' })
  })
  it('walks the log of that path, then reads the commit and HEAD last, the same path each time', async () => {
    const { git, argv } = fake(lines(RESTORE, DROP, FIRST), { HEAD: blob('a'), [OURS]: blob('a') })
    await Effect.runPromise(makeWhoWrote(git, '58')(PATH))
    expect(argv).toEqual([
      ['log', '--format=%H%x00%s', '--', PATH],
      ['ls-tree', OURS, '--', PATH],
      ['ls-tree', 'HEAD', '--', PATH],
    ])
  })
  it('asks nothing of a commit where no subject passes', async () => {
    const { git, argv } = fake(lines(`${'e'.repeat(40)}\0fix: mine`), { HEAD: blob('a') })
    await Effect.runPromise(makeWhoWrote(git, '58')(PATH))
    expect(argv).toEqual([
      ['log', '--format=%H%x00%s', '--', PATH],
      ['ls-tree', 'HEAD', '--', PATH],
    ])
  })
})

describe('the files changed since a step started, beside Lingtai’s own cases commit', () => {
  const whole = ['diff', '--name-only', '--no-renames', 'start...HEAD']
  const CASES = 'tickets/58/cases.md'
  const SUBJECT = 'test(acceptance): the cases for #58'
  const run = (
    recorded: string[],
    facts: { ancestor?: boolean; parents?: string; subject?: string; changed?: string } = {},
  ) => {
    const git: GitHere = (args) => {
      if (args[0] === 'merge-base') {
        return Effect.succeed(facts.ancestor === false ? Result.fail({ detail: 'no' }) : Result.succeed(''))
      }
      if (args[0] === 'rev-list') return Effect.succeed(Result.succeed(facts.parents ?? 'kkk ppp'))
      if (args[0] === 'log') return Effect.succeed(Result.succeed(facts.subject ?? SUBJECT))
      if (args[0] === 'diff-tree') return Effect.succeed(Result.succeed(facts.changed ?? CASES))
      if (args[0] === 'diff' && args.at(-1) === 'start...ppp') return Effect.succeed(Result.succeed('src/a.ts\n'))
      if (args[0] === 'diff' && args.at(-1) === 'kkk...HEAD') return Effect.succeed(Result.succeed('src/b.ts\n'))
      return Effect.succeed(Result.succeed('the whole range'))
    }
    return Effect.runPromise(changedFilesBesidesOurs(git, '58', 'start', whole, CASES, recorded))
  }

  it('is the one diff over the range where the stream records no cases commit', async () => {
    expect(await run([])).toEqual(Result.succeed('the whole range'))
  })

  it('leaves out the recorded cases commit, as two net diffs either side of it', async () => {
    expect(await run(['kkk'])).toEqual(Result.succeed('src/a.ts\nsrc/b.ts'))
  })

  it('leaves out a Lingtai commit of the cases and their translation, and one of the translation alone', async () => {
    const STEPS = 'tickets/58/cases.steps.json'
    expect(await run(['kkk'], { changed: `${CASES}\n${STEPS}` })).toEqual(Result.succeed('src/a.ts\nsrc/b.ts'))
    expect(await run(['kkk'], { changed: STEPS })).toEqual(Result.succeed('src/a.ts\nsrc/b.ts'))
  })

  it('does not exempt a commit that carries the subject but is not the recorded one', async () => {
    expect(await run([], {})).toEqual(Result.succeed('the whole range'))
  })

  it('does not exempt a recorded commit that is no longer in the history (an amend)', async () => {
    expect(await run(['kkk'], { ancestor: false })).toEqual(Result.succeed('the whole range'))
  })

  it('does not exempt a recorded commit that changed anything but the cases', async () => {
    expect(await run(['kkk'], { changed: `${CASES}\ntickets/58/SEED.md` })).toEqual(Result.succeed('the whole range'))
  })

  it('leaves out a cases commit of a fix round, whichever round it is (#1714)', async () => {
    expect(await run(['kkk'], { subject: `${SUBJECT}, round 2` })).toEqual(Result.succeed('src/a.ts\nsrc/b.ts'))
    expect(await run(['kkk'], { subject: `${SUBJECT}, round x` })).toEqual(Result.succeed('the whole range'))
  })

  it('does not exempt a merge commit or one under another subject', async () => {
    expect(await run(['kkk'], { parents: 'kkk p1 p2' })).toEqual(Result.succeed('the whole range'))
    expect(await run(['kkk'], { subject: 'feat: the change' })).toEqual(Result.succeed('the whole range'))
  })
})

describe('the cases commit of a fix round is Lingtai’s (#1714)', () => {
  it('one predicate: the plain, the round and the retired subject, and no other', () => {
    expect(isAcceptanceSubject('test(acceptance): the cases for #58', '58')).toBe(true)
    expect(isAcceptanceSubject(acceptanceRoundSubject('58', 3), '58')).toBe(true)
    // A person's answer applied to the cases (#1812) is Lingtai's commit too, and not a round's.
    expect(isAcceptanceSubject('test(acceptance): the cases for #58, answered 58/wait-1', '58')).toBe(true)
    expect(isAcceptanceSubject('test(acceptance): the script for #58', '58')).toBe(true)
    expect(isAcceptanceSubject('test(acceptance): the cases for #58, round', '58')).toBe(false)
    expect(isAcceptanceSubject('test(acceptance): the cases for #580, round 1', '58')).toBe(false)
    expect(isAcceptanceSubject('fix: the cases for #58, round 1', '58')).toBe(false)
  })

  it('whoWrote reads the round subject as ours, so a later review round runs and a person is still a person', async () => {
    const sha = 'f'.repeat(40)
    const blob = Result.succeed(`100644 blob a\t${PATH}\n`)
    const ask = (subject: string) =>
      Effect.runPromise(
        makeWhoWrote(
          (args) => Effect.succeed(args[0] === 'log' ? Result.succeed(`${sha}\0${subject}\n`) : blob),
          '58',
        )(PATH),
      )
    expect(await ask(acceptanceRoundSubject('58', 1))).toEqual({ _tag: 'ours' })
    expect(await ask('fix: the cases, by hand')).toEqual({ _tag: 'a-person' })
  })

  it('a keep takes the subject of its own call', async () => {
    const { git, argv } = fakeGit({ diff: Result.fail({ detail: 'a difference' }) })
    await Effect.runPromise(
      makeKeep({ git, write, message: 'plain' })({
        path: PATH,
        document: 'x',
        message: acceptanceRoundSubject('58', 1),
      }),
    )
    expect(argv.find((a) => a[0] === 'commit')).toContain('test(acceptance): the cases for #58, round 1')
  })
})

describe('the change a round already committed (#1714)', () => {
  const edits = [{ line: 5, now: 'check: x = "Hi"', quote: 'The ticket says Hi.' }]
  const SHA = 'c'.repeat(40)
  const OTHER = 'd'.repeat(40)
  const trailer = `lingtai-cases-change: ${JSON.stringify(edits)}`
  /** `commits` newest first, as `git log` lists them; `show` answers a sha with its body. */
  const gitOver =
    (commits: readonly { sha: string; subject: string; body: string }[], failAt?: 'log' | 'show'): GitHere =>
    (args) => {
      if (args[0] === 'log') {
        return Effect.succeed(
          failAt === 'log'
            ? Result.fail({ detail: 'index.lock exists' })
            : Result.succeed(commits.map((c) => `${c.sha}\t${c.subject}`).join('\n') + '\n'),
        )
      }
      if (args[0] === 'show') {
        return Effect.succeed(
          failAt === 'show'
            ? Result.fail({ detail: 'index.lock exists' })
            : Result.succeed(commits.find((c) => c.sha === args[3])?.body ?? ''),
        )
      }
      return Effect.succeed(Result.fail({ detail: `unexpected ${args.join(' ')}` }))
    }
  const round2 = { sha: SHA, subject: acceptanceRoundSubject('58', 2), body: trailer }
  const person = { sha: OTHER, subject: 'edit the cases', body: '' }

  it("reads the lines off the round's own commit, and answers no head: the commit is history, not the tip", async () => {
    const found = await Effect.runPromise(makeRoundChange(gitOver([round2]), '58')(PATH, 2))
    expect(found).toEqual({ edits })
  })

  it("looks for the round's commit in the history of the translation beside the cases too", async () => {
    const asked: string[][] = []
    const git: GitHere = (args) => {
      asked.push([...args])
      return gitOver([round2])(args)
    }
    await Effect.runPromise(makeRoundChange(git, '58')(PATH, 2))
    expect(asked[0]).toContain('tickets/58/cases.steps.json')
  })

  it("finds the round's commit under a person's later commit at the path", async () => {
    const found = await Effect.runPromise(makeRoundChange(gitOver([person, round2]), '58')(PATH, 2))
    expect(found).toEqual({ edits })
  })

  it("is null where no commit at the path is that round's", async () => {
    const other = { sha: SHA, subject: acceptanceRoundSubject('58', 1), body: 'lingtai-cases-change: []' }
    expect(await Effect.runPromise(makeRoundChange(gitOver([person, other]), '58')(PATH, 2))).toBeNull()
  })

  it("is unreadable, not null, where the round's own commit carries no lines", async () => {
    const bare = await Effect.runPromise(makeRoundChange(gitOver([{ ...round2, body: '' }]), '58')(PATH, 2))
    expect(bare).toEqual({ unreadable: expect.any(String) })
  })

  it('is unreadable, not null, where a git read fails', async () => {
    for (const at of ['log', 'show'] as const) {
      const found = await Effect.runPromise(makeRoundChange(gitOver([round2], at), '58')(PATH, 2))
      expect(found, at).toEqual({ unreadable: expect.stringContaining('index.lock exists') })
    }
  })
})

describe('the put back after the history moved (#1820)', () => {
  it('a save made while git was resetting is kept: the path is read again before its restore', async () => {
    const heads = ['a'.repeat(40), 'b'.repeat(40)]
    const argv: string[][] = []
    let text = 'cases\n'
    const git: GitHere = (args) => {
      argv.push(args)
      if (args[0] === 'rev-parse') return Effect.succeed(Result.succeed(`${heads.shift() ?? 'b'.repeat(40)}\n`))
      if (args[0] === 'reset') text = 'a person saved this\n'
      return Effect.succeed(args[0] === 'diff' ? Result.fail({ detail: 'differs' }) : Result.succeed(''))
    }
    const keep = makeKeep({
      git,
      write: (_p, t) =>
        Effect.sync(() => ((text = t), Result.succeed(undefined) as Result.Result<void, { detail: string }>)),
      read: () => Effect.sync(() => text),
      message: 'm',
      guardDirty: true,
    })
    await Effect.runPromise(keep({ path: PATH, document: 'x', over: 'cases\n' }))
    expect(argv.some((a) => a[0] === 'reset')).toBe(true)
    expect(argv.some((a) => a[0] === 'restore')).toBe(false)
  })
})
