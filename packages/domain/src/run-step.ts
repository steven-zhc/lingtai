/**
 * The step a run is at, worded once: the board's card and `lingtai pr`'s `running · <step>` both read it here. It uses
 * only `AttemptState`, so a client graph may import it.
 */
import type { AttemptState } from './attempt.ts'
import { STEPS, type Step } from './vocabulary.ts'

/**
 * The one thing the run is doing, and what bounds it.
 *
 * `budgetMs` is null where nothing bounds it — an approval waiting on a person,
 * a reviewer, a runtime too old to have recorded its limits. Null renders as no
 * denominator rather than as zero: *slow* and *about to be killed* are the two
 * this is meant to separate, and inventing a ceiling would answer both wrongly.
 */
export interface Phase {
  /**
   * `proposed:build` — the point and the action, as the log keys them — or a
   * phase that is not a gate at all: `agent`, and `fixing round 2 of 3`.
   *
   * **Not every label is `point:action`**, which is what `stepOf` is for. A
   * reader that splits on the colon and believes the head is a point will
   * print `2 of 3` for the third of those.
   */
  label: string
  /** When this phase began, ISO. */
  since: string
  budgetMs: number | null
}

/** The label the agent phase carries. Not a gate point, and not spelled like one. */
export const AGENT = 'agent'

/**
 * The word a bought round wears, and the word `task_view`'s note opens with —
 * `fixing round 2 of 3` there, and here, so the card and the note agree about
 * what the pass is doing (`task-view.ts:559`).
 */
const FIXING = 'fixing'
/** The live label while a pass queues behind another's landing (#639). */
const WAITING_FOR_LANE = 'waiting for the merge lane'

/**
 * The point a phase is at, or null where the phase names no point.
 *
 * **Asked rather than assumed**, because the labels are not all
 * `point:action`: `agent` is one word and a round is a sentence. A caller that
 * splits on the colon and trusts the head highlights nothing and prints
 * `2 of 3`, which is how a fixing agent came to be described as a point.
 */
export function stepOf(label: string): Step | null {
  const head = label.split(':')[0] ?? ''
  return (STEPS as readonly string[]).includes(head) ? (head as Step) : null
}

/**
 * The phase the run is in: of the phases that began, the one that began last,
 * and among those that began at one instant the first live one in the order
 * asked, lane, agent, step. **Null when that one is not live** — a phase that
 * ended is not replaced by an older one that happens to still look live.
 */
export function nowOf(state: AttemptState): Phase | null {
  const wallMs = state.invocation?.limits?.wallMs ?? null
  const status = state.lifecycle.status
  const stepNow = state.step
  const candidates: { began: Date | null; live: boolean; phase: Omit<Phase, 'since'> }[] = [
    {
      began: state.askedAt,
      live: state.lifecycle.status === 'awaiting-approval',
      phase: { label: state.lifecycle.status === 'awaiting-approval' ? state.lifecycle.step : '', budgetMs: null },
    },
    {
      began: state.laneWaitedAt,
      live: stepNow?.step === 'merge',
      phase: { label: WAITING_FOR_LANE, budgetMs: null },
    },
    {
      began: state.agentStartedAt,
      live: status === 'running' || status === 'awaiting-input',
      phase: { label: AGENT, budgetMs: wallMs },
    },
    {
      began: stepNow?.since ?? null,
      live: stepNow !== null,
      phase:
        stepNow !== null && stepNow.step === 'implement' && stepNow.round > 0
          ? { label: `${FIXING} round ${String(stepNow.round)}`, budgetMs: wallMs }
          : { label: stepNow?.step ?? '', budgetMs: null },
    },
  ]
  const latest = Math.max(...candidates.map((c) => c.began?.getTime() ?? -Infinity))
  if (latest === -Infinity) return null
  const chosen = candidates.find((c) => c.began !== null && c.began.getTime() === latest && c.live)
  return chosen === undefined || chosen.began === null ? null : { ...chosen.phase, since: chosen.began.toISOString() }
}

/** The step a run is at, worded as the board words it: null while the agent or the merge lane is the live phase, or before the run opened. */
export const runStepOf = (state: AttemptState): Step | null =>
  state.openedAt === null ? null : stepOf(nowOf(state)?.label ?? '')
