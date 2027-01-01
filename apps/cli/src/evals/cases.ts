/** The cases of an eval, read from `evals/<eval>/cases/<scenario>/<case>/` (ADR 0133 §3, §5). */
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

import type { Eval } from '@lingtai/evals/define'
import { Effect } from 'effect'

export interface Case<I, E> {
  scenario: string
  case: string
  /** `<scenario>/<case>`. */
  name: string
  input: I
  expected: E
  why: string
  heldOut: boolean
  /** The file of the repository the page was copied from, where it was. */
  from: string | undefined
}

const KEYS = ['input', 'expected', 'why', 'heldOut', 'from']

/** Reads one `case.json`. A refusal names the case, and never a guess. */
export function parseCase<I, E>(
  ev: Pick<Eval<I, E, unknown>, 'parse' | 'scenario'>,
  scenario: string,
  name: string,
  text: string,
): Case<I, E> | { refused: string } {
  const refuse = (why: string) => ({ refused: `${scenario}/${name}：${why}` })
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch (e) {
    return refuse(`case.json 不是 JSON（${e instanceof Error ? e.message : String(e)}）`)
  }
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) return refuse('case.json 要是一个对象')
  const fields = doc as Record<string, unknown>
  const extra = Object.keys(fields).find((k) => !KEYS.includes(k))
  if (extra !== undefined) return refuse(`case.json 没有 "${extra}" 这个字段`)
  const { why, heldOut, from } = fields
  if (typeof why !== 'string' || why.trim() === '') return refuse('"why" 要写一句话')
  if (typeof heldOut !== 'boolean') return refuse('"heldOut" 只能是 true 或 false')
  if (from !== undefined && typeof from !== 'string') return refuse('"from" 是一段文字')
  const read = ev.parse(fields['input'], fields['expected'])
  if ('refused' in read) return refuse(read.refused)
  const belongs = ev.scenario(read.input)
  if (belongs !== scenario) return refuse(`这是 ${belongs} 的题，放错在 ${scenario}/ 里`)
  return { scenario, case: name, name: `${scenario}/${name}`, ...read, why, heldOut, from }
}

export interface Read<I, E> {
  cases: Case<I, E>[]
  /** One line for each case that does not hold to the form. */
  refused: string[]
  /** Every `<scenario>/<case>` folder there is, refused or not. */
  found: string[]
}

/** Every case under `dir`, by name. A form error is returned, never thrown. */
export function readCases<I, E>(
  ev: Pick<Eval<I, E, unknown>, 'parse' | 'scenario'>,
  dir: string,
): Effect.Effect<Read<I, E>, Error> {
  const list = (path: string) =>
    Effect.tryPromise({
      try: () => readdir(path, { withFileTypes: true }),
      catch: (e) => new Error(`读不到题目 ${path}：${e instanceof Error ? e.message : String(e)}`),
    }).pipe(
      Effect.map((all) =>
        all
          .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
          .map((e) => e.name)
          .sort(),
      ),
    )
  return Effect.gen(function* () {
    const out: Read<I, E> = { cases: [], refused: [], found: [] }
    for (const scenario of yield* list(dir)) {
      for (const name of yield* list(join(dir, scenario))) {
        out.found.push(`${scenario}/${name}`)
        const text = yield* Effect.tryPromise({
          try: () => readFile(join(dir, scenario, name, 'case.json'), 'utf8'),
          catch: () => new Error(`读不到 ${scenario}/${name}/case.json`),
        })
        const c = parseCase(ev, scenario, name, text)
        if ('refused' in c) out.refused.push(c.refused)
        else out.cases.push(c)
      }
    }
    return out
  })
}
