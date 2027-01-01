/** The cases of an eval, read from `evals/<eval>/cases/<scenario>/<case>/` (ADR 0133 §3, §5). */
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'

import { Effect } from 'effect'

import { type Eval, sha } from '../../../../evals/define.ts'

export interface Case<I, E> {
  /** `<scenario>/<case>`. */
  name: string
  input: I
  expected: E
  why: string
  heldOut: boolean
  hash: string
}

const KEYS = ['input', 'expected', 'why', 'heldOut', 'from']

/** Reads one `case.json`. A refusal names the case, and never a guess. `files` are the case's other files. */
export function parseCase<I, E>(
  ev: Pick<Eval<I, E, unknown>, 'parse' | 'scenario'>,
  name: string,
  text: string,
  files: readonly Uint8Array[],
): Case<I, E> | { refused: string } {
  const refuse = (why: string) => ({ refused: `${name}：${why}` })
  let doc: Record<string, unknown>
  try {
    doc = JSON.parse(text) as Record<string, unknown>
  } catch (e) {
    return refuse(`case.json 不是 JSON（${e instanceof Error ? e.message : String(e)}）`)
  }
  if (typeof doc !== 'object' || doc === null || Array.isArray(doc)) return refuse('case.json 要是一个对象')
  const extra = Object.keys(doc).find((k) => !KEYS.includes(k))
  if (extra !== undefined) return refuse(`case.json 没有 "${extra}" 这个字段`)
  const { why, heldOut, from } = doc
  if (typeof why !== 'string' || why.trim() === '') return refuse('"why" 要写一句话')
  if (typeof heldOut !== 'boolean') return refuse('"heldOut" 只能是 true 或 false')
  if (from !== undefined && typeof from !== 'string') return refuse('"from" 是一段文字')
  const read = ev.parse(doc['input'], doc['expected'])
  if ('refused' in read) return refuse(read.refused)
  const scenario = ev.scenario(read.input)
  const folder = name.split('/')[0]!
  if (scenario !== folder) return refuse(`这是 ${scenario} 的题，放错在 ${folder}/ 里`)
  return {
    name,
    ...read,
    why,
    heldOut,
    // Of what was read, so that the layout of the file and the note to people are no part of the question.
    hash: sha(JSON.stringify(read), ...files),
  }
}

/** Every case under `dir`, by name. */
export function readCases<I, E>(
  ev: Pick<Eval<I, E, unknown>, 'parse' | 'scenario'>,
  dir: string,
): Effect.Effect<{ cases: Case<I, E>[]; refused: string[] }, Error> {
  const list = (path: string, folders: boolean) =>
    Effect.tryPromise({
      try: () => readdir(path, { withFileTypes: true }),
      catch: (e) => new Error(`读不到题目 ${path}：${e instanceof Error ? e.message : String(e)}`),
    }).pipe(
      Effect.map((all) =>
        all
          .filter((e) => e.isDirectory() === folders && !e.name.startsWith('.'))
          .map((e) => e.name)
          .sort(),
      ),
    )
  const read = (path: string) =>
    Effect.tryPromise({ try: () => readFile(path), catch: () => new Error(`读不到 ${path}`) })
  return Effect.gen(function* () {
    const cases: Case<I, E>[] = []
    const refused: string[] = []
    for (const scenario of yield* list(dir, true)) {
      for (const name of yield* list(join(dir, scenario), true)) {
        const at = join(dir, scenario, name)
        const text = (yield* read(join(at, 'case.json'))).toString('utf8')
        const others = (yield* list(at, false)).filter((f) => f !== 'case.json')
        const files = yield* Effect.forEach(others, (f) => read(join(at, f)))
        const c = parseCase(ev, `${scenario}/${name}`, text, files)
        if ('refused' in c) refused.push(c.refused)
        else cases.push(c)
      }
    }
    return { cases, refused }
  })
}
