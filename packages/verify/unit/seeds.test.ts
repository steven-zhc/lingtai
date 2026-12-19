/** The seed reader of ADR 0132 §12: `SEED.md`'s frontmatter parsed, and a directory of them listed. */
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { SeedFiles, SeedFilesError, parseSeedMd, readSeeds } from '../src/seeds.ts'

const GOOD = `---
name: account
description: a signed-in user, for any case that needs one
params:
  balance: a number, default 0
  count: 3
run: make-account --balance "$balance"
taken-if: check-account --balance "$balance"
---
Create the user, then sign in.

Last: the page shows the user's name.
`

describe('parseSeedMd', () => {
  it('reads a good seed: name, description, params as text, the body, and its directory', () => {
    expect(parseSeedMd('e2e/seeds/account', GOOD)).toEqual({
      name: 'account',
      description: 'a signed-in user, for any case that needs one',
      params: { balance: 'a number, default 0', count: '3' },
      optional: [],
      oneOf: [],
      needs: [],
      repeats: null,
      body: "Create the user, then sign in.\n\nLast: the page shows the user's name.\n",
      dir: 'e2e/seeds/account',
      run: 'make-account --balance "$balance"',
      takenIf: 'check-account --balance "$balance"',
      takenWhen: null,
    })
  })

  const CMDS = 'run: make {run:dir}\ntaken-if: check "$x"  \n'
  const withBody = (body: string, extra = '') =>
    parseSeedMd('s/a', `---\nname: a\ndescription: d\n${CMDS}${extra}---\n${body}`)

  it('run: and taken-if: are commands of the frontmatter, taken-when: is an optional sentence', () => {
    expect(withBody('Do it.\n')).toMatchObject({ run: 'make {run:dir}', takenIf: 'check "$x"', takenWhen: null })
    expect(withBody('Do it.\n', 'taken-when: the page shows "Ann"\n')).toMatchObject({
      takenWhen: 'the page shows "Ann"',
    })
  })

  it('a seed without run: is refused by name, saying what to write', () => {
    const r = parseSeedMd('s/a', '---\nname: a\ndescription: d\ntaken-if: check\n---\nDo it.\n')
    expect(r).toEqual({
      dir: 's/a',
      reason:
        'the frontmatter has no run: — write run: <the command that makes the data>, answering {"made": true, "message": …} on its last stdout line',
    })
  })

  it('a seed without taken-if: is refused by name, saying what to write', () => {
    const r = parseSeedMd('s/a', '---\nname: a\ndescription: d\nrun: make\n---\nDo it.\n')
    expect(r).toEqual({
      dir: 's/a',
      reason:
        'the frontmatter has no taken-if: — write taken-if: <the command that says whether it is there>, answering {"taken": true|false, "message": …} on its last stdout line',
    })
  })

  it('an empty or non-text run:, taken-if: or taken-when: is refused', () => {
    for (const bad of ['run:\n', 'taken-if: ""\n']) {
      const r = parseSeedMd('s/a', `---\nname: a\ndescription: d\nrun: make\ntaken-if: check\n${bad}---\nx\n`)
      expect(r, bad).toHaveProperty('reason')
    }
    expect(withBody('x\n', 'taken-when: ""\n')).toHaveProperty('reason', expect.stringContaining('taken-when'))
  })

  it('a bare YAML word is not a command: taken-if: true is refused, saying to quote it', () => {
    const r = parseSeedMd('s/a', '---\nname: a\ndescription: d\nrun: make\ntaken-if: true\n---\nx\n')
    expect(r).toEqual({
      dir: 's/a',
      reason: expect.stringContaining('taken-if: is not a command: YAML read true as boolean'),
    })
    expect(parseSeedMd('s/a', '---\nname: a\ndescription: d\nrun: [a]\ntaken-if: check\n---\nx\n')).toHaveProperty(
      'reason',
      expect.stringContaining('as a list'),
    )
  })

  it('an old-format seed whose body ends in taken-if: or taken-when: is refused, saying to move it into the frontmatter', () => {
    for (const line of ['taken-if: curl -f {run:dir}/x', 'taken-when: the page shows "Ann"']) {
      const r = withBody(`Do it.\n${line}\n\n`)
      expect(r, line).toMatchObject({ dir: 's/a', reason: expect.stringContaining('move it there') })
      expect((r as { reason: string }).reason).toContain(line)
    }
  })

  it('a taken- line that is not the last line is prose', () => {
    expect(withBody('taken-if: x\nand then more\n')).toMatchObject({ name: 'a' })
  })

  it('params absent is {}', () => {
    const r = parseSeedMd('s/a', '---\nname: a\ndescription: d\nrun: make\ntaken-if: check\n---\nbody')
    expect(r).toMatchObject({ params: {}, body: 'body' })
  })

  it.each([
    ['a name that is not the directory', GOOD.replace('name: account', 'name: other'), 'not the directory'],
    ['no frontmatter', 'just words', 'no frontmatter'],
    ['YAML that does not parse', '---\nname: [a\n---\n', 'not valid YAML'],
    ['a missing description', '---\nname: account\n---\nx', 'no description'],
    ['a description that is not a string', '---\nname: account\ndescription: [a]\n---\n', 'no description'],
    ['a missing name', '---\ndescription: d\n---\n', 'no name'],
    ['a nested param', '---\nname: account\ndescription: d\nparams:\n  a:\n    b: c\n---\n', 'params.a is a map'],
    ['a list of params', '---\nname: account\ndescription: d\nparams: [a]\n---\n', 'params is not a map'],
  ])('refuses %s', (_what, text, said) => {
    const r = parseSeedMd('e2e/seeds/account', text)
    expect(r).toMatchObject({ dir: 'e2e/seeds/account' })
    expect((r as { reason: string }).reason).toContain(said)
  })

  it('refuses a directory whose name is not a seed name', () => {
    const r = parseSeedMd('e2e/seeds/a b', '---\nname: a b\ndescription: d\n---\n')
    expect((r as { reason: string }).reason).toContain('not a seed name')
  })
})

type Files = { dirs: string[] | null; texts: Record<string, string | Error | null>; listFails?: boolean }

const run = (files: Files, root = 'e2e/seeds') =>
  Effect.runPromise(
    readSeeds(root).pipe(
      Effect.provideService(SeedFiles, {
        list: () =>
          files.listFails ? Effect.fail(new SeedFilesError({ message: 'EACCES' })) : Effect.succeed(files.dirs),
        read: (file) => {
          const t = files.texts[file] ?? null
          return t instanceof Error ? Effect.fail(new SeedFilesError({ message: t.message })) : Effect.succeed(t)
        },
      }),
      Effect.result,
    ),
  )

describe('optional params and one-of', () => {
  const front = (params: string, extra = '') =>
    parseSeedMd(
      's/a',
      `---\nname: a\ndescription: d\nrun: make\ntaken-if: check\nparams:\n${params}\n${extra}---\nmake it\n`,
    )
  const why = (r: unknown) => (r as { reason?: string }).reason ?? ''

  it('strips ? and records the param as optional, never storing the ?', () => {
    const r = front('  merged?: x\n  project: y') as unknown as { params: object; optional: string[] }
    expect(r.params).toEqual({ merged: 'x', project: 'y' })
    expect(r.optional).toEqual(['merged'])
  })

  it('reads one-of as one list or as a list of lists; members become optional', () => {
    const one = front('  until: a\n  red: b', 'one-of: [until, red]\n') as unknown as {
      oneOf: string[][]
      optional: string[]
    }
    expect(one.oneOf).toEqual([['until', 'red']])
    expect(one.optional).toEqual(['until', 'red'])
    const two = front('  a: 1\n  b: 2\n  c: 3\n  d: 4', 'one-of: [[a, b], [c, d]]\n') as unknown as {
      oneOf: string[][]
    }
    expect(two.oneOf).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ])
  })

  it('refuses the malformed cases', () => {
    expect(why(front('  a: 1\n  b: 2', 'one-of: [a]\n'))).toContain('at least two')
    expect(why(front('  a: 1\n  b: 2', 'one-of: []\n'))).toContain('at least two')
    expect(why(front('  a: 1\n  b: 2', 'one-of: [a, z]\n'))).toContain('"z"')
    expect(why(front('  a: 1\n  b: 2\n  c: 3', 'one-of: [[a, b], [b, c]]\n'))).toContain('more than once')
    expect(why(front('  a: 1\n  a?: 2'))).toContain('twice')
    expect(why(front('  9x?: 1'))).toContain('9x?')
  })
})

describe('readSeeds', () => {
  const one = (name: string, text: string | Error | null): Record<string, string | Error | null> => ({
    [`e2e/seeds/${name}/SEED.md`]: text,
  })

  it('lists the good, reports the refused with a reason, and skips a folder with no SEED.md', async () => {
    const r = await run({
      dirs: ['e2e/seeds/helpers', 'e2e/seeds/account', 'e2e/seeds/mismatch', 'e2e/seeds/broken'],
      texts: {
        ...one('account', GOOD),
        ...one('mismatch', GOOD),
        ...one('broken', '---\nname: broken\n---\n'),
      },
    })
    if (r._tag !== 'Success') throw new Error('failed')
    expect(r.success.seeds.map((s) => s.name)).toEqual(['account'])
    expect(r.success.refused.map((x) => [x.dir, x.reason.slice(0, 20)])).toEqual([
      ['e2e/seeds/broken', 'the frontmatter has '],
      ['e2e/seeds/mismatch', 'name "account" is no'],
    ])
  })

  it('a missing root is no seeds', async () => {
    const r = await run({ dirs: null, texts: {} })
    expect(r).toMatchObject({ _tag: 'Success', success: { seeds: [], refused: [] } })
  })

  it('a read that fails refuses that seed with the error, and the rest are still listed', async () => {
    const r = await run({
      dirs: ['e2e/seeds/account', 'e2e/seeds/gone'],
      texts: { ...one('account', GOOD), ...one('gone', new Error('EIO')) },
    })
    if (r._tag !== 'Success') throw new Error('failed')
    expect(r.success.seeds.map((s) => s.name)).toEqual(['account'])
    expect(r.success.refused).toEqual([{ dir: 'e2e/seeds/gone', reason: 'SEED.md could not be read: EIO' }])
  })

  it('a root that cannot be listed fails the read, and is never an empty list', async () => {
    const r = await run({ dirs: [], texts: {}, listFails: true })
    expect(r._tag).toBe('Failure')
  })
})

describe('needs', () => {
  const md = (name: string, needs: string) =>
    `---\nname: ${name}\ndescription: d\nrun: make\ntaken-if: check\n${needs}---\nDo it.\n`
  const parse = (needs: string) => parseSeedMd('s/a', md('a', needs))

  it('is read as a list, once each in the order written; absent and [] are no needs', () => {
    expect(parse('needs: [project, ticket, project]\n')).toMatchObject({ needs: ['project', 'ticket'] })
    expect(parse('needs:\n  - project\n  - ticket\n')).toMatchObject({ needs: ['project', 'ticket'] })
    for (const none of ['', 'needs: []\n']) expect(parse(none)).toMatchObject({ needs: [] })
  })

  it('is refused unless it is a list of seed names', () => {
    for (const bad of [
      'needs: project\n',
      'needs: {a: b}\n',
      'needs: [a b]\n',
      'needs: [1]\n',
      'needs: [[a]]\n',
      'needs:\n',
      'needs: null\n',
      'needs: ~\n',
    ]) {
      expect(parse(bad)).toEqual({ dir: 's/a', reason: 'needs is not a list of seed names: write needs: [project]' })
    }
  })

  const read = async (seeds: Record<string, string>, dirs = Object.keys(seeds)) => {
    const r = await run({
      dirs: dirs.map((d) => `e2e/seeds/${d}`),
      texts: Object.fromEntries(Object.entries(seeds).map(([n, t]) => [`e2e/seeds/${n}/SEED.md`, t])),
    })
    if (r._tag !== 'Success') throw new Error('failed')
    return {
      seeds: r.success.seeds.map((s) => s.name),
      refused: Object.fromEntries(r.success.refused.map((x) => [x.dir.replace('e2e/seeds/', ''), x.reason])),
    }
  }

  it('a seed that needs a seed is listed', async () => {
    const r = await read({ project: md('project', ''), ticket: md('ticket', 'needs: [project]\n') })
    expect(r).toEqual({ seeds: ['project', 'ticket'], refused: {} })
  })

  it('a name that is no seed refuses the seed', async () => {
    const r = await read({ ticket: md('ticket', 'needs: [project]\n') })
    expect(r.refused).toEqual({ ticket: 'needs names "project", which is no seed under verify.seeds' })
  })

  it('a seed whose needed seed carries taken-when: is refused, since only the lowest seed’s is checked', async () => {
    const r = await read({
      project: md('project', 'taken-when: the dashboard lists the project\n'),
      ticket: md('ticket', 'needs: [project]\n'),
    })
    expect(r.seeds).toEqual(['project'])
    expect(r.refused['ticket']).toContain('needs "project", which carries taken-when:')
  })

  it('a folder with no SEED.md is no seed', async () => {
    const r = await read({ ticket: md('ticket', 'needs: [helpers]\n') }, ['helpers', 'ticket'])
    expect(r.refused.ticket).toContain('which is no seed')
  })

  it('a refused seed refuses the seed that needs it, through a chain, whichever is read first', async () => {
    const r = await read({
      attempt: md('attempt', 'needs: [ticket]\n'),
      ticket: md('ticket', 'needs: [project]\n'),
      project: md('project', 'needs: [gone]\n'),
    })
    expect(r.seeds).toEqual([])
    expect(r.refused.project).toBe('needs names "gone", which is no seed under verify.seeds')
    expect(r.refused.ticket).toBe(`needs "project", which is refused: ${r.refused.project}`)
    expect(r.refused.attempt).toBe(`needs "ticket", which is refused: ${r.refused.ticket}`)
  })

  it('a seed whose SEED.md is malformed or unreadable refuses the seeds that need it', async () => {
    const r = await read({
      bad: '---\nname: bad\n---\n',
      gone: new Error('EIO') as never,
      a: md('a', 'needs: [bad]\n'),
      b: md('b', 'needs: [gone]\n'),
    })
    expect(r.refused.a).toBe(`needs "bad", which is refused: ${r.refused.bad}`)
    expect(r.refused.b).toBe(`needs "gone", which is refused: ${r.refused.gone}`)
  })

  it('a cycle refuses every member with the cycle from it, and a seed needing a member', async () => {
    const r = await read({
      a: md('a', 'needs: [b]\n'),
      b: md('b', 'needs: [c]\n'),
      c: md('c', 'needs: [a]\n'),
      d: md('d', 'needs: [a]\n'),
    })
    expect(r.refused.a).toBe('its needs form a cycle: a → b → c → a')
    expect(r.refused.b).toBe('its needs form a cycle: b → c → a → b')
    expect(r.refused.c).toBe('its needs form a cycle: c → a → b → c')
    expect(r.refused.d).toBe(`needs "a", which is refused: ${r.refused.a}`)
  })

  it('a seed needing a seed that is refused for its own needs says so', async () => {
    const r = await read({
      attempt: md('attempt', 'needs: [ticket]\n'),
      ticket: md('ticket', 'needs: [gone]\n'),
    })
    expect(r.refused.ticket).toBe('needs names "gone", which is no seed under verify.seeds')
    expect(r.refused.attempt).toBe(`needs "ticket", which is refused: ${r.refused.ticket}`)
  })

  it('a seed that needs itself is a cycle of one', async () => {
    const r = await read({ a: md('a', 'needs: [a]\n') })
    expect(r.refused.a).toBe('its needs form a cycle: a → a')
  })
})

describe('params in a seed (environment variables, LocalLibrary 2026-12-15)', () => {
  const seedWith = (run: string, params = '  project: the project\n', body = 'Makes it.\n') =>
    parseSeedMd(
      's/a',
      `---\nname: a\ndescription: d\nparams:\n${params}run: ${JSON.stringify(run)}\ntaken-if: check\n---\n${body}`,
    )
  it('accepts a command that reads its param from the environment, however it is written', () => {
    for (const run of [
      'node make.ts --project "$project"',
      `python3 -c "import os; os.environ['project']"`,
      "grep -qF '>$project</a>' page.html",
    ]) {
      expect(seedWith(run), run).toMatchObject({ name: 'a', run })
    }
  })
  it('refuses a param name that cannot be an environment variable, saying what it may be', () => {
    expect(seedWith('make', '  due-back: the date\n')).toEqual({
      dir: 's/a',
      reason: expect.stringMatching(/^params\.due-back is not a param name: lower-case letters, digits and "_"/),
    })
    expect(seedWith('make', '  Book: the title\n')).toHaveProperty('reason')
  })
  it('reads no text of the body: prose may mention {param:…} and quote $project as it likes', () => {
    expect(
      seedWith('make', '  project: p\n', "Each `{param:…}` used to be replaced; now write '$project'.\n"),
    ).toMatchObject({
      name: 'a',
    })
  })
})

describe('repeats (#1875)', () => {
  const file = (frontmatter: string) =>
    parseSeedMd(
      's/copy',
      `---\nname: copy\ndescription: d\nparams:\n  title: t\n  imprint: i\n  note?: n\nrun: make\ntaken-if: check\n${frontmatter}---\nmake it\n`,
    )
  const why = (r: unknown) => (r as { reason?: string }).reason ?? ''

  it('reads the param that tells one row from another', () => {
    expect((file('repeats: imprint\n') as { repeats: string | null }).repeats).toBe('imprint')
  })

  it('is null when a seed does not say it', () => {
    expect((file('') as { repeats: string | null }).repeats).toBeNull()
  })

  it('refuses a param that is not declared', () => {
    expect(why(file('repeats: label\n'))).toContain('not a declared param')
  })

  it('refuses an optional param, since an empty value tells nothing apart', () => {
    expect(why(file('repeats: note\n'))).toContain('optional')
  })
})
