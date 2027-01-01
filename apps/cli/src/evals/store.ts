/** Where runs are kept (ADR 0133 §9): full ones in the repository, parts under `LINGTAI_HOME`. And the git of `--adopt`. */
import { execFile } from 'node:child_process'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { promisify } from 'node:util'

import { Effect } from 'effect'

import type { Live, RunResult } from '../../../../evals/define.ts'

const said = (e: unknown) => new Error(e instanceof Error ? e.message : String(e))
const io = <A>(f: () => Promise<A>): Effect.Effect<A, Error> => Effect.tryPromise({ try: () => f(), catch: said })

export type Git = (args: readonly string[]) => Effect.Effect<string, Error>

export const gitIn =
  (root: string): Git =>
  (args) =>
    Effect.tryPromise({
      try: () => promisify(execFile)('git', ['-C', root, ...args]).then((r) => r.stdout.trimEnd()),
      // A refused commit says why on stderr, and the message alone is the command.
      catch: (e) => new Error(((e as { stderr?: string }).stderr ?? '').trim() || said(e).message),
    })

export const write = (path: string, text: string): Effect.Effect<void, Error> =>
  io(() => mkdir(dirname(path), { recursive: true }).then(() => writeFile(path, text)))

/** Makes a run's own folder, and fails where it is there: two runs in one minute never share one. */
export const mkdirNew = (path: string): Effect.Effect<void, Error> =>
  io(() =>
    mkdir(dirname(path), { recursive: true })
      .then(() => mkdir(path))
      .then(() => undefined),
  )

const names = (path: string) => io(() => readdir(path)).pipe(Effect.orElseSucceed((): string[] => []))

/** Null where the file is not there. A file that is there and cannot be read is an error, and never a guess. */
const json = <T>(path: string): Effect.Effect<T | null, Error> =>
  io(() =>
    readFile(path, 'utf8').catch((e: NodeJS.ErrnoException) => (e.code === 'ENOENT' ? null : Promise.reject(e))),
  ).pipe(
    Effect.flatMap((text) =>
      text === null
        ? Effect.succeed(null)
        : Effect.try({ try: () => JSON.parse(text) as T, catch: (e) => new Error(`${path}：${said(e).message}`) }),
    ),
  )

const result = (path: string): Effect.Effect<RunResult | null, Error> =>
  json<RunResult>(path).pipe(
    Effect.flatMap((r) =>
      r === null || r.format === 1
        ? Effect.succeed(r)
        : Effect.fail(new Error(`${path} 是第 ${String(r.format)} 版格式，这里只认识第 1 版`)),
    ),
  )

/** One eval's saved runs. `dir` is `evals/<eval>`, `local` is `LINGTAI_HOME/evals/<eval>`. */
export const store = (dir: string, local: string) => {
  const results = join(dir, 'results')
  const live = join(dir, 'live.json')
  const inRepository = (run: string) => result(join(results, `${run}.json`))
  const here = (run: string) => result(join(local, run, 'result.json'))
  return {
    results,
    live,
    local,
    readLive: json<Live>(live),
    inRepository,
    any: (run: string) => inRepository(run).pipe(Effect.flatMap((r) => (r === null ? here(run) : Effect.succeed(r)))),
    /** Every full run in the repository, oldest first. The two `.md` from before this form have no data and are not in it. */
    full: names(results).pipe(
      Effect.flatMap((all) =>
        Effect.forEach(all.filter((f) => f.endsWith('.json')).sort(), (f) => result(join(results, f))),
      ),
      Effect.map((all) => all.filter((r) => r !== null)),
    ),
    /** Every run there is, by name, oldest first. */
    runs: Effect.all([names(results), names(local)]).pipe(
      Effect.map(([a, b]) =>
        [...new Set([...a.filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)), ...b])].sort(),
      ),
    ),
  }
}
export type Store = ReturnType<typeof store>

/** What is not committed, `results/` and `live.json` of every eval apart. File by file: a new folder is else one line. */
export const uncommitted = (git: Git): Effect.Effect<string[], Error> =>
  git([
    'status',
    '--porcelain',
    '--untracked-files=all',
    '--',
    '.',
    ':(exclude,glob)evals/*/results/**',
    ':(exclude,glob)evals/*/live.json',
  ]).pipe(Effect.map((out) => out.split('\n').filter((l) => l !== '')))

/** Whether `live.json` ever named a run, as git has it. */
export const everAdopted = (git: Git, live: string, run: string): Effect.Effect<boolean, Error> =>
  git(['log', '-1', '--format=%h', '-S', `"run": "${run}"`, '--', live]).pipe(Effect.map((out) => out !== ''))

/** Commits `live.json` and the results, and nothing else that is staged or changed. False: there was nothing to commit. */
export const commitAdoption = (git: Git, s: Store, message: string): Effect.Effect<boolean, Error> =>
  Effect.gen(function* () {
    const paths = [s.live, s.results]
    if ((yield* git(['status', '--porcelain', '--', ...paths])) === '') return false
    yield* git(['add', '--', ...paths])
    yield* git(['commit', '--quiet', '-m', message, '--', ...paths])
    return true
  })
