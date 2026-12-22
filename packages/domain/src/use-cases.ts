/**
 * **The `## Use cases` entries of a ticket body, parsed in one place** (#1885), as `doneWhenItems` does for
 * `## Done when`. Pure.
 *
 * The section is the lines between the `## Use cases` heading and the next `## ` heading or a
 * `<!-- lingtai:answer` marker, whichever comes first: a person's answer is spliced into the body and is not
 * use-case text. Each `###` heading in it starts an entry, and the entry's text is the lines under it.
 * `null` is *nothing to check against*: the section is absent, or holds no `###` entry.
 */

const HEADING = /^##[ \t]+use cases[ \t]*$/i
const ANY_H2 = /^#{1,2}[ \t]+\S/
const ENTRY = /^###[ \t]+(.*\S)[ \t]*$/
const ANSWER_MARKER = /<!--\s*lingtai:answer/

export type UseCaseText = { readonly title: string; readonly text: string }

/** The body's `## Use cases` entries, or `null` where there are none to check against. */
export function useCasesOf(body: string): UseCaseText[] | null {
  const lines = body.split(/\r?\n/)
  const start = lines.findIndex((l) => HEADING.test(l.trimEnd()))
  if (start < 0) return null
  const found: { title: string; lines: string[] }[] = []
  let fence = false
  for (const line of lines.slice(start + 1)) {
    if (ANSWER_MARKER.test(line)) break
    if (/^[ \t]*```/.test(line)) fence = !fence
    if (!fence && ANY_H2.test(line) && !/^#{3,}/.test(line)) break
    const m = fence ? null : ENTRY.exec(line)
    if (m !== null) {
      found.push({ title: m[1]!.trim(), lines: [] })
      continue
    }
    found.at(-1)?.lines.push(line)
  }
  return found.length === 0 ? null : found.map((f) => ({ title: f.title, text: f.lines.join('\n').trim() }))
}
