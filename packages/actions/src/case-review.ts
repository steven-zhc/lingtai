/**
 * **The cases agent's review of the cases after a red `verify:`** (#1714), the parts that need no agent.
 *
 * It answers *the cases stand* or a list of edits, each a line of the current file, what it is now, and a sentence
 * of the ticket that makes the change. A change with no quotation found in the ticket body is refused, and one
 * refused edit refuses the whole answer: applying half of it can leave a use case that follows from neither
 * version of the ticket.
 */
import type { CaseEdit } from '@lingtai/domain'

export type CasesReview =
  | { readonly _tag: 'stand'; readonly why: string }
  | { readonly _tag: 'change'; readonly edits: readonly CaseEdit[] }
  /** The sentences are right and these lines' translations are wrong: each is translated again, told why. */
  | { readonly _tag: 'retranslate'; readonly lines: readonly Mistranslated[] }

/** A line whose translation is wrong, why, and the sentence of the ticket it fails to carry. */
export interface Mistranslated {
  readonly line: number
  readonly why: string
  readonly quote: string
}

/** The structured answer as a review, or `null` where it is not one the schema allows. */
export function casesReviewOf(structured: unknown): CasesReview | null {
  if (typeof structured !== 'object' || structured === null || Array.isArray(structured)) return null
  const { answer, why, edits, mistranslated } = structured as {
    answer?: unknown
    why?: unknown
    edits?: unknown
    mistranslated?: unknown
  }
  if (typeof why !== 'string' || !Array.isArray(edits)) return null
  if (answer === 'stand') return { _tag: 'stand', why: why.trim() }
  if (answer === 'retranslate') {
    if (!Array.isArray(mistranslated) || mistranslated.length === 0) return null
    const lines: Mistranslated[] = []
    for (const m of mistranslated) {
      if (typeof m !== 'object' || m === null || Array.isArray(m)) return null
      const { line, why: said, quote } = m as { line?: unknown; why?: unknown; quote?: unknown }
      if (typeof line !== 'number' || !Number.isInteger(line) || line < 1) return null
      if (typeof said !== 'string' || said.trim() === '' || typeof quote !== 'string') return null
      lines.push({ line, why: said.trim(), quote })
    }
    return { _tag: 'retranslate', lines }
  }
  if (answer !== 'change' || edits.length === 0) return null
  const out: CaseEdit[] = []
  for (const e of edits) {
    if (typeof e !== 'object' || e === null || Array.isArray(e)) return null
    const { line, now, quote } = e as { line?: unknown; now?: unknown; quote?: unknown }
    if (typeof line !== 'number' || !Number.isInteger(line) || line < 1) return null
    if (typeof now !== 'string' || typeof quote !== 'string') return null
    out.push({ line, now, quote })
  }
  return { _tag: 'change', edits: out }
}

/** The subject of the commit holding the cases agent's changes in fix round `round`. */
export const casesRoundSubject = (issue: string, round: number): string =>
  `test(acceptance): the cases for #${issue}, round ${round}`

/** The subject of the commit holding the cases agent's edits to a person's answer, keyed on the answered wait (#1812). */
export const casesAnsweredSubject = (issue: string, key: string): string =>
  `test(acceptance): the cases for #${issue}, answered ${key}`

/**
 * The text of the `lingtai:answer <key>` section of a ticket body, between its markers, or `null` where there is none.
 * An answered edit quotes this and nothing else in the body (#1812): the answer is what binds the change.
 */
export function answerSectionOf(body: string, key: string): string | null {
  const open = `<!-- lingtai:answer ${key} -->`
  const at = body.indexOf(open)
  if (at < 0) return null
  const from = at + open.length
  const to = body.indexOf('<!-- /lingtai:answer -->', from)
  return to < 0 ? null : body.slice(from, to).trim()
}

const collapse = (s: string): string => s.replace(/\s+/g, ' ').trim()

/** Whether `quote` is a sentence of `body`, whitespace aside. An empty quotation is never found. */
export function quoteInBody(body: string, quote: string): boolean {
  const q = collapse(quote)
  return q !== '' && collapse(body).includes(q)
}

export type Applied = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly refused: string }

/**
 * The cases with every edit applied, or why the whole answer is refused: a line outside the file, a line named
 * twice, or a quotation that is not in the ticket body. Lines are those of `cases` as it stands.
 */
export function applyEdits(cases: string, edits: readonly CaseEdit[], body: string): Applied {
  const lines = cases.split('\n')
  const seen = new Set<number>()
  for (const e of edits) {
    if (e.line < 1 || e.line > lines.length) {
      return { ok: false, refused: `line ${e.line} is not a line of the cases (there are ${lines.length})` }
    }
    if (seen.has(e.line)) return { ok: false, refused: `line ${e.line} is changed twice` }
    seen.add(e.line)
    if (e.quote.trim() === '')
      return { ok: false, refused: `the change to line ${e.line} quotes nothing from the ticket` }
    if (!quoteInBody(body, e.quote)) {
      return {
        ok: false,
        refused: `the change to line ${e.line} quotes a sentence that is not in the ticket: "${e.quote}"`,
      }
    }
  }
  const out = [...lines]
  for (const e of [...edits].sort((a, b) => b.line - a.line)) {
    out.splice(e.line - 1, 1, ...(e.now === '' ? [] : e.now.split('\n')))
  }
  return { ok: true, text: out.join('\n') }
}

/** The trailer a round's commit carries its changed lines in, so the commit is its own record of them (#1714). */
export const CASES_CHANGE_TRAILER = 'lingtai-cases-change: '

/** The message of a round's commit: the subject, and the changed lines with the sentences quoted for them. */
export const roundMessage = (subject: string, edits: readonly CaseEdit[], coverage?: string | null): string =>
  `${subject}\n\n${CASES_CHANGE_TRAILER}${JSON.stringify(edits)}\n${
    coverage == null || coverage === '' ? '' : `${CASES_COVERAGE_TRAILER}${JSON.stringify(coverage)}\n`
  }`

/** The trailer a round's commit carries what coverage said of it in (#1885), so a recovered commit still says it. */
export const CASES_COVERAGE_TRAILER = 'lingtai-cases-coverage: '
