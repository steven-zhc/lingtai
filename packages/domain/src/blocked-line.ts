import { z } from 'zod'

/**
 * **A failed line of the acceptance a judge read as the tooling's** (#1826, 0108 §25): the line was filed, and the attempt goes
 * on with it blocked. A sentence is not an identity — the same words can be a product regression in another use case or
 * another environment — so a blocked line is the use case it failed in, the `verify.environments` name it ran in, **the
 * case itself** (`caseKey`, `caseKeyOf`: a hash of its title and every step's sentence), **which step of it**
 * (`stepIndex`: the same sentence twice in one case is two steps) and the sentence together (`blockedKey`). **A line
 * number is never part of it, and nor is any position**: a title is the cases' own text and two use cases may share one,
 * and a place is where a case stands today — deleting or adding a use case slides a neighbour onto it, and the
 * neighbour's product failure would be passed with the first one's ticket. Two cases that agree in every word are one
 * case: nothing in them tells them apart, and a position is not allowed to. A cases round that changes the case's words
 * makes it red again and it is judged and filed again, which costs a comment, where the other way costs a product
 * regression let through. `line` is kept to say where the step was when it was filed (the PR and the page read it) and
 * decides nothing. `ticket` is the held `bug` ticket's number (`url` where the tracker has one); `lingtaiIssue` is true
 * where the part at fault is Lingtai's own and the project is not Lingtai, so nothing was opened and the PR says so.
 */
export const BlockedLine = z.object({
  /** Where the step stood when it was filed: shown, never matched. */
  line: z.number().int(),
  sentence: z.string(),
  useCase: z.string(),
  /** `caseKeyOf` of the use case: what makes it this case and not a same-titled one with other words. */
  caseKey: z.string(),
  /** Which step of the case failed, counted from 0 among all its steps; -1 where the refusal did not say, which matches nothing. */
  stepIndex: z.number().int().default(-1),
  /** The `verify.environments` name the line failed in; empty where the refusal did not say. */
  environment: z.string(),
  part: z.enum(['seed', 'translation', 'runner']),
  quote: z.string(),
  ticket: z.string().nullable(),
  url: z.string().nullable(),
  lingtaiIssue: z.boolean(),
  /** The project's seed at fault, where the part is a seed and the filing found a name; events before it carry none. */
  seed: z.string().optional(),
})
export type BlockedLine = z.infer<typeof BlockedLine>

/** The sentence a failed step's name stands for: a seed's step is named `given: <seed> <sentence>` (`translationFor`'s rule). */
export const sentenceOfStep = (step: string): readonly string[] => {
  const given = /^given: \S+ (.*)$/s.exec(step)
  return given === null ? [step] : [step, given[1]!]
}

/** The seed a failed step names: `given: <seed> <sentence>`, or null for any other step. */
export const seedOfStep = (step: string): string | null => {
  const given = /^given: (\S+) (.*)$/s.exec(step)
  return given === null ? null : given[1]!
}

/** What makes two blocked lines one: the environment, the use case, the case's own words and the sentence. Never a position, never the sentence alone. */
export const blockedKey = (
  b: Pick<BlockedLine, 'environment' | 'useCase' | 'caseKey' | 'stepIndex' | 'sentence'>,
): string => JSON.stringify([b.environment, b.useCase, b.caseKey, b.stepIndex, b.sentence])

/** `fresh` laid over `held`: a line filed again replaces the one it names, and every other stays. */
export const mergeBlocked = (held: readonly BlockedLine[], fresh: readonly BlockedLine[]): BlockedLine[] => {
  const keys = new Set(fresh.map(blockedKey))
  return [...held.filter((b) => !keys.has(blockedKey(b))), ...fresh]
}

/** Where a failing step stands, for `isBlocked`: the run's environment, its use case by title and by `caseKeyOf`, and the step's place in it. */
export interface BlockedScope {
  readonly environment: string
  readonly useCase: string
  readonly caseKey: string
  readonly stepIndex: number
}

/**
 * The blocked line `step` is, or undefined: the same environment, the same case (title and words), the same step of it and the exact sentence (never by containment, never by line number).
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
      b.caseKey !== '' &&
      b.caseKey === scope.caseKey &&
      b.stepIndex >= 0 &&
      b.stepIndex === scope.stepIndex &&
      sentenceOfStep(step).includes(b.sentence),
  )

/** The sentence a blocked line is written as in the PR and on the page. */
export const blockedWords = (b: BlockedLine): string => {
  if (b.lingtaiIssue) return `a Lingtai issue: ${b.part}, "${b.quote}"`
  const ticket = b.ticket === null ? '' : ` — #${b.ticket}`
  if (b.part === 'seed') {
    const who = b.seed === undefined || b.seed === '' ? "a seed of the project's" : `the project's seed \`${b.seed}\``
    return `line ${b.line} blocked by ${who}${ticket}`
  }
  return `line ${b.line} blocked by tooling${ticket}`
}
