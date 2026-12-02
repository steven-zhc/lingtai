/**
 * **The reads behind a red then green** (0108 §17, #1222): what a `run:` check's second run hands the decision.
 *
 * The decision is `flakyVerdict` in the domain and is pure; this is the IO around it, as Effects whose failures
 * are values. A read that fails is `null` to the verdict, and a `null` is red — never *not flaky*.
 */
import type { FlakyPort, VerifyFlakyAnswer, VerifyFlakyAsk } from '@lingtai/actions'
import { type BacklogRow, type BaseRecord, flakyClaim, flakyEntryOf, flakyVerdict } from '@lingtai/domain'
import { failingTestsOf } from '@lingtai/domain'
import type { EventStore } from '@lingtai/event-store'
import { Effect, Result } from 'effect'

export interface FlakyReads {
  /** The project's integration stream, where `BaseChecked` is appended. */
  readonly store: Pick<EventStore, 'read'>
  /** A function where the stream is only known once the attempt's branch is (#1341): asked when the check asks. */
  readonly stream: string | (() => string)
  /** The paths this ticket's diff changes; null (or a failure) when it could not be read. */
  readonly diffPaths: () => Effect.Effect<readonly string[] | null, unknown>
  /** Every backlog row of the project, in every status. */
  readonly backlog: () => Effect.Effect<readonly BacklogRow[], unknown>
  /** The head sha; absent when it could not be read. */
  readonly head: () => Effect.Effect<string | undefined, unknown>
}

const orNull = <A>(read: Effect.Effect<A, unknown>): Effect.Effect<A | null> =>
  Effect.map(Effect.result(read), (r) => (Result.isSuccess(r) ? r.success : null))

export function flakyPortOf(reads: FlakyReads): FlakyPort {
  return (ask) =>
    Effect.gen(function* () {
      const first = ask.first.evidence
      // The tests are named first: when they cannot be, nothing else is read.
      const named = failingTestsOf(first) !== null
      const diffPaths = named ? yield* orNull(reads.diffPaths()) : null
      const records = named
        ? yield* orNull(
            Effect.map(
              Effect.tryPromise({
                try: () => reads.store.read(typeof reads.stream === 'function' ? reads.stream() : reads.stream),
                catch: (e) => e,
              }),
              (events): BaseRecord[] =>
                events.flatMap((event) => {
                  if (event.type !== 'BaseChecked') return []
                  const d = event.data as {
                    baseSha?: string
                    command?: string
                    ok?: boolean
                    evidence?: string
                    flaky?: string[]
                  }
                  if (d.command !== ask.command) return []
                  return [{ sha: d.baseSha ?? '', ok: d.ok === true, evidence: d.evidence ?? '', flaky: d.flaky }]
                }),
            ),
          )
        : null
      const backlog = named ? yield* orNull(reads.backlog()) : null
      const head = named ? ((yield* orNull(reads.head())) ?? undefined) : undefined
      const verdict = flakyVerdict({
        command: ask.command,
        first,
        diffPaths,
        diffWhy: diffPaths === null ? 'git diff failed or the pass has no base commit' : undefined,
        baseRecords: records,
        backlog,
        head,
      })
      return verdict
    })
}

/**
 * **A script's red then green** (0108 §17, #1648): the same three conditions `flakyPortOf` asks of a test, asked of the
 * use cases the first run had red. (1) is the action's own — the second run was green. (2) the script is not in this
 * ticket's diff. (3) the backlog already names the use case as flaky. A read that fails is red, never *not flaky*.
 *
 * A ticket's script is committed in its own diff, so (2) holds for none of its own, and a red the second run did not
 * repeat stays red: a use case this diff added is this diff's until shown otherwise.
 */
export function verifyFlakyPortOf(
  reads: Pick<FlakyReads, 'diffPaths' | 'backlog'>,
): (ask: VerifyFlakyAsk) => Effect.Effect<VerifyFlakyAnswer> {
  return (ask) =>
    Effect.gen(function* () {
      const diffPaths = yield* orNull(reads.diffPaths())
      if (diffPaths === null) return { passed: false as const, why: 'the diff could not be read' }
      if (diffPaths.some((p) => p === ask.scriptPath || p.endsWith(`/${ask.scriptPath}`))) {
        return { passed: false as const, why: `${ask.scriptPath} is in this diff` }
      }
      const backlog = yield* orNull(reads.backlog())
      if (backlog === null) return { passed: false as const, why: 'the backlog could not be read' }
      const command = `verify: ${ask.environment}`
      const findings = []
      for (const useCase of ask.red) {
        const entry = `${ask.scriptPath} > ${useCase.name}`
        if (!backlog.some((row: BacklogRow) => flakyEntryOf(row.claim) === entry)) {
          return { passed: false as const, why: `${useCase.name} has not failed before` }
        }
        findings.push({
          file: ask.scriptPath,
          line: useCase.line,
          claim: flakyClaim(entry, command),
          failureScenario: `red on the first run, green on the second (line ${useCase.line})`,
          severity: 'minor' as const,
        })
      }
      return { passed: true as const, findings }
    })
}
