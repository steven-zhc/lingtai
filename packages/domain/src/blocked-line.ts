import { z } from 'zod'

/**
 * **A failed line of the acceptance a judge read as the tooling's** (#1826, 0108 §25): the line was filed, and the attempt goes
 * on with it blocked. A sentence is not an identity — the same words can be a product regression in another use case or
 * another environment — so a blocked line is the use case it failed in, the `verify.environments` name it ran in and the
 * sentence together (`blockedKey`), and the line number is kept for the PR, for the day the ticket is fixed and the line is run
 * again, and to tell apart two use cases that share a title. `ticket` is the held `bug` ticket's number (`url` where the tracker
 * has one); `lingtaiIssue` is true where the part at fault is Lingtai's own and the project is not Lingtai, so nothing was
 * opened and the PR says so.
 */
export const BlockedLine = z.object({
  line: z.number().int(),
  sentence: z.string(),
  useCase: z.string(),
  /** The `verify.environments` name the line failed in; empty where the refusal did not say. */
  environment: z.string(),
  part: z.enum(['seed', 'translation', 'runner']),
  quote: z.string(),
  ticket: z.string().nullable(),
  url: z.string().nullable(),
  lingtaiIssue: z.boolean(),
})
export type BlockedLine = z.infer<typeof BlockedLine>

/** The sentence a failed step's name stands for: a seed's step is named `given: <seed> <sentence>` (`translationFor`'s rule). */
export const sentenceOfStep = (step: string): readonly string[] => {
  const given = /^given: \S+ (.*)$/s.exec(step)
  return given === null ? [step] : [step, given[1]!]
}

/** What makes two blocked lines one: the environment, the use case and the sentence. Never the sentence alone. */
export const blockedKey = (b: Pick<BlockedLine, 'environment' | 'useCase' | 'sentence'>): string =>
  JSON.stringify([b.environment, b.useCase, b.sentence])

/** `fresh` laid over `held`: a line filed again replaces the one it names, and every other stays. */
export const mergeBlocked = (held: readonly BlockedLine[], fresh: readonly BlockedLine[]): BlockedLine[] => {
  const keys = new Set(fresh.map(blockedKey))
  return [...held.filter((b) => !keys.has(blockedKey(b))), ...fresh]
}

/** Where a failing step stands, for `isBlocked`: the run's environment, its use case, and the step's line. */
export interface BlockedScope {
  readonly environment: string
  readonly useCase: string
  readonly line: number
  /** Another use case of the same run has this title, so the line number is what tells them apart. */
  readonly sharedTitle: boolean
}

/**
 * The blocked line `step` is, or undefined: the same environment, the same use case and the exact sentence (never by
 * containment). Where another use case in the run shares the title, the line must be the same too.
 */
export const isBlocked = (
  step: string,
  blocked: readonly BlockedLine[],
  scope: BlockedScope,
): BlockedLine | undefined =>
  blocked.find(
    (b) =>
      b.sentence !== '' &&
      b.environment === scope.environment &&
      b.useCase === scope.useCase &&
      sentenceOfStep(step).includes(b.sentence) &&
      (!scope.sharedTitle || b.line === scope.line),
  )

/** The sentence a blocked line is written as in the PR and on the page. */
export const blockedWords = (b: BlockedLine): string =>
  b.lingtaiIssue
    ? `a Lingtai issue: ${b.part}, "${b.quote}"`
    : `line ${b.line} blocked by tooling${b.ticket === null ? '' : ` — #${b.ticket}`}`
