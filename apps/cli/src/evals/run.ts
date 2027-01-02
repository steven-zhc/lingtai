import { execFile } from 'node:child_process'
import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
/**
 * `pnpm evals [<eval>[/<scenario>[/<case>]]] [--dry] [--model <name>]` (#1995, #2011, #2013, ADR 0133): a
 * developer's entry, never a `lingtai` command and never reached from `entry.ts`. An eval is any `evals/<name>/` that
 * has an `entry.ts`. `--dry` opens each case's page in a real browser and runs its step through the production runner
 * with a model that answers as the case's expected result says, so every case must grade right.
 *
 * Nothing is written by `--dry`: the command prints and sets the exit code. It starts only under `import.meta.main`, so
 * a test can import `evalsMain` and run it with a fake browser and a fake server.
 */
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { homedir } from 'node:os'
import { dirname, join, normalize, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

import { type Runtime, createClaudeCodeRuntime, createRuntime } from '@lingtai/agent'
import { runnableEnv } from '@lingtai/agent-env'
import { stateDir } from '@lingtai/env'
import { coloured } from '@lingtai/env/colour'
import {
  type Decision,
  type LiveRead,
  type Present,
  RULES,
  type Was,
  adoptRefusal,
  compare,
  decide,
  needsConfirming,
  needsHistory,
} from '@lingtai/evals/adopt'
import { type Call, type Eval, Fault, type Grader, type Item } from '@lingtai/evals/define'
import { type CaseFeedback } from '@lingtai/evals/feedback'
import { SUMMARY_MODEL, factsOf, readSummary, summaryAsk } from '@lingtai/evals/summary'
import { type Browser, type Model, type ModelAnswer } from '@lingtai/verify'
import { chromiumInstalled, chromiumRefusal, launchBrowser, loadPlaywright } from '@lingtai/verify/playwright'
import { Cause, Effect, type Scope } from 'effect'

import { chatDir, prepare } from '../discuss.ts'
import { type Spinner, oraSpinner } from '../steps.ts'
import { runtimeModel } from '../verify.ts'
import {
  CAP_USD,
  FEEDBACK_ASIDE_USD,
  STOPPED,
  SUMMARY_ASIDE_USD,
  type RunState,
  type StoppedKind,
  newLedger,
  recorded,
  stop,
} from './ask.ts'
import { type Case, type Read, readCases } from './cases.ts'
import { type WrongCase, feedbackOf } from './feedback.ts'
import {
  type CasesFacts,
  type InUseFacts,
  type LastFacts,
  type ListEntry,
  type Measured,
  hasProblem,
  latestFull,
  listLines,
} from './list.ts'
import { ADVICE_WORD, reportOf } from './report.ts'
import {
  type CaseFile,
  type Advice,
  type Earlier,
  type CaseRecord,
  type NotRun,
  type RunRecord,
  type RunResult,
  caseHashOf,
  earlierOf,
  findRun,
  hashOf,
  MODEL_NAME,
  promptHashOf,
  readLive,
  readResult,
  RUN_NAME,
  resultOf,
  runIdOf,
  save,
  saveFull,
  scrubber,
  sealed,
} from './store.ts'
import {
  before,
  examMoving,
  examPlain,
  after,
  finishedLine,
  freeCheckMoving,
  freeCheckPlain,
  summaryPlain,
} from './terminal.ts'

/** An eval as the runner holds it: what it reads and gives is its own, so the runner sees `unknown`. */
export type AnyEval = Eval<unknown, unknown, unknown>
export type AnyGrader = Grader<unknown, unknown, unknown>
export interface Loaded {
  name: string
  ev: AnyEval
  grader: AnyGrader
}

/** Whether `<dir>/<name>/entry.ts` is there: only a file that is not there is absent; a read that fails is an error. */
const hasEntry = (dir: string, name: string): Effect.Effect<boolean, Error> =>
  Effect.tryPromise({
    try: () => stat(join(dir, name, 'entry.ts')),
    catch: (e) => e as NodeJS.ErrnoException,
  }).pipe(
    Effect.as(true),
    Effect.catch((e) =>
      e.code === 'ENOENT' || e.code === 'ENOTDIR'
        ? Effect.succeed(false)
        : Effect.fail(new Error(`读不到 ${join(dir, name, 'entry.ts')}：${e.message}`)),
    ),
  )

/** The evals there are: each folder of `evalsDir` that has an `entry.ts`, by name. */
export const listEvals = (evalsDir: string): Effect.Effect<string[], Error> =>
  Effect.tryPromise({
    try: () => readdir(evalsDir, { withFileTypes: true }),
    catch: (e) => new Error(`读不到 ${evalsDir}：${e instanceof Error ? e.message : String(e)}`),
  }).pipe(
    Effect.flatMap((all) =>
      Effect.forEach(
        all.filter((e) => e.isDirectory()).map((e) => e.name),
        (name) => hasEntry(evalsDir, name).pipe(Effect.map((has) => (has ? [name] : []))),
      ),
    ),
    Effect.map((found) => found.flat().sort()),
  )

/** One eval's `entry.ts` and `grader.ts`, each by its default export. */
export const loadEval = (evalsDir: string, name: string): Effect.Effect<Loaded, Error> => {
  const open = (file: string) =>
    Effect.tryPromise({
      try: () => import(pathToFileURL(join(evalsDir, name, file)).href) as Promise<{ default?: unknown }>,
      catch: (e) => new Error(`读不了 ${name}/${file}：${e instanceof Error ? e.message : String(e)}`),
    }).pipe(
      Effect.flatMap((m) =>
        m.default === undefined ? Effect.fail(new Error(`${name}/${file} 没有 default`)) : Effect.succeed(m.default),
      ),
    )
  return Effect.all([open('entry.ts'), open('grader.ts')]).pipe(
    Effect.map(([ev, grader]) => ({ name, ev: ev as AnyEval, grader: grader as AnyGrader })),
  )
}

export interface EvalsDeps {
  /** The repository's `evals/` directory: each eval's `cases/` is served from it. */
  evalsDir: string
  /** The evals there are; absent, the folders of `evalsDir` that have an `entry.ts`. */
  list?: () => Effect.Effect<string[], Error>
  /** One eval; absent, its `entry.ts` and `grader.ts` imported from `evalsDir`. */
  load?: (name: string) => Effect.Effect<Loaded, Error>
  /** One eval's cases; absent, read from `<evalsDir>/<name>/cases`. */
  read?: (loaded: Loaded) => Effect.Effect<Read<unknown, unknown>, Error>
  launch: () => Effect.Effect<Browser, { message: string }, Scope.Scope>
  /** Serves a directory and answers the origin. */
  serve: (dir: string) => Effect.Effect<string, never, Scope.Scope>
  out: (line: string) => void
  /** Ctrl+C. A fault stops its own case through a signal of the case's own, never through this one. */
  signal: AbortSignal
  /** Whether Chromium is installed. Without it the command refuses: it never downloads one. */
  installed: () => Effect.Effect<boolean>
  /** What a real run needs, and what `--list` reads (git, `results/`); absent, only `--dry` runs. */
  real?: RealDeps
  /**
   * The moving line of a paid run's three waits (#2025). Absent, nothing moves and the plain lines are all there is;
   * only the executable entry fills it, where stdout is an interactive terminal outside CI (`movingLineAllowed`).
   */
  spinner?: () => Spinner
}

/** The one place a wait's line is begun, moved and ended, so that no two waits overlap. */
export interface Progress {
  /** Says the plain line and, where there is a factory, starts a moving one. A second `begin` before `end` is a bug. */
  begin(plain: string, moving: string): void
  set(moving: string): void
  /** Idempotent: clears an active line and forgets it. */
  end(): void
}

function progressOf(deps: Pick<EvalsDeps, 'out' | 'spinner'>): Progress {
  let active: Spinner | null = null
  return {
    begin(plain, moving) {
      if (active !== null) throw new Error('a wait began while another was moving')
      deps.out(plain)
      if (deps.spinner !== undefined) {
        active = deps.spinner()
        active.start(moving)
      }
    },
    set(moving) {
      active?.message(moving)
    },
    end() {
      const was = active
      active = null
      was?.clear()
    },
  }
}

/** Whether a moving line may be drawn: a terminal that shows colour, outside CI (`coloured` does not read `CI`). */
export const movingLineAllowed = (o: { tty: boolean; coloured: boolean; ci: boolean }): boolean =>
  o.tty && o.coloured && !o.ci

/** A spinner factory that remembers which spinner is moving, so the second Ctrl+C can clear it before exiting. */
export function tracked(make: () => Spinner): { factory: () => Spinner; clearActive: () => void } {
  let active: Spinner | null = null
  return {
    factory: () => {
      const inner = make()
      const mine: Spinner = {
        start(message) {
          active = mine
          inner.start(message)
        },
        message: (message) => inner.message(message),
        clear() {
          if (active === mine) active = null
          inner.clear()
        },
      }
      return mine
    },
    clearActive: () => {
      const was = active
      active = null
      was?.clear()
    },
  }
}

/** The second Ctrl+C: `process.exit` runs no finalizer, so the moving line is cleared first. */
export const secondPress = (o: { clear: () => void; exit: (code: number) => void }): void => {
  o.clear()
  o.exit(130)
}

/** What the real run needs beyond the dry one; all of it is handed in, so a test points it at fakes. */
export interface RealDeps {
  now: () => Date
  /** The first nine digits of `HEAD` in the repository at `cwd`; a failure refuses a full run and is `unknown` in a part. */
  head: (cwd: string) => Effect.Effect<string, Error>
  /** The repository's `evals/` directory: a case's own files are read from `<eval>/cases/`. */
  evalsDir: string
  /** `LINGTAI_HOME`: a run goes to `<home>/evals/<eval>/<run>/`, each answer to `<scenario>/<case>/<n>/` under it. */
  home: string
  /** The person's home directory, which no saved file may name. */
  userHome: string
  /**
   * What is changed and not committed in the repository at `cwd`, one line per file, untracked ones one by one; what is
   * under `evals/*\/results/` and `evals/*\/live.json` is not counted. A failure refuses a full run.
   */
  dirty: (cwd: string) => Effect.Effect<string[], Error>
  /**
   * The text of `evals/<eval>/live.json` in the commit `HEAD` of the repository at `cwd`, or null where HEAD has none.
   * Never the working tree's file: a run is compared with the version that is in use, not with an edit.
   */
  liveAtHead: (cwd: string, evalName: string) => Effect.Effect<string | null, Error>
  /**
   * Whether any commit in the history of `evals/<eval>/live.json` held a `live.json` that names `run` (#2017): read
   * from each commit's text, never searched for, so how a person formatted the file does not matter. A failed read fails.
   */
  liveEverNamed: (cwd: string, evalName: string, run: string) => Effect.Effect<boolean, Error>
  /**
   * Makes `--adopt`'s commit: runs `apply` (which writes or removes this eval's `live.json`) and commits this eval's
   * `live.json` and `results/` and no other path, all under one lock so that another `--adopt` cannot change the file
   * between the write and the commit. `nothing` where they hold no change against HEAD. A failure carries git's own
   * reason, and the files stay where they are.
   */
  commitAdoption: (
    cwd: string,
    evalName: string,
    subject: string,
    apply: Effect.Effect<void, Error>,
  ) => Effect.Effect<'committed' | 'nothing', Error>
  fs: {
    /** `mkdir -p`. */
    mkdirp: (path: string) => Effect.Effect<void, Error>
    /** A `mkdir` that fails where the folder exists. */
    mkdirNew: (path: string) => Effect.Effect<void, Error>
    write: (path: string, text: string) => Effect.Effect<void, Error>
    /** Removes a file; a file that is not there is removed already. */
    remove: (path: string) => Effect.Effect<void, Error>
    /** A `write` that fails where the file exists: a result in the repository is never changed or deleted. */
    writeNew: (path: string, text: string) => Effect.Effect<void, Error>
    exists: (path: string) => Effect.Effect<boolean, Error>
    /** The `.json` files of a folder, by name; none where the folder is not there. */
    results: (dir: string) => Effect.Effect<CaseFile[], Error>
    /** Each saved run under `dir` (`<home>/evals/<eval>`): its `result.json`, named `<run>.json`. None where there is none. */
    runs: (dir: string) => Effect.Effect<CaseFile[], Error>
    /** A case's folder, the files other than `case.json`. */
    files: (dir: string) => Effect.Effect<CaseFile[], Error>
  }
  /** The production model port; built once per command. */
  makeModel: () => Effect.Effect<Model, { message: string }, Scope.Scope>
  /** The summary's own port (#2016), with a launch of its own; absent, the summary cannot be started. */
  makeSummaryModel?: () => Effect.Effect<Model, { message: string }, Scope.Scope>
  /** The feedback's own port (#2037), with a launch and a $0.10 limit for a call of its own; absent, it cannot be started. */
  makeFeedbackModel?: () => Effect.Effect<Model, { message: string }, Scope.Scope>
}

/** One flag of the command: the usage text and the check of the arguments are both made from these rows. */
interface FlagRow {
  flag: string
  /** What the flag takes after it, or null where it takes nothing. */
  takes: string | null
  /** The flags that cannot be given with this one. */
  excludes: readonly string[]
  /** Its line in the usage text. */
  usage: string
  /** Whether the value may be left out: it is taken only where it is `none` or a run's name. */
  optional?: boolean
}

export const FLAGS: readonly FlagRow[] = [
  {
    flag: '--full',
    takes: null,
    excludes: ['--dry', '--against'],
    usage: '付费跑这个 eval 的所有题（包括 heldOut 的），要提交了的代码；结果写进仓库的 results/',
  },
  {
    flag: '--dry',
    takes: null,
    excludes: ['--model'],
    usage: '不调用模型，按标准答案答，检查题目本身；不写名字就检查所有的 eval',
  },
  {
    flag: '--against',
    takes: '<run>',
    excludes: ['--full', '--dry', '--model'],
    usage: '不调用模型：把最新的结果和这一次（比如 2027-01-05-0930）比，只打印，不写文件',
  },
  {
    flag: '--adopt',
    takes: '[<run>|none]',
    optional: true,
    excludes: ['--full', '--dry', '--against', '--model'],
    usage: '不调用模型：把这一次的结果记成在用的版本（写 evals/<eval>/live.json 并提交）；写 none 就删掉它',
  },
  {
    flag: '--list',
    takes: null,
    excludes: ['--full', '--dry', '--against', '--adopt', '--model'],
    usage: '不调用模型，不开浏览器：每个 eval 测的是什么，在用的是哪一次，提示词或模型有没有变',
  },
  { flag: '--model', takes: '<name>', excludes: ['--dry'], usage: '付费跑时换一个模型（名字要以 claude- 开头）' },
]

export const USAGE = [
  '用法：pnpm evals [<eval>[/<场景>[/<题>]]] [flags]',
  '  pnpm evals --list                列出所有的 eval：测什么，在用哪一次，有没有变',
  '  pnpm evals --dry                 检查所有的 eval',
  '  pnpm evals --dry layout/align    检查 layout 的 align 场景',
  '  pnpm evals layout                付费跑 layout 的所有普通题',
  '  pnpm evals layout --full         付费跑 layout 的全部题目，存进 evals/layout/results/',
  '  pnpm evals layout --against <run>  不调用模型，把最新的结果和 <run> 比',
  '  pnpm evals layout --adopt [<run>]  采用这一次（不写就是最新考完的一次）；--adopt none 是不采用任何一次',
  '  pnpm evals layout/align          付费跑 layout 的 align 场景（也可以写到一道题）',
  'flags:',
  ...FLAGS.map((f) => `  ${(f.takes === null ? f.flag : `${f.flag} ${f.takes}`).padEnd(18)} ${f.usage}`),
].join('\n')

interface Parsed {
  names: string[]
  dry: boolean
  full: boolean
  model: string | undefined
  against: string | undefined
  /** `true` where `--adopt` names no run. */
  adopt: string | true | undefined
  list: boolean
  refused: string | null
}

/** What the checks made again inside the lock found: HEAD is not what `--adopt` first saw. */
class AdoptStale extends Error {}

function parseArgs(args: readonly string[]): Parsed {
  const names: string[] = []
  const given = new Map<string, string | true>()
  let refused: string | null = null
  for (let i = 0; i < args.length && refused === null; i++) {
    const a = args[i]!
    if (!a.startsWith('--')) {
      names.push(a)
      continue
    }
    const row = FLAGS.find((f) => f.flag === a)
    if (row === undefined) refused = `没有 ${a} 这个 flag`
    else if (row.takes === null) given.set(a, true)
    else if (row.optional === true) {
      const v = args[i + 1]
      if (v !== undefined && (v === 'none' || RUN_NAME.test(v))) {
        given.set(a, v)
        i += 1
      } else given.set(a, true)
    } else {
      const v = args[++i]
      if (v === undefined || v.startsWith('--')) refused = `${a} 后面要写 ${row.takes}`
      else given.set(a, v)
    }
  }
  for (const row of FLAGS) {
    const clash = row.excludes.find((x) => given.has(row.flag) && given.has(x))
    if (refused === null && clash !== undefined) refused = `${row.flag} 和 ${clash} 不能一起用`
  }
  if (refused === null && names.length > 1) refused = `只能写一个名字，收到了 ${names.length} 个：${names.join(' ')}`
  const model = given.get('--model')
  const against = given.get('--against')
  return {
    adopt: given.get('--adopt'),
    list: given.has('--list'),
    against: typeof against === 'string' ? against : undefined,
    names,
    dry: given.has('--dry'),
    full: given.has('--full'),
    model: typeof model === 'string' ? model : undefined,
    refused,
  }
}

/** What a run of one case came to: its grade, or the fault that stops the run. */
export type CaseResult =
  | {
      case: Case<unknown, unknown>
      items: readonly Item[]
      right: boolean
      /** The first answer, as the eval read it. */
      output: unknown
      recovered: boolean | null
      secondFault: string | null
    }
  | { case: Case<unknown, unknown>; fault: Fault }
  /** An ask was answered *stopped*: the command stopped, and this run is not graded. */
  | { case: Case<unknown, unknown>; stopped: true }

/** A Fault is told by its tag, so that one made by another copy of `define.ts` is still one. */
const isFault = (x: unknown): x is Fault =>
  typeof x === 'object' && x !== null && (x as { _tag?: unknown })._tag === 'Fault'

/**
 * The grader's answer, held to its form (ADR 0133 §6): every item once, in `items`' order, each with a reason. The
 * one place that calls `grade`, so that a grader written later gets the check without writing it.
 */
function graded(grader: AnyGrader, q: Parameters<AnyGrader['grade']>[0]): Effect.Effect<readonly Item[], Fault> {
  const broken = (why: string) =>
    Effect.fail(new Fault({ kind: 'case', message: `${grader.kind} 评分器的结果不合格式：${why}` }))
  return grader.grade(q).pipe(
    Effect.flatMap((items) => {
      const names = Object.keys(grader.items)
      const seen = items.map((i) => i.item)
      const missing = names.filter((n) => !seen.includes(n))
      if (missing.length > 0) return broken(`少了 ${missing.join('、')}`)
      const twice = seen.find((n, k) => seen.indexOf(n) !== k)
      if (twice !== undefined) return broken(`${twice} 写了两次`)
      if (seen.length !== names.length || seen.some((n, k) => n !== names[k])) {
        return broken(`要按 ${names.join('、')} 的顺序，每项一次`)
      }
      const empty = items.find((i) => i.reason.trim() === '')
      if (empty !== undefined) return broken(`${empty.item} 没有理由`)
      return Effect.succeed(items)
    }),
  )
}

/** What answers a question: the production port, or the eval's own right answer. A Fault there stops the case. */
type Asker = (q: Parameters<Model['ask']>[0]) => Effect.Effect<ModelAnswer | Fault>

interface RunOne {
  browser: Browser
  base: string
  signal: AbortSignal
  abort: () => void
  ask: Asker
  /** Names the run's calls and its Claude sessions; two runs of one case must not share one. */
  stamp: string
}

/**
 * Runs one case through the eval and grades it. The model port is wrapped so that each call is recorded. A fault in
 * the answering aborts the case through its own controller (Ctrl+C's would interrupt the host before it printed) and is
 * surfaced here, once the eval's run has returned.
 */
function runCase(loaded: Loaded, c: Case<unknown, unknown>, o: RunOne): Effect.Effect<CaseResult> {
  return Effect.gen(function* () {
    const calls: Call[] = []
    const box: { fault: Fault | null; stopped: boolean } = { fault: null, stopped: false }
    const model: Model = {
      ask: (q) =>
        Effect.gen(function* () {
          const began = Date.now()
          const got = yield* o.ask(q)
          if (isFault(got)) {
            box.fault ??= got
            o.abort()
            return { answer: null, costUsd: 0, failure: STOPPED }
          }
          if (got.failure === STOPPED) {
            box.stopped = true
            o.abort()
            return got
          }
          calls.push({ prompt: q.prompt, answer: got, ms: Date.now() - began })
          return got
        }),
    }
    const ran = yield* loaded.ev
      .run(c.input, {
        model,
        calls,
        browser: o.browser,
        base: o.base,
        page: `/${c.scenario}/${c.case}/page.html`,
        signal: o.signal,
        stamp: o.stamp,
      })
      .pipe(Effect.result)
    if (box.fault !== null) return { case: c, fault: box.fault }
    if (box.stopped) return { case: c, stopped: true }
    if (ran._tag === 'Failure') return { case: c, fault: ran.failure }
    const [first, second] = ran.success
    if (first === undefined) {
      return { case: c, fault: new Fault({ kind: 'case', message: `${loaded.name} 的 run 一个结果也没给` }) }
    }
    const one = yield* graded(loaded.grader, { input: c.input, expected: c.expected, actual: first }).pipe(
      Effect.result,
    )
    if (one._tag === 'Failure') return { case: c, fault: one.failure }
    // Only the first answer decides the case (ADR 0133 §4). A second one is graded to say whether it recovered, and a
    // fault there is said on the case's line: it is not the case's own, and would turn a wrong second answer after a
    // right null into a stop.
    const again =
      second === undefined
        ? null
        : yield* graded(loaded.grader, { input: c.input, expected: c.expected, actual: second }).pipe(Effect.result)
    return {
      case: c,
      items: one.success,
      right: one.success.every((i) => i.result === 'pass'),
      output: first,
      recovered: again === null ? null : again._tag === 'Success' && again.success.every((i) => i.result === 'pass'),
      secondFault: again?._tag === 'Failure' ? again.failure.message : null,
    }
  })
}

/** What anything shared or printed calls a case: a held-out one is not named (ADR 0133 §8). */
const labelOf = (c: Case<unknown, unknown>): string => (c.heldOut ? 'heldOut 的一道题' : c.name)

/** What a case's line says: the outcome, the case, and each failed item with its reason. */
function lineOf(loaded: Loaded, r: CaseResult): string {
  if ('fault' in r) return `故障（${r.fault.kind}）${r.case.name}：${r.fault.message}`
  if ('stopped' in r) return `停了  ${r.case.name}`
  const failed = r.items
    .filter((i) => i.result === 'fail')
    .map((i) => `${loaded.grader.items[i.item]?.short ?? i.item}：${i.reason}`)
  const second =
    r.secondFault !== null
      ? ` 第二次：${r.secondFault}`
      : r.recovered === null
        ? ''
        : r.recovered
          ? ' （第二次答对了）'
          : ' （第二次没答对）'
  return `${r.right ? '对' : '错'}  ${r.case.name}${failed.length === 0 ? '' : `  ${failed.join('；')}`}${second}`
}

/**
 * What a fault is in the saved result (ADR 0133): `page` is a page operation that failed, `measurement` a failed
 * `seen`, `window` or `unstyled`, and `case` a label that fits no line or an expectation that does not hold, which
 * is the fault's own `measurement`.
 */
const stoppedOf = (f: Fault): StoppedKind =>
  f.kind === 'page' ? (f.measuring === true ? 'measurement' : 'page') : 'case'

const refuse = (deps: EvalsDeps, why: string): number => {
  deps.out(why)
  deps.out(USAGE)
  return 2
}

/** One eval, read, and the cases of it that were asked for. */
interface Tree {
  commit: string
  dirty: string[]
}

interface Job {
  loaded: Loaded
  base: string
  cases: readonly Case<unknown, unknown>[]
}

/** How many cases are asked at once. */
const CASES_AT_ONCE = 4

/** One eval's block of `--list`: every failure is the block's own, so that one broken eval never hides the others. */
const listOne = (name: string, cwd: string, real: RealDeps, deps: EvalsDeps): Effect.Effect<ListEntry> =>
  Effect.gen(function* () {
    const loaded = yield* (deps.load ?? ((n: string) => loadEval(deps.evalsDir, n)))(name).pipe(Effect.result)
    if (loaded._tag === 'Failure') return { name, failure: loaded.failure.message }
    const l = loaded.success
    const head = yield* Effect.try({
      try: () => ({
        promptFile: l.ev.prompt.file,
        promptFunction: l.ev.prompt.function,
        promptHash: promptHashOf(l.ev.prompt),
        model: l.ev.runtime.model,
        agent: l.ev.runtime.agent,
        grader: { kind: l.grader.kind, version: l.grader.version },
      }),
      catch: (e) => (e instanceof Error ? e.message : String(e)),
    }).pipe(Effect.result)
    if (head._tag === 'Failure') return { name, failure: head.failure }

    // An error of the read is never printed: it may name a case, and a held-out case's name is `--dry`'s to say.
    const read = yield* Effect.suspend(() =>
      (deps.read ?? ((x: Loaded) => readCases(x.ev, join(deps.evalsDir, x.name, 'cases'))))(l),
    ).pipe(
      Effect.result,
      Effect.map((r) => (r._tag === 'Success' ? r.success : null)),
      Effect.catchCause(() => Effect.succeed(null)),
    )
    let cases: CasesFacts
    if (read === null) cases = { tag: 'unreadable' }
    else if (read.refused.length > 0) cases = { tag: 'refused', count: read.refused.length }
    else {
      const counts = new Map<string, number>()
      for (const c of read.cases) counts.set(c.scenario, (counts.get(c.scenario) ?? 0) + 1)
      cases = {
        tag: 'ok',
        scenarios: [...counts]
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([n, count]) => ({ name: n, count })),
        heldOut: read.cases.filter((c) => c.heldOut).length,
      }
    }

    const files = yield* real.fs.results(join(real.evalsDir, name, 'results')).pipe(Effect.result)
    const byRun = new Map<string, RunResult>()
    let leftOut = 0
    if (files._tag === 'Success') {
      for (const f of files.success) {
        const got = readResult(f.text)
        if ('refused' in got || !RUN_NAME.test(got.result.run) || !MODEL_NAME.test(got.result.model)) leftOut += 1
        else byRun.set(got.result.run, got.result)
      }
    }
    const measuredOf = (r: RunResult): Measured => ({ run: r.run, model: r.model, promptHash: r.prompt.hash })

    const liveText = yield* real.liveAtHead(cwd, name).pipe(Effect.result)
    const live = liveText._tag === 'Failure' ? null : readLive(liveText.success)
    let inUse: InUseFacts
    if (live === null) inUse = { tag: 'git' }
    else if (live.tag === 'none') inUse = { tag: 'none' }
    else if (live.tag === 'unreadable') inUse = { tag: 'unreadable' }
    else if (!RUN_NAME.test(live.live.run) || !MODEL_NAME.test(live.live.model)) inUse = { tag: 'hidden' }
    else if (files._tag === 'Failure') inUse = { tag: 'noResults', run: live.live.run }
    else {
      const r = byRun.get(live.live.run)
      if (r === undefined) inUse = { tag: 'missing', run: live.live.run }
      else if (r.kind !== 'full' || r.ended !== 'finished') inUse = { tag: 'notFull', run: live.live.run }
      else inUse = { tag: 'run', measured: measuredOf(r), liveModel: live.live.model }
    }

    let last: LastFacts
    if (files._tag === 'Failure') last = { tag: 'noResults' }
    else {
      const r = latestFull(byRun.values())
      last =
        r === undefined
          ? { tag: 'none' }
          : {
              tag: 'run',
              measured: measuredOf(r),
              recommend: typeof r.advice?.recommend === 'string' ? r.advice.recommend : null,
              right: r.cases.filter((c) => c.right === true).length,
              total: r.cases.length,
            }
    }
    return { name, ...head.success, cases, inUse, last, leftOut }
  })

/** `--list` (#2032): what each eval measures, which run is in use, and whether the prompt or model is different since. */
function listMain(deps: EvalsDeps): Effect.Effect<number> {
  return Effect.gen(function* () {
    const real = deps.real
    if (real === undefined) {
      deps.out('--list 要有它的依赖（读 git 和 results/）')
      return 1
    }
    const listed = yield* (deps.list ?? (() => listEvals(deps.evalsDir)))().pipe(Effect.result)
    if (listed._tag === 'Failure') {
      deps.out(listed.failure.message)
      return 1
    }
    if (listed.success.length === 0) {
      deps.out(`${deps.evalsDir} 里没有 eval（要有 <eval>/entry.ts）`)
      return 1
    }
    const cwd = dirname(real.evalsDir)
    const entries: ListEntry[] = []
    for (const name of listed.success) {
      // A defect thrown anywhere in one eval's facts (a result that reads but is malformed, say) is that block's own.
      const entry = yield* listOne(name, cwd, real, deps).pipe(
        Effect.catchCause((cause) =>
          Effect.succeed<ListEntry>({ name, failure: Cause.pretty(cause).split('\n')[0] ?? '读不了' }),
        ),
      )
      entries.push(entry)
    }
    for (const line of listLines(entries)) deps.out(line)
    return entries.some(hasProblem) ? 1 : 0
  })
}

/** The exit code: 0 where every case is right (`--dry`) or the run finished, whatever it found (the real run). */
export function evalsMain(args: readonly string[], deps: EvalsDeps): Effect.Effect<number> {
  return Effect.gen(function* () {
    const progress = progressOf(deps)
    const parsed = parseArgs(args)
    if (parsed.refused !== null) return refuse(deps, parsed.refused)
    if (parsed.list && parsed.names.length > 0) return refuse(deps, '--list 不要写名字')
    if (parsed.list) return yield* listMain(deps)
    if (parsed.names.length === 0 && !parsed.dry) return refuse(deps, '没有写名字')
    if (parsed.model !== undefined && !MODEL_NAME.test(parsed.model)) {
      return refuse(deps, `--model 要写 claude- 开头的模型名，收到了 ${parsed.model}`)
    }
    const [evalName, scenario, caseName, ...rest] = parsed.names.length === 0 ? [] : parsed.names[0]!.split('/')
    const parts = [evalName, scenario, caseName]
    if (parsed.names.length > 0 && (rest.length > 0 || parts.some((p) => p === ''))) {
      return refuse(deps, `名字要写成 <eval>[/<场景>[/<题>]]，收到了 ${parsed.names[0]}`)
    }
    if (parsed.full && scenario !== undefined) {
      return refuse(deps, '--full 考的是整个 eval，不能只写一部分')
    }
    const listed = yield* (deps.list ?? (() => listEvals(deps.evalsDir)))().pipe(Effect.result)
    if (listed._tag === 'Failure') {
      deps.out(listed.failure.message)
      return 1
    }
    const there = listed.success
    if (evalName !== undefined && !there.includes(evalName)) {
      deps.out(`没有 eval "${evalName}"；有的是：${there.join('、')}`)
      return 2
    }
    if (!parsed.dry && evalName !== 'layout') {
      return refuse(deps, '不加 --dry 的付费跑现在只有 layout')
    }
    if (parsed.against !== undefined && (scenario !== undefined || evalName === undefined)) {
      return refuse(deps, '--against 要写 eval 的名字，不能写到场景：pnpm evals layout --against <run>')
    }
    if (parsed.adopt !== undefined && (scenario !== undefined || evalName === undefined)) {
      return refuse(deps, '--adopt 要写 eval 的名字，不能写到场景：pnpm evals layout --adopt [<run>]')
    }
    const real = deps.real
    if (!parsed.dry && real === undefined) {
      deps.out('付费跑要有它的依赖；加 --dry 只检查题目')
      return 1
    }
    if (parsed.adopt !== undefined) return yield* adoptRun(evalName!, parsed.adopt, real!, deps)
    if (parsed.against !== undefined) return yield* againstRun(evalName!, parsed.against, real!, deps)
    const picked = evalName === undefined ? there : [evalName]
    if (picked.length === 0) {
      deps.out(`${deps.evalsDir} 里没有 eval（要有 <eval>/entry.ts）`)
      return 1
    }

    // A full run is of committed code (0133 §7): the commit and the tree are read before anything else, and a refusal
    // here spends nothing. This is the one place a held-out case's name may be said: the path is the person's own edit.
    let tree: Tree | null = null
    if (parsed.full) {
      const cwd = dirname(real!.evalsDir)
      const head = yield* real!.head(cwd).pipe(Effect.result)
      if (head._tag === 'Failure') {
        deps.out(`读不到 git 的提交，所以不跑：${head.failure.message}`)
        return 1
      }
      const dirty = yield* real!.dirty(cwd).pipe(Effect.result)
      if (dirty._tag === 'Failure') {
        deps.out(`读不到 git 的状态，所以不跑：${dirty.failure.message}`)
        return 1
      }
      if (dirty.success.length > 0) {
        deps.out('--full 要考提交了的代码，这些改动还没提交：')
        for (const l of dirty.success) deps.out(`  ${l}`)
        return 1
      }
      tree = { commit: head.success, dirty: [] }
    }

    // Everything is read before anything is filtered: a bad case elsewhere in the same eval is still refused.
    const loads: { loaded: Loaded; read: Read<unknown, unknown> }[] = []
    for (const name of picked) {
      const loaded = yield* (deps.load ?? ((n: string) => loadEval(deps.evalsDir, n)))(name).pipe(Effect.result)
      if (loaded._tag === 'Failure') {
        deps.out(loaded.failure.message)
        return 1
      }
      const read = yield* (deps.read ?? ((l: Loaded) => readCases(l.ev, join(deps.evalsDir, l.name, 'cases'))))(
        loaded.success,
      ).pipe(Effect.result)
      if (read._tag === 'Failure') {
        // A paid run names no case: a held-out case's name is said by `--dry` alone.
        deps.out(
          parsed.dry ? read.failure.message : `读不到 ${name} 的题目，所以不跑；pnpm evals --dry ${name} 会说是哪里`,
        )
        return 1
      }
      loads.push({ loaded: loaded.success, read: read.success })
    }
    if (evalName !== undefined && scenario !== undefined) {
      const { found } = loads[0]!.read
      const scenarios = [...new Set(found.map((f) => f.split('/')[0]!))]
      if (!scenarios.includes(scenario)) {
        deps.out(`${evalName} 没有场景 "${scenario}"；有的是：${scenarios.join('、')}`)
        return 2
      }
      if (caseName !== undefined && !found.includes(`${scenario}/${caseName}`)) {
        const inIt = (
          parsed.dry
            ? found.filter((f) => f.startsWith(`${scenario}/`))
            : loads[0]!.read.cases.filter((c) => c.scenario === scenario && !c.heldOut).map((c) => c.name)
        ).map((f) => f.slice(scenario.length + 1))
        deps.out(`${evalName}/${scenario} 没有题 "${caseName}"；有的是：${inIt.join('、')}`)
        return 2
      }
    }
    const refused = loads.flatMap((l) => l.read.refused)
    if (refused.length > 0) {
      if (parsed.dry) for (const r of refused) deps.out(r)
      else deps.out(`有 ${refused.length} 道题不合规矩，所以不跑；pnpm evals --dry ${picked.join(' ')} 会说是哪几道`)
      return 1
    }
    // `--dry` and `--full` take every case; a part run leaves the held-out ones out, and refuses one by name.
    const jobs: Omit<Job, 'base'>[] = loads.map(({ loaded, read }) => {
      const asked = read.cases.filter(
        (c) => (scenario === undefined || c.scenario === scenario) && (caseName === undefined || c.case === caseName),
      )
      return { loaded, cases: parsed.dry || parsed.full ? asked : asked.filter((c) => !c.heldOut) }
    })
    if (!parsed.dry && caseName !== undefined && jobs[0]!.cases.length === 0) {
      return refuse(deps, `${evalName}/${scenario}/${caseName} 是 heldOut 的题，付费跑现在不跑它`)
    }
    const empty = jobs.find((j) => j.cases.length === 0)
    if (empty !== undefined) {
      deps.out(`${empty.loaded.name} 没有题可跑`)
      return 1
    }
    if (!(yield* deps.installed())) {
      deps.out(chromiumRefusal)
      return 1
    }
    return yield* Effect.scoped(
      Effect.gen(function* () {
        // The free check's line lives as long as this scope at most: every early return closes it by the finalizer,
        // and the success path ends it before the exam. No scope of its own: the browser must stay up for the exam.
        const checked = jobs[0]?.cases.length ?? 0
        if (!parsed.dry) {
          progress.begin(freeCheckPlain(checked), freeCheckMoving(0, checked))
          yield* Effect.addFinalizer(() => Effect.sync(progress.end))
        }
        const browser = yield* deps.launch().pipe(Effect.result)
        if (browser._tag === 'Failure') {
          deps.out(browser.failure.message)
          return 1
        }
        const served: Job[] = []
        for (const j of jobs) {
          served.push({ ...j, base: yield* deps.serve(join(deps.evalsDir, j.loaded.name, 'cases')) })
        }
        // A fault aborts a controller of the run's own and no other: the host fiber stays alive to print it,
        // however slowly the browser's own cleanup runs. Ctrl+C reaches it through `deps.signal`.
        const one = (job: Job, c: Case<unknown, unknown>, ask: (abort: () => void) => Asker, stamp: string) =>
          Effect.gen(function* () {
            const own = new AbortController()
            const follow = () => own.abort()
            if (deps.signal.aborted) own.abort()
            deps.signal.addEventListener('abort', follow, { once: true })
            return yield* runCase(job.loaded, c, {
              browser: browser.success,
              base: job.base,
              signal: own.signal,
              abort: () => own.abort(),
              ask: ask(() => own.abort()),
              stamp,
            }).pipe(Effect.ensuring(Effect.sync(() => deps.signal.removeEventListener('abort', follow))))
          })

        let total = 0
        let right = 0
        // Under `--dry`, each case's question: the text of the first prompt it sent (0133 §4 grades the first answer).
        const questions: { ev: string; c: Case<unknown, unknown>; text: string }[] = []
        for (const job of served) {
          for (const c of job.cases) {
            let first: string | undefined
            const r = yield* one(
              job,
              c,
              () => (q) =>
                Effect.sync(() => {
                  first ??= q.prompt
                  return dryAnswer(job.loaded, c, q.prompt)
                }),
              `evals-${job.loaded.name}-${c.scenario}-${c.case}`,
            )
            // A paid run's free check says a line only for a problem.
            // A held-out case is named by `--dry` alone: a paid run says only that one of them is wrong.
            if (parsed.dry) deps.out(lineOf(job.loaded, r))
            else if ('fault' in r || !('right' in r && r.right)) {
              deps.out(
                c.heldOut
                  ? 'heldOut 的一道题的标准答案不对；pnpm evals --dry layout 会说是哪一道'
                  : lineOf(job.loaded, r),
              )
            }
            total += 1
            if (!parsed.dry) progress.set(freeCheckMoving(total, checked))
            // A fault names its case and ends the run: nothing after it is worth the time.
            if ('fault' in r) return 1
            if ('right' in r && r.right) right += 1
            if (first !== undefined) questions.push({ ev: job.loaded.name, c, text: first })
          }
        }
        if (parsed.dry) {
          const distinct = new Set(questions.map((q) => `${q.ev}\0${q.text}`)).size
          deps.out(`对 ${right} / 共 ${total} · ${distinct} 个不同的问题`)
          // A held-out case that asks what an ordinary case asks keeps nothing back (0133 §5).
          let repeats = 0
          for (const h of questions.filter((q) => q.c.heldOut)) {
            const same = questions.filter((q) => q.ev === h.ev && q.text === h.text && !q.c.heldOut)
            if (same.length === 0) continue
            repeats += 1
            deps.out(`heldOut 的 ${h.c.name} 问的和 ${same.map((q) => q.c.name).join('、')} 一样`)
          }
          return right === total && repeats === 0 ? 0 : 1
        }
        if (right < total) {
          deps.out('题目的标准答案不全对：没有调用模型')
          return 1
        }
        yield* Effect.sync(progress.end)
        return yield* realRun(served[0]!, parsed, real!, deps, one, tree, progress)
      }),
    )
  })
}

/** The model of `--dry`: the eval's own right answer to the prompt that was sent. */
const dryAnswer = (loaded: Loaded, c: Case<unknown, unknown>, prompt: string): ModelAnswer | Fault => {
  const answer = loaded.ev.dryAnswer(c.expected, { input: c.input, prompt })
  return isFault(answer) ? answer : { answer, costUsd: 0, failure: null }
}

type RunOneFn = (
  job: Job,
  c: Case<unknown, unknown>,
  ask: (abort: () => void) => Asker,
  stamp: string,
) => Effect.Effect<CaseResult>

/**
 * `--against <run>` (ADR 0133 §8): the latest saved result of the eval, compared with the named one, printed. Nothing
 * is asked of a model and nothing is written. Exit 1 where there is nothing to compare; 0 where it printed, *没法比*
 * included, which is an answer.
 */
function againstRun(evalName: string, named: string, real: RealDeps, deps: EvalsDeps): Effect.Effect<number> {
  return Effect.gen(function* () {
    const repoDir = join(real.evalsDir, evalName, 'results')
    // A folder that cannot be read is not an empty one: the newest run may be in it.
    const repo = yield* real.fs.results(repoDir).pipe(Effect.result)
    if (repo._tag === 'Failure') {
      deps.out(`读不到 ${repoDir}：${repo.failure.message}`)
      return 1
    }
    const homeDir = join(real.home, 'evals', evalName)
    const home = yield* real.fs.runs(homeDir).pipe(Effect.result)
    if (home._tag === 'Failure') {
      deps.out(`读不到 ${homeDir}：${home.failure.message}`)
      return 1
    }
    const repoFiles = repo.success
    const homeFiles = home.success
    const file = [...repoFiles, ...homeFiles].find((f) => f.name === `${named}.json`)
    if (file === undefined) {
      deps.out(`${evalName} 没有 ${named} 这一次的结果`)
      return 1
    }
    const read = readResult(file.text)
    if ('refused' in read) {
      deps.out(`${named} 读不了：${read.refused}`)
      return 1
    }
    // Latest by name: `YYYY-MM-DD-HHMM` sorts as it happened. The same run saved in two places is one run.
    // A result that is refused is named, and nothing is compared: it may be the latest.
    const others = new Map<string, RunResult>()
    for (const f of [...repoFiles, ...homeFiles]) {
      const got = readResult(f.text)
      if ('refused' in got) {
        deps.out(`${f.name} 读不了：${got.refused}`)
        return 1
      }
      if (got.result.run !== named) others.set(got.result.run, got.result)
    }
    const latest = [...others.keys()].sort().at(-1)
    if (latest === undefined) {
      deps.out(`${evalName} 除了 ${named} 没有别的结果，没有什么可比的`)
      return 1
    }
    deps.out(reportOf(others.get(latest)!, { was: { tag: 'run', result: read.result }, against: named }))
    return 0
  })
}

/**
 * `--adopt [<run>|none]` (ADR 0133 §7, #2017): records which version is in use. Everything that can refuse comes first,
 * then the file, then the commit. Nothing is asked of a model. Where the commit fails the file stays, and the same
 * command again makes the commit: HEAD's `live.json` is read again and is unchanged.
 */
function adoptRun(evalName: string, which: string | true, real: RealDeps, deps: EvalsDeps): Effect.Effect<number> {
  return Effect.gen(function* () {
    const cwd = dirname(real.evalsDir)
    const liveFile = join(real.evalsDir, evalName, 'live.json')
    const dirty = yield* real.dirty(cwd).pipe(Effect.result)
    if (dirty._tag === 'Failure') {
      deps.out(`读不到 git 的状态，所以不采用：${dirty.failure.message}`)
      return 1
    }
    if (dirty.success.length > 0) {
      deps.out('--adopt 要按提交了的代码来，这些改动还没提交：')
      for (const l of dirty.success) deps.out(`  ${l}`)
      return 1
    }
    // Run again inside the lock, before anything is written: HEAD may have moved since the checks above were made.
    const dirtyAgain: Effect.Effect<string | null> = real.dirty(cwd).pipe(
      Effect.result,
      Effect.map((d) =>
        d._tag === 'Failure'
          ? `读不到 git 的状态，所以不采用：${d.failure.message}`
          : d.success.length > 0
            ? `--adopt 要按提交了的代码来，这些改动还没提交：${d.success.join(', ')}`
            : null,
      ),
    )
    const commitWith = (
      subject: string,
      apply: Effect.Effect<void, Error>,
      again: Effect.Effect<string | null> = Effect.succeed(null),
    ) =>
      Effect.gen(function* () {
        const checked = Effect.gen(function* () {
          const why = (yield* dirtyAgain) ?? (yield* again)
          if (why !== null) return yield* Effect.fail(new AdoptStale(why))
          yield* apply
        })
        const done = yield* real.commitAdoption(cwd, evalName, subject, checked).pipe(Effect.result)
        if (done._tag === 'Failure' && done.failure instanceof AdoptStale) {
          deps.out(done.failure.message)
          return 1
        }
        if (done._tag === 'Failure') {
          deps.out(`提交没有成功，文件还在原处；再跑一次同样的命令就会再提交。git 说：${done.failure.message}`)
          return 1
        }
        deps.out(done.success === 'nothing' ? 'Nothing to commit' : `committed: ${subject}`)
        return 0
      })
    if (which === 'none') {
      return yield* commitWith(
        `evals(${evalName}): adopt none`,
        real.fs.remove(liveFile).pipe(Effect.mapError((e) => new Error(`删不掉 ${liveFile}：${e.message}`))),
      )
    }

    // What is in use is HEAD's `live.json`, never the working tree's.
    const liveText = yield* real.liveAtHead(cwd, evalName).pipe(Effect.result)
    const today: LiveRead = liveText._tag === 'Success' ? readLive(liveText.success) : { tag: 'unreadable', hash: '' }
    const repoDir = join(real.evalsDir, evalName, 'results')
    const repo = yield* real.fs.results(repoDir).pipe(Effect.result)
    if (repo._tag === 'Failure') {
      deps.out(`读不到 ${repoDir}：${repo.failure.message}`)
      return 1
    }
    // A result that is refused is named, and nothing is adopted: it may be the latest.
    const all = new Map<string, RunResult>()
    for (const f of repo.success) {
      const got = readResult(f.text)
      if ('refused' in got) {
        deps.out(`${f.name} 读不了：${got.refused}`)
        return 1
      }
      all.set(got.result.run, got.result)
    }
    let result: RunResult | undefined
    if (which === true) {
      result = latestFull(all.values())
      if (result === undefined) {
        deps.out(`${evalName} 没有考完的整套结果；先跑 pnpm evals ${evalName} --full`)
        return 1
      }
    } else {
      result = all.get(which)
      if (result === undefined) {
        const homeDir = join(real.home, 'evals', evalName)
        const home = yield* real.fs.runs(homeDir).pipe(Effect.result)
        if (home._tag === 'Failure') {
          deps.out(`读不到 ${homeDir}：${home.failure.message}`)
          return 1
        }
        deps.out(
          home.success.some((f) => f.name === `${which}.json`)
            ? `${which} 的结果只在这台机器上（${homeDir}），不在仓库的 evals/${evalName}/results/ 里，不能采用`
            : `${evalName} 没有 ${which} 这一次的结果`,
        )
        return 1
      }
    }
    const loaded = yield* (deps.load ?? ((n: string) => loadEval(deps.evalsDir, n)))(evalName).pipe(Effect.result)
    if (loaded._tag === 'Failure') {
      deps.out(loaded.failure.message)
      return 1
    }
    const present: Present = {
      promptHash: promptHashOf(loaded.success.ev.prompt),
      model: loaded.success.ev.runtime.model,
    }
    const refusal = (now: LiveRead): Effect.Effect<string | null> =>
      Effect.gen(function* () {
        const first = adoptRefusal(result!, present, now, true)
        if (first !== null) return first
        if (!needsHistory(result!, now)) return null
        const ever = yield* real.liveEverNamed(cwd, evalName, result!.run).pipe(Effect.result)
        if (ever._tag === 'Failure') return `读不了 live.json 的历史：${ever.failure.message}`
        return adoptRefusal(result!, present, now, ever.success)
      })
    const refused = (why: string) => {
      deps.out(`不能采用 ${result!.run}：${why}`)
      return 1
    }
    const why = yield* refusal(today)
    if (why !== null) return refused(why)
    // The same refusals against HEAD's `live.json` as it is once the lock is held, not as it was a moment ago.
    const again = Effect.gen(function* () {
      const text = yield* real.liveAtHead(cwd, evalName).pipe(Effect.result)
      const now: LiveRead = text._tag === 'Success' ? readLive(text.success) : { tag: 'unreadable', hash: '' }
      const w = yield* refusal(now)
      return w === null ? null : `不能采用 ${result!.run}：${w}`
    })
    // A result saved before there was advice has no such property at all.
    const advice = result!.advice ?? null
    deps.out(
      advice === null
        ? `${result!.run} has no advice`
        : `${result!.run}：${ADVICE_WORD[advice.recommend]}。${advice.reason}`,
    )
    return yield* commitWith(
      `evals(${evalName}): adopt ${result!.run}`,
      real.fs
        .write(
          liveFile,
          `${JSON.stringify({ commit: result!.commit, model: result!.model, run: result!.run }, null, 2)}\n`,
        )
        .pipe(Effect.mapError((e) => new Error(`写不了 ${liveFile}：${e.message}`))),
      again,
    )
  })
}

/**
 * The real run (ADR 0133 §7, §8): each case's step three times on the model, three more where exactly one was wrong,
 * four cases at once, under the cap. What comes of it is `result.json`, and `report.md` made from it.
 */
function realRun(
  job: Job,
  parsed: Parsed,
  real: RealDeps,
  deps: EvalsDeps,
  one: RunOneFn,
  tree: Tree | null,
  progress: Progress,
): Effect.Effect<number, never, Scope.Scope> {
  return Effect.gen(function* () {
    const { loaded, cases } = job
    const started = real.now()
    const run = runIdOf(started)
    const runDir = join(real.home, 'evals', loaded.name, run)
    // Each case's files are read before anything is spent: a hash that cannot be made refuses the run.
    const caseDir = (c: Case<unknown, unknown>) => join(real.evalsDir, loaded.name, 'cases', c.scenario, c.case)
    const hashes = new Map<string, string>()
    for (const c of cases) {
      const files = yield* real.fs.files(caseDir(c)).pipe(Effect.result)
      if (files._tag === 'Failure') {
        deps.out(
          c.heldOut
            ? 'cannot read the files of a heldOut case, so this run is refused'
            : `cannot read ${caseDir(c)}, so this run is refused: ${files.failure.message}`,
        )
        return 1
      }
      hashes.set(c.name, caseHashOf(c, files.success))
    }
    const full = parsed.full
    const model = parsed.model ?? loaded.ev.runtime.model
    const repoDir = join(real.evalsDir, loaded.name, 'results')
    const repoJson = join(repoDir, `${run}.json`)
    const repoReport = join(repoDir, `${run}.md`)
    /** Where a person finds a file of the repository. */
    const shown = (path: string) =>
      path.startsWith(`${repoDir}/`) ? `evals/${loaded.name}/results/${path.slice(repoDir.length + 1)}` : path
    const promptHash = promptHashOf(loaded.ev.prompt)
    let earlier: Earlier | undefined
    if (full) {
      // Read before the first call: a failure refuses the run for free, and a second run in one minute is refused
      // whichever place has the first (a result committed from another machine, or a `LINGTAI_HOME` folder deleted).
      const files = yield* real.fs.results(repoDir).pipe(Effect.result)
      if (files._tag === 'Failure') {
        deps.out(`cannot read ${repoDir}, so this run is refused: ${files.failure.message}`)
        return 1
      }
      earlier = earlierOf(files.success, { promptHash, model })
      for (const p of [repoJson, repoReport]) {
        const there = yield* real.fs.exists(p).pipe(Effect.result)
        if (there._tag === 'Failure' || there.success) {
          deps.out(
            `${shown(p)} ${there._tag === 'Failure' ? `读不了（${there.failure.message}）` : '已经有了'}，所以这次不跑：结果不会被改写`,
          )
          return 1
        }
      }
    }
    // The folder is made before the first call, with a `mkdir` that fails where it exists: a second run in the
    // same minute is refused by name here and never spends.
    const made = yield* real.fs.mkdirp(dirname(runDir)).pipe(Effect.andThen(real.fs.mkdirNew(runDir)), Effect.result)
    if (made._tag === 'Failure') {
      deps.out(`cannot make ${runDir}, so this run is refused: ${made.failure.message}`)
      return 1
    }
    // What is in use is read before the first call and never refuses the run: a live file that cannot be read, or a run
    // that is not there, reaches the report as *没法比* and nothing else.
    const cwd0 = dirname(real.evalsDir)
    const liveText = yield* real.liveAtHead(cwd0, loaded.name).pipe(Effect.result)
    const live = liveText._tag === 'Success' ? readLive(liveText.success) : ({ tag: 'unreadable', hash: null } as const)
    let was: Was = { tag: 'none' }
    if (live.tag === 'unreadable') was = { tag: 'unreadable' }
    if (live.tag === 'live') {
      const repoFiles = yield* real.fs.results(repoDir).pipe(Effect.orElseSucceed(() => [] as CaseFile[]))
      const homeFiles = yield* real.fs
        .runs(join(real.home, 'evals', loaded.name))
        .pipe(Effect.orElseSucceed(() => [] as CaseFile[]))
      const found = findRun(live.live.run, repoFiles, homeFiles)
      was = found === null ? { tag: 'missing', run: live.live.run } : { tag: 'run', result: found }
    }
    const inner = yield* real.makeModel().pipe(Effect.result)
    if (inner._tag === 'Failure') {
      deps.out(inner.failure.message)
      return 1
    }
    // A full run has its commit and a clean tree already; a part is recorded as it is, and never refused for it.
    const cwd = dirname(real.evalsDir)
    const headRead = tree === null ? yield* real.head(cwd).pipe(Effect.result) : null
    const dirtyRead = tree === null ? yield* real.dirty(cwd).pipe(Effect.result) : null
    const knownCommit: string | null =
      tree !== null ? tree.commit : headRead!._tag === 'Success' ? headRead!.success : null
    const knownChanges: readonly string[] | null =
      tree !== null ? tree.dirty : dirtyRead!._tag === 'Success' ? dirtyRead!.success : null
    const commit = knownCommit ?? 'unknown'
    const uncommittedChanges = knownChanges === null ? ['unknown'] : [...knownChanges]
    // Said once, before the first call: only counts go in, never a case or a path (a held-out case may be one).
    for (const line of before({
      target: parsed.names[0] ?? loaded.name,
      full,
      run,
      model,
      productionModel: loaded.ev.runtime.model,
      agent: loaded.ev.runtime.agent,
      promptFile: loaded.ev.prompt.file,
      promptFunction: loaded.ev.prompt.function,
      promptHash,
      grader: { kind: loaded.grader.kind, version: loaded.grader.version },
      commit: knownCommit,
      changes: knownChanges === null ? null : knownChanges.length,
      cases: cases.length,
      heldOut: cases.filter((c) => c.heldOut).length,
      atOnce: CASES_AT_ONCE,
      runsPerCase: RULES.runsPerCase,
      capUsd: CAP_USD,
      asideUsd: SUMMARY_ASIDE_USD,
      feedbackUsd: FEEDBACK_ASIDE_USD,
      summaryModel: SUMMARY_MODEL,
      was,
    })) {
      deps.out(line)
    }
    // A record that cannot be written is said and kept for the report, and never stops a run that is spending.
    const recordsLost: string[] = []
    const write = (path: string, text: string): Effect.Effect<void> =>
      real.fs.write(path, text).pipe(
        Effect.catch((e) =>
          Effect.sync(() => {
            recordsLost.push(`${path.startsWith(`${runDir}/`) ? path.slice(runDir.length + 1) : path}: ${e.message}`)
            deps.out(`could not write ${path}: ${e.message}`)
          }),
        ),
        // A record is never half-kept: a Ctrl+C that lands during the write neither loses it nor skips the report.
        Effect.uninterruptible,
      )
    // A full run keeps $1 back for its summary, and every run $0.50 for its feedback, before the first case is asked.
    const ledger = newLedger(
      CAP_USD - (full ? SUMMARY_ASIDE_USD : 0) - FEEDBACK_ASIDE_USD,
      full ? 'summary-and-feedback' : 'feedback',
    )
    // The first Ctrl+C ends the run as interrupted, and it is saved; a second kills the process (see the bottom).
    const onCtrlC = () => stop(ledger, { by: 'ctrl-c', why: 'Ctrl+C', caseName: null, kind: null })
    if (deps.signal.aborted) onCtrlC()
    else deps.signal.addEventListener('abort', onCtrlC, { once: true })

    const confirm = RULES.runsPerCase + 1
    /** How many cases have a completed record: the number of a case's line is its place among them. */
    let finished = 0
    /** One case to its end: the runs it asks for, or the fact that the command stopped before it had them all. */
    const toEnd = (c: Case<unknown, unknown>) =>
      Effect.gen(function* () {
        const runs: RunRecord[] = []
        /** The first prompt this case sent: its hash is the case's `promptHash` (ADR 0133 §9). */
        let sent: string | null = null
        /** The prompt of the first wrong run, for the feedback; never kept for a held-out case. */
        let firstWrong: { prompt: string; n: number } | null = null
        for (let n = 1; n <= RULES.runsPerCase + RULES.confirmRuns; n++) {
          if (n === confirm && !needsConfirming(runs.map((r) => r.right))) break
          if (ledger.halt !== null) return { done: null, firstWrong: null }
          // A held-out case is in no path, stamp or text that is shared: its case hash stands in for its name.
          const hash = hashes.get(c.name)!
          const dir = c.heldOut ? join(runDir, 'heldOut', hash, String(n)) : join(runDir, c.scenario, c.case, String(n))
          let state!: RunState
          const r = yield* one(
            job,
            c,
            (abort) => {
              const made = recorded(inner.success, {
                model: parsed.model,
                ledger,
                dir,
                caseName: c.name,
                label: labelOf(c),
                write,
                abort,
              })
              state = made.state
              return (q) => made.model.ask(q)
            },
            c.heldOut
              ? `evals-${loaded.name}-${run}-heldOut-${hash}-${n}`
              : `evals-${loaded.name}-${run}-${c.scenario}-${c.case}-${n}`,
          )
          if ('stopped' in r) return { done: null, firstWrong: null }
          if ('fault' in r) {
            const kind = stoppedOf(r.fault)
            deps.out(c.heldOut ? `故障（${r.fault.kind}）${labelOf(c)}` : lineOf(loaded, r))
            // Whoever stopped first keeps the stop: a fault that is a consequence of it is not the case's own. What
            // is copied onto the other cases never names a held-out case or describes its page: only its own entry does.
            stop(ledger, {
              by: 'case',
              why: c.heldOut ? `${labelOf(c)} 出了故障（${kind}）` : r.fault.message,
              detail: r.fault.message,
              caseName: c.name,
              kind,
            })
            return { done: null, firstWrong: null }
          }
          if (n === 1) sent = state.prompt
          yield* write(join(dir, 'grade.json'), `${JSON.stringify(r.items, null, 2)}\n`)
          const right = r.right && !state.firstFailed
          if (!right && firstWrong === null && !c.heldOut && state.prompt !== null)
            firstWrong = { prompt: state.prompt, n }
          runs.push({
            output: r.output,
            secondCall: r.recovered === null ? null : { recovered: r.recovered },
            items: r.items,
            right,
            costUsd: state.costUsd,
            seconds: state.ms / 1000,
          })
        }
        const record: Omit<CaseRecord, 'right'> = {
          name: c.name,
          heldOut: c.heldOut,
          hash: hashes.get(c.name)!,
          promptHash: sent === null ? promptHashOf(loaded.ev.prompt) : hashOf(sent),
          input: c.input,
          expected: c.expected,
          runs,
        }
        return yield* Effect.sync(() => {
          finished += 1
          deps.out(
            finishedLine(finished, cases.length, c.heldOut ? { heldOut: true, name: '', runs: [] } : { ...record }),
          )
          progress.set(examMoving(finished, cases.length))
          return { done: record, firstWrong }
        })
      })

    // The cases are the unit of concurrency, and a run of a case goes after the one before it. `forEach` returns
    // only when every case has, so every call still out has been waited for and counted by then.
    const ended = yield* Effect.acquireUseRelease(
      Effect.sync(() => progress.begin(examPlain(cases.length), examMoving(0, cases.length))),
      () =>
        Effect.forEach(cases, toEnd, { concurrency: CASES_AT_ONCE }).pipe(
          Effect.ensuring(Effect.sync(() => deps.signal.removeEventListener('abort', onCtrlC))),
        ),
      () => Effect.sync(progress.end),
    )
    const halt = ledger.halt
    const done = ended.flatMap((e) => (e.done === null ? [] : [e.done]))
    const notRun: NotRun[] = cases.flatMap((c, k): NotRun[] =>
      ended[k]!.done !== null
        ? []
        : [
            {
              name: c.name,
              heldOut: c.heldOut,
              why: (halt?.caseName === c.name ? halt.detail : undefined) ?? halt?.why ?? '没有考',
              stopped: halt?.caseName === c.name ? halt.kind : null,
            },
          ],
    )
    const ended2 = real.now()
    const scrub = scrubber({ home: real.home, user: real.userHome })
    const draft = resultOf({
      run,
      eval: loaded.name,
      kind: full ? 'full' : 'part',
      prompt: loaded.ev.prompt,
      agent: loaded.ev.runtime.agent,
      model,
      productionModel: loaded.ev.runtime.model,
      grader: { kind: loaded.grader.kind, version: loaded.grader.version },
      commit,
      uncommittedChanges,
      startedAt: started.toISOString(),
      seconds: (ended2.getTime() - started.getTime()) / 1000,
      done,
      notRun,
      halt,
      priced: ledger.priced,
      unpriced: ledger.unpriced,
      waitedMs: ledger.ms,
      recordsLost,
      live: live.tag === 'none' ? null : live.tag === 'live' ? live.live : { unreadable: live.hash },
    })
    const compared = compare(draft, was)
    // The summary is asked before anything is saved: a result in the repository is never rewritten (#2016).
    const advice = full
      ? yield* adviceOf({
          draft,
          was,
          compared,
          earlier: earlier?.runs ?? [],
          itemName: (id) => loaded.grader.items[id]?.short ?? id,
          scrub,
          write,
          runDir,
          callPrefix: `evals-${loaded.name}-${run}-summary`,
          real,
          signal: deps.signal,
          progress,
        })
      : null
    // The feedback is asked after the summary, and changes no grade, comparison, advice or exit code (#2037). A
    // held-out case never reaches it: `firstWrong` is null for one, and it is filtered again here.
    const wrongCases: WrongCase[] = draft.cases.flatMap((c, k): WrongCase[] => {
      const first = ended.flatMap((e) => (e.done === null ? [] : [e]))[k]?.firstWrong ?? null
      if (c.heldOut || c.right || first === null) return []
      const run = c.runs[first.n - 1]!
      return [
        {
          name: c.name,
          prompt: first.prompt,
          answerForm: loaded.ev.prompt.answerForm,
          output: run.output,
          expected: c.expected,
          items: run.items,
          runsWrong: c.runs.filter((x) => !x.right).length,
          runs: c.runs.length,
        },
      ]
    })
    const asked =
      draft.ended === 'finished' && wrongCases.length > 0
        ? yield* feedbackOf({
            cases: wrongCases,
            make: real.makeFeedbackModel?.(),
            itemName: (id) => loaded.grader.items[id]?.short ?? id,
            scrub,
            write,
            runDir,
            callPrefix: `evals-${loaded.name}-${run}-feedback`,
            now: real.now,
            signal: deps.signal,
            progress,
          })
        : null
    const result = sealed(
      {
        ...draft,
        cases:
          asked === null
            ? draft.cases
            : draft.cases.map((c) => {
                const fb = asked.byCase.get(c.name)
                return fb === undefined ? c : { ...c, feedback: fb }
              }),
        against: compared.tag === 'compared' ? compared.comparison.against : null,
        advice,
        feedback: asked?.feedback ?? null,
        // The summary's and the feedback's own records are written after `draft` copied the list: read it again.
        recordsLost: [...recordsLost],
      },
      scrub,
    )
    if (full) {
      const homeJson = join(runDir, 'result.json')
      const saved = yield* saveFull(
        real.fs,
        { repoJson, repoReport, homeJson, homeReport: join(runDir, 'report.md') },
        result,
        (p) => reportOf(result, { earlier, was, json: p === null ? null : scrub(shown(p)) }),
      )
      const text = reportOf(result, { earlier, was, json: saved.json === null ? null : scrub(shown(saved.json.path)) })
      if (saved.json !== null && saved.report !== null) {
        const lines = text.split('\n')
        deps.out(lines[0]!)
        // The result, between the heading and the path; a stop says why, and where a held-out case's name is (#2026).
        for (const l of after(result, {
          compared,
          json: { at: saved.json.at, shown: scrub(shown(saved.json.path)) },
          scrub,
        })) {
          deps.out(l)
        }
        deps.out(scrub(shown(saved.report.path)))
        if (saved.json.at === 'home' || saved.report.at === 'home') {
          deps.out(`没能写进仓库（${saved.repoError?.message ?? ''}），留在了 ${scrub(runDir)}`)
        }
        return result.ended === 'finished' ? 0 : 1
      }
      deps.out(text)
      if (saved.json === null && saved.report === null) {
        deps.out(`没有保存：结果和报告都写不下来（${saved.jsonError?.message ?? ''}）`)
      } else {
        const lost = saved.json === null ? '结果的 JSON' : '报告'
        deps.out(`${lost} 没有写下来：${(saved.jsonError ?? saved.reportError)?.message ?? ''}`)
      }
      return 1
    }
    const report = reportOf(result, { was })
    const saved = yield* save(real.fs.write, runDir, result, report)
    const heading = report.split('\n')[0]!
    if (saved.result === null && saved.report === null) {
      deps.out(heading)
      for (const l of after(result, { compared, json: null, scrub })) deps.out(l)
      deps.out(scrub(join(runDir, 'report.md')))
    } else if (saved.result === null || saved.report === null) {
      deps.out(report)
      const lost = saved.result === null ? 'report.md' : 'result.json'
      deps.out(`${lost} 没有写下来：${(saved.result ?? saved.report)!.message}；另一个在 ${scrub(runDir)}`)
      return 1
    } else {
      deps.out(report)
      deps.out(`没有保存：result.json 和 report.md 都写不下来（${saved.result.message}）`)
      return 1
    }
    return result.ended === 'finished' ? 0 : 1
  })
}

/** What a failed summary says in the report where the agent answered nothing usable twice. */
export const SUMMARY_FAILED = '总结的 agent 两次都没有给出能用的回答'

interface AdviceInput {
  draft: RunResult
  was: Was
  compared: ReturnType<typeof compare>
  earlier: readonly { run: string; right: number; total: number }[]
  itemName: (id: string) => string
  scrub: (text: string) => string
  write: (path: string, text: string) => Effect.Effect<void>
  runDir: string
  callPrefix: string
  real: RealDeps
  signal: AbortSignal
  progress: Progress
}

/**
 * The advice of a full run: code's rule where it settles it, and the summary agent's words beside it. The summary has
 * its own loop, at most two calls, and never goes through `recorded`: that one tries a failure once more, and two
 * attempts would be four calls against the $1 kept back for them.
 */
function adviceOf(i: AdviceInput): Effect.Effect<Advice, never, Scope.Scope> {
  return Effect.gen(function* () {
    const decision: Decision = decide(i.draft, i.was, i.compared)
    if (decision.row === 1) return { reason: decision.rule, recommend: 'unknown', model: null, costUsd: 0 }
    const failedAdvice = (model: string | null, costUsd: number | null): Advice => ({
      reason: SUMMARY_FAILED,
      recommend: decision.recommend === 'keep' ? 'keep' : 'unknown',
      model,
      costUsd,
    })
    const made = yield* (i.real.makeSummaryModel?.() ?? Effect.fail({ message: 'no summary model' })).pipe(
      Effect.result,
    )
    if (made._tag === 'Failure') return failedAdvice(null, 0)
    const asked = summaryAsk(decision, factsOf(i.draft, decision, i.compared, i.earlier, i.itemName))
    const prompt = i.scrub(asked.prompt)
    let cost: number | null = 0
    // The line is begun at the first actual ask, and ended when the last attempt is over: this scope stays open until
    // the report is printed, so `acquireRelease` here would keep it moving through the final output.
    let started = false
    const attempts = Effect.gen(function* () {
      for (const n of [1, 2]) {
        if (i.signal.aborted) break
        if (!started) {
          started = true
          i.progress.begin(summaryPlain(SUMMARY_MODEL), summaryPlain(SUMMARY_MODEL))
        }
        const got = yield* made.success.ask({
          prompt,
          schema: asked.schema,
          model: SUMMARY_MODEL,
          signal: i.signal,
          callId: `${i.callPrefix}-${n}`,
          misfit: 'end',
        })
        cost = cost === null || got.costUsd === null ? null : cost + got.costUsd
        yield* i.write(
          join(i.runDir, `summary-${n}.json`),
          `${JSON.stringify({ answer: got.answer, failure: got.failure, costUsd: got.costUsd, unpriced: got.costUsd === null, ...(got.usage === undefined ? {} : { usage: got.usage }) }, null, 2)}\n`,
        )
        const read = got.failure === null ? readSummary(decision, got.answer) : null
        if (read !== null)
          return { reason: read.reason, recommend: read.recommend, model: SUMMARY_MODEL, costUsd: cost }
        // A Ctrl+C during the summary is a failure with no second attempt: the report is still written.
        if (i.signal.aborted) break
      }
      return failedAdvice(SUMMARY_MODEL, cost)
    })
    return yield* attempts.pipe(Effect.ensuring(Effect.sync(i.progress.end)))
  })
}

/** The exam's launch: the claude-code runtime, tool-free, which is production's (#2016 leaves it alone). */
export const examRuntime = () => createRuntime('claude-code', { tools: 'none' })

/**
 * The summary's launch (#2016): a tool-free run as `examRuntime` makes it, and also no tools at all, and a one-line
 * system prompt. Without them Claude Code's own prompt and tools are 14,000 tokens beside about 400 of ours, and a
 * trial's first call cost $0.058 against $0.037 for the exam.
 */
export const summaryRuntime = (
  binary?: string,
  system = 'You write the reason at the top of an eval report, from the facts you are given, in the form you are asked for.',
) =>
  createClaudeCodeRuntime({
    ...(binary === undefined ? {} : { binary }),
    permissionMode: 'default',
    extraArgs: ['--setting-sources', 'project,local', '--strict-mcp-config', '--tools', '', '--system-prompt', system],
  })

/** Where the summary differs in its environment: no prompt caching, which a one-off call cannot use. */
export const SUMMARY_ENV = { DISABLE_PROMPT_CACHING: '1' }

const startedModel = (
  make: () => Runtime,
  env: Record<string, string>,
  usd?: number,
): Effect.Effect<Model, { message: string }, Scope.Scope> =>
  Effect.gen(function* () {
    const fail = (e: unknown) => ({ message: `cannot start the model: ${e instanceof Error ? e.message : String(e)}` })
    const runtime = yield* Effect.try({ try: make, catch: fail })
    const chatId = `evals-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
    const where = yield* prepare(chatId).pipe(Effect.mapError(fail))
    yield* Effect.addFinalizer(() =>
      Effect.tryPromise({ try: () => rm(chatDir(chatId), { recursive: true, force: true }), catch: (e) => e }).pipe(
        Effect.ignore,
      ),
    )
    return runtimeModel(runtime, where, runnableEnv(env), undefined, usd)
  })

/** The claude-code runtime, tool-free, as the eval's model port: what `verify run` builds (`verify.ts`). */
export const realModel = () => startedModel(examRuntime, {})

/** The summary's model port, with its own launch. */
export const realSummaryModel = () => startedModel(() => summaryRuntime(), SUMMARY_ENV)

/** What the feedback's one call may cost at the most (#2037): $0.10, where the exam's is $0.50. */
export const FEEDBACK_CALL_LIMIT_USD = 0.1

/** The feedback's port: the summary's flags and environment, a system prompt that fits these questions, $0.10 a call. */
export const realFeedbackModel = () =>
  startedModel(
    () =>
      summaryRuntime(
        undefined,
        'You say why a prompt failed on a case and what to change, from the facts you are given, in the form you are asked for.',
      ),
    SUMMARY_ENV,
    FEEDBACK_CALL_LIMIT_USD,
  )

/** The files a real run writes, as Effects. */
export const nodeFs: RealDeps['fs'] = {
  files: (dir) =>
    Effect.tryPromise({
      try: () =>
        readdir(dir, { withFileTypes: true }).then((all) =>
          Promise.all(
            all
              .filter((e) => e.isFile() && e.name !== 'case.json')
              .map((e) => e.name)
              .sort()
              .map((name) => readFile(join(dir, name), 'utf8').then((text) => ({ name, text }))),
          ),
        ),
      catch: (e) => e as Error,
    }),
  mkdirp: (path) =>
    Effect.tryPromise({ try: () => mkdir(path, { recursive: true }), catch: (e) => e as Error }).pipe(Effect.asVoid),
  mkdirNew: (path) => Effect.tryPromise({ try: () => mkdir(path), catch: (e) => e as Error }).pipe(Effect.asVoid),
  write: (path, text) =>
    Effect.tryPromise({
      try: () => mkdir(dirname(path), { recursive: true }).then(() => writeFile(path, text)),
      catch: (e) => e as Error,
    }),
  writeNew: (path, text) =>
    Effect.tryPromise({
      try: () => mkdir(dirname(path), { recursive: true }).then(() => writeFile(path, text, { flag: 'wx' })),
      catch: (e) => e as Error,
    }),
  exists: (path) =>
    Effect.tryPromise({ try: () => stat(path), catch: (e) => e as NodeJS.ErrnoException }).pipe(
      Effect.as(true),
      Effect.catch((e) => (e.code === 'ENOENT' ? Effect.succeed(false) : Effect.fail(e as Error))),
    ),
  remove: (path) =>
    Effect.tryPromise({
      try: () => rm(path, { force: true }),
      catch: (e) => e as Error,
    }),
  runs: (dir) =>
    Effect.tryPromise({
      try: () =>
        readdir(dir, { withFileTypes: true })
          .catch((e: NodeJS.ErrnoException) => (e.code === 'ENOENT' ? [] : Promise.reject(e)))
          .then((all) =>
            Promise.all(
              all
                .filter((e) => e.isDirectory())
                .map((e) => e.name)
                .sort()
                .map((run) =>
                  readFile(join(dir, run, 'result.json'), 'utf8').then(
                    (text) => [{ name: `${run}.json`, text }],
                    (e: NodeJS.ErrnoException) => (e.code === 'ENOENT' ? [] : Promise.reject(e)),
                  ),
                ),
            ),
          )
          .then((all) => all.flat()),
      catch: (e) => e as Error,
    }),
  results: (dir) =>
    Effect.tryPromise({
      try: () =>
        readdir(dir)
          .catch((e: NodeJS.ErrnoException) => (e.code === 'ENOENT' ? [] : Promise.reject(e)))
          .then((names) =>
            Promise.all(
              names
                .filter((n) => n.endsWith('.json'))
                .sort()
                .map((name) => readFile(join(dir, name), 'utf8').then((text) => ({ name, text }))),
            ),
          ),
      catch: (e) => e as Error,
    }),
}

const git = (cwd: string, args: string[]): Effect.Effect<string, Error> =>
  Effect.tryPromise({
    try: () => promisify(execFile)('git', args, { cwd }).then((r) => r.stdout),
    // A hook's own reason is on stderr, and it is what a person needs.
    catch: (e) => {
      const stderr = (e as { stderr?: unknown }).stderr
      const said = typeof stderr === 'string' ? stderr.trim() : ''
      return new Error(said !== '' ? said : e instanceof Error ? e.message : String(e))
    },
  })

/** `HEAD`'s first nine digits. Not `--short=9`, which grows where the prefix is ambiguous. */
export const gitHead = (cwd: string): Effect.Effect<string, Error> =>
  git(cwd, ['rev-parse', 'HEAD']).pipe(Effect.map((out) => out.trim().slice(0, 9)))

/** `evals/<eval>/live.json` as `HEAD` has it: null where HEAD has no such file, and never the working tree's. */
export const gitLiveAtHead = (cwd: string, evalName: string): Effect.Effect<string | null, Error> => {
  const path = `evals/${evalName}/live.json`
  return git(cwd, ['ls-tree', 'HEAD', '--', path]).pipe(
    Effect.flatMap((listed) => (listed.trim() === '' ? Effect.succeed(null) : git(cwd, ['show', `HEAD:${path}`]))),
  )
}

/** Whether any commit of the history of `evals/<eval>/live.json` held a file that names `run`. */
export const gitLiveEverNamed = (cwd: string, evalName: string, run: string): Effect.Effect<boolean, Error> => {
  const path = `evals/${evalName}/live.json`
  return Effect.gen(function* () {
    const log = yield* git(cwd, ['log', '--format=%H', '--', path])
    for (const sha of log.split('\n').filter((l) => l !== '')) {
      const listed = yield* git(cwd, ['ls-tree', sha, '--', path])
      if (listed.trim() === '') continue
      const read = readLive(yield* git(cwd, ['show', `${sha}:${path}`]))
      if (read.tag === 'live' && read.live.run === run) return true
    }
    return false
  })
}

/**
 * What `--adopt` commits: this eval's `live.json` and `results/` and no other path, so another eval's staged result
 * stays staged (an explicit pathspec is `--only`). The write, the staging and the commit happen under one lock, a
 * directory in the git dir, so a second `--adopt` is turned away rather than overwriting the file before this one
 * commits it. What differs is worked out against HEAD and never against the index, and the index of these paths is
 * brought to the working tree first, so a retry after a refused commit finds nothing staged that it cannot stage again.
 */
export const gitCommitAdoption = (
  cwd: string,
  evalName: string,
  subject: string,
  apply: Effect.Effect<void, Error>,
): Effect.Effect<'committed' | 'nothing', Error> =>
  Effect.gen(function* () {
    const where = [`evals/${evalName}/live.json`, `evals/${evalName}/results`]
    const names = (out: string) => out.split('\0').filter((l) => l !== '')
    const lockPath = resolve(cwd, (yield* git(cwd, ['rev-parse', '--git-path', 'lingtai-adopt.lock'])).trim())
    const lock = Effect.tryPromise({
      try: () => mkdir(lockPath),
      catch: (e) =>
        (e as NodeJS.ErrnoException).code === 'EEXIST'
          ? new Error(`another --adopt is running (or died); remove ${lockPath} if none is, then run this again`)
          : (e as Error),
    })
    const unlock = Effect.tryPromise({
      try: () => rm(lockPath, { recursive: true, force: true }),
      catch: (e) => e as Error,
    })
    yield* lock
    return yield* Effect.gen(function* () {
      yield* apply
      // Candidates: the working tree against HEAD, what is untracked, and what the index holds differently from HEAD.
      const candidates = new Set([
        ...names(yield* git(cwd, ['diff', '-z', '--name-only', '--no-renames', 'HEAD', '--', ...where])),
        ...names(yield* git(cwd, ['ls-files', '-z', '--others', '--exclude-standard', '--', ...where])),
        ...names(yield* git(cwd, ['diff', '-z', '--cached', '--name-only', '--no-renames', 'HEAD', '--', ...where])),
      ])
      const present: string[] = []
      const gone: string[] = []
      for (const p of candidates) {
        const there = yield* Effect.tryPromise({
          try: () => stat(join(cwd, p)).then(() => true),
          catch: (e) => e as NodeJS.ErrnoException,
        }).pipe(Effect.catch((e) => (e.code === 'ENOENT' ? Effect.succeed(false) : Effect.fail(e))))
        ;(there ? present : gone).push(p)
      }
      if (present.length > 0) yield* git(cwd, ['add', '-A', '--', ...present])
      if (gone.length > 0) yield* git(cwd, ['rm', '-q', '--cached', '--ignore-unmatch', '--', ...gone])
      const paths = names(
        yield* git(cwd, ['diff', '-z', '--cached', '--name-only', '--no-renames', 'HEAD', '--', ...where]),
      )
      if (paths.length === 0) return 'nothing' as const
      yield* git(cwd, ['commit', '-m', subject, '--', ...paths])
      return 'committed' as const
    }).pipe(Effect.ensuring(unlock.pipe(Effect.ignore)))
  })

/** The pathspec that leaves a result and a live file out: they are what a run writes, never the code it measured. */
export const DIRTY_ARGS = [
  'status',
  '--porcelain',
  '--untracked-files=all',
  '--',
  '.',
  ':(exclude,glob)evals/*/results/**',
  ':(exclude,glob)evals/*/live.json',
] as const

/** What git says is changed and not committed, a line for each file, untracked ones one by one. */
export const gitDirty = (cwd: string): Effect.Effect<string[], Error> =>
  git(cwd, [...DIRTY_ARGS]).pipe(Effect.map((out) => out.split('\n').filter((l) => l !== '')))

/**
 * Whether Chromium is installed, asked after Playwright is loaded: loading sets `PLAYWRIGHT_BROWSERS_PATH` (Lingtai's
 * own browser directory unless a person exported one), and Playwright fixes its registry on first load, so a check
 * made before it would read and freeze the default cache. A tree without Playwright goes on to `launchBrowser`,
 * which says so in its own words.
 */
export const chromiumReady = (): Effect.Effect<boolean> =>
  loadPlaywright.pipe(
    Effect.flatMap(() => chromiumInstalled()),
    Effect.orElseSucceed(() => true),
  )

/** `127.0.0.1:0`, serving the files under `dir` and nothing that leaves it. */
export const serveDir = (dir: string): Effect.Effect<string, never, Scope.Scope> =>
  Effect.acquireRelease(
    Effect.promise(
      () =>
        new Promise<ReturnType<typeof createServer>>((done) => {
          const root = resolve(dir)
          const server = createServer((req, res) => {
            const path = resolve(join(root, normalize(decodeURIComponent((req.url ?? '/').split('?')[0]!))))
            if (path !== root && !path.startsWith(root + sep)) {
              res.writeHead(404).end()
              return
            }
            readFile(path)
              .then((body) => res.writeHead(200, { 'content-type': 'text/html' }).end(body))
              .catch(() => res.writeHead(404).end())
          })
          server.listen(0, '127.0.0.1', () => done(server))
        }),
    ),
    (server) => Effect.promise(() => new Promise<void>((done) => server.close(() => done()))),
  ).pipe(Effect.map((server) => `http://127.0.0.1:${(server.address() as AddressInfo).port}`))

if (import.meta.main) {
  const controller = new AbortController()
  // The first Ctrl+C ends the run where it is: a paid one is saved as interrupted. The fiber is not interrupted, so
  // nothing is lost to it; a second Ctrl+C kills the process.
  let presses = 0
  const moving = tracked(() => oraSpinner(process.stdout))
  process.on('SIGINT', () => {
    presses += 1
    if (presses > 1) return secondPress({ clear: moving.clearActive, exit: (c) => process.exit(c) })
    console.log('Ctrl+C：正在收尾（已经发出的调用会等它回来）；再按一次直接退出')
    controller.abort()
  })
  const evalsDir = fileURLToPath(new URL('../../../../evals', import.meta.url))
  const main = evalsMain(process.argv.slice(2), {
    evalsDir,
    launch: () => launchBrowser(),
    serve: serveDir,
    out: (l) => console.log(l),
    installed: chromiumReady,
    signal: controller.signal,
    ...(movingLineAllowed({
      tty: process.stdout.isTTY === true,
      coloured: coloured(process.stdout),
      ci: process.env['CI'] !== undefined,
    })
      ? { spinner: moving.factory }
      : {}),
    real: {
      now: () => new Date(),
      head: gitHead,
      dirty: gitDirty,
      liveAtHead: gitLiveAtHead,
      liveEverNamed: gitLiveEverNamed,
      commitAdoption: gitCommitAdoption,
      evalsDir,
      home: stateDir(),
      userHome: homedir(),
      fs: nodeFs,
      makeModel: realModel,
      makeSummaryModel: realSummaryModel,
      makeFeedbackModel: realFeedbackModel,
    },
  })
  const exit = await Effect.runPromiseExit(main)
  process.exitCode = exit._tag === 'Success' ? exit.value : 130
}
