/**
 * **The reads behind a red then green** (0108 §17, #1222): what a `run:` check's second run hands the decision.
 *
 * The decision is `flakyVerdict` in the domain and is pure; this is the IO around it, as Effects whose failures
 * are values. A read that fails is `null` to the verdict, and a `null` is red — never *not flaky*.
 */
import type { FlakyPort, VerifyFlakyAnswer, VerifyFlakyAsk } from '@lingtai/actions'
import { flakyClaim, flakyVerdict, stepsPathBeside } from '@lingtai/domain'
import { failingTestsOf } from '@lingtai/domain'
import { Effect, Result } from 'effect'

export interface FlakyReads {
  /** The paths this ticket's diff changes; null (or a failure) when it could not be read. */
  readonly diffPaths: () => Effect.Effect<readonly string[] | null, unknown>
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
      const named = failingTestsOf(first, ask.cwd) !== null
      const diffPaths = named ? yield* orNull(reads.diffPaths()) : null
      const head = named ? ((yield* orNull(reads.head())) ?? undefined) : undefined
      const verdict = flakyVerdict({
        command: ask.command,
        first,
        diffPaths,
        diffWhy: diffPaths === null ? 'git diff failed or the pass has no base commit' : undefined,
        head,
        cwd: ask.cwd,
      })
      return verdict
    })
}

/**
 * **the cases' red then green** (0108 §17, #1648): the same two conditions `flakyPortOf` asks of a test, asked of the
 * use cases the first run had red. (1) is the action's own — the second run was green. (2) the cases are not in this
 * ticket's diff. A read that fails is red, never *not flaky*.
 *
 * A ticket's cases are committed in its own diff, so (2) holds for none of its own, and a red the second run did not
 * repeat stays red: a use case this diff added is this diff's until shown otherwise.
 */
export function verifyFlakyPortOf(
  reads: Pick<FlakyReads, 'diffPaths'>,
): (ask: VerifyFlakyAsk) => Effect.Effect<VerifyFlakyAnswer> {
  return (ask) =>
    Effect.gen(function* () {
      const diffPaths = yield* orNull(reads.diffPaths())
      if (diffPaths === null) return { passed: false as const, why: 'the diff could not be read' }
      // The translation beside the cases defines the executable test as the cases do (0132 §2): either in the diff is a
      // test this ticket changed.
      for (const owned of [ask.casesPath, stepsPathBeside(ask.casesPath)]) {
        if (diffPaths.some((p) => p === owned || p.endsWith(`/${owned}`))) {
          return { passed: false as const, why: `${owned} is in this diff` }
        }
      }
      const command = `verify: ${ask.environment}`
      const findings = []
      for (const useCase of ask.red) {
        const entry = `${ask.casesPath} > ${useCase.name}`
        findings.push({
          file: ask.casesPath,
          line: useCase.line,
          claim: flakyClaim(entry, command),
          failureScenario: `red on the first run, green on the second (line ${useCase.line})`,
          severity: 'minor' as const,
        })
      }
      return { passed: true as const, findings }
    })
}
