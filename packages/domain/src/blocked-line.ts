import { z } from 'zod'

/**
 * **A failed line of the acceptance a judge read as the tooling's** (#1826, 0108 §25): the line was filed, and the attempt goes
 * on with it blocked. It names the sentence — a cases round can move lines, so the next `build` matches a red step by the
 * sentence itself — and keeps the line number for the PR and for the day the ticket is fixed and the line is run again.
 * `ticket` is the held `bug` ticket's number (`url` where the tracker has one); `lingtaiIssue` is true where the part at fault
 * is Lingtai's own and the project is not Lingtai, so nothing was opened and the PR says so.
 */
export const BlockedLine = z.object({
  line: z.number().int(),
  sentence: z.string(),
  useCase: z.string(),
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

/** Whether `step` is a sentence one of `blocked` names, compared exactly and never by containment. */
export const isBlocked = (step: string, blocked: readonly BlockedLine[]): BlockedLine | undefined =>
  blocked.find((b) => b.sentence !== '' && sentenceOfStep(step).includes(b.sentence))

/** The sentence a blocked line is written as in the PR and on the page. */
export const blockedWords = (b: BlockedLine): string =>
  b.lingtaiIssue
    ? `a Lingtai issue: ${b.part}, "${b.quote}"`
    : `line ${b.line} blocked by tooling${b.ticket === null ? '' : ` — #${b.ticket}`}`
