/**
 * Allure results (ADR 0132 §10): a use case is a result, a script line is a step, a step's screenshot
 * is attached to it, `trace.zip` to its use case. The files are written here, by hand; `allure-js-commons`
 * is a types-only dependency.
 */
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { StepResult, TestResult } from 'allure-js-commons'
import { Effect } from 'effect'

import { WriteFailed } from './ports.ts'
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
  scriptPath: string,
  newId: () => string,
): { result: TestResult; files: AllureFile[] } {
  const files: AllureFile[] = []
  const attach = (name: string, bytes: Uint8Array, type: string, ext: string) => {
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
    attachments: s.screenshot === null ? [] : [attach('screenshot', s.screenshot, 'image/png', 'png')],
    parameters: [],
  }))
  const uuid = newId()
  const result: TestResult = {
    uuid,
    historyId: createHash('sha256')
      .update(scriptPath + outcome.name)
      .digest('hex'),
    name: outcome.name,
    fullName: `${scriptPath}: ${outcome.name}`,
    status: outcome.status as TestResult['status'],
    stage: FINISHED,
    start: outcome.start,
    stop: outcome.stop,
    statusDetails: outcome.message === null ? {} : { message: outcome.message },
    labels: [{ name: 'suite', value: scriptPath }],
    links: [],
    parameters: [],
    steps,
    attachments: outcome.trace === null ? [] : [attach('trace.zip', outcome.trace, 'application/zip', 'zip')],
  }
  files.push({ name: `${uuid}-result.json`, content: `${JSON.stringify(result, null, 2)}\n` })
  return { result, files }
}

const writeFailed = (e: unknown): WriteFailed =>
  new WriteFailed({ message: e instanceof Error ? e.message : String(e) })

/**
 * `<dir>/allure-results/`, created. A directory that already holds results is refused: two runs
 * into one would mix their results.
 */
export function prepareResultsDir(dir: string): Effect.Effect<string, WriteFailed> {
  const results = join(dir, 'allure-results')
  return Effect.gen(function* () {
    const existing = yield* Effect.tryPromise({ try: () => readdir(results), catch: writeFailed }).pipe(
      Effect.orElseSucceed((): string[] => []),
    )
    if (existing.length > 0) {
      return yield* Effect.fail(
        new WriteFailed({ message: `${results} already holds results; give --out a new directory` }),
      )
    }
    yield* Effect.tryPromise({ try: () => mkdir(results, { recursive: true }), catch: writeFailed })
    return results
  })
}

/** Each use case is written when it ends, so an interrupt leaves what was finished. */
export function fsResultWriter(resultsDir: string, scriptPath: string): ResultWriter {
  return (outcome) =>
    Effect.forEach(
      toAllure(outcome, scriptPath, randomUUID).files,
      (f) => Effect.tryPromise({ try: () => writeFile(join(resultsDir, f.name), f.content), catch: writeFailed }),
      { discard: true },
    )
}
