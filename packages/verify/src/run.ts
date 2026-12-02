/**
 * The runner (ADR 0132 §2–§4): a parsed script, one step at a time, in a browser. The model only picks
 * an element (`do:`) or reads a value (`check:`); code checks the value came from that element and does
 * every comparison. The model is never shown the expected value.
 */
import { Clock, Effect } from 'effect'

import { sameColor } from './color.ts'
import {
  type Browser,
  type JsonSchema,
  type Model,
  type ModelAnswer,
  type Page,
  type Boxes,
  type PageAction,
  type Seed,
  type Spent,
  type Stash,
  LOOK_MODEL,
  STEP_MODEL,
  type WriteFailed,
} from './ports.ts'
import {
  type LookOutcome,
  type ResultWriter,
  type StepOutcome,
  type StepStatus,
  type UseCaseOutcome,
  statusOf,
} from './result.ts'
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

/** The model only finds the element. It is never shown the property or the expected value (ADR 0132 §3). */
export const PICK_SYSTEM = `You find one element on a web page for an acceptance test.
You get a description and an accessibility snapshot of the page, where elements carry [ref=eN].
Answer with the ref of the one element the description names, or found: false when it is not on the page.
Never invent a ref: the ref must be one that appears in the snapshot.`

export const PICK_SCHEMA: JsonSchema = {
  type: 'object',
  properties: { found: { type: 'boolean' }, ref: { type: ['string', 'null'] }, reason: { type: 'string' } },
  required: ['found', 'ref'],
}

export const JUDGE_SYSTEM = `You judge a screenshot for an acceptance test. Read the image file you are given with the Read tool,
then answer the question about what it shows: YES, NO, or INVALID when the screenshot cannot answer it. Give the reason in one or two sentences, naming what you saw.`

export const JUDGE_SCHEMA: JsonSchema = {
  type: 'object',
  properties: { verdict: { enum: ['YES', 'NO', 'INVALID'] }, reason: { type: 'string' } },
  required: ['verdict', 'reason'],
}

export interface RunDeps {
  browser: Browser
  model: Model
  /** Absent: a `given:` is broken, *no seed declared*. */
  seed?: Seed
  spent: Spent
  /** Puts a `look:`'s screenshot on disk, in the results directory, before the model is asked to read it. */
  stash: Stash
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
  const value = a['value']
  const reason = a['reason']
  if (ref !== null && typeof ref !== 'string') return null
  if (action !== 'click' && action !== 'fill' && action !== 'press' && action !== 'hover') return null
  if (value !== undefined && typeof value !== 'string') return null
  if (typeof reason !== 'string') return null
  return { ref: ref === '' ? null : ref, action, value: value ?? '', reason }
}

/** A `look:` answer: anything outside the schema is not a verdict. */
function asLook(a: unknown): { verdict: LookOutcome['verdict']; reason: string } | null {
  if (!isRecord(a)) return null
  const verdict = a['verdict']
  const reason = a['reason']
  if (verdict !== 'YES' && verdict !== 'NO' && verdict !== 'INVALID') return null
  if (typeof reason !== 'string') return null
  return { verdict, reason }
}

function asRead(a: unknown): Read | null {
  if (!isRecord(a)) return null
  const ref = a['ref']
  const value = a['value']
  const reason = a['reason']
  if (typeof a['found'] !== 'boolean') return null
  if (typeof value !== 'string') return null
  if (ref !== null && typeof ref !== 'string') return null
  if (reason !== undefined && typeof reason !== 'string') return null
  return { found: a['found'], value, ref: ref === '' ? null : ref, reason: reason ?? '' }
}

function asPick(a: unknown): { found: boolean; ref: string | null; reason: string } | null {
  if (!isRecord(a)) return null
  const ref = a['ref']
  const reason = a['reason']
  if (typeof a['found'] !== 'boolean') return null
  if (ref !== null && typeof ref !== 'string') return null
  if (reason !== undefined && typeof reason !== 'string') return null
  return { found: a['found'], ref: ref === '' ? null : ref, reason: reason ?? '' }
}

/** One pixel of slack: scroll and client sizes are rounded integers, and a rect is fractional. */
const SLACK = 1

/** How an element overflows its own box or its parent's, as sentences; empty when it fits. */
export function overflowOf(b: Boxes): string[] {
  if (!b.hasBox) return ['has no box, so it cannot be said to fit']
  const out: string[] = []
  // An inline element has no client box: its parent is the only box that can be overflowed.
  if (!b.inline) {
    const w = b.scroll.w - b.client.w
    const h = b.scroll.h - b.client.h
    if (w > SLACK) out.push(`overflows its own box by ${w}px right`)
    if (h > SLACK) out.push(`overflows its own box by ${h}px bottom`)
  }
  if (b.parent !== null) {
    const sides = [
      ['top', b.parent.top - b.rect.top],
      ['right', b.rect.right - b.parent.right],
      ['bottom', b.rect.bottom - b.parent.bottom],
      ['left', b.parent.left - b.rect.left],
    ] as const
    for (const [side, px] of sides) {
      if (px > SLACK) out.push(`extends ${Math.round(px)}px past its parent ${side}`)
    }
  }
  return out
}

/** Every part, in order, each after the one before it: a reordered or repeated list is not in the text. */
function partsInOrder(text: string, parts: readonly string[]): boolean {
  let at = 0
  for (const p of parts) {
    const i = text.indexOf(p, at)
    if (i < 0) return false
    at = i + p.length
  }
  return true
}

/** The address as the page has it, or without its origin; never a fragment of it. */
function isAddress(actual: string, value: string): boolean {
  const v = norm(value)
  if (v === '') return false
  if (v === actual) return true
  try {
    const u = new URL(actual)
    return v === u.pathname + u.search + u.hash
  } catch {
    return false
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
  out: StepOutcome[],
): Effect.Effect<StepOutcome[]> {
  return Effect.gen(function* () {
    const call = (
      prompt: string,
      schema: JsonSchema,
      callTag: string,
      model: string,
      read?: string,
    ): Effect.Effect<ModelAnswer> =>
      Effect.gen(function* () {
        state.calls += 1
        const t0 = yield* Clock.currentTimeMillis
        const answer = yield* deps.model.ask({
          prompt,
          schema,
          model,
          signal: deps.signal,
          callId: `verify:${deps.runStamp}:${uc.line}:${callTag}`,
          ...(read === undefined ? {} : { read }),
        })
        const t1 = yield* Clock.currentTimeMillis
        yield* deps.spent({
          costUsd: answer.costUsd,
          ...(answer.usage === undefined ? {} : { usage: answer.usage }),
          ms: t1 - t0,
          model,
        })
        return answer
      })

    const ask = (prompt: string, schema: JsonSchema, line: number, tries: number): Effect.Effect<ModelAnswer> =>
      call(prompt, schema, `${line}:${tries}`, STEP_MODEL)

    /**
     * `look:` (ADR 0132 §10): one screenshot of its own, on disk before the call, one question, an observation.
     * It always passes, whatever the verdict, and so an INVALID stands for every way it could not answer; the
     * one exception is being stopped, which is not a verdict.
     */
    const lookStep = (
      step: Extract<Step, { kind: 'look' }>,
    ): Effect.Effect<{ done: Done; screenshot: Uint8Array | null; look?: LookOutcome }> =>
      Effect.gen(function* () {
        const invalid = (
          reason: string,
          screenshot: Uint8Array | null,
          where: { path: string | null; source: string | null },
          model: string | null,
        ) => ({
          done: ok,
          screenshot,
          look: {
            verdict: 'INVALID' as const,
            reason,
            model,
            screenshotPath: where.path,
            screenshotSource: where.source,
          },
        })
        const none = { path: null, source: null }
        const shot = yield* page.screenshot().pipe(Effect.result)
        if (shot._tag === 'Failure') return invalid(`no screenshot: ${shot.failure.message}`, null, none, null)
        const stashed = yield* deps.stash(shot.success, 'png').pipe(Effect.result)
        // Kept in memory and written with the use case, so the evidence still reaches the report.
        if (stashed._tag === 'Failure') {
          return invalid(`no screenshot: ${stashed.failure.message}`, shot.success, none, null)
        }
        const where = { path: stashed.success.path, source: stashed.success.source }
        const got = yield* call(
          `${JUDGE_SYSTEM}\n\nQuestion: ${step.question}\n\nScreenshot: ${where.path}`,
          JUDGE_SCHEMA,
          `${step.line}:look`,
          LOOK_MODEL,
          where.path,
        )
        if (deps.signal.aborted) return { done: broken('interrupted'), screenshot: null }
        const judged = asLook(got.answer)
        if (judged === null) {
          const why =
            got.answer === null
              ? `the model did not answer${got.failure === null ? '' : `: ${got.failure}`}`
              : `answer outside the schema: ${JSON.stringify(got.answer).slice(0, 200)}`
          return invalid(why, null, where, LOOK_MODEL)
        }
        return {
          done: ok,
          screenshot: null,
          look: { ...judged, model: LOOK_MODEL, screenshotPath: where.path, screenshotSource: where.source },
        }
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
            return yield* checkStyle(step)
          case 'look':
            // Taken by the loop below, which owns this step's one screenshot.
            return ok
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
          let actual = ''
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
            if (!isAddress(page.url(), read.value)) {
              last = fail(`provenance: "${read.value}" is not the address ${page.url()}`)
              continue
            }
            actual = page.url()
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
            const value = norm(read.value)
            const inElement =
              partsInOrder(text, value.split(', ')) || (el.success.href !== '' && el.success.href === value)
            if (!inElement) {
              last = fail(`provenance: "${read.value}" is not in ${read.ref}'s text "${text.slice(0, 200)}"`)
              continue
            }
          }
          if (read.ref !== 'url') actual = read.value
          if (compare(step.op, actual, step.expected)) return ok
          last = fail(`got "${actual}", want ${step.op} "${step.expected}"`)
        }
        return last
      })

    const checkStyle = (step: Extract<Step, { kind: 'style' }>): Effect.Effect<Done> =>
      Effect.gen(function* () {
        let last: Done = fail('not run')
        for (let tries = 1; tries <= 2; tries++) {
          const snapshot = yield* page.snapshot().pipe(Effect.result)
          if (snapshot._tag === 'Failure') return broken(snapshot.failure.message)
          // Neither the property nor the expected value is in this prompt: the model finds, code reads and compares.
          const got = yield* ask(
            `${PICK_SYSTEM}\n\nDescribe: ${step.description}\n\nSnapshot:\n${snapshot.success}`,
            PICK_SCHEMA,
            step.line,
            tries,
          )
          const pick = asPick(got.answer)
          if (pick === null) {
            last = fail(`the model did not answer${got.failure === null ? '' : `: ${got.failure}`}`)
            continue
          }
          if (!pick.found || pick.ref === null) {
            last = fail(`not found: ${pick.reason}`)
            continue
          }
          const ref = pick.ref
          if (!inSnapshot(snapshot.success, ref)) {
            last = fail(`ref ${ref} is not in the snapshot`)
            continue
          }
          // `none` is not a value of the CSS `overflow` property, so this reading takes nothing from it.
          if (step.property === 'overflow' && step.expected === 'none') {
            const boxes = yield* page.boxes(ref).pipe(Effect.result)
            if (boxes._tag === 'Failure') {
              last = fail(`ref ${ref}: ${boxes.failure.message}`)
              continue
            }
            const over = overflowOf(boxes.success)
            if (over.length === 0) return ok
            last = fail(`${step.description} ${over.join(' and ')}`)
            continue
          }
          const read = yield* page.style(ref, step.property, step.expected).pipe(Effect.result)
          if (read._tag === 'Failure') {
            last = fail(`ref ${ref}: ${read.failure.message}`)
            continue
          }
          if (read.success.kind === 'undefined-vars') {
            last = fail(`the page does not define ${read.success.names.join(', ')} on ${step.description}`)
            continue
          }
          // The parser has no browser, so this is a script it could not check: the application is not at fault.
          if (read.success.kind === 'invalid-expected') {
            return broken(`"${step.expected}" is not a value of ${step.property}`)
          }
          const actual = norm(read.success.actual)
          const expected = norm(read.success.expected)
          if (actual === '' || expected === '') {
            return broken(`${step.property} has no computed value of its own (a shorthand?): check a longhand instead`)
          }
          // Equal as text, or the same colour written in another space (`color(srgb 1 0 0)` and `rgb(255, 0, 0)`).
          if (actual === expected || sameColor(actual, expected)) return ok
          last = fail(`${step.property}: got "${actual}", want "${expected}" (from "${step.expected}")`)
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
      if (step.kind === 'look') {
        // Its own screenshot is the only one it has: a second, taken after the call, could differ from what was judged.
        // And the one step the screenshot is not owed to: a `look:` always passes (ADR 0132 §10), so a screenshot
        // that cannot be taken is an INVALID observation here, never a broken step.
        const l = yield* lookStep(step)
        const stop = yield* Clock.currentTimeMillis
        out.push({
          line: step.line,
          name,
          status: l.done.status,
          message: l.done.message,
          screenshot: l.screenshot,
          ...(l.look === undefined ? {} : { look: l.look }),
          start,
          stop,
        })
        if (l.done.status === 'broken') halted = true
        continue
      }
      const done = yield* doStep(step)
      const stop = yield* Clock.currentTimeMillis
      let screenshot: Uint8Array | null = null
      let final = done
      if (done.status !== 'skipped') {
        const shot = yield* page.screenshot().pipe(Effect.result)
        if (shot._tag === 'Success') screenshot = shot.success
        else {
          // The screenshot is evidence the step owes: without it the step is broken, whatever it did.
          final = {
            status: 'broken',
            message: `screenshot failed: ${shot.failure.message}${done.message === null ? '' : ` (${done.message})`}`,
          }
        }
      }
      out.push({ line: step.line, name, status: final.status, message: final.message, screenshot, start, stop })
      // A failed `do:` and any broken step end the use case; a failed `check:` does not.
      if (final.status === 'broken' || (final.status === 'failed' && step.kind === 'do')) halted = true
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

/** Resolves `'aborted'` when the signal does, so pending IO is interrupted rather than waited on. */
const whenAborted = (signal: AbortSignal): Effect.Effect<'aborted'> =>
  Effect.callback<'aborted'>((resume) => {
    if (signal.aborted) {
      resume(Effect.succeed('aborted'))
      return
    }
    const f = (): void => resume(Effect.succeed('aborted'))
    signal.addEventListener('abort', f, { once: true })
    return Effect.sync(() => signal.removeEventListener('abort', f))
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
      // The steps are kept here so that an interrupt, which abandons whatever is pending, still reports them.
      const done: StepOutcome[] = []
      // Only the steps are raced against the abort, inside the use case: the browser's own cleanup (saving
      // `trace.zip`) then runs to completion and the trace comes back with the interrupted result.
      const ran = yield* deps.browser
        .useCase(uc.name, (page) => Effect.raceFirst(runSteps(uc, page, deps, state, done), whenAborted(deps.signal)))
        .pipe(Effect.result)
      const stop = yield* Clock.currentTimeMillis
      let outcome: UseCaseOutcome
      if (ran._tag === 'Success' && ran.success.value === 'aborted') {
        const rest = uc.steps.slice(done.length).map((s, k): StepOutcome => ({
          line: s.line,
          name: stepName(s),
          status: k === 0 ? 'broken' : 'skipped',
          message: 'interrupted',
          screenshot: null,
          start: stop,
          stop,
        }))
        const steps = [...done, ...rest]
        outcome = {
          name: uc.name,
          line: uc.line,
          status: 'broken',
          message: 'interrupted',
          steps,
          trace: ran.success.trace,
          start,
          stop,
        }
        yield* deps.write(outcome)
        results.push(outcome)
        end = 'interrupted'
        break
      }
      if (ran._tag === 'Failure') {
        // The browser or the page is gone: this use case is broken, the loop goes on.
        outcome = skippedUseCase(uc, ran.failure.message, start)
        outcome.stop = stop
      } else {
        const steps = ran.success.value as StepOutcome[]
        const traceError = ran.success.traceError
        const status = traceError !== null && statusOf(steps) === 'passed' ? 'broken' : statusOf(steps)
        const bad = steps.find((s) => s.status === 'broken' || s.status === 'failed')
        const message = [bad?.message ?? null, traceError === null ? null : `trace.zip not saved: ${traceError}`]
          .filter((m): m is string => m !== null)
          .join('; ')
        outcome = {
          name: uc.name,
          line: uc.line,
          status,
          message: status === 'passed' ? null : message === '' ? null : message,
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
