/**
 * What a local `init` and `add` end on (0121 §1): the card, the price hints,
 * the ready line, and doctor's short blocks when there is something to fix.
 *
 * Imports nothing from `doctor.ts` by value — `init.ts` reaches this, and its
 * header warns that an eager log read breaks a fresh machine.
 */
import { paint } from '@lingtai/env/colour'
import { Cause, Effect } from 'effect'

import type { DoctorReport } from './doctor.ts'
import { type ReadyInput, renderReadyLine, renderSetupCard, type SetupCardFacts } from './setup-card.ts'

/** The report `lingtai doctor` would print: its counts, the to-fix summary, and the short blocks formatted. */
export interface SetupDoctor {
  report: Pick<DoctorReport, 'ok' | 'notChecked' | 'deferred'>
  toFix: { problems: number; warnings: number }
  blocks: string
  /** Doctor's first fix (`nextOf`); absent when there is nothing to fix. */
  next?: string | undefined
  /** How many problems other projects have, which this setup left out of everything above (#1592); warnings are not counted. */
  elsewhere?: number
}

/** Dynamic, never a static import of `./doctor.ts`. Never `releaseCheck`: that request is `doctor` and `upgrade`'s alone. */
export const liveSetupDoctorEffect = (project?: string): Effect.Effect<SetupDoctor> =>
  Effect.gen(function* () {
    const { doctorReportEffect, formatReport, nextOf, splitByScope, tally, toFixSummary } = yield* Effect.promise(
      () => import('./doctor.ts'),
    )
    const { doctorProgress } = yield* Effect.promise(() => import('./steps.ts'))
    const progress = doctorProgress({ stdout: process.stdout, stderr: process.stderr, json: false })
    const report = yield* doctorReportEffect({ onProgress: progress.onProgress }).pipe(
      Effect.ensuring(Effect.sync(() => progress.clear())),
    )
    // The whole report ran; only the counting is scoped to this project and the machine (#1592).
    const { mine, others } = splitByScope(report.results, project)
    const scoped = { results: mine, ...tally(mine) }
    return {
      report: scoped,
      toFix: toFixSummary(scoped),
      blocks: formatReport(scoped),
      next: nextOf(mine),
      elsewhere: toFixSummary({ results: others }).problems,
    }
  })

/** The command a failed doctor closes on: its first fix, or `lingtai doctor --verbose` when it gave none or did not finish. */
export const DOCTOR_VERBOSE = 'lingtai doctor --verbose'

/** Prints the end of a local setup. `failed` is true when doctor failed or did not finish; `fix` is then what to close on. */
export const printSetupEndEffect = (
  world: {
    log: (line: string) => void
    endFrame?: () => void
    doctor: (project?: string) => Effect.Effect<SetupDoctor, unknown>
  },
  facts: SetupCardFacts,
  hints: readonly string[],
): Effect.Effect<{ failed: boolean; fix?: string }> =>
  Effect.gen(function* () {
    let blocks: string | null = null
    const doctor = yield* Effect.suspend(() => world.doctor(facts.project)).pipe(
      Effect.map((done) => ({ done }) as const),
      Effect.catchCause((cause) => {
        const err = Cause.squash(cause) as Error
        return Effect.succeed({ threw: err.message || String(err) } as const)
      }),
    )
    let ready: ReadyInput
    let failed: boolean
    let fix: string | undefined
    let elsewhere = 0
    if ('threw' in doctor) {
      ready = { threw: doctor.threw }
      failed = true
      fix = DOCTOR_VERBOSE
    } else {
      const { done } = doctor
      ready = { report: done.report, toFix: done.toFix }
      // `failed` counts failures only, never warnings: a fresh machine nearly always warns.
      failed = done.toFix.problems > 0
      if (failed) fix = done.next ?? DOCTOR_VERBOSE
      if (done.toFix.problems + done.toFix.warnings > 0) blocks = done.blocks
      elsewhere = done.elsewhere ?? 0
    }
    world.endFrame?.()
    world.log(renderSetupCard(facts))
    for (const line of hints) world.log(paint.muted(line))
    world.log('')
    world.log(renderReadyLine(ready, facts.recipePath))
    // One line, never their blocks and never a `NEXT`: another project's problem is `lingtai doctor`'s to show.
    if (elsewhere > 0) {
      world.log(
        paint.muted(`${elsewhere} ${elsewhere === 1 ? 'problem' : 'problems'} in other projects — lingtai doctor`),
      )
    }
    if (blocks !== null) world.log(blocks)
    return fix === undefined ? { failed } : { failed, fix }
  })
