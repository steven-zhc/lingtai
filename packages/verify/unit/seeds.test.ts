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
      body: "Create the user, then sign in.\n\nLast: the page shows the user's name.\n",
      dir: 'e2e/seeds/account',
      taken: null,
    })
  })

  const withBody = (body: string) => parseSeedMd('s/a', `---\nname: a\ndescription: d\n---\n${body}`)

  it('the last non-blank line taken-if: is a command, taken-when: a description', () => {
    expect(withBody('Do it.\ntaken-if: curl -f {run:dir}/x  \n\n')).toMatchObject({
      taken: { kind: 'if', command: 'curl -f {run:dir}/x' },
    })
    expect(withBody('Do it.\ntaken-when: the page shows "Ann"\n')).toMatchObject({
      taken: { kind: 'when', description: 'the page shows "Ann"' },
    })
    expect(withBody('Do it.\ntaken-if: x\n')).toMatchObject({ body: 'Do it.\ntaken-if: x\n' })
  })

  it('a taken- line that is neither form, or has nothing after the colon, refuses the seed', () => {
    for (const line of ['taken-if:', 'taken-when:   ', 'taken-unless: x', 'taken-if x', 'taken-']) {
      const r = withBody(`Do it.\n${line}\n`)
      expect(r, line).toMatchObject({ dir: 's/a', reason: expect.stringContaining(line.trim()) })
    }
  })

  it('a taken- line that is not the last line is prose', () => {
    expect(withBody('taken-if: x\nand then more\n')).toMatchObject({ taken: null })
  })

  it('params absent is {}', () => {
    const r = parseSeedMd('s/a', '---\nname: a\ndescription: d\n---\nbody')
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
