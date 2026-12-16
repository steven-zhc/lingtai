/** Which page the next step acts on (ADR 0132 §2): the case's own page until a `tab` moves to one the page opened. */
export interface TabPage {
  isClosed(): boolean
}

/** The newest page that is not the current one and still open, or null when the page opened none. */
export function newestOther<P extends TabPage>(pages: readonly P[], current: P): P | null {
  for (let i = pages.length - 1; i >= 0; i--) {
    const p = pages[i]
    if (p !== undefined && p !== current && !p.isClosed()) return p
  }
  return null
}

/** The page steps act on now: `current`, unless it closed itself (a confirm popup does), and then the case's own. */
export function currentTab<P extends TabPage>(first: P, current: P): P {
  return current.isClosed() ? first : current
}
