/**
 * Allure results (ADR 0132 §10): a use case is a result, a line is a step, a step's screenshot
 * is attached to it, `trace.zip` to its use case. The files are written here, by hand; `allure-js-commons`
 * is a types-only dependency.
 */
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { StepResult, TestResult } from 'allure-js-commons'
import { Effect } from 'effect'

import { type Stash, WriteFailed } from './ports.ts'
import type { ResultWriter, UseCaseOutcome } from './result.ts'

/** `Stage.FINISHED` — the enum itself is not imported, so the dependency stays types-only. */
const FINISHED = 'finished' as TestResult['stage']

export interface AllureFile {
  name: string
  content: Uint8Array | string
}

/** A use case as the Allure result and the attachment files that go beside it. Pure. */
export function toAllure(
  outcome: UseCaseOutcome,
  casesPath: string,
  newId: () => string,
): { result: TestResult; files: AllureFile[] } {
  const files: AllureFile[] = []
  const attach = (name: string, bytes: Uint8Array | string, type: string, ext: string) => {
    const source = `${newId()}-attachment.${ext}`
    files.push({ name: source, content: bytes })
    return { name, source, type }
  }
  const steps: StepResult[] = outcome.steps.map((s) => ({
    name: s.name,
    status: s.status as StepResult['status'],
    stage: FINISHED,
    start: s.start,
    stop: s.stop,
    statusDetails: s.message === null ? {} : { message: s.message },
    steps: [],
    attachments: [
      // A `look:` stashed its screenshot before the call: that file is referenced, never written again.
      ...(s.look?.screenshotSource === undefined || s.look.screenshotSource === null
        ? []
        : [{ name: 'screenshot', source: s.look.screenshotSource, type: 'image/png' }]),
      ...(s.screenshot === null ? [] : [attach('screenshot', s.screenshot, 'image/png', 'png')]),
      ...(s.marks === undefined ? [] : [attach('marks', JSON.stringify(s.marks), 'application/json', 'json')]),
      ...(s.look === undefined
        ? []
        : [
            attach('verdict', s.look.verdict, 'text/plain', 'txt'),
            attach('reason', s.look.reason, 'text/plain', 'txt'),
          ]),
      // Last, under names the readers do not take for the picture after: `screenshot` and `marks` stay the first of theirs.
      ...(s.before === undefined
        ? []
        : [
            attach('before', s.before.screenshot, 'image/png', 'png'),
            attach('before marks', JSON.stringify(s.before.marks), 'application/json', 'json'),
          ]),
    ],
    // Where the line is in the cases, and what a failed check read from: the board draws both (#1651).
    parameters: [
      { name: 'line', value: String(s.line) },
      ...(s.readFrom === undefined ? [] : [{ name: 'read from', value: s.readFrom }]),
      ...(s.notTested === undefined ? [] : [{ name: 'not tested', value: s.notTested }]),
    ],
  }))
  const uuid = newId()
  const result: TestResult = {
    uuid,
    historyId: createHash('sha256')
      .update(casesPath + outcome.name)
      .digest('hex'),
    name: outcome.name,
    fullName: `${casesPath}: ${outcome.name}`,
    status: outcome.status as TestResult['status'],
    stage: FINISHED,
    start: outcome.start,
    stop: outcome.stop,
    statusDetails: outcome.message === null ? {} : { message: outcome.message },
    labels: [{ name: 'suite', value: casesPath }],
    links: [],
    parameters: [{ name: 'line', value: String(outcome.line) }],
    steps,
    attachments: outcome.trace === null ? [] : [attach('trace.zip', outcome.trace, 'application/zip', 'zip')],
  }
  files.push({ name: `${uuid}-result.json`, content: `${JSON.stringify(result, null, 2)}\n` })
  return { result, files }
}

const writeFailed = (e: unknown): WriteFailed =>
  new WriteFailed({ message: e instanceof Error ? e.message : String(e) })

/**
 * `<dir>/allure-results/`, created by this call and no other: `mkdir` without `recursive` is the exclusive
 * claim, so two runs given the same `--out` cannot both get it, and one that exists is refused.
 */
export function prepareResultsDir(dir: string): Effect.Effect<string, WriteFailed> {
  const results = join(dir, 'allure-results')
  return Effect.gen(function* () {
    yield* Effect.tryPromise({ try: () => mkdir(dir, { recursive: true }), catch: writeFailed })
    yield* Effect.tryPromise({
      try: () => mkdir(results),
      catch: (e) =>
        (e as NodeJS.ErrnoException).code === 'EEXIST'
          ? new WriteFailed({ message: `${results} already exists; give --out a new directory` })
          : writeFailed(e),
    })
    return results
  })
}

/** `stash` for a results directory: `<uuid>-attachment.<ext>`, the name `toAllure` will reference. */
export function fsStash(resultsDir: string): Stash {
  return (bytes, ext) => {
    const source = `${randomUUID()}-attachment.${ext}`
    const path = join(resultsDir, source)
    return Effect.tryPromise({ try: () => writeFile(path, bytes), catch: writeFailed }).pipe(
      Effect.map(() => ({ source, path })),
    )
  }
}

/** Each use case is written when it ends, so an interrupt leaves what was finished. */
export function fsResultWriter(resultsDir: string, casesPath: string): ResultWriter {
  return (outcome) =>
    Effect.forEach(
      toAllure(outcome, casesPath, randomUUID).files,
      (f) => Effect.tryPromise({ try: () => writeFile(join(resultsDir, f.name), f.content), catch: writeFailed }),
      { discard: true },
    )
}
