/**
 * The machine a `verify:` action runs cases on (#1648), over a fake browser, a fake environment and a scripted
 * model, with `@lingtai/verify`'s own runner: what the three refusals of fix round 2 are about is what happens to
 * the receipts, the model and the process groups when the run does not go the ordinary way.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { ActionSpent, VerifyMachineRequest, VerifyRunAnswer } from '@lingtai/actions'
import { parseGroup } from '@lingtai/conductor/environment-groups'
import {
  type Browser,
  type Model,
  type ModelAnswer,
  type Page,
  type UseCase,
  parseCases,
  runCases,
} from '@lingtai/verify'
import type { StartOptions } from '@lingtai/verify/environment'
import { Effect, Fiber } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { type MachineParts, makeVerifyMachine, readOf, unavailableOf } from '../src/verify-machine.ts'

const SNAP = '- button "Save" [ref=e1]\n- heading "Saved" [ref=e2]'

const page: Page = {
  goto: () => Effect.succeed({ note: null, status: null }),
  setViewport: () => Effect.void,
  snapshot: () => Effect.succeed(SNAP),
  url: () => 'http://127.0.0.1:1/',
  text: () => Effect.succeed(''),
  shown: () => Effect.succeed({ text: 'Saved', href: '', state: false, aria: {} }),
  seen: () => Effect.succeed({ left: 0, top: 0, right: 10, bottom: 10 }),
  window: () => Effect.succeed({ width: 1280, height: 720 }),
  act: () => Effect.succeed(null),
  screenshot: () => Effect.succeed(new Uint8Array([1, 2, 3])),
  picture: (targets) =>
    Effect.succeed({
      png: new Uint8Array([7]),
      width: 1280,
      height: 720,
      window: { left: 0, top: 0, right: 1280, bottom: 720 },
      boxes: targets.map(() => ({ left: 0, top: 0, right: 10, bottom: 10 })),
    }),
  unstyled: () => Effect.succeed(null),
  addCookies: () => Effect.void,
}

const browser = (): Browser => ({
  useCase: (_n, body) =>
    body(page).pipe(Effect.map((value) => ({ value, trace: new Uint8Array([9]), traceError: null }))),
})

const act: ModelAnswer = {
  answer: { ref: 'e1', action: 'click', value: '', reason: 'the button' },
  costUsd: 0.01,
  failure: null,
}
const read: ModelAnswer = {
  answer: { found: true, value: 'Saved', ref: 'e2', reason: '' },
  costUsd: 0.02,
  failure: null,
}
const limit: ModelAnswer = { answer: null, costUsd: null, failure: 'never-started: You have hit your limit' }

const CASES = '## Saving\n- do: open /\n- do: click Save\n- check: the banner = "Saved"\n\n## Second\n- do: open /\n'

const useCases = (): UseCase[] => {
  const r = parseCases(CASES)
  if (!r.ok) throw new Error('bad cases')
  return r.useCases
}

let root: string
let home: string
const was = process.env['LINGTAI_HOME']

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'verify-machine-'))
  home = join(root, 'home')
  process.env['LINGTAI_HOME'] = home
})
afterEach(async () => {
  if (was === undefined) delete process.env['LINGTAI_HOME']
  else process.env['LINGTAI_HOME'] = was
  await rm(root, { recursive: true, force: true })
})

interface Seen {
  spent: Array<{ at: { useCase: string; line: number }; spent: ActionSpent }>
  asked: number
  started: Array<{ pgid: number; recorded: boolean }>
  stopped: number[]
}

const request = (seen: Seen, over: Partial<VerifyMachineRequest> = {}): VerifyMachineRequest => ({
  environment: 'web',
  useCases: useCases(),
  casesPath: 'cases.md',
  attempt: 1,
  round: 0,
  spent: (at, spent) => Effect.sync(() => void seen.spent.push({ at, spent })),
  definition: { workdir: '.', start: 'x', ready: 'http://127.0.0.1:1/', timeout: '1s' } as never,
  worktree: root,
  runDir: join(root, 'run', 'verify'),
  ...over,
})

/** An environment that is up for the run and says each group it has to the host as the real one does. */
const parts = (
  seen: Seen,
  answers: ModelAnswer[],
  over: Partial<MachineParts> = {},
  groups: Array<{ pgid: number; step: string; command: string; started: string | null; tmp: string }> = [
    {
      pgid: 424242,
      step: 'start',
      command: 'sh -c serve',
      started: 'Wed Dec 2 12:00:00 2026',
      tmp: join(tmpdir(), 'lingtai-env-x'),
    },
  ],
): MachineParts => ({
  launchBrowser: (() => Effect.succeed(browser())) as unknown as MachineParts['launchBrowser'],
  startEnvironment: ((_spec: unknown, options: StartOptions) =>
    Effect.acquireRelease(
      Effect.sync(() => {
        for (const g of groups) {
          options.onGroup?.(g)
          seen.started.push({
            pgid: g.pgid,
            recorded: existsSync(join(root, 'run', 'verify', 'groups', `${g.pgid}.json`)),
          })
        }
        return { base: 'http://127.0.0.1:1', dir: '', ports: {}, processEnv: {}, cwd: root }
      }),
      () =>
        Effect.sync(() => {
          for (const g of groups) {
            options.onGroupGone?.(g.pgid)
            seen.stopped.push(g.pgid)
          }
        }),
    )) as unknown as MachineParts['startEnvironment'],
  runCases,
  model: (): Model => ({
    ask: () =>
      Effect.sync(() => {
        seen.asked += 1
        return answers.shift() ?? limit
      }),
  }),
  ...over,
})

const seenOf = (): Seen => ({ spent: [], asked: 0, started: [], stopped: [] })

const run = (seen: Seen, machine: MachineParts, over: Partial<VerifyMachineRequest> = {}): Promise<VerifyRunAnswer> =>
  Effect.runPromise(makeVerifyMachine(machine)(request(seen, over)))

describe('every paid call reaches request.spent, whichever way the run ends', () => {
  it('a screenshot that cannot be written does not take the receipts of the calls that made it', async () => {
    const seen = seenOf()
    // The disk is full from the first use case's write on: the results directory is gone when it is asked for.
    const results = join(root, 'run', 'verify', '0-1', 'allure-results')
    const ask: MachineParts['model'] = () => ({
      ask: () =>
        Effect.sync(() => {
          seen.asked += 1
          if (seen.asked === 2) {
            rmSync(results, { recursive: true, force: true })
            writeFileSync(results, 'not a directory')
          }
          return seen.asked === 1 ? act : read
        }),
    })
    const answer = await run(seen, parts(seen, [], { model: ask }))
    expect(answer._tag).toBe('EnvironmentFailed')
    expect(seen.asked).toBe(2)
    // Both calls were paid for, and both are billed to the use case they were made for.
    expect(seen.spent.map((s) => [s.at.useCase, s.spent.costUsd])).toEqual([
      ['Saving', 0.01],
      ['Saving', 0.02],
    ])
  })

  it('an interruption before the use case is written bills what was paid to the use case that did not finish', async () => {
    const seen = seenOf()
    const ctl = new AbortController()
    const answer = await run(
      seen,
      parts(seen, [], {
        model: () => ({
          ask: () =>
            Effect.sync(() => {
              seen.asked += 1
              if (seen.asked === 2) ctl.abort()
              return seen.asked === 1 ? act : read
            }),
        }),
      }),
      { signal: ctl.signal },
    )
    expect(answer._tag).toBe('Interrupted')
    expect(seen.spent.map((s) => s.spent.costUsd)).toEqual([0.01, 0.02])
    expect(new Set(seen.spent.map((s) => s.at.useCase))).toEqual(new Set(['Saving']))
  })

  it('a defect in the run bills the receipts it had', async () => {
    const seen = seenOf()
    const answer = await run(
      seen,
      parts(seen, [act, read], {
        runCases: ((cases: readonly UseCase[], deps: Parameters<typeof runCases>[1]) =>
          Effect.gen(function* () {
            yield* deps.spent({ costUsd: 0.5, ms: 3, model: 'haiku' })
            yield* deps.spent({ costUsd: 0.25, ms: 4, model: 'haiku' })
            return yield* Effect.die(new Error(`the page crashed the runner (${cases.length} use cases)`))
          })) as unknown as typeof runCases,
      }),
    )
    expect(answer._tag).toBe('EnvironmentFailed')
    expect(seen.spent.map((s) => s.spent.costUsd)).toEqual([0.5, 0.25])
    expect(seen.spent[0]!.at.useCase).toBe('Saving')
  })
})

describe('a receipt is recorded when the call is answered, not when the run ends', () => {
  it('a daemon killed during a later call has already recorded the calls that finished', async () => {
    const seen = seenOf()
    // The second call never returns: where a `SIGKILL` leaves the machine, with no finalizer run.
    const fiber = Effect.runFork(
      makeVerifyMachine(
        parts(seen, [], {
          model: (): Model => ({
            ask: () =>
              Effect.suspend(() => {
                seen.asked += 1
                return seen.asked === 1 ? Effect.succeed(act) : Effect.never
              }),
          }),
        }),
      )(request(seen)),
    )
    await new Promise((r) => setTimeout(r, 300))
    expect(seen.asked).toBe(2)
    expect(seen.spent.map((s) => [s.at.useCase, s.spent.costUsd])).toEqual([['Saving', 0.01]])
    // Wait for the finalizers: left running they remove the run dir while `afterEach` removes the root (ENOTEMPTY).
    await Effect.runPromise(Fiber.interrupt(fiber))
  })
})

describe('the day’s lock stops the spending', () => {
  it('a ceiling reached mid-run is met at the next call: no more calls, no rerun, unfinished and not an environment failure', async () => {
    const seen = seenOf()
    let calls = 0
    const answer = await run(seen, parts(seen, [act, read, read, read]), {
      locked: () => Effect.sync(() => (calls++ === 2 ? 'the day’s ceiling of $5 is reached' : null)),
    })
    expect(answer._tag).toBe('Locked')
    expect((answer as { said: string }).said).toContain('locked')
    expect((answer as { said: string }).said).toContain('ceiling')
    // The call before the lock was made and recorded; the one after it was never made.
    expect(seen.asked).toBe(1)
    expect(seen.spent.map((s) => s.spent.costUsd)).toEqual([0.01])
  })

  it('a project locked at the start starts no environment', async () => {
    const seen = seenOf()
    let starts = 0
    const answer = await run(
      seen,
      parts(seen, [act], {
        startEnvironment: (() => {
          starts += 1
          return Effect.never
        }) as unknown as MachineParts['startEnvironment'],
      }),
      { locked: () => Effect.succeed('paused by a person') },
    )
    expect(answer._tag).toBe('Locked')
    expect(starts).toBe(0)
    expect(seen.asked).toBe(0)
  })
})

describe('a model that does not answer because the runtime is down is not a red', () => {
  it('bills the answer that stopped the run, though the model answers asynchronously', async () => {
    for (const failure of ['out-of-usd: $0.50', 'crash: boom']) {
      const seen = seenOf()
      const down: ModelAnswer = { answer: null, costUsd: 0.5, failure }
      const answer = await run(
        seen,
        parts(seen, [], {
          model: (): Model => ({
            ask: () =>
              Effect.promise(() => new Promise<ModelAnswer>((r) => setTimeout(() => r(down), 20))).pipe(
                Effect.tap(() => Effect.sync(() => void (seen.asked += 1))),
              ),
          }),
        }),
      )
      expect(answer._tag).toBe('EnvironmentFailed')
      expect(seen.asked).toBe(1)
      expect(seen.spent.map((s) => s.spent.costUsd)).toEqual([0.5])
    }
  })

  it('is an environment failure on the first such call, with nothing repeated', async () => {
    const seen = seenOf()
    const answer = await run(seen, parts(seen, [limit, limit, limit, limit]))
    expect(answer._tag).toBe('EnvironmentFailed')
    expect((answer as { said: string }).said).toContain('the model did not answer')
    expect((answer as { said: string }).said).toContain('never-started')
    // Not a second try at the step, and not the second use case.
    expect(seen.asked).toBe(1)
  })

  it('an answer outside the schema is still the page’s: the use case is red, not the environment', async () => {
    const seen = seenOf()
    const off: ModelAnswer = { answer: null, costUsd: 0.01, failure: 'no-structured-answer: could not fit' }
    const answer = await run(seen, parts(seen, [off, off, off, off, off, off]))
    expect(answer._tag).toBe('Read')
    if (answer._tag === 'Read') expect(answer.useCases[0]!.status).toBe('failed')
  })

  it('unavailableOf tells the runtime from the page', () => {
    const a = (failure: string | null, answered = false): ModelAnswer => ({
      answer: answered ? {} : null,
      costUsd: null,
      failure,
    })
    expect(unavailableOf(a('crash: boom'), undefined)).toBe('crash: boom')
    expect(unavailableOf(a('timeout: 120s'), undefined)).toBe('timeout: 120s')
    expect(unavailableOf(a('out-of-usd: $0.50'), undefined)).toBe('out-of-usd: $0.50')
    expect(unavailableOf(a('no-structured-answer: x'), undefined)).toBeNull()
    expect(unavailableOf(a('refused: outside'), undefined)).toBeNull()
    expect(unavailableOf(a(null), undefined)).toBeNull()
    expect(unavailableOf(a('crash: boom', true), undefined)).toBeNull()
    // A `look:` is an observation that always passes: it reads a screenshot, and an INVALID stands for any failure.
    expect(unavailableOf(a('crash: boom'), '/res/shot.png')).toBeNull()
  })
})

describe('the environment’s process groups are recorded where a restart reads them', () => {
  const groupFile = (pgid: number) => join(root, 'run', 'verify', 'groups', `${pgid}.json`)

  it('records each group the moment it exists, and forgets it once it is stopped', async () => {
    const seen = seenOf()
    let during: unknown = null
    const answer = await run(
      seen,
      parts(seen, [act, read], {
        runCases: ((cases: readonly UseCase[], deps: Parameters<typeof runCases>[1]) => {
          during = parseGroup(readFileSync(groupFile(424242), 'utf8'))
          return runCases(cases, deps)
        }) as unknown as typeof runCases,
      }),
      // One case: a second would restart this environment, which has no `reset`.
      { useCases: useCases().slice(0, 1) },
    )
    expect(answer._tag).toBe('Read')
    expect(seen.started).toEqual([{ pgid: 424242, recorded: true }])
    expect(during).toMatchObject({ pgid: 424242, step: 'start', command: 'sh -c serve', owner: process.pid })
    expect(seen.stopped).toEqual([424242])
    expect(existsSync(groupFile(424242))).toBe(false)
  })

  it('a daemon that dies with the environment up leaves the record for the next conductor', async () => {
    const seen = seenOf()
    // While the run is in flight nothing has closed the scope, which is where a `SIGKILL` leaves the machine: what
    // is on disk is what the run wrote before, and it is all the next conductor has.
    const fiber = Effect.runFork(
      makeVerifyMachine(parts(seen, [], { runCases: (() => Effect.never) as unknown as typeof runCases }))(
        request(seen),
      ),
    )
    await new Promise((r) => setTimeout(r, 200))
    expect(readdirSync(join(root, 'run', 'verify', 'groups'))).toEqual(['424242.json'])
    expect(seen.stopped).toEqual([])
    await Effect.runPromise(Fiber.interrupt(fiber))
    expect(seen.stopped).toEqual([424242])
  })

  it('an environment whose group cannot be recorded does not run', async () => {
    const seen = seenOf()
    // `groups` is a file, so a record cannot be made in it.
    mkdirSync(join(root, 'run', 'verify'), { recursive: true })
    writeFileSync(join(root, 'run', 'verify', 'groups'), '')
    const answer = await run(seen, parts(seen, [act, read]))
    expect(answer._tag).toBe('EnvironmentFailed')
    expect((answer as { said: string }).said).toContain('could not be recorded')
    expect(seen.asked).toBe(0)
    expect(seen.stopped).toEqual([424242])
  })
})

describe('readOf', () => {
  it('carries a look: step’s answer and the screenshot path it was written to (#1649)', () => {
    const outcome = {
      name: 'UC',
      line: 3,
      status: 'passed',
      message: null,
      steps: [
        {
          line: 5,
          name: 'look: the pill is muted',
          status: 'passed',
          message: null,
          screenshot: new Uint8Array([1]),
          look: { verdict: 'NO', reason: 'it is red', model: 'm', screenshotPath: null, screenshotSource: null },
          start: 0,
          stop: 1,
        },
        { line: 6, name: 'do: open /', status: 'passed', message: null, screenshot: null, start: 1, stop: 2 },
      ],
    } as unknown as Parameters<typeof readOf>[0]
    const read = readOf(outcome, ['/runs/shot.png', null])
    expect(read.steps[0]).toMatchObject({
      screenshot: '/runs/shot.png',
      look: { verdict: 'NO', reason: 'it is red', model: 'm' },
    })
    expect(read.steps[1]).not.toHaveProperty('look')
  })
})

describe('a given: line is run by the loop (#1698)', () => {
  const SEED_SCRIPT = '## Seeded\n- given: prHistory —— one merged PR\n- do: click Save\n- do: click Save\n'
  const seedUseCases = (): UseCase[] => {
    const r = parseCases(SEED_SCRIPT)
    if (!r.ok) throw new Error('bad cases')
    return r.useCases
  }
  const files: NonNullable<MachineParts['seedFiles']> = {
    list: () => Effect.succeed(['/seeds/prHistory']),
    read: () =>
      Effect.succeed(
        '---\nname: prHistory\ndescription: PRs\nrun: make\ntaken-if: check\n---\nPOST /seed on port {port:web}.\n',
      ),
  }
  const up =
    (ports: Record<string, { port: number; tcp: boolean }>, dir: string) =>
    (p: MachineParts): MachineParts => ({
      ...p,
      startEnvironment: (() =>
        Effect.succeed({
          base: 'http://127.0.0.1:1',
          dir,
          ports,
          processEnv: { PATH: '/bin' },
          cwd: root,
        })) as unknown as MachineParts['startEnvironment'],
    })
  /** The first use case's steps of an answer that read. */
  const stepsOf = (answer: VerifyRunAnswer): Array<{ status: string; message: string | null }> => {
    if (answer._tag !== 'Read') throw new Error(`expected a read, got ${answer._tag}`)
    return answer.useCases[0]!.steps.map((s) => ({ status: s.status, message: s.message }))
  }
  /** The seed's shell (#1878): `check` answers taken once `make` ran, and `make` answers made; each line is as printed. */
  const answering = (ran: string[] = [], over: { onMake?: (o: { onOutput: (c: string) => void }) => void } = {}) => {
    let made = false
    return (c: string, o: { cwd: string; onOutput: (chunk: string) => void }) =>
      Effect.sync(() => {
        ran.push(`${c} @ ${o.cwd}`)
        if (c === 'make') {
          made = true
          over.onMake?.(o)
          return { exitCode: 0, timedOut: false, stdout: '{"made":true,"message":"made"}\n' }
        }
        return { exitCode: 0, timedOut: false, stdout: `${JSON.stringify({ taken: made, message: 'checked' })}\n` }
      })
  }
  /** The call made before anything is started, to ask whether the runtime has the seed model. */
  const probe: ModelAnswer = { answer: { ok: true }, costUsd: 0.001, failure: null }
  /** The line's one params call (#1758), made right after the probe: the seed declares no params. */
  const chosen: ModelAnswer = { answer: { prHistory: {} }, costUsd: 0.002, failure: null }

  it('one given: and two do: lines make exactly three request.spent calls after the model probe: one after every ask (the params call is one, and no model runs the seed)', async () => {
    const seen = seenOf()
    const machine = up(
      { web: { port: 47811, tcp: false } },
      join(root, 'env'),
    )(
      parts(seen, [probe, chosen, act, act], {
        seedFiles: files,
        sandboxHere: Effect.void,
        seedShell: () => Effect.succeed(answering()),
      }),
    )
    const answer = await run(seen, machine, {
      useCases: seedUseCases(),
      seeds: 'e2e/seeds',
      seedModel: 'claude-haiku-5-5',
    })
    expect(answer._tag).toBe('Read')
    expect(seen.asked).toBe(4)
    expect(seen.spent).toHaveLength(4)
    // Each receipt is its own call's: none billed twice, none dropped, and all against the running use case.
    expect(seen.spent.map((s) => s.spent.costUsd)).toEqual([0.001, 0.002, 0.01, 0.01])
    expect(new Set(seen.spent.map((s) => s.at.useCase))).toEqual(new Set(['Seeded']))
  })

  it('calls taken-if, run and taken-if in the seed’s directory, and bills only the params call', async () => {
    const seen = seenOf()
    const ran: string[] = []
    const machine = up(
      { web: { port: 47811, tcp: false } },
      join(root, 'env'),
    )(
      parts(seen, [probe, chosen, act, act], {
        seedFiles: files,
        sandboxHere: Effect.void,
        seedShell: () => Effect.succeed(answering(ran)),
      }),
    )
    const answer = await run(seen, machine, { useCases: seedUseCases(), seeds: 'e2e/seeds' })
    expect(answer._tag).toBe('Read')
    expect(ran).toEqual(['check @ /seeds/prHistory', 'make @ /seeds/prHistory', 'check @ /seeds/prHistory'])
    expect(seen.spent.map((s) => s.spent.costUsd)).toEqual([0.001, 0.002, 0.01, 0.01])
    expect(stepsOf(answer)[0]!.status).toBe('passed')
  })

  it('writes seeds.log beside environment.log as it goes, with the whole output and the exit code', async () => {
    const seen = seenOf()
    const answers = [probe, chosen, act, act]
    const machine = up(
      { web: { port: 47811, tcp: false } },
      join(root, 'env'),
    )(
      parts(seen, answers, {
        seedFiles: files,
        sandboxHere: Effect.void,
        seedShell: () =>
          Effect.succeed(
            answering([], {
              onMake: (o) => {
                o.onOutput('first\n')
                o.onOutput('second\n')
              },
            }),
          ),
      }),
    )
    await run(seen, machine, { useCases: seedUseCases(), seeds: 'e2e/seeds' })
    const log = readFileSync(join(root, 'run', 'verify', '0-1', 'seeds.log'), 'utf8')
    expect(log).toContain('=== given: prHistory one merged PR')
    expect(log).toContain('[prHistory run] $ make')
    expect(log).toContain('first\nsecond\n')
    expect(log).toContain('exit code 0')
    expect(log).toContain('[prHistory run] answer: {"made":true,"message":"made"}')
    expect(log).toContain('prHistory: took')
    expect(existsSync(join(root, 'run', 'verify', '0-1', 'environment.log'))).toBe(true)
  })

  it('a /tcp port is said in seeds.log and in the given: step’s result', async () => {
    const seen = seenOf()
    const machine = up(
      { web: { port: 47811, tcp: false }, db: { port: 47812, tcp: true } },
      join(root, 'env'),
    )(
      parts(seen, [probe, chosen, act, act], {
        seedFiles: files,
        sandboxHere: Effect.void,
        seedShell: () => Effect.succeed(answering()),
      }),
    )
    const answer = await run(seen, machine, { useCases: seedUseCases(), seeds: 'e2e/seeds' })
    const sentence = 'every port on this machine was reachable: the environment declares a /tcp port'
    expect(readFileSync(join(root, 'run', 'verify', '0-1', 'seeds.log'), 'utf8')).toContain(sentence)
    expect(stepsOf(answer)[0]!.message).toBe(sentence)
  })

  it('a host that cannot sandbox ends the run as an environment failure, and the shell is never made', async () => {
    const seen = seenOf()
    let made = 0
    const machine = up(
      {},
      join(root, 'env'),
    )(
      parts(seen, [probe, chosen], {
        seedFiles: files,
        sandboxHere: Effect.fail({ message: 'bubblewrap is not installed' }),
        seedShell: () => {
          made += 1
          return Effect.die('never')
        },
      }),
    )
    const answer = await run(seen, machine, { useCases: seedUseCases(), seeds: 'e2e/seeds' })
    expect(answer).toMatchObject({ _tag: 'EnvironmentFailed' })
    expect((answer as { said: string }).said).toContain('bubblewrap is not installed')
    expect(made).toBe(0)
  })

  it('a seeds.log that cannot be written ends the run as an environment failure, not a case that passed', async () => {
    const seen = seenOf()
    const machine = up(
      { web: { port: 47811, tcp: false } },
      join(root, 'env'),
    )(
      parts(seen, [probe, chosen, act, act], {
        seedFiles: files,
        sandboxHere: Effect.void,
        seedShell: (ctx) => {
          // A directory where the file is: every later append fails, as a full disk's would.
          rmSync(join(ctx.logDir, 'seeds.log'))
          mkdirSync(join(ctx.logDir, 'seeds.log'))
          return Effect.succeed(answering())
        },
      }),
    )
    const answer = await run(seen, machine, { useCases: seedUseCases(), seeds: 'e2e/seeds' })
    expect(answer).toMatchObject({ _tag: 'EnvironmentFailed' })
    expect((answer as { said: string }).said).toContain('seeds.log could not be written')
  })

  it('a seed model the runtime does not have ends the run before anything is started, and the probe is billed', async () => {
    const seen = seenOf()
    const unknown: ModelAnswer = { answer: null, costUsd: null, failure: 'crash: model claude-haiku-555-55 not found' }
    const machine = up(
      {},
      join(root, 'env'),
    )(parts(seen, [unknown], { seedFiles: files, sandboxHere: Effect.void, seedShell: () => Effect.die('never') }))
    const answer = await run(seen, machine, {
      useCases: seedUseCases(),
      seeds: 'e2e/seeds',
      seedModel: 'claude-haiku-555-55',
    })
    expect(answer).toMatchObject({ _tag: 'EnvironmentFailed' })
    expect((answer as { said: string }).said).toContain('claude-haiku-555-55')
    expect((answer as { said: string }).said).toContain('not found')
    expect(seen.started).toEqual([])
    expect(seen.asked).toBe(1)
    expect(seen.spent).toHaveLength(1)
  })

  it('cases with no given: line never asks the seed model, whatever the model account says', async () => {
    const seen = seenOf()
    const machine = up({}, join(root, 'env'))(parts(seen, [act, act, read], { seedFiles: files }))
    const answer = await run(seen, machine, { seeds: 'e2e/seeds', seedModel: 'claude-haiku-5-5' })
    expect(answer._tag).toBe('Read')
    // Every call made is the cases' own: the first ask is a `do:`, so no probe was in front of it.
    expect(seen.spent.length).toBe(seen.asked)
  })

  it('an operator’s cancel during the probe is an interruption, not an unavailable seed model', async () => {
    const seen = seenOf()
    const abort = new AbortController()
    const machine = up(
      {},
      join(root, 'env'),
    )(
      parts(seen, [], {
        seedFiles: files,
        model: (): Model => ({
          ask: () =>
            Effect.sync(() => {
              seen.asked += 1
              abort.abort()
              return { answer: null, costUsd: null, failure: 'aborted: the call was cancelled' } satisfies ModelAnswer
            }),
        }),
      }),
    )
    const answer = await run(seen, machine, {
      useCases: seedUseCases(),
      seeds: 'e2e/seeds',
      seedModel: 'claude-haiku-5-5',
      signal: abort.signal,
    })
    expect(answer._tag).toBe('Interrupted')
    expect(seen.started).toEqual([])
  })

  it('a lock that appears after the start check stops the probe before it is dispatched', async () => {
    const seen = seenOf()
    let checks = 0
    const machine = up({}, join(root, 'env'))(parts(seen, [probe], { seedFiles: files }))
    const answer = await run(seen, machine, {
      useCases: seedUseCases(),
      seeds: 'e2e/seeds',
      seedModel: 'claude-haiku-5-5',
      locked: () => Effect.sync(() => (++checks > 1 ? 'the day’s ceiling is reached' : null)),
    })
    expect(answer._tag).toBe('Locked')
    expect(seen.asked).toBe(0)
  })

  it('a seed whose model is unavailable is an environment failure, though its step reads failed (#1699)', async () => {
    const seen = seenOf()
    const down: ModelAnswer = { answer: null, costUsd: null, failure: 'crash: the runtime is down' }
    const machine = up(
      { web: { port: 47811, tcp: false } },
      join(root, 'env'),
    )(
      parts(seen, [probe, down, act, act], {
        seedFiles: files,
        sandboxHere: Effect.void,
        seedShell: () => Effect.die('never'),
      }),
    )
    const answer = await run(seen, machine, { useCases: seedUseCases(), seeds: 'e2e/seeds' })
    expect(answer._tag).toBe('EnvironmentFailed')
    expect((answer as { said: string }).said).toContain('the runtime is down')
  })

  it('a seed that meets a lock is a lock, not a red (#1699)', async () => {
    const seen = seenOf()
    let checks = 0
    const machine = up(
      { web: { port: 47811, tcp: false } },
      join(root, 'env'),
    )(
      parts(seen, [probe, chosen, act, act], {
        seedFiles: files,
        sandboxHere: Effect.void,
        seedShell: () => Effect.succeed(answering()),
      }),
    )
    const answer = await run(seen, machine, {
      useCases: seedUseCases(),
      seeds: 'e2e/seeds',
      locked: () => Effect.sync(() => (++checks > 2 ? 'the day’s ceiling is reached' : null)),
    })
    expect(answer._tag).toBe('Locked')
  })

  it('a seed that did not take is red, not an environment failure (#1699)', async () => {
    const seen = seenOf()
    const machine = up(
      { web: { port: 47811, tcp: false } },
      join(root, 'env'),
    )(
      parts(seen, [probe, chosen, act, act], {
        seedFiles: files,
        sandboxHere: Effect.void,
        seedShell: () => Effect.succeed(() => Effect.succeed({ exitCode: 1, timedOut: false, stdout: '' })),
      }),
    )
    const answer = await run(seen, machine, { useCases: seedUseCases(), seeds: 'e2e/seeds' })
    expect(answer._tag).toBe('Read')
    expect(stepsOf(answer)[0]).toMatchObject({
      status: 'failed',
      message: expect.stringContaining('the seed did not take'),
    })
    expect(stepsOf(answer)[0]!.message).toMatch(/seeds\.log: .*seeds\.log\nseed invocation: [0-9a-f-]{36}-1$/)
  })

  it('without verify.seeds in the request a given: is still broken, no seed declared', async () => {
    const seen = seenOf()
    const answer = await run(seen, parts(seen, [act, act]), { useCases: seedUseCases() })
    expect(stepsOf(answer)[0]).toMatchObject({ status: 'broken', message: 'no seed declared' })
  })
})

describe('every use case starts from clean data (#1696)', () => {
  /** An environment that counts its starts and stops, and offers a `reset` only when asked to. */
  const counting = (reset: 'none' | 'ok' | 'fails', failStart: number | null = null) => {
    const log: string[] = []
    let starts = 0
    const startEnvironment = ((_spec: unknown, _options: StartOptions) =>
      Effect.gen(function* () {
        starts += 1
        const n = starts
        if (n === failStart) {
          log.push(`start ${n} failed`)
          return yield* Effect.fail({
            _tag: 'EnvironmentFailed',
            step: 'start',
            message: 'no',
            tail: '',
            interrupted: false,
          })
        }
        yield* Effect.addFinalizer(() => Effect.sync(() => void log.push(`stop ${n}`)))
        log.push(`start ${n}`)
        return {
          base: `http://127.0.0.1:${n}`,
          dir: '',
          ports: {},
          processEnv: {},
          cwd: root,
          reset:
            reset === 'none'
              ? null
              : reset === 'ok'
                ? Effect.sync(() => void log.push(`reset ${n}`))
                : Effect.fail({
                    _tag: 'EnvironmentFailed',
                    step: 'reset',
                    message: 'reset exited 1',
                    tail: '',
                    interrupted: false,
                  }),
        }
      })) as unknown as MachineParts['startEnvironment']
    return { log, startEnvironment }
  }
  const visited = (): string[] => []

  it('with a reset, one start: the reset runs once, between the two cases', async () => {
    const seen = seenOf()
    const env = counting('ok')
    const answer = await run(seen, parts(seen, [act, read], { startEnvironment: env.startEnvironment }))
    expect(answer._tag).toBe('Read')
    expect(env.log).toEqual(['start 1', 'reset 1', 'stop 1'])
    void visited
  })

  it('without a reset, the environment is stopped and started again, and the next case is handed the new base', async () => {
    const seen = seenOf()
    const env = counting('none')
    const bases: string[] = []
    const answer = await run(
      seen,
      parts(seen, [act, read], {
        startEnvironment: env.startEnvironment,
        runCases: ((cases: UseCase[], deps: Parameters<typeof runCases>[1]) =>
          runCases(cases, {
            ...deps,
            browser: {
              useCase: (n, body) =>
                body({
                  ...page,
                  goto: (url: string) => Effect.sync(() => (bases.push(url), { note: null, status: null })),
                }).pipe(Effect.map((value) => ({ value, trace: new Uint8Array([9]), traceError: null }))),
            },
          })) as unknown as MachineParts['runCases'],
      }),
    )
    expect(answer._tag).toBe('Read')
    expect(env.log).toEqual(['start 1', 'stop 1', 'start 2', 'stop 2'])
    expect(bases).toEqual(['http://127.0.0.1:1/', 'http://127.0.0.1:2/'])
  })

  it('a reset that fails falls back to a restart and says so in environment.log', async () => {
    const seen = seenOf()
    const env = counting('fails')
    const answer = await run(seen, parts(seen, [act, read], { startEnvironment: env.startEnvironment }))
    expect(answer._tag).toBe('Read')
    expect(env.log).toEqual(['start 1', 'stop 1', 'start 2', 'stop 2'])
    const dir = join(root, 'run', 'verify')
    const logs = readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith('environment.log'))
    const text = logs.map((f) => readFileSync(join(dir, String(f)), 'utf8')).join('')
    expect(text).toContain('reset failed (reset exited 1); restarting the environment')
  })

  it('a reset removes the last case’s cookies.txt, and a restart is not needed for that (#1699)', async () => {
    const seen = seenOf()
    const dir = join(root, 'cookie-env')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'cookies.txt'), '127.0.0.1\tFALSE\t/\tFALSE\t0\tsid\tabc\n')
    const startEnvironment = (() =>
      Effect.succeed({
        base: 'http://127.0.0.1:1',
        dir,
        ports: {},
        processEnv: {},
        cwd: root,
        reset: Effect.void,
      })) as unknown as MachineParts['startEnvironment']
    const answer = await run(seen, parts(seen, [act, read], { startEnvironment }))
    expect(answer._tag).toBe('Read')
    expect(existsSync(join(dir, 'cookies.txt'))).toBe(false)
  })

  it('a restart that fails is an environment failure that keeps the finished case', async () => {
    const seen = seenOf()
    const env = counting('none', 2)
    const answer = await run(seen, parts(seen, [act, read], { startEnvironment: env.startEnvironment }))
    expect(answer._tag).toBe('EnvironmentFailed')
    expect(answer._tag === 'EnvironmentFailed' && answer.completed?.map((c) => c.name)).toEqual(['Saving'])
    expect(env.log).toEqual(['start 1', 'stop 1', 'start 2 failed'])
  })

  it('one case: no reset and no restart', async () => {
    const seen = seenOf()
    const env = counting('ok')
    const one = useCases().slice(0, 1)
    const answer = await run(seen, parts(seen, [act, read], { startEnvironment: env.startEnvironment }), {
      useCases: one,
    })
    expect(answer._tag).toBe('Read')
    expect(env.log).toEqual(['start 1', 'stop 1'])
  })
})
