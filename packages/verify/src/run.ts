/**
 * The runner (ADR 0132 §2–§4): a parsed cases, one step at a time, in a browser. The model only picks
 * an element (`do:`) or reads a value (`check:`); code checks the value came from that element and does
 * every comparison. The model is never shown the expected value.
 */
import { Clock, Effect } from 'effect'

import { alignRed, edgeOf, hiddenRed, sameElementRed, spaceOf, spaceRed, windowRect } from './align.ts'
import { subjectOf, type CheckOp, type Step, type UseCase } from './cases.ts'
import type { EnvironmentFailed } from './environment.ts'
import {
  MARK_CAP,
  type Marks,
  type MarkPlan,
  expectedWords,
  marksOf,
  noElement,
  saysAlign,
  elementOf,
  saysAct,
  saysCount,
  saysReads,
  saysSpace,
} from './marks.ts'
import {
  type Browser,
  type JsonSchema,
  type Model,
  type ModelAnswer,
  type Page,
  type PageAction,
  type GivenRan,
  type Rect,
  type Seed,
  type Spent,
  type Stash,
  INVOCATION,
  LOOK_MODEL,
  PAGE_ACTIONS,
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
FIRST: if the instruction is to switch, go or move to a tab (or window, or popup) the page opened, answer action \`tab\` and ref null, and nothing else. This is the answer even though the snapshot shows no tab: it lists the current tab only and never a tab list, so its having none says nothing. The runner finds the tab itself and fails the step, saying so, when none opened. Never answer ref null with another action for such an instruction.
For a press of a key or chord that names no element (a page-level shortcut such as \`ControlOrMeta+K\`), answer action \`press\`, ref null and the key as value: the key goes to the page. A press that names an element is answered with its ref.
For a click, fill or hover, or a press on a named element: if no element on the page matches the instruction, answer ref null and say why. Never guess a ref that is not in the snapshot.
For a scroll, answer the element to bring into view, or ref null to scroll the page (value \`up\`, else down). A scroll that names no element scrolls the page, so name the element whenever the instruction does.`

/** An instruction to move to a tab (or window, or popup) the page opened: a verb of moving, then the tab. */
export const asksForOpenedTab = (instruction: string): boolean =>
  /\b(switch|go|move|change|navigate)\b.*\b(tab|window|popup|pop-up)\b/i.test(instruction) &&
  /\b(opened|new|other|second|newest|latest)\b/i.test(instruction)

/** The key of an instruction that is only a key press, naming no element: `Press ControlOrMeta+K.` */
export const pageKeyOf = (instruction: string): string | null =>
  /^\s*press\s+(?:the\s+)?(\S+?)\s*[.!]?\s*$/i.exec(instruction)?.[1] ?? null

export const ACT_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    ref: { type: ['string', 'null'] },
    action: {
      enum: [...PAGE_ACTIONS],
      description: 'tab: move to the tab the page opened (ref null); scroll: ref null scrolls the page',
    },
    value: { type: 'string', description: 'text to fill or key to press; empty otherwise' },
    reason: { type: 'string' },
  },
  required: ['ref', 'action', 'reason'],
}

export const EXTRACT_SYSTEM = `You read values off a web page for an acceptance test.
You get a description of one thing on the page and an accessibility snapshot where elements carry [ref=eN].
Only when the description names the address or the URL, return the address with ref "url"; never for any other description.
Return the value exactly as the page shows it (its visible text, verbatim; for a link target, the URL; for a form field, its value: a text field's text, a select's chosen option, and \`checked\` or \`not checked\` for a checkbox or radio button), and the ref of the element you read it from.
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

export const COUNT_SYSTEM = `You list elements on a web page for an acceptance test.
You get a description of a kind of thing and an accessibility snapshot where elements carry [ref=eN].
Return the ref of every element that is one of the things described, once each, taking the outermost element of each thing.
If there are none on the page, return an empty list. Never answer with a number: code counts the refs.`

export const COUNT_SCHEMA: JsonSchema = {
  type: 'object',
  properties: { refs: { type: 'array', items: { type: 'string' } }, reason: { type: 'string' } },
  required: ['refs'],
}

export const PLACE_SYSTEM = `You name elements on a web page for an acceptance test.
You get one or two descriptions, A and B, and an accessibility snapshot where elements carry [ref=eN].
Return the ref of the one element each description names, taking the outermost element of the thing described. The two descriptions name two different elements.
If a description matches nothing on the page, return null for it. Never answer with a position, a size or a distance: code reads where the elements are.`

export const PLACE_SCHEMA: JsonSchema = {
  type: 'object',
  properties: { a: { type: ['string', 'null'] }, b: { type: ['string', 'null'] }, reason: { type: 'string' } },
  required: ['a'],
}

export const JUDGE_SYSTEM = `You judge a screenshot for an acceptance test. Read the image file you are given with the Read tool,
then answer the question about what it shows: YES, NO, or INVALID when the screenshot cannot answer it. Give the reason in one or two sentences, naming what you saw.`

/** The act call's whole prompt: what to do, and the page as the snapshot shows it. */
export const actPrompt = (input: { instruction: string; snapshot: string }): string =>
  `${ACT_SYSTEM}\n\nInstruction: ${input.instruction}\n\nSnapshot:\n${input.snapshot}`

/** The read call's whole prompt. `address` is the page's URL, given only when the value is read off the address. */
export const extractPrompt = (input: { description: string; snapshot: string; address: string | null }): string =>
  `${EXTRACT_SYSTEM}\n\nDescribe: ${input.description}\n\n${input.address === null ? '' : `Page address: ${input.address}\n\n`}Snapshot:\n${input.snapshot}`

/** The listing call's whole prompt, for a `count =` check. */
export const countPrompt = (input: { description: string; snapshot: string }): string =>
  `${COUNT_SYSTEM}\n\nDescribe: ${input.description}\n\nSnapshot:\n${input.snapshot}`

/** The naming call's whole prompt, for `align` and `space`. `b` is null where the second element is the window. */
export const placePrompt = (input: { a: string; b: string | null; snapshot: string }): string =>
  `${PLACE_SYSTEM}\n\nDescription A: ${input.a}\n${input.b === null ? '' : `Description B: ${input.b}\n`}\nSnapshot:\n${input.snapshot}`

/** The screenshot call's whole prompt, for `look:` and a seed's `taken-when:`: one question and the file to read. */
export const lookPrompt = (input: { question: string; path: string }): string =>
  `${JUDGE_SYSTEM}\n\nQuestion: ${input.question}\n\nScreenshot: ${input.path}`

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
  /** The application's address, which a case's `do: open /x` resolves against (`resolveOpen`): `/x` is on its origin. */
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

const STATE_FAMILY: ReadonlyMap<string, 'selected' | 'pressed' | 'expanded'> = new Map([
  ['selected', 'selected'],
  ['not selected', 'selected'],
  ['pressed', 'pressed'],
  ['not pressed', 'pressed'],
  ['expanded', 'expanded'],
  ['collapsed', 'expanded'],
])

/**
 * Which ARIA state a check reads (#1984): `=` or `!=` against one of the state words, written unquoted. A quoted word is
 * the text on the page, and stays text.
 */
export function stateFamily(step: Extract<Step, { kind: 'check' }>): 'selected' | 'pressed' | 'expanded' | null {
  if ((step.op !== '=' && step.op !== '!=') || step.quoted) return null
  return STATE_FAMILY.get(step.expected.trim().replace(/\s+/g, ' ').toLowerCase()) ?? null
}

export function compare(op: CheckOp, actual: string, expected: string): boolean {
  const a = norm(actual)
  switch (op) {
    case '=':
      return a === norm(expected)
    case '!=':
      return a !== norm(expected)
    case 'contains':
      return a.includes(norm(expected))
    case 'does not contain':
      return !a.includes(norm(expected))
    case 'matches':
      return new RegExp(expected).test(a)
    case 'count =':
      return Number(a) === Number(expected)
  }
}

/** The step as its line reads, for Allure's step name. */
/**
 * What names a step's model calls within its use case: its line, and for one part of a sentence translated into several
 * steps (#1834) the part too, because the parts share a line and a runtime session id is derived from the call id.
 */
const callLine = (step: Step): string | number =>
  'part' in step && step.part !== undefined ? `${step.line}.${step.part.index}` : step.line

export function stepName(step: Step): string {
  // A translated step is named by the sentence it came from; the model never sees it (0132 §3).
  if (step.kind === 'untranslated') return step.sentence
  if (step.kind !== 'given' && step.sentence !== undefined) {
    // Each part of a sentence translated into several steps is named apart, so a red says which part failed.
    return step.part === undefined
      ? step.sentence
      : `${step.sentence} — part ${step.part.index} of ${step.part.of}: ${step.part.text}`
  }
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
      return `check: style ${step.property} of ${step.description} ${step.op ?? '='} ${JSON.stringify(step.expected)}`
    case 'align':
      return `check: align ${step.edge} of ${step.a} and ${step.b}`
    case 'space':
      return `check: same space ${step.axis === 'horizontal' ? 'left and right' : 'above and below'} of ${step.a} in ${step.b === 'window' ? 'the window' : step.b}`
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

/** A `count =` answer: a list of refs, nothing else. */
function asRefs(a: unknown): { refs: string[]; reason: string } | null {
  if (!isRecord(a)) return null
  const refs = a['refs']
  const reason = a['reason']
  if (!Array.isArray(refs) || !refs.every((r): r is string => typeof r === 'string')) return null
  if (reason !== undefined && typeof reason !== 'string') return null
  return { refs, reason: reason ?? '' }
}

/** A `align` or `same space` answer: the ref of each description, or null where it matched nothing. */
export function asPlace(a: unknown): { a: string | null; b: string | null; reason: string } | null {
  if (!isRecord(a)) return null
  const refA = a['a']
  const refB = a['b'] ?? null
  const reason = a['reason']
  if (refA !== null && typeof refA !== 'string') return null
  if (refB !== null && typeof refB !== 'string') return null
  if (reason !== undefined && typeof reason !== 'string') return null
  return { a: refA === '' ? null : refA, b: refB === '' ? null : refB, reason: reason ?? '' }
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

type Done = {
  status: StepStatus
  message: string | null
  readFrom?: string
  /** The step could not be tested, and why; set with `skipped` (#2001). */
  notTested?: string
  mark?: MarkPlan
  /** A `do:` on an element: the picture from just before the act and its marks (#2003). */
  before?: { png: Uint8Array; marks: Marks }
}
const ok: Done = { status: 'passed', message: null }
const fail = (message: string): Done => ({ status: 'failed', message })
const broken = (message: string): Done => ({ status: 'broken', message })

/**
 * The URL a case's `open` path names, resolved against the base with `new URL` semantics: a path beginning with `/`
 * is on the base's origin, whatever path the base carries. A result on another origin is refused, naming both.
 */
export function resolveOpen(base: string, path: string): { url: string } | { broken: string } {
  try {
    const origin = new URL(base).origin
    // No path: the base itself, as written.
    if (path === '') return { url: base }
    const url = new URL(path, base)
    if (url.origin !== origin) {
      return { broken: `open ${path} resolves to ${url.href}, which is not on the application's origin ${base}` }
    }
    return { url: url.href }
  } catch (e) {
    return { broken: `open ${path} cannot be resolved against ${base}: ${e instanceof Error ? e.message : String(e)}` }
  }
}

/** The line's own metadata: its quoted names and the text after `: ` are page text, and a `[ref=…]` in them is not a ref. */
const metadataOf = (line: string): string => line.replace(/"(?:[^"\\]|\\.)*"/g, '""').split(': ')[0] ?? ''

export const hasRef = (line: string, ref: string): boolean => metadataOf(line).includes(`[ref=${ref}]`)

const inSnapshot = (snapshot: string, ref: string): boolean => snapshot.split('\n').some((l) => hasRef(l, ref))

/** A snapshot line as Lingtai names an element by it: trimmed, without the list dash. */
export const lineText = (line: string): string => line.trim().replace(/^-\s*/, '')

/** The `[ref=…]` in a line's own metadata, or null: page text that looks like a ref is not one. */
export const refOfLine = (line: string): string | null => /\[ref=([^\]]+)\]/.exec(metadataOf(line))?.[1] ?? null

/** The snapshot's own line for `ref`: its role and accessible name, which is all Lingtai has to name an element by. */
const snapshotLine = (snapshot: string, ref: string): string | null => {
  const at = snapshot.split('\n').find((l) => hasRef(l, ref))
  return at === undefined ? null : lineText(at)
}

/** A failure that names the element the value was read from (#1651). */
const failReading = (message: string, readFrom: string | null): Done =>
  readFrom === null ? fail(message) : { status: 'failed', message, readFrom }

/** A `Done` with what to mark: a new object, never `ok` itself, which every passing step shares. */
const marked = (done: Done, mark: MarkPlan): Done => ({ ...done, mark })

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
          misfit: 'end',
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

    const ask = (
      prompt: string,
      schema: JsonSchema,
      line: string | number,
      tries: number,
    ): Effect.Effect<ModelAnswer> => call(prompt, schema, `${line}:${tries}`, STEP_MODEL)

    /**
     * One screenshot of its own, on disk before the call, and one YES/NO question about it: what `look:` and a
     * seed's `taken-when:` both do. `failed` says why no answer could be asked for.
     */
    const shoot = (
      tag: string,
      question: string,
      again: (spentSoFar: number) => boolean,
    ): Effect.Effect<
      | { failed: string; screenshot: Uint8Array | null; where?: { path: string | null; source: string | null } }
      | { where: { path: string; source: string }; got: ModelAnswer; costUsd: number }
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
        const prompt = lookPrompt({ question, path: where.path })
        let got = yield* call(prompt, JUDGE_SCHEMA, tag, LOOK_MODEL, where.path)
        let costUsd = got.costUsd ?? 0
        // An answer that did not fit ends the call; asked once more, from the start, on the same screenshot.
        if (got.answer === null && got.misfit === true && again(costUsd)) {
          got = yield* call(prompt, JUDGE_SCHEMA, `${tag}:2`, LOOK_MODEL, where.path)
          costUsd += got.costUsd ?? 0
        }
        return { where, got, costUsd }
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
        const taken = yield* shoot(`${callLine(step)}:look`, step.question, () => !deps.signal.aborted)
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

    // The `given:` lines of this use case that took, for the next line's params call.
    const ran: GivenRan[] = []
    const doStep = (step: Step): Effect.Effect<Done> =>
      Effect.gen(function* () {
        switch (step.kind) {
          case 'given': {
            if (deps.seed === undefined) return broken('no seed declared')
            // Only a seed that was tried and did not take is red; a seed that was not tried is broken (#1699).
            const seeded = yield* deps.seed(step.seed, step.sentence, [...ran]).pipe(Effect.result)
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
              const where =
                takenWhen.logPath === null
                  ? ''
                  : `\nseeds.log: ${takenWhen.logPath}\n${INVOCATION}${takenWhen.invocation}`
              const notTaken = (why: string) => fail(`the seed did not take: ${why}${where}`)
              if (takenWhen.now() >= takenWhen.deadline) return notTaken(takenWhen.timeoutLabel)
              const open = uc.steps.slice(uc.steps.indexOf(step) + 1).find((x) => x.kind === 'open')
              const resolved = resolveOpen(deps.base, open?.kind === 'open' ? open.path : '')
              if ('broken' in resolved) return broken(`taken-when: ${resolved.broken}`)
              const url = resolved.url
              const went = yield* page.goto(url).pipe(Effect.result)
              if (went._tag === 'Failure') return broken(`taken-when: ${went.failure.message}`)
              state.reached = true
              const asked = yield* shoot(
                `${callLine(step)}:taken`,
                takenWhen.description,
                (spentSoFar) =>
                  !deps.signal.aborted &&
                  takenWhen.now() < takenWhen.deadline &&
                  takenWhen.usd + spentSoFar < takenWhen.maxUsd,
              )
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
              const usd = takenWhen.usd + asked.costUsd
              if (usd >= takenWhen.maxUsd) return notTaken(`$${takenWhen.maxUsd.toFixed(2)}`)
              if (takenWhen.now() >= takenWhen.deadline) return notTaken(takenWhen.timeoutLabel)
              if (judged.verdict === 'NO') {
                return notTaken(`taken-when "${takenWhen.description}" is not so: ${judged.reason}`)
              }
              takenWhen.took?.()
            }
            if (seeded.success.ran !== undefined) ran.push(seeded.success.ran)
            return note === null ? ok : { status: 'passed', message: note }
          }
          case 'open': {
            const resolved = resolveOpen(deps.base, step.path)
            if ('broken' in resolved) return broken(resolved.broken)
            const url = resolved.url
            if (step.viewport !== undefined) {
              const sized = yield* page.setViewport(step.viewport.width, step.viewport.height).pipe(Effect.result)
              if (sized._tag === 'Failure') return broken(sized.failure.message)
            }
            return yield* page.goto(url).pipe(
              Effect.map(({ note, status }): Done => {
                state.reached = true
                if (status !== null && status >= 400) return fail(`GET ${url} answered ${status}`)
                return note === null ? ok : { status: 'passed', message: note }
              }),
              Effect.catch((e) => {
                if (e.unsettled === true) return Effect.succeed(fail(e.message))
                if (!state.reached && /net::ERR_/.test(e.message)) {
                  state.unreachable = true
                  return Effect.succeed(broken(`base not reachable: ${deps.base}`))
                }
                return Effect.succeed(broken(e.message))
              }),
            )
          }
          case 'do':
            return yield* doInstruction(callLine(step), step.instruction)
          case 'check':
            return yield* checkValue(step)
          case 'style':
            return { status: 'skipped', message: 'not run before #1642' } as Done
          case 'align':
          case 'space':
            return yield* placeValue(step)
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

    const doInstruction = (line: string | number, instruction: string): Effect.Effect<Done> =>
      Effect.gen(function* () {
        // A move to a tab the page opened names no element, and the snapshot lists no tab to ask the model about: the runner
        // carries it out itself, so no answer of the model's can turn it into `no element`.
        if (asksForOpenedTab(instruction)) {
          return yield* page.act(null, 'tab', '').pipe(
            Effect.map((note): Done => (note === null ? ok : { status: 'passed', message: note })),
            Effect.catch((e) => Effect.succeed(fail(`tab: ${e.message}`))),
          )
        }
        for (let tries = 1; ; tries++) {
          const snapshot = yield* page.snapshot().pipe(Effect.result)
          if (snapshot._tag === 'Failure') return broken(snapshot.failure.message)
          const got = yield* ask(actPrompt({ instruction, snapshot: snapshot.success }), ACT_SCHEMA, line, tries)
          let act = asAct(got.answer)
          if (act === null) {
            // Only an answer that never came is asked again; a ref the model named is not.
            if (tries < 2) continue
            return marked(
              fail(`the model did not answer${got.failure === null ? '' : `: ${got.failure}`}`),
              noElement(`Nothing was found for "${instruction}".`, null),
            )
          }
          // The model keeps answering a click with no ref for a tab switch, because the snapshot lists no tab. Where it found no
          // element and the instruction asks to move to a tab the page opened, the step is the `tab` action.
          if (act.ref === null && act.action !== 'tab' && act.action !== 'scroll' && asksForOpenedTab(instruction)) {
            act = { ...act, action: 'tab' }
          }
          // The same for a key pressed on the page: the model finds no element for it and may answer a click with no ref.
          const pageKey =
            act.ref === null && act.action !== 'tab' && act.action !== 'scroll' ? pageKeyOf(instruction) : null
          if (pageKey !== null)
            act = { ...act, action: 'press', value: act.action === 'press' && act.value !== '' ? act.value : pageKey }
          const ref = act.action === 'tab' ? null : act.ref
          if (ref === null && act.action !== 'tab' && act.action !== 'scroll' && act.action !== 'press')
            return marked(fail(`no element: ${act.reason}`), noElement(`Nothing was found for "${instruction}".`, null))
          if (ref !== null && !inSnapshot(snapshot.success, ref))
            return marked(
              fail(`ref ${ref} is not in the snapshot`),
              noElement(`Nothing was found for "${instruction}".`, null),
            )
          // The picture from just before the act (#2003): evidence never stops an act, so a failure here is no `before`.
          // The page is left scrolled where the picture needed it; an element already in the window is not scrolled to.
          const pic =
            ref !== null && act.action !== 'scroll'
              ? yield* page.picture([{ ref }], { restore: false }).pipe(Effect.result)
              : null
          if (pic !== null && deps.signal.aborted) return broken('interrupted')
          const done = yield* page.act(ref, act.action, act.value).pipe(
            Effect.map((note): Done => (note === null ? ok : { status: 'passed', message: note })),
            Effect.catch((e) => Effect.succeed(fail(`${act.action}${ref === null ? '' : ` on ${ref}`}: ${e.message}`))),
          )
          if (pic === null || pic._tag === 'Failure' || ref === null) return done
          // Built after the act, because the words say whether it failed.
          const marks = marksOf(
            {
              targets: [{ ref, name: elementOf(act.action, instruction, act.value) }],
              says: saysAct(act.action, instruction, act.value, done.status !== 'passed'),
              expected: null,
              found: null,
              compared: null,
            },
            pic.success,
          )
          return { ...done, before: { png: pic.success.png, marks } }
        }
      })

    const checkValue = (step: Extract<Step, { kind: 'check' }>): Effect.Effect<Done> =>
      Effect.gen(function* () {
        const subject = subjectOf(step.description)
        if (subject === 'page') {
          // The whole page is no one element: code reads its visible text, no model, no retry (0132 §2).
          const read = yield* page.text().pipe(Effect.result)
          if (read._tag === 'Failure') return broken(read.failure.message)
          const text = norm(read.success)
          if (compare(step.op, text, step.expected)) return ok
          const at = text.indexOf(norm(step.expected))
          const near = at < 0 ? '' : ` ...${text.slice(Math.max(0, at - 40), at + norm(step.expected).length + 40)}...`
          return failReading(
            step.op === 'contains'
              ? `the page's text does not contain "${step.expected}"`
              : `the page's text contains "${step.expected}":${near}`,
            'the page',
          )
        }
        const wanted = expectedWords(step.op, step.expected)
        // The address is no element: a check of it has no marks file, whatever it found.
        const nothing = (message: string): Done =>
          subject === 'address'
            ? fail(message)
            : marked(fail(message), noElement(`Nothing was found for "${step.description}".`, wanted))
        let last: Done = fail('not run')
        for (let tries = 1; tries <= 2; tries++) {
          const snapshot = yield* page.snapshot().pipe(Effect.result)
          if (snapshot._tag === 'Failure') return broken(snapshot.failure.message)
          if (step.op === 'count =') {
            // The model lists refs; code checks each is in the snapshot, drops repeats and counts (0132 §2).
            const listed = yield* ask(
              countPrompt({ description: step.description, snapshot: snapshot.success }),
              COUNT_SCHEMA,
              callLine(step),
              tries,
            )
            const r = asRefs(listed.answer)
            if (r === null) {
              last = nothing(`the model did not answer${listed.failure === null ? '' : `: ${listed.failure}`}`)
              continue
            }
            const missing = r.refs.find((x) => !inSnapshot(snapshot.success, x))
            if (missing !== undefined) {
              last = nothing(`ref ${missing} is not in the snapshot`)
              continue
            }
            // The snapshot's order is the page's; the model's is not.
            const order = snapshot.success.split('\n')
            const at = (x: string) => order.findIndex((l) => hasRef(l, x))
            const found = [...new Set(r.refs)].sort((x, y) => at(x) - at(y))
            const countMark = (passed: boolean): MarkPlan => ({
              targets: found.slice(0, MARK_CAP).map((x) => ({ name: snapshotLine(snapshot.success, x) ?? x, ref: x })),
              says: saysCount(step.description, found.length, passed ? null : wanted),
              expected: step.expected,
              found: String(found.length),
              compared: null,
            })
            if (compare(step.op, String(found.length), step.expected)) {
              return marked(
                found.length === 0 ? { status: 'passed', message: `nothing found: ${r.reason}` } : ok,
                countMark(true),
              )
            }
            const lines = found.map((x) => `  ${snapshotLine(snapshot.success, x) ?? x}`).join('\n')
            last = marked(
              fail(
                `found ${found.length}, want count = ${step.expected}${lines === '' ? '' : `:\n${lines}`}${
                  found.length < Number(step.expected)
                    ? '\nOnly elements with text or a name (a title, a label) are in the snapshot.'
                    : ''
                }`,
              ),
              countMark(false),
            )
            continue
          }
          // The expected value is not in this prompt: the model reads, code compares.
          const got = yield* ask(
            extractPrompt({
              description: step.description,
              snapshot: snapshot.success,
              address: subject === 'address' ? page.url() : null,
            }),
            EXTRACT_SCHEMA,
            callLine(step),
            tries,
          )
          const read = asRead(got.answer)
          let actual = ''
          if (read === null) {
            last = nothing(`the model did not answer${got.failure === null ? '' : `: ${got.failure}`}`)
            continue
          }
          if (!read.found) {
            last = nothing(`not found: ${read.reason}`)
            continue
          }
          if (read.ref === null) {
            last = nothing('provenance: the model named no element it read the value from')
            continue
          }
          if (read.ref === 'url' && subject !== 'address') {
            last = fail(
              `misread: the model answered the page's address for "${step.description}", which does not name it`,
            )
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
              last = nothing(`ref ${read.ref} is not in the snapshot`)
              continue
            }
            const el = yield* page.shown(read.ref).pipe(Effect.result)
            if (el._tag === 'Failure') {
              last = nothing(`ref ${read.ref}: ${el.failure.message}`)
              continue
            }
            const readRef = read.ref
            const readMark = (found: string, passed: boolean): MarkPlan => ({
              targets: [{ name: step.description, ref: readRef }],
              says: saysReads(step.description, found, passed ? null : wanted),
              expected: wanted,
              found,
              compared: null,
            })
            const family = stateFamily(step)
            if (family !== null && !el.success.state && el.success.aria !== null) {
              // The model only named the element: code reads the state the page declares and compares that.
              const declared = el.success.aria[family]
              if (declared === undefined) {
                last = marked(
                  failReading(`ref ${read.ref} declares no ${family} state`, snapshotLine(snapshot.success, read.ref)),
                  { ...readMark('', false), says: `"${step.description}" declares no ${family} state.`, found: null },
                )
                continue
              }
              if (compare(step.op, declared, norm(step.expected).toLowerCase()))
                return marked(ok, readMark(declared, true))
              last = marked(
                failReading(
                  `got "${declared}", want ${step.op} "${step.expected}"`,
                  snapshotLine(snapshot.success, read.ref),
                ),
                readMark(declared, false),
              )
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
            // A state (`checked`, `not checked`) is matched whole: `checked` is inside `notchecked`.
            const inElement = el.success.state
              ? strip(value) === bare
              : (parts.every((p) => p !== '') && partsInOrder(bare, parts)) ||
                (el.success.href !== '' && el.success.href === value)
            if (!inElement) {
              last = marked(
                failReading(
                  `provenance: "${read.value}" is not in ${read.ref}'s text "${text.slice(0, 200)}"`,
                  snapshotLine(snapshot.success, read.ref),
                ),
                readMark(read.value, false),
              )
              continue
            }
          }
          if (read.ref !== 'url') actual = read.value
          // The address is no element: it has no mark.
          const valueMark = (passed: boolean): MarkPlan | null =>
            read.ref === 'url'
              ? null
              : {
                  targets: [{ name: step.description, ref: read.ref! }],
                  says: saysReads(step.description, actual, passed ? null : wanted),
                  expected: wanted,
                  found: actual,
                  compared: null,
                }
          if (compare(step.op, actual, step.expected)) {
            const m = valueMark(true)
            return m === null ? ok : marked(ok, m)
          }
          const red = failReading(
            `got "${actual}", want ${step.op} "${step.expected}"`,
            read.ref === 'url' ? 'the address' : snapshotLine(snapshot.success, read.ref),
          )
          const m = valueMark(false)
          last = m === null ? red : marked(red, m)
        }
        return last
      })

    /**
     * `align` and `same space` (#1988): the model names the elements, code reads where they are and compares, 1 px. The
     * window is `documentElement.clientWidth` and `clientHeight`, which leave out a scrollbar that `innerWidth` includes.
     */
    const placeChecked = (step: Extract<Step, { kind: 'align' | 'space' }>): Effect.Effect<Done> =>
      Effect.gen(function* () {
        const inWindow = step.kind === 'space' && step.b === 'window'
        const nameB = step.kind === 'space' && step.b === 'window' ? 'the window' : step.b
        const remedy = '\nOnly elements with text or a name (a title, a label) are in the snapshot.'
        const nothing = (message: string): Done =>
          marked(
            fail(message),
            noElement(
              `Nothing was found for "${step.a}"${step.kind === 'align' || !inWindow ? ` and "${nameB}"` : ''}.`,
              null,
            ),
          )
        let last: Done = fail('not run')
        for (let tries = 1; tries <= 2; tries++) {
          const snapshot = yield* page.snapshot().pipe(Effect.result)
          if (snapshot._tag === 'Failure') return broken(snapshot.failure.message)
          const got = yield* ask(
            placePrompt({ a: step.a, b: inWindow ? null : step.b, snapshot: snapshot.success }),
            PLACE_SCHEMA,
            callLine(step),
            tries,
          )
          const named = asPlace(got.answer)
          if (named === null) {
            last = nothing(`the model did not answer${got.failure === null ? '' : `: ${got.failure}`}`)
            continue
          }
          if (named.a === null || (!inWindow && named.b === null)) {
            last = nothing(`not found: ${named.reason}${remedy}`)
            continue
          }
          const refA = named.a
          const refB = inWindow ? null : named.b
          const missing = [refA, refB].find((r) => r !== null && !inSnapshot(snapshot.success, r))
          if (missing !== undefined && missing !== null) {
            last = nothing(`ref ${missing} is not in the snapshot`)
            continue
          }
          const twice = refB === null ? null : sameElementRed(refA, refB, step.a, nameB)
          if (twice !== null) {
            last = nothing(twice)
            continue
          }
          // Both elements are marked wherever the verdict stopped; the container is measured by its own box, as compared.
          const targets = [
            { name: step.a, ref: refA },
            ...(refB === null ? [] : [{ name: step.b, ref: refB, ...(step.kind === 'space' ? { box: true } : {}) }]),
          ]
          const unmeasured = (): MarkPlan => ({
            targets,
            says: `"${step.a}" and "${nameB}" could not both be placed.`,
            expected: null,
            found: null,
            compared: null,
          })
          const readFrom = [refA, refB]
            .flatMap((r) => (r === null ? [] : [snapshotLine(snapshot.success, r)]))
            .filter((l): l is string => l !== null)
            .join('\n')
          const reading = (message: string, mark: MarkPlan): Done =>
            marked(failReading(message, readFrom === '' ? null : readFrom), mark)
          const seenA = yield* page.seen(refA).pipe(Effect.result)
          if (seenA._tag === 'Failure') {
            last = marked(fail(`ref ${refA}: ${seenA.failure.message}`), unmeasured())
            continue
          }
          const hiddenA = hiddenRed(seenA.success, step.a, refA)
          // A hidden element was found: that is the finding, and a second try would find it again.
          if (hiddenA !== null) return reading(hiddenA, unmeasured())
          if (step.kind === 'space' && step.b === 'window') {
            const size = yield* page.window().pipe(Effect.result)
            if (size._tag === 'Failure') {
              last = fail(`the window: ${size.failure.message}`)
              continue
            }
            const within = windowRect(size.success)
            const red = spaceRed(step.axis, seenA.success as Rect, within, step.a, nameB)
            const { first, second } = spaceOf(step.axis, seenA.success as Rect, within)
            const mark: MarkPlan = {
              targets,
              says: saysSpace(step.axis, first, second, step.a, nameB),
              expected: null,
              found: null,
              compared: { kind: 'space', axis: step.axis, first, second, within: 'window' },
            }
            if (red === null) return marked(ok, mark)
            return reading(red, mark)
          }
          const seenB = yield* page.seen(refB!, step.kind === 'space').pipe(Effect.result)
          if (seenB._tag === 'Failure') {
            last = marked(fail(`ref ${refB}: ${seenB.failure.message}`), unmeasured())
            continue
          }
          const hiddenB = hiddenRed(seenB.success, step.b, refB!)
          if (hiddenB !== null) return reading(hiddenB, unmeasured())
          const a = seenA.success as Rect
          const b = seenB.success as Rect
          const red =
            step.kind === 'align'
              ? alignRed(step.edge, a, b, step.a, step.b)
              : spaceRed(step.axis, a, b, step.a, step.b)
          const mark: MarkPlan =
            step.kind === 'align'
              ? {
                  targets,
                  says: saysAlign(step.edge, edgeOf(a, step.edge), edgeOf(b, step.edge), step.a, step.b),
                  expected: null,
                  found: null,
                  compared: {
                    kind: 'align',
                    edge: step.edge,
                    by: Math.abs(edgeOf(a, step.edge) - edgeOf(b, step.edge)),
                  },
                }
              : {
                  targets,
                  says: saysSpace(
                    step.axis,
                    spaceOf(step.axis, a, b).first,
                    spaceOf(step.axis, a, b).second,
                    step.a,
                    step.b,
                  ),
                  expected: null,
                  found: null,
                  compared: { kind: 'space', axis: step.axis, ...spaceOf(step.axis, a, b), within: 'container' },
                }
          if (red === null) return marked(ok, mark)
          return reading(red, mark)
        }
        return last
      })

    /**
     * A layout check measures the page as it stands (#2001, ADR 0134 §2): when a stylesheet from another server did not
     * load it is not tested, and no model is asked. One of the application's own is not that: the check runs, and a red
     * one says so. When the page cannot be asked, the step runs as it always did.
     */
    const placeValue = (step: Extract<Step, { kind: 'align' | 'space' }>): Effect.Effect<Done> =>
      Effect.gen(function* () {
        const bare = yield* page.unstyled().pipe(Effect.result)
        const sheet = bare._tag === 'Success' ? bare.success : null
        if (sheet !== null && !sheet.own) {
          const m = `cannot be tested: the stylesheet ${sheet.url} did not load`
          return { status: 'skipped', message: m, notTested: m } satisfies Done
        }
        const done = yield* placeChecked(step)
        if (sheet === null || done.status !== 'failed') return done
        return { ...done, message: `${done.message ?? ''}; the page's own stylesheet ${sheet.url} did not load` }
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
      let marks: Marks | undefined
      let final = done
      if (done.status !== 'skipped' || done.notTested !== undefined) {
        // The verdict is already decided above: scrolling for the picture can never move it. A step with marks asks
        // for the picture of its elements; when that fails, the plain window is tried, with no marks.
        let shot: Uint8Array | null = null
        const plan = done.mark
        if (plan !== undefined && !deps.signal.aborted) {
          const pic = yield* page
            .picture(plan.targets.map(({ ref, box }) => ({ ref, ...(box === true ? { box } : {}) })))
            .pipe(Effect.result)
          if (pic._tag === 'Success') {
            shot = pic.success.png
            marks = marksOf(plan, pic.success)
          }
        }
        const plain = shot === null ? yield* page.screenshot().pipe(Effect.result) : null
        if (shot !== null) screenshot = shot
        else if (plain !== null && plain._tag === 'Success') screenshot = plain.success
        else if (plain !== null) {
          const failure = plain.failure
          // The screenshot is evidence the step owes: without it the step is broken, whatever it did.
          // An untested step stays skipped: it is not the change's doing, and a broken one ends the whole acceptance.
          final =
            done.notTested !== undefined
              ? { ...done, message: `${done.message ?? ''} (screenshot failed: ${failure.message})` }
              : {
                  status: 'broken',
                  message: `screenshot failed: ${failure.message}${done.message === null ? '' : ` (${done.message})`}`,
                }
        }
      }
      out.push({
        line: step.line,
        name,
        status: final.status,
        message: final.message,
        ...(final.readFrom === undefined ? {} : { readFrom: final.readFrom }),
        ...(final.notTested === undefined ? {} : { notTested: final.notTested }),
        screenshot,
        ...(marks === undefined || screenshot === null ? {} : { marks }),
        ...(done.before === undefined ? {} : { before: { screenshot: done.before.png, marks: done.before.marks } }),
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
