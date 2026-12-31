import type { Marks } from './marks.ts'

export type StepStatus = 'passed' | 'failed' | 'broken' | 'skipped'

/** What a `look:` recorded (ADR 0132 §10): never a gate, always an observation. */
export interface LookOutcome {
  verdict: 'YES' | 'NO' | 'INVALID'
  reason: string
  /** The model asked; null when no call was made (no screenshot). */
  model: string | null
  /** Absolute path of the stashed screenshot, null when it could not be stashed. */
  screenshotPath: string | null
  /** The attachment file name Allure references, null when it could not be stashed. */
  screenshotSource: string | null
}

export interface StepOutcome {
  line: number
  /** The line as the cases have it, e.g. `check: the title = "Merged"`. */
  name: string
  status: StepStatus
  /** The failure in one line. */
  message: string | null
  /** A failed `check:`: the snapshot's line for the element the value was read from, or `the address` (#1651). */
  readFrom?: string
  /** Why the step could not be tested (#2001); set with `skipped`. Readers decide by its presence, never its words. */
  notTested?: string
  screenshot: Uint8Array | null
  /** Where the elements a check used are in `screenshot`, and what it expected and found (#1998). */
  marks?: Marks
  /** A `do:` on an element: the picture from just before the act, with a mark on that element (#2003). */
  before?: { screenshot: Uint8Array; marks: Marks }
  /** Only a `look:` step that got as far as an answer. */
  look?: LookOutcome
  start: number
  stop: number
}

export interface UseCaseOutcome {
  name: string
  line: number
  status: StepStatus
  message: string | null
  steps: StepOutcome[]
  trace: Uint8Array | null
  start: number
  stop: number
}

export type ResultWriter = (
  result: UseCaseOutcome,
) => import('effect').Effect.Effect<void, import('./ports.ts').WriteFailed>

/** The use case's status from its steps: broken beats failed beats passed. */
export function statusOf(steps: readonly StepOutcome[]): StepStatus {
  if (steps.some((s) => s.status === 'broken')) return 'broken'
  if (steps.some((s) => s.status === 'failed')) return 'failed'
  return 'passed'
}
