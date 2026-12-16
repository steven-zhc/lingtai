/**
 * The runner (ADR 0132 §2–§4): a parsed cases, one step at a time, in a browser. The model only picks
 * an element (`do:`) or reads a value (`check:`); code checks the value came from that element and does
 * every comparison. The model is never shown the expected value.
 */
import { Clock, Effect } from 'effect'

import type { CheckOp, Step, UseCase } from './cases.ts'
import type { EnvironmentFailed } from './environment.ts'
import {
  type Browser,
  type JsonSchema,
  type Model,
  type ModelAnswer,
  type Page,
  type PageAction,
  PAGE_ACTIONS,
  type PageError,
  type FileMissing,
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

export const ACT_SYSTEM = `You operate a web page for an acceptance test, one step at a time.
You get one instruction and an accessibility snapshot of the page, where elements carry [ref=eN].
Answer with the single element the instruction means and the action to perform on it.
If no element on the page matches the instruction, answer ref null and say why. Never guess a ref that is not in the snapshot.
Exceptions, where ref null is an answer and not a missing element:
- scroll: ref null scrolls the page, and value is down, up, top or bottom (empty means down, one viewport); a ref scrolls that element into view.
- press: value is a Playwright key such as Enter or Control+K (empty means Enter); ref null presses it on the page, a ref presses it on that element.
- tab: moves to the tab the page opened; ref is null.
- upload: ref is the element that opens the file chooser, and value is the file's name, with no directory.`

export const ACT_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    ref: { type: ['string', 'null'] },
    action: { enum: [...PAGE_ACTIONS] },
    value: {
      type: 'string',
      description:
        'text to fill; a Playwright key for press (empty is Enter); down, up, top or bottom for a page scroll (empty is down); a file name for upload; empty otherwise',
    },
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
  /**
   * An upload's file: the absolute path of `name` inside `<verify.seeds>/files/`, and nothing else. Absent (no
   * `verify.seeds`), nothing can be uploaded.
   */
  file?: (name: string) => Effect.Effect<string, PageError | FileMissing>
  /** Puts a `look:`'s screenshot on disk, in the results directory, before the model is asked to read it. */
  stash: Stash
  write: ResultWriter
  /** The application's address; `do: open /x` goes to `base + /x`. */
  base: string
  signal: AbortSignal
  /** Makes model call ids unique across runs. */
  runStamp: string
  /**
   * Asked before every case but the first, once the loop knows the next one will run: the environment is put back
   * to what a case starts from (`reset`, or a restart) and answers where the application is now. A failure ends
   * the run as an environment failure, and the cases after it write no results.
   */
  between?: (next: number) => Effect.Effect<{ base: string; seed?: Seed }, EnvironmentFailed>
}

export type RunEnd = 'finished' | 'unreachable' | 'interrupted' | 'environment'
export interface RunSummary {
  end: RunEnd
  results: UseCaseOutcome[]
  /** Why the run ended as `environment`. */
  failure?: EnvironmentFailed
}

const norm = (s: string): string => s.replace(/\s+/g, ' ').trim()

export function compare(op: CheckOp, actual: string, expected: string): boolean {
  const a = norm(actual)
  switch (op) {
    case '=':
      return a === norm(expected)
    case 'contains':
      return a.includes(norm(expected))
    case 'does not contain':
      return !a.includes(norm(expected))
    case 'matches':
      return new RegExp(expected).test(a)
    case 'count =':
      return a.split(', ').filter(Boolean).length === Number(expected)
  }
}

/** The step as its line reads, for Allure's step name. */
export function stepName(step: Step): string {
  // A translated step is named by the sentence it came from; the model never sees it (0132 §3).
  if (step.kind === 'untranslated') return step.sentence
  if (step.kind !== 'given' && step.sentence !== undefined) return step.sentence
  switch (step.kind) {
    case 'given':
      return `given: ${step.seed} ${step.sentence}`.trim()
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

/** A file name the runner hands the port: one name in `files/`, never a path. Null when it is fine, else why not. */
export function badFileName(name: string): string | null {
  if (name === '' || name === '.' || name === '..' || /[\\/]/.test(name))
    return `${JSON.stringify(name)} is not a file name in files/`
  return null
}

/** The actions where a null `ref` is an answer rather than *no element*. */
const NULL_REF: readonly PageAction[] = ['scroll', 'press', 'tab']
const SCROLLS = ['', 'down', 'up', 'top', 'bottom']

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
  if (typeof action !== 'string' || !(PAGE_ACTIONS as readonly string[]).includes(action)) return null
  if (value !== undefined && typeof value !== 'string') return null
  if (typeof reason !== 'string') return null
  return { ref: ref === '' ? null : ref, action: action as PageAction, value: value ?? '', reason }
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

type Done = { status: StepStatus; message: string | null; readFrom?: string }
const ok: Done = { status: 'passed', message: null }
const fail = (message: string): Done => ({ status: 'failed', message })
const broken = (message: string): Done => ({ status: 'broken', message })

const inSnapshot = (snapshot: string, ref: string): boolean => snapshot.includes(`[ref=${ref}]`)

/** The snapshot's own line for `ref`: its role and accessible name, which is all Lingtai has to name an element by. */
const snapshotLine = (snapshot: string, ref: string): string | null => {
  const at = snapshot.split('\n').find((l) => l.includes(`[ref=${ref}]`))
  return at === undefined ? null : at.trim().replace(/^-\s*/, '')
}

/** A failure that names the element the value was read from (#1651). */
const failReading = (message: string, readFrom: string | null): Done =>
  readFrom === null ? fail(message) : { status: 'failed', message, readFrom }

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
     * One screenshot of its own, on disk before the call, and one YES/NO question about it: what `look:` and a
     * seed's `taken-when:` both do. `failed` says why no answer could be asked for.
     */
    const shoot = (
      tag: string,
      question: string,
    ): Effect.Effect<
      | { failed: string; screenshot: Uint8Array | null; where?: { path: string | null; source: string | null } }
      | { where: { path: string; source: string }; got: ModelAnswer }
    > =>
      Effect.gen(function* () {
        const shot = yield* page.screenshot().pipe(Effect.result)
        if (shot._tag === 'Failure') return { failed: `no screenshot: ${shot.failure.message}`, screenshot: null }
        const stashed = yield* deps.stash(shot.success, 'png').pipe(Effect.result)
        // Kept in memory and written with the use case, so the evidence still reaches the report.
        if (stashed._tag === 'Failure') {
          return { failed: `no screenshot: ${stashed.failure.message}`, screenshot: shot.success }
        }
        const where = { path: stashed.success.path, source: stashed.success.source }
        const got = yield* call(
          `${JUDGE_SYSTEM}\n\nQuestion: ${question}\n\nScreenshot: ${where.path}`,
          JUDGE_SCHEMA,
          tag,
          LOOK_MODEL,
          where.path,
        )
        return { where, got }
      })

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
        const taken = yield* shoot(`${step.line}:look`, step.question)
        if ('failed' in taken) return invalid(taken.failed, taken.screenshot, taken.where ?? none, null)
        const { where, got } = taken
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
            // Only a seed that was tried and did not take is red; a seed that was not tried is broken (#1699).
            const seeded = yield* deps.seed(step.seed, step.sentence).pipe(Effect.result)
            if (seeded._tag === 'Failure') {
              return seeded.failure._tag === 'SeedNotTaken'
                ? fail(seeded.failure.message)
                : broken(seeded.failure.message)
            }
            const { note, cookies, takenWhen } = seeded.success
            // After every seed: a later seed's cookie with the same name, domain and path replaces the earlier.
            const added = yield* page.addCookies(cookies).pipe(Effect.result)
            if (added._tag === 'Failure')
              return broken(`the seed's cookies could not be loaded: ${added.failure.message}`)
            if (takenWhen !== null) {
              // The check is the seed's own: its deadline and dollars bind it, and a failure points at seeds.log.
              const where = takenWhen.logPath === null ? '' : `\nseeds.log: ${takenWhen.logPath}`
              const notTaken = (why: string) => fail(`the seed did not take: ${why}${where}`)
              if (takenWhen.now() >= takenWhen.deadline) return notTaken(takenWhen.timeoutLabel)
              const open = uc.steps.slice(uc.steps.indexOf(step) + 1).find((x) => x.kind === 'open')
              const url = deps.base.replace(/\/$/, '') + (open?.kind === 'open' ? open.path : '')
              const went = yield* page.goto(url).pipe(Effect.result)
              if (went._tag === 'Failure') return broken(`taken-when: ${went.failure.message}`)
              state.reached = true
              const asked = yield* shoot(`${step.line}:taken`, takenWhen.description)
              if ('failed' in asked) return broken(`taken-when: ${asked.failed}`)
              if (deps.signal.aborted) return broken('interrupted')
              const judged = asLook(asked.got.answer)
              // Only a NO is red. Anything else is a lost observation, which the action reads as the environment's:
              // an outage is not told apart from "no answer" here, and it must not buy a fix round.
              if (judged === null || judged.verdict === 'INVALID') {
                const why =
                  judged !== null
                    ? `INVALID: ${judged.reason}`
                    : asked.got.answer === null
                      ? `the model did not answer${asked.got.failure === null ? '' : `: ${asked.got.failure}`}`
                      : `answer outside the schema: ${JSON.stringify(asked.got.answer).slice(0, 200)}`
                return broken(`taken-when "${takenWhen.description}" could not be checked: ${why}`)
              }
              const usd = takenWhen.usd + (asked.got.costUsd ?? 0)
              if (usd >= takenWhen.maxUsd) return notTaken(`$${takenWhen.maxUsd.toFixed(2)}`)
              if (takenWhen.now() >= takenWhen.deadline) return notTaken(takenWhen.timeoutLabel)
              if (judged.verdict === 'NO') {
                return notTaken(`taken-when "${takenWhen.description}" is not so: ${judged.reason}`)
              }
              takenWhen.took?.()
            }
            return note === null ? ok : { status: 'passed', message: note }
          }
          case 'open': {
            const url = deps.base.replace(/\/$/, '') + step.path
            if (step.viewport !== undefined) {
              const sized = yield* page.setViewport(step.viewport.width, step.viewport.height).pipe(Effect.result)
              if (sized._tag === 'Failure') return broken(sized.failure.message)
            }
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
            // Taken by the loop below, which owns this step's one screenshot.
            return ok
          case 'untranslated':
            return fail(
              step.why === undefined
                ? `no translation for: ${step.sentence}; run \`lingtai verify run\` by hand to make one`
                : `the translation of: ${step.sentence} is unusable: ${step.why}`,
            )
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
          if (act.action === 'tab') {
            return yield* page.act(null, 'tab', '').pipe(
              Effect.map(() => ok),
              Effect.catch((e) => Effect.succeed(fail(`tab: ${e.message}`))),
            )
          }
          if (act.ref === null && !NULL_REF.includes(act.action)) return fail(`no element: ${act.reason}`)
          if (act.ref !== null && !inSnapshot(snapshot.success, act.ref))
            return fail(`ref ${act.ref} is not in the snapshot`)
          let value = act.value
          if (act.action === 'scroll' && act.ref === null) {
            if (!SCROLLS.includes(value)) return fail(`scroll: ${JSON.stringify(value)} is not down, up, top or bottom`)
          }
          if (act.action === 'upload') {
            const bad = badFileName(value)
            if (bad !== null) return fail(`upload: ${bad}`)
            if (deps.file === undefined) return fail('nothing can be uploaded: no verify.seeds')
            const found = yield* deps.file(value).pipe(Effect.result)
            if (found._tag === 'Failure')
              return found.failure._tag === 'FileMissing'
                ? fail(`upload: ${found.failure.message}`)
                : broken(found.failure.message)
            value = found.success
          }
          const where = act.ref ?? 'the page'
          return yield* page.act(act.ref, act.action, value).pipe(
            Effect.map(() => ok),
            Effect.catch((e) => Effect.succeed(fail(`${act.action} on ${where}: ${e.message}`))),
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
            // `count = 0` is how cases say "this is not on the page".
            if (step.op === 'count =' && Number(step.expected) === 0)
              return { status: 'passed', message: `nothing found: ${read.reason}` }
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
            // Provenance sets whitespace aside on both sides (the model cannot see where a space falls
            // between inline pieces). Split before stripping, so a list keeps its parts; an empty part
            // is never found.
            const strip = (t: string) => t.replace(/\s+/g, '')
            const bare = strip(text)
            const parts = value.split(', ').map(strip)
            const inElement =
              (parts.every((p) => p !== '') && partsInOrder(bare, parts)) ||
              (el.success.href !== '' && el.success.href === value)
            if (!inElement) {
              last = failReading(
                `provenance: "${read.value}" is not in ${read.ref}'s text "${text.slice(0, 200)}"`,
                snapshotLine(snapshot.success, read.ref),
              )
              continue
            }
          }
          if (read.ref !== 'url') actual = read.value
          if (compare(step.op, actual, step.expected)) return ok
          last = failReading(
            `got "${actual}", want ${step.op} "${step.expected}"`,
            read.ref === 'url' ? 'the address' : snapshotLine(snapshot.success, read.ref),
          )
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
      out.push({
        line: step.line,
        name,
        status: final.status,
        message: final.message,
        ...(final.readFrom === undefined ? {} : { readFrom: final.readFrom }),
        screenshot,
        start,
        stop,
      })
      // A failed `do:` or `given:` and any broken step end the use case; a failed `check:` does not.
      if (
        final.status === 'broken' ||
        (final.status === 'failed' && (step.kind === 'do' || step.kind === 'given' || step.kind === 'untranslated'))
      ) {
        halted = true
      }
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

export function runCases(useCases: readonly UseCase[], deps: RunDeps): Effect.Effect<RunSummary, WriteFailed> {
  return Effect.gen(function* () {
    const results: UseCaseOutcome[] = []
    const state = { reached: false, unreachable: false, calls: 0 }
    let end: RunEnd = 'finished'
    let failure: EnvironmentFailed | undefined
    // What a case runs against: the run's own, until `between` hands out a new base and seed.
    let current: RunDeps = deps

    for (let i = 0; i < useCases.length; i++) {
      const uc = useCases[i]!
      if (deps.signal.aborted) {
        end = 'interrupted'
        break
      }
      if (i > 0 && deps.between !== undefined) {
        const next = yield* deps.between(i).pipe(Effect.result)
        if (next._tag === 'Failure') {
          // An interruption ends the run as one; anything else is the environment's failure, and nothing more is written.
          if (next.failure.interrupted || deps.signal.aborted) end = 'interrupted'
          else {
            end = 'environment'
            failure = next.failure
          }
          break
        }
        // A restart can come back on the same numbered port, so the base proves nothing: reachability is asked afresh.
        state.reached = false
        const { seed: _old, ...rest } = current
        current = {
          ...rest,
          base: next.success.base,
          ...(next.success.seed === undefined ? {} : { seed: next.success.seed }),
        }
      }
      const start = yield* Clock.currentTimeMillis
      // The steps are kept here so that an interrupt, which abandons whatever is pending, still reports them.
      const done: StepOutcome[] = []
      // Only the steps are raced against the abort, inside the use case: the browser's own cleanup (saving
      // `trace.zip`) then runs to completion and the trace comes back with the interrupted result.
      const ran = yield* deps.browser
        .useCase(uc.name, (page) =>
          Effect.raceFirst(runSteps(uc, page, current, state, done), whenAborted(deps.signal)),
        )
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
          const o = skippedUseCase(rest, `base not reachable: ${current.base}`, stop)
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
    return failure === undefined ? { end, results } : { end, results, failure }
  })
}

export const exitCodeOf = (summary: RunSummary): number => {
  if (summary.end === 'interrupted') return 130
  if (summary.end === 'unreachable' || summary.end === 'environment') return 2
  return summary.results.every((r) => r.status === 'passed') ? 0 : 1
}
