/**
 * The seeds of ADR 0132 §12: each directory under `verify.seeds` holds a `SEED.md` whose frontmatter says what
 * the seed is (`name`, `description`, `params`, `needs`, and the two commands `run:` and `taken-if:`) and whose body says,
 * for a person, what the seed makes. Lingtai calls the two commands and reads their one-line JSON answers (#1878); it
 * never reads the body. This is the reader.
 *
 * `parseSeedMd` is pure. `readSeeds` lists the directory behind the `SeedFiles` port, so its tests need no
 * filesystem (0060 §1). A refused seed is reported with its reason and left out of `seeds`; the list is never
 * taken as empty because one read failed.
 */
import { Context, Data, Effect } from 'effect'
import { parse } from 'yaml'

import { PARAM_NAME, paramNameRefusal } from './seed-lint.ts'
import { SEED_NAME } from './seed-name.ts'

export { SEED_NAME }

export type Seed = {
  name: string
  description: string
  /** A param's name (an environment variable, `PARAM_NAME`) to the free text that says what it is; the text is for the agent to read, never validated. */
  params: Record<string, string>
  /** Every optional param, by bare name: each `name?` and each member of a `one-of` (0132 §12). The rest are required. */
  optional: readonly string[]
  /** Each `one-of` group of param names: at most one of a group is set. */
  oneOf: readonly (readonly string[])[]
  /** The seeds whose data must exist first, by name, without duplicates, in the order written (ADR 0132 §12). */
  needs: readonly string[]
  /**
   * `repeats: <param>` (#1875): this kind may exist several times with the same visible attributes, and the param
   * tells one from another. `seed write` tries such a seed twice with that param changed. `null` is a kind that is
   * unique by nature.
   */
  repeats: string | null
  body: string
  dir: string
  /** `run:` — the command that makes the data, answering `{"made": true, "message"}` on its last stdout line. */
  run: string
  /** `taken-if:` — the command that says whether the data is there, answering `{"taken": true|false, "message"}`. */
  takenIf: string
  /** `taken-when:` — what a page shows once the lowest seed ran, checked by a model (#1699); `null` is none. */
  takenWhen: string | null
}

export type RefusedSeed = { dir: string; reason: string }

export type SeedMd = Seed | RefusedSeed

/** Where a seed's directory is listed and read from: a failed call is a refusal of that seed or of the list. */
export class SeedFilesError extends Data.TaggedError('SeedFilesError')<{ readonly message: string }> {}

export class SeedFiles extends Context.Service<
  SeedFiles,
  {
    /** The subdirectories of `dir` (full paths); `null` when `dir` does not exist. */
    readonly list: (dir: string) => Effect.Effect<readonly string[] | null, SeedFilesError>
    /** The text of `file`, or `null` when it is absent. */
    readonly read: (file: string) => Effect.Effect<string | null, SeedFilesError>
  }
>()('@lingtai/verify/SeedFiles') {}

const baseName = (dir: string): string => dir.replace(/\/+$/, '').split('/').pop() ?? ''

const FRONTMATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n([\s\S]*))?$/

/** One `SEED.md`, read: the seed, or why not. `dir` is the seed's directory. */
export function parseSeedMd(dir: string, text: string): SeedMd {
  const refuse = (reason: string): RefusedSeed => ({ dir, reason })
  const fenced = FRONTMATTER.exec(text.replace(/^﻿/, ''))
  if (!fenced) return refuse('SEED.md has no frontmatter: it opens with a --- line, and a second --- closes it')
  let front: unknown
  try {
    front = parse(fenced[1]!)
  } catch (e) {
    return refuse(`the frontmatter is not valid YAML: ${(e as Error).message}`)
  }
  if (typeof front !== 'object' || front === null || Array.isArray(front)) {
    return refuse('the frontmatter is not a map of name, description and params')
  }
  const map = front as Record<string, unknown>
  const name = map['name']
  if (typeof name !== 'string' || name.trim() === '') return refuse('the frontmatter has no name')
  const description = map['description']
  if (typeof description !== 'string' || description.trim() === '') {
    return refuse('the frontmatter has no description')
  }
  const directory = baseName(dir)
  if (name !== directory) return refuse(`name "${name}" is not the directory's name "${directory}"`)
  if (!SEED_NAME.test(name)) {
    return refuse(`name "${name}" is not a seed name: letters, digits, "_" and "-", starting with a letter or digit`)
  }
  const params: Record<string, string> = {}
  const optional: string[] = []
  const declared = map['params']
  if (declared !== undefined && declared !== null) {
    if (typeof declared !== 'object' || Array.isArray(declared)) {
      return refuse('params is not a map from a param name to what it is')
    }
    for (const [written, value] of Object.entries(declared)) {
      const key = written.endsWith('?') ? written.slice(0, -1) : written
      if (!PARAM_NAME.test(key)) return refuse(paramNameRefusal(written))
      if (Object.hasOwn(params, key)) {
        return refuse(
          `params declares "${key}" twice, as "${key}" and "${key}?": write it once, with or without the "?"`,
        )
      }
      if (written !== key) optional.push(key)
      if (typeof value === 'object' && value !== null) {
        return refuse(`params.${key} is a ${Array.isArray(value) ? 'list' : 'map'}: write it as one line of text`)
      }
      params[key] = String(value)
    }
  }
  const oneOf: string[][] = []
  const grouped = map['one-of']
  if (grouped !== undefined && grouped !== null) {
    const lists: unknown[] =
      Array.isArray(grouped) && grouped.length > 0 && grouped.every((g) => Array.isArray(g)) ? grouped : [grouped]
    const seen = new Set<string>()
    for (const list of lists) {
      if (!Array.isArray(list) || list.length < 2) {
        return refuse('one-of is not a list of at least two param names: write one-of: [until, red]')
      }
      for (const member of list) {
        if (typeof member !== 'string')
          return refuse(`one-of names ${JSON.stringify(member)}, which is not a param name`)
        if (!Object.hasOwn(params, member)) {
          return refuse(
            `one-of names "${member}", which is not a declared param: declare it under params, or remove it`,
          )
        }
        if (seen.has(member)) {
          return refuse(`one-of names "${member}" more than once: a param belongs to one group, once`)
        }
        seen.add(member)
        if (!optional.includes(member)) optional.push(member)
      }
      oneOf.push(list as string[])
    }
  }
  const needs: string[] = []
  const wanted = map['needs']
  if (wanted !== undefined) {
    if (!Array.isArray(wanted) || !wanted.every((n) => typeof n === 'string' && SEED_NAME.test(n))) {
      return refuse('needs is not a list of seed names: write needs: [project]')
    }
    for (const n of wanted as string[]) if (!needs.includes(n)) needs.push(n)
  }
  const body = fenced[2] ?? ''
  const answers = {
    run: '{"made": true, "message": …}',
    'taken-if': '{"taken": true|false, "message": …}',
  }
  const command = (key: 'run' | 'taken-if'): string | RefusedSeed => {
    const value = map[key]
    if (value !== undefined && value !== null && typeof value !== 'string') {
      return refuse(
        `${key}: is not a command: YAML read ${JSON.stringify(value)} as ${Array.isArray(value) ? 'a list' : typeof value}, so write it as text — quote it if it is a bare word such as true`,
      )
    }
    if (typeof value !== 'string' || value.trim() === '') {
      return refuse(
        `the frontmatter has no ${key}: — write ${key}: <the command that ${key === 'run' ? 'makes the data' : 'says whether it is there'}>, answering ${answers[key]} on its last stdout line`,
      )
    }
    return value.trim()
  }
  const run = command('run')
  if (typeof run !== 'string') return run
  const takenIf = command('taken-if')
  if (typeof takenIf !== 'string') return takenIf
  let takenWhen: string | null = null
  const when = map['taken-when']
  if (when !== undefined && when !== null) {
    if (typeof when !== 'string' || when.trim() === '') {
      return refuse('taken-when is not a sentence: write taken-when: <what a page shows once the data exists>')
    }
    takenWhen = when.trim()
  }
  const last = body
    .split(/\r?\n/)
    .findLast((l) => l.trim() !== '')
    ?.trim()
  if (last !== undefined && /^taken-(if|when):/.test(last)) {
    return refuse(
      `the body ends in "${last}": a check is read from the frontmatter now — move it there as ${last.startsWith('taken-if') ? 'taken-if: <a command answering {"taken": true|false, "message": …}>' : 'taken-when: <what a page shows>'}, and say in the body what the seed makes`,
    )
  }
  let repeats: string | null = null
  const repeated = map['repeats']
  if (repeated !== undefined && repeated !== null) {
    if (typeof repeated !== 'string' || repeated.trim() === '') {
      return refuse('repeats is not a param name: write repeats: imprint, the param that tells one row from another')
    }
    if (!Object.hasOwn(params, repeated)) {
      return refuse(
        `repeats names "${repeated}", which is not a declared param: declare it under params, or remove repeats`,
      )
    }
    if (optional.includes(repeated)) {
      return refuse(
        `repeats names "${repeated}", which is optional: an empty value cannot tell two rows apart, so make it a required param (no "?", not in a one-of)`,
      )
    }
    repeats = repeated
  }
  return { name, description, params, optional, oneOf, needs, repeats, body, dir, run, takenIf, takenWhen }
}

/**
 * Every seed under `root`, and every refused one. A missing `root` is no seeds; a directory with no `SEED.md` is
 * a helper folder and is skipped without a word. A `list` of `root` that fails fails the read — an empty answer
 * there would be the list taken as empty.
 */
export const readSeeds = (
  root: string,
): Effect.Effect<{ seeds: Seed[]; refused: RefusedSeed[] }, SeedFilesError, SeedFiles> =>
  Effect.gen(function* () {
    const files = yield* SeedFiles
    const dirs = yield* files.list(root)
    const seeds: Seed[] = []
    const refused: RefusedSeed[] = []
    for (const dir of [...(dirs ?? [])].sort()) {
      const read = yield* files.read(`${dir.replace(/\/+$/, '')}/SEED.md`).pipe(
        Effect.map((text) => ({ text })),
        Effect.catch((e) => Effect.succeed({ failed: e.message })),
      )
      if ('failed' in read) {
        refused.push({ dir, reason: `SEED.md could not be read: ${read.failed}` })
        continue
      }
      if (read.text === null) continue
      const parsed = parseSeedMd(dir, read.text)
      if ('reason' in parsed) refused.push(parsed)
      else seeds.push(parsed)
    }
    return checkNeeds(seeds, refused)
  })

/** The shortest cycle through `start` along `needs` among `members`, as `a → b → a`; `null` when there is none. */
const cycleThrough = (start: string, members: ReadonlyMap<string, Seed>): string | null => {
  const came = new Map<string, string[]>([[start, [start]]])
  const queue = [start]
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i]!
    for (const n of members.get(at)!.needs) {
      if (!members.has(n)) continue
      if (n === start) return [...came.get(at)!, start].join(' → ')
      if (!came.has(n)) {
        came.set(n, [...came.get(at)!, n])
        queue.push(n)
      }
    }
  }
  return null
}

/** The strongly connected components of the graph of `needs` among `seeds` (Tarjan), each in no particular order. */
const components = (seeds: ReadonlyMap<string, Seed>): string[][] => {
  const index = new Map<string, number>()
  const low = new Map<string, number>()
  const stack: string[] = []
  const on = new Set<string>()
  const found: string[][] = []
  let next = 0
  const visit = (v: string): void => {
    index.set(v, next)
    low.set(v, next)
    next++
    stack.push(v)
    on.add(v)
    for (const w of seeds.get(v)!.needs) {
      if (!seeds.has(w)) continue
      if (!index.has(w)) {
        visit(w)
        low.set(v, Math.min(low.get(v)!, low.get(w)!))
      } else if (on.has(w)) low.set(v, Math.min(low.get(v)!, index.get(w)!))
    }
    if (low.get(v) === index.get(v)) {
      const group: string[] = []
      let w: string
      do {
        w = stack.pop()!
        on.delete(w)
        group.push(w)
      } while (w !== v)
      found.push(group)
    }
  }
  for (const v of seeds.keys()) if (!index.has(v)) visit(v)
  return found
}

/**
 * The checks across seeds, once every `SEED.md` is parsed (ADR 0132 §12). One reason per seed, in a fixed order so
 * the order of reading cannot change it: a cycle refuses every member first; then each seed's `needs` in the order
 * written, the first that fails giving the reason (no such seed, a refused seed),
 * a needed seed that carries `taken-when:` is a reason too (only the lowest seed's is checked, so a parent's would be dropped silently), recomputed until nothing changes, since a refusal cascades and a seed's reason follows its needed seed's refusal. A refused seed is known by its directory's name. The
 * result is in `dir` order.
 */
export const checkNeeds = (
  seeds: readonly Seed[],
  refused: readonly RefusedSeed[],
): { seeds: Seed[]; refused: RefusedSeed[] } => {
  const byName = new Map(seeds.map((s) => [s.name, s]))
  const reasons = new Map<string, string>()
  for (const group of components(byName)) {
    if (group.length === 1 && !byName.get(group[0]!)!.needs.includes(group[0]!)) continue
    const members = new Map(group.map((n) => [n, byName.get(n)!]))
    for (const n of group) reasons.set(n, `its needs form a cycle: ${cycleThrough(n, members)}`)
  }
  const refusedBy = new Map(refused.map((r) => [baseName(r.dir), r.reason]))
  const fixed = new Map(reasons)
  for (let changed = true; changed;) {
    changed = false
    const before = new Map(reasons)
    for (const s of seeds) {
      if (fixed.has(s.name)) continue
      let reason: string | null = null
      for (const n of s.needs) {
        const needed = byName.get(n)
        const why = needed === undefined ? refusedBy.get(n) : before.get(n)
        reason =
          why !== undefined
            ? `needs "${n}", which is refused: ${why}`
            : needed === undefined
              ? `needs names "${n}", which is no seed under verify.seeds`
              : needed.takenWhen !== null
                ? `needs "${n}", which carries taken-when:, and taken-when: belongs to the lowest seed alone: a parent's would never be checked`
                : null
        if (reason !== null) break
      }
      if ((reason ?? undefined) !== reasons.get(s.name)) {
        if (reason === null) reasons.delete(s.name)
        else reasons.set(s.name, reason)
        changed = true
      }
    }
  }
  const all = [
    ...seeds.map((s) => (reasons.has(s.name) ? { dir: s.dir, reason: reasons.get(s.name)! } : s)),
    ...refused,
  ].sort((a, b) => (a.dir < b.dir ? -1 : a.dir > b.dir ? 1 : 0))
  return {
    seeds: all.filter((x): x is Seed => 'name' in x),
    refused: all.filter((x): x is RefusedSeed => !('name' in x)),
  }
}
