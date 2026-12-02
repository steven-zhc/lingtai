/**
 * The runner (ADR 0132 §2–§4): a parsed script, one step at a time, in a browser. The model only picks
 * an element (`do:`) or reads a value (`check:`); code checks the value came from that element and does
 * every comparison. The model is never shown the expected value.
 */
import { Clock, Effect } from 'effect'

import {
  type Browser,
  type JsonSchema,
  type Model,
  type ModelAnswer,
  type Page,
  type PageAction,
  type Seed,
  type Spent,
  STEP_MODEL,
  type WriteFailed,
} from './ports.ts'
import { type ResultWriter, type StepOutcome, type StepStatus, type UseCaseOutcome, statusOf } from './result.ts'
import type { CheckOp, Step, UseCase } from './script.ts'

export const ACT_SYSTEM = `You operate a web page for an acceptance test, one step at a time.
You get one instruction and an accessibility snapshot of the page, where elements carry [ref=eN].
Answer with the single element the instruction means and the action to perform on it.
If no element on the page matches the instruction, answer ref null and say why. Never guess a ref that is not in the snapshot.`

export const ACT_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    ref: { type: ['string', 'null'] },
    action: { enum: ['click', 'fill', 'press', 'hover'] },
    value: { type: 'string', description: 'text to fill or key to press; empty otherwise' },
    reason: { type: 'string' },
  },
  required: ['ref', 'action', 'reason'],
}

export const EXTRACT_SYSTEM = `You read values off a web page for an acceptance test.
You get a description of one thing on the page and an accessibility snapshot where elements carry [ref=eN].
When the description asks for the page's address, return it with ref "url".
Return the value exactly as the page shows it (its visible text, verbatim; for a link target, the URL), and the ref of the element you read it from.
For a list ("in order", "top to bottom"), return the items joined by ", " and the ref of the element that contains them all.
If the thing described is not on the page, answer found false. Do not invent or normalise text.`

export const EXTRACT_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    found: { type: 'boolean' },
    value: { type: 'string' },
    ref: { type: ['string', 'null'] },
    reason: { type: 'string' },
  },
  required: ['found', 'value', 'ref'],
}

export interface RunDeps {
  browser: Browser
  model: Model
  /** Absent: a `given:` is broken, *no seed declared*. */
  seed?: Seed
  spent: Spent
  write: ResultWriter
  /** The application's address; `do: open /x` goes to `base + /x`. */
  base: string
  signal: AbortSignal
  /** Makes model call ids unique across runs. */
  runStamp: string
}

export type RunEnd = 'finished' | 'unreachable' | 'interrupted'
export interface RunSummary {
  end: RunEnd
  results: UseCaseOutcome[]
}

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim()

export function compare(op: CheckOp, actual: string, expected: string): boolean {
  const a = norm(actual)
  switch (op) {
    case '=':
      return a === norm(expected)
    case 'contains':
      return a.includes(norm(expected))
    case 'matches':
      return new RegExp(expected).test(a)
    case 'count =':
      return a.split(', ').filter(Boolean).length === Number(expected)
  }
}

/** The step as its script line reads, for Allure's step name. */
export function stepName(step: Step): string {
  switch (step.kind) {
    case 'given':
      return `given: ${step.name} ${JSON.stringify(step.args)}`
    case 'open':
      return `do: open ${step.path}`
    case 'do':
      return `do: ${step.instruction}`
    case 'check':
      return `check: ${step.description} ${step.op} ${step.op === 'matches' ? step.expected : JSON.stringify(step.expected)}`
    case 'style':
      return `check: style ${step.property} of ${step.description} = ${JSON.stringify(step.expected)}`
    case 'look':
      return `look: ${step.question}`
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

type Act = { ref: string | null; action: PageAction; value: string; reason: string }
type Read = { found: boolean; value: string; ref: string | null; reason: string }

/** The answer is validated here and not trusted to `--json-schema`: anything else is *did not answer*. */
function asAct(a: unknown): Act | null {
  if (!isRecord(a)) return null
  const ref = a['ref']
  const action = a['action']
  if (ref !== null && typeof ref !== 'string') return null
  if (action !== 'click' && action !== 'fill' && action !== 'press' && action !== 'hover') return null
  return {
    ref: ref === '' ? null : ref,
    action,
    value: typeof a['value'] === 'string' ? a['value'] : '',
    reason: typeof a['reason'] === 'string' ? a['reason'] : '',
  }
}

function asRead(a: unknown): Read | null {
  if (!isRecord(a)) return null
  const ref = a['ref']
  if (typeof a['found'] !== 'boolean') return null
  if (a['found'] && typeof a['value'] !== 'string') return null
  if (ref !== null && ref !== undefined && typeof ref !== 'string') return null
  return {
    found: a['found'],
    value: typeof a['value'] === 'string' ? a['value'] : '',
    ref: typeof ref === 'string' && ref !== '' ? ref : null,
    reason: typeof a['reason'] === 'string' ? a['reason'] : '',
  }
}

type Done = { status: StepStatus; message: string | null }
const ok: Done = { status: 'passed', message: null }
const fail = (message: string): Done => ({ status: 'failed', message })
const broken = (message: string): Done => ({ status: 'broken', message })

const inSnapshot = (snapshot: string, ref: string): boolean => snapshot.includes(`[ref=${ref}]`)

/** Runs one use case's steps on a page. Never fails: every problem is a step's status. */
function runSteps(
  uc: UseCase,
  page: Page,
  deps: RunDeps,
  state: { reached: boolean; unreachable: boolean; calls: number },
): Effect.Effect<StepOutcome[]> {
  return Effect.gen(function* () {
    const out: StepOutcome[] = []

    const ask = (prompt: string, schema: JsonSchema, line: number, tries: number): Effect.Effect<ModelAnswer> =>
      Effect.gen(function* () {
        state.calls += 1
        const t0 = yield* Clock.currentTimeMillis
        const answer = yield* deps.model.ask({
          prompt,
          schema,
          model: STEP_MODEL,
          signal: deps.signal,
          callId: `verify:${deps.runStamp}:${uc.line}:${line}:${tries}`,
        })
        const t1 = yield* Clock.currentTimeMillis
        yield* deps.spent({
          costUsd: answer.costUsd,
          ...(answer.usage === undefined ? {} : { usage: answer.usage }),
          ms: t1 - t0,
        })
        return answer
      })

    const doStep = (step: Step): Effect.Effect<Done> =>
      Effect.gen(function* () {
        switch (step.kind) {
          case 'given': {
            if (deps.seed === undefined) return broken('no seed declared')
            return yield* deps.seed(step.name, step.args).pipe(
              Effect.map(() => ok),
              Effect.catch((e) => Effect.succeed(broken(e.message))),
            )
          }
          case 'open': {
            const url = deps.base.replace(/\/$/, '') + step.path
            return yield* page.goto(url).pipe(
              Effect.map(() => {
                state.reached = true
                return ok
              }),
              Effect.catch((e) => {
                if (!state.reached && /net::ERR_/.test(e.message)) {
                  state.unreachable = true
                  return Effect.succeed(broken(`base not reachable: ${deps.base}`))
                }
                return Effect.succeed(broken(e.message))
              }),
            )
          }
          case 'do':
            return yield* doInstruction(step.line, step.instruction)
          case 'check':
            return yield* checkValue(step)
          case 'style':
            return { status: 'skipped', message: 'not run before #1642' } as Done
          case 'look':
            return { status: 'skipped', message: 'not run before #1643' } as Done
        }
      })

    const doInstruction = (line: number, instruction: string): Effect.Effect<Done> =>
      Effect.gen(function* () {
        for (let tries = 1; ; tries++) {
          const snapshot = yield* page.snapshot().pipe(Effect.result)
          if (snapshot._tag === 'Failure') return broken(snapshot.failure.message)
          const got = yield* ask(
            `${ACT_SYSTEM}\n\nInstruction: ${instruction}\n\nSnapshot:\n${snapshot.success}`,
            ACT_SCHEMA,
            line,
            tries,
          )
          const act = asAct(got.answer)
          if (act === null) {
            // Only an answer that never came is asked again; a ref the model named is not.
            if (tries < 2) continue
            return fail(`the model did not answer${got.failure === null ? '' : `: ${got.failure}`}`)
          }
          if (act.ref === null) return fail(`no element: ${act.reason}`)
          if (!inSnapshot(snapshot.success, act.ref)) return fail(`ref ${act.ref} is not in the snapshot`)
          return yield* page.act(act.ref, act.action, act.value).pipe(
            Effect.map(() => ok),
            Effect.catch((e) => Effect.succeed(fail(`${act.action} on ${act.ref}: ${e.message}`))),
          )
        }
      })

    const checkValue = (step: Extract<Step, { kind: 'check' }>): Effect.Effect<Done> =>
      Effect.gen(function* () {
        let last: Done = fail('not run')
        for (let tries = 1; tries <= 2; tries++) {
          const snapshot = yield* page.snapshot().pipe(Effect.result)
          if (snapshot._tag === 'Failure') return broken(snapshot.failure.message)
          // The expected value is not in this prompt: the model reads, code compares.
          const got = yield* ask(
            `${EXTRACT_SYSTEM}\n\nDescribe: ${step.description}\n\nPage address: ${page.url()}\n\nSnapshot:\n${snapshot.success}`,
            EXTRACT_SCHEMA,
            step.line,
            tries,
          )
          const read = asRead(got.answer)
          if (read === null) {
            last = fail(`the model did not answer${got.failure === null ? '' : `: ${got.failure}`}`)
            continue
          }
          if (!read.found) {
            last = fail(`not found: ${read.reason}`)
            continue
          }
          if (read.ref === null) {
            last = fail('provenance: the model named no element it read the value from')
            continue
          }
          if (read.ref === 'url') {
            if (!page.url().includes(read.value)) {
              last = fail(`provenance: "${read.value}" is not in the address ${page.url()}`)
              continue
            }
          } else {
            if (!inSnapshot(snapshot.success, read.ref)) {
              last = fail(`ref ${read.ref} is not in the snapshot`)
              continue
            }
            const el = yield* page.textContent(read.ref).pipe(Effect.result)
            if (el._tag === 'Failure') {
              last = fail(`ref ${read.ref}: ${el.failure.message}`)
              continue
            }
            const text = norm(el.success.text)
            const parts = norm(read.value).split(', ')
            const inElement = parts.every(
              (p) => text.includes(p) || (el.success.href !== '' && el.success.href.includes(p)),
            )
            if (!inElement) {
              last = fail(`provenance: "${read.value}" is not in ${read.ref}'s text "${text.slice(0, 200)}"`)
              continue
            }
          }
          if (compare(step.op, read.value, step.expected)) return ok
          last = fail(`got "${read.value}", want ${step.op} "${step.expected}"`)
        }
        return last
      })

    let halted = false
    for (const step of uc.steps) {
      const name = stepName(step)
      const start = yield* Clock.currentTimeMillis
      if (deps.signal.aborted && !halted) {
        halted = true
        out.push({
          line: step.line,
          name,
          status: 'broken',
          message: 'interrupted',
          screenshot: null,
          start,
          stop: start,
        })
        continue
      }
      if (halted) {
        const reason = out.some((s) => s.message === 'interrupted')
          ? 'interrupted'
          : 'an earlier step ended this use case'
        out.push({ line: step.line, name, status: 'skipped', message: reason, screenshot: null, start, stop: start })
        continue
      }
      const done = yield* doStep(step)
      const stop = yield* Clock.currentTimeMillis
      let screenshot: Uint8Array | null = null
      if (done.status !== 'skipped') {
        screenshot = yield* page.screenshot().pipe(Effect.orElseSucceed(() => null))
      }
      out.push({ line: step.line, name, status: done.status, message: done.message, screenshot, start, stop })
      // A failed `do:` and any broken step end the use case; a failed `check:` does not.
      if (done.status === 'broken' || (done.status === 'failed' && step.kind === 'do')) halted = true
    }
    return out
  })
}

const skippedUseCase = (uc: UseCase, message: string, at: number): UseCaseOutcome => ({
  name: uc.name,
  line: uc.line,
  status: 'broken',
  message,
  steps: uc.steps.map((s) => ({
    line: s.line,
    name: stepName(s),
    status: 'skipped' as const,
    message,
    screenshot: null,
    start: at,
    stop: at,
  })),
  trace: null,
  start: at,
  stop: at,
})

export function runScript(useCases: readonly UseCase[], deps: RunDeps): Effect.Effect<RunSummary, WriteFailed> {
  return Effect.gen(function* () {
    const results: UseCaseOutcome[] = []
    const state = { reached: false, unreachable: false, calls: 0 }
    let end: RunEnd = 'finished'

    for (let i = 0; i < useCases.length; i++) {
      const uc = useCases[i]!
      if (deps.signal.aborted) {
        end = 'interrupted'
        break
      }
      const start = yield* Clock.currentTimeMillis
      const ran = yield* deps.browser.useCase(uc.name, (page) => runSteps(uc, page, deps, state)).pipe(Effect.result)
      const stop = yield* Clock.currentTimeMillis
      let outcome: UseCaseOutcome
      if (ran._tag === 'Failure') {
        // The browser or the page is gone: this use case is broken, the loop goes on.
        outcome = skippedUseCase(uc, ran.failure.message, start)
        outcome.stop = stop
      } else {
        const steps = ran.success.value
        const status = statusOf(steps)
        const bad = steps.find((s) => s.status === 'broken' || s.status === 'failed')
        outcome = {
          name: uc.name,
          line: uc.line,
          status,
          message: status === 'passed' ? null : (bad?.message ?? null),
          steps,
          trace: ran.success.trace,
          start,
          stop,
        }
      }
      yield* deps.write(outcome)
      results.push(outcome)
      if (state.unreachable) {
        end = 'unreachable'
        for (const rest of useCases.slice(i + 1)) {
          const o = skippedUseCase(rest, `base not reachable: ${deps.base}`, stop)
          yield* deps.write(o)
          results.push(o)
        }
        break
      }
      if (deps.signal.aborted) {
        end = 'interrupted'
        break
      }
    }
    return { end, results }
  })
}

export const exitCodeOf = (summary: RunSummary): number => {
  if (summary.end === 'interrupted') return 130
  if (summary.end === 'unreachable') return 2
  return summary.results.every((r) => r.status === 'passed') ? 0 : 1
}
