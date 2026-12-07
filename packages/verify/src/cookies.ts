/**
 * The cookie file a seed leaves at `{run:dir}/cookies.txt` (ADR 0132 §12): curl's `-c` jar, the Netscape format.
 * Pure: the host reads the file and this reads the text. A row that is not seven tab-separated fields is a parse
 * error, which the runner reads as a seed that did not take. Domains are not rewritten: a cookie for `localhost`
 * does not apply to `127.0.0.1`, and that is the seed's to get right.
 */
import type { Cookie } from './ports.ts'

const HTTP_ONLY = '#HttpOnly_'

/** The cookies in `text`, or why it does not parse. */
export function parseCookies(text: string): { cookies: Cookie[] } | { error: string } {
  const cookies: Cookie[] = []
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!
    if (line.trim() === '') continue
    let httpOnly = false
    if (line.startsWith(HTTP_ONLY)) {
      httpOnly = true
      line = line.slice(HTTP_ONLY.length)
    } else if (line.startsWith('#')) continue
    const fields = line.split('\t')
    if (fields.length !== 7) {
      return { error: `cookies.txt line ${i + 1} has ${fields.length} tab-separated fields, not seven` }
    }
    const [domain, , path, secure, expiry, name, value] = fields as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ]
    if (secure !== 'TRUE' && secure !== 'FALSE') {
      return { error: `cookies.txt line ${i + 1}: the secure field is "${secure}", not TRUE or FALSE` }
    }
    if (!/^-?\d+$/.test(expiry)) return { error: `cookies.txt line ${i + 1}: the expiry "${expiry}" is not a number` }
    if (domain === '' || name === '') return { error: `cookies.txt line ${i + 1}: the domain or the name is empty` }
    const seconds = Number(expiry)
    cookies.push({
      name,
      value,
      domain,
      path: path === '' ? '/' : path,
      expires: seconds <= 0 ? -1 : seconds,
      httpOnly,
      secure: secure === 'TRUE',
    })
  }
  return { cookies }
}
