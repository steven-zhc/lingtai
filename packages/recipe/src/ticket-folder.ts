/**
 * **The ticket's folder** (#1722, ADR 0132 §1 and §7): the one place that says where a ticket's design note and its
 * acceptance cases live. A recipe names the folder with a `ticket:` action at `design`; the note is
 * `<folder>/design.md` and the cases are `<folder>/cases.md`, and every reader of either path asks here.
 *
 * It takes the recipe as a *raw object* and not a `Recipe`, because one caller reads a recorded
 * `StepsResolved.recipe`, which is an untyped record. **The rule is the same for both**: the `ticket:` entry in
 * `steps.design`, or the default where the list has none, where the value is empty (`ticket:` with nothing after
 * it, or `{}`), or where a recorded recipe predates the key. Nothing here reads a path from before the change
 * and nothing probes git for one.
 */

/** The folder when a recipe does not name one. `{{issue}}` is expanded per ticket, as a `file:` path always was. */
export const DEFAULT_TICKET_FOLDER = 'tickets/{{issue}}'

/** The design note's name inside the folder. */
export const DESIGN_FILE = 'design.md'
/** The acceptance cases' name inside the folder. */
export const CASES_FILE = 'cases.md'
/** The ticket's record, written into the merge commit by Lingtai (#1724). */
export const TICKET_FILE = 'TICKET.md'

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * The folder the recipe names, as written (`{{issue}}` unexpanded), without a trailing `/`; the default where it
 * names none. `recipe` is a resolved recipe or a recorded one, and anything else answers the default.
 */
export function ticketFolderOf(recipe: unknown): string {
  const steps = isRecord(recipe) ? recipe['steps'] : undefined
  const design = isRecord(steps) ? steps['design'] : undefined
  if (!Array.isArray(design)) return DEFAULT_TICKET_FOLDER
  for (const action of design) {
    if (!isRecord(action) || !('ticket' in action)) continue
    return folderWritten(action['ticket'])
  }
  return DEFAULT_TICKET_FOLDER
}

/** The folder a `ticket:` value names: the string without a trailing `/`, and the default for `null`, `{}` or `""`. */
export function folderWritten(written: unknown): string {
  if (typeof written !== 'string') return DEFAULT_TICKET_FOLDER
  const folder = written.replace(/\/+$/, '')
  return folder === '' ? DEFAULT_TICKET_FOLDER : folder
}

/** Where the design note is kept, as written (`{{issue}}` unexpanded). */
export function designPathOf(recipe: unknown): string {
  return `${ticketFolderOf(recipe)}/${DESIGN_FILE}`
}

/** Where the acceptance cases are written, as written (`{{issue}}` unexpanded). */
export function casesPathOf(recipe: unknown): string {
  return `${ticketFolderOf(recipe)}/${CASES_FILE}`
}

/** Where the ticket's own record lands, as written (`{{issue}}` unexpanded). */
export function ticketFilePathOf(recipe: unknown): string {
  return `${ticketFolderOf(recipe)}/${TICKET_FILE}`
}
