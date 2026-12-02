export type StepStatus = 'passed' | 'failed' | 'broken' | 'skipped'

export interface StepOutcome {
  line: number
  /** The line as the script has it, e.g. `check: the title = "Merged"`. */
  name: string
  status: StepStatus
  /** The failure in one line. */
  message: string | null
  screenshot: Uint8Array | null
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
