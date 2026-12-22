/** #1879: a seed is proved by five answers; each wrong one is named by its step. A fake `call` stands in for the shell. */
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import type { SeedAnswer } from '../src/seed-answer.ts'
import { otherValue, proveSeed, wrongText, type Params } from '../src/seed-prove.ts'
import type { Seed } from '../src/seeds.ts'

const seed = (over: Partial<Seed> = {}): Seed => ({
  name: 'book',
  description: 'a book',
  params: { title: 'the title', imprint: 'the imprint' },
  optional: [],
  oneOf: [],
  needs: [],
  repeats: null,
  body: '',
  dir: '/s/book',
  run: 'make',
  takenIf: 'check',
  takenWhen: null,
  ...over,
})

const P: Params = { title: 'Dune', imprint: 'Ace' }
const taken = (t: boolean): SeedAnswer => ({ kind: 'taken', taken: t, message: '' })
const made: SeedAnswer = { kind: 'made', message: '' }

/** A shop of rows: `key` says which params tell two rows apart. */
const shop = (key: readonly string[]) => {
  const rows = new Set<string>()
  const id = (p: Params): string => key.map((k) => p[k]).join('|')
  const calls: string[] = []
  return {
    calls,
    call: (which: 'taken-if' | 'run', p: Params) =>
      Effect.sync((): SeedAnswer => {
        calls.push(which)
        if (which === 'run') {
          rows.add(id(p))
          return made
        }
        return taken(rows.has(id(p)))
      }),
  }
}

const prove = (s: Seed, call: ReturnType<typeof shop>['call']) =>
  Effect.runPromise(proveSeed({ seed: s, params: P, nonce: '9xq', call }))

describe('proving a seed', () => {
  it('a good seed passes all four steps, in order', async () => {
    const h = shop(['title', 'imprint'])
    expect(await prove(seed(), h.call)).toEqual({ proven: true })
    expect(h.calls).toEqual(['taken-if', 'run', 'taken-if', 'taken-if'])
  })

  it('a check that ignores its params fails step 4', async () => {
    let made_ = false
    const r = await prove(seed(), (which) =>
      Effect.sync(() => {
        if (which === 'run') {
          made_ = true
          return made
        }
        return taken(made_)
      }),
    )
    expect(r).toMatchObject({ proven: false, step: 4, params: { title: 'Dunejxq', imprint: 'Acejxq' } })
    if (!r.proven) expect(wrongText(r)).toMatch(/^step 4 — taken-if with params no line has made \(title="Dunejxq"/)
  })

  it('step 1 answering true is a wrong answer, never a skip', async () => {
    const r = await prove(seed(), () => Effect.succeed(taken(true)))
    expect(r).toMatchObject({ proven: false, step: 1 })
  })

  it('is_error at a step is that step wrong, quoted', async () => {
    const r = await prove(seed(), (which) =>
      Effect.succeed<SeedAnswer>(which === 'run' ? { kind: 'is_error', message: 'boom' } : taken(false)),
    )
    expect(r).toMatchObject({ proven: false, step: 2 })
    if (!r.proven) expect(wrongText(r)).toContain('{"is_error":true,"message":"boom"}')
  })

  it('a repeats seed whose check cannot tell rows apart fails step 5', async () => {
    const h = shop(['title'])
    const r = await prove(seed({ repeats: 'imprint' }), h.call)
    expect(r).toMatchObject({ proven: false, step: 5, params: { title: 'Dune', imprint: 'Acejxqjxq' } })
    if (!r.proven) expect(wrongText(r)).toContain('filter on $imprint')
  })

  it('a repeats seed whose check tells rows apart passes all five', async () => {
    const h = shop(['title', 'imprint'])
    expect(await prove(seed({ repeats: 'imprint' }), h.call)).toEqual({ proven: true })
    expect(h.calls).toEqual(['taken-if', 'run', 'taken-if', 'taken-if', 'taken-if', 'run', 'taken-if'])
  })

  it('a declared param whose value is empty is changed and proved by step 4, not exempted', async () => {
    let made_ = false
    const calls: Params[] = []
    const r = await Effect.runPromise(
      proveSeed({
        seed: seed(),
        params: { title: '', imprint: '' },
        nonce: 'abc',
        call: (which, p) =>
          Effect.sync(() => {
            calls.push(p)
            if (which === 'run') {
              made_ = true
              return made
            }
            return taken(made_)
          }),
      }),
    )
    expect(r).toMatchObject({ proven: false, step: 4, params: { title: 'abc', imprint: 'abc' } })
    expect(calls).toHaveLength(4)
  })

  it('a seed that declares no param is proved by steps 1 to 3 and says so', async () => {
    const notes: string[] = []
    const h = shop([])
    const r = await Effect.runPromise(
      proveSeed({ seed: seed({ params: {} }), params: {}, nonce: 'n', call: h.call, note: (t) => void notes.push(t) }),
    )
    expect(r).toEqual({ proven: true })
    expect(h.calls).toEqual(['taken-if', 'run', 'taken-if'])
    expect(notes[0]).toContain('steps 4 and 5 were not run')
  })
})

describe('otherValue keeps the form of a value', () => {
  it('gives an empty value letters, so it is still changed', () => expect(otherValue('', 'abc')).toBe('abc'))
  it('adds digits after a digit', () => expect(otherValue('Room 12', 'a1f')).toMatch(/^Room 12\d+$/))
  it('adds letters after a letter, upper case after an upper-case one', () => {
    expect(otherValue('Dune', '9xq')).toBe('Dunejxq')
    expect(otherValue('ISBN', '9xq')).toBe('ISBNJXQ')
  })
  it('adds letters after anything else', () => expect(otherValue('a-b.', 'x')).toBe('a-b.x'))
})
