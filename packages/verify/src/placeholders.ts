/**
 * The placeholder grammar of an environment (ADR 0132 §6, #1695), in one place so that the recipe's refusal at
 * resolve and `startEnvironment`'s expansion at start read the same text the same way. It imports nothing.
 *
 * Two placeholders, written `{kind:name}`: `{run:dir}` and `{port:<name>}`, a port declared in `ports`. Any other
 * `{…}` is shell text and is left alone — except the two retired spellings, `{tmp}` and a bare `{port}`, which
 * are refused by name rather than left to be passed to a shell unexpanded.
 */

/** A `ports` value, parsed: the number wanted (or `free`) and whether the port is not HTTP. */
export interface PortWant {
  want: 'free' | number
  tcp: boolean
}

/** What a port name may be. */
export const PORT_NAME = /^[A-Za-z][A-Za-z0-9_-]*$/

/** A `ports` value as a `PortWant`, or the sentence saying why it is not one. */
export const parsePortValue = (value: number | string): PortWant | string => {
  let text = String(value).trim()
  let tcp = false
  if (typeof value === 'string' && text.endsWith('/tcp')) {
    tcp = true
    text = text.slice(0, -'/tcp'.length).trim()
  }
  if (text === 'free') return { want: 'free', tcp }
  if (/^\d+$/.test(text)) {
    const n = Number(text)
    if (n >= 1024 && n <= 65535) return { want: n, tcp }
    return `${text} is outside 1024–65535`
  }
  if (text === '') return 'is empty: write `free` or a port number'
  return `"${String(value)}" is neither \`free\` nor a port number from 1024 to 65535 (\`/tcp\` may follow either)`
}

const ANY = /\{(tmp|port|run|port:[^{}]*|run:[^{}]*)\}/g

/** One sentence for each retired, unknown or undeclared placeholder in a text; empty when the text is fine. */
export const placeholderRefusals = (text: string, declaredPorts: ReadonlySet<string>): string[] => {
  const said: string[] = []
  for (const m of text.matchAll(ANY)) {
    const whole = m[0]
    const body = m[1]!
    if (body === 'tmp') said.push('{tmp} is retired: write {run:dir}')
    else if (body === 'port') said.push('a bare {port} is retired: declare the port in `ports` and write {port:<name>}')
    else if (body === 'run') said.push('{run} names nothing: the only run placeholder is {run:dir}')
    else if (body.startsWith('run:')) {
      if (body !== 'run:dir') said.push(`${whole} is not a placeholder: the only run placeholder is {run:dir}`)
    } else {
      const name = body.slice('port:'.length)
      if (!declaredPorts.has(name)) said.push(`${whole} names a port that \`ports\` does not declare`)
    }
  }
  return said
}

/** Replaces `{run:dir}` and each `{port:<name>}` that `vars` knows; everything else is left alone. */
export const expand = (text: string, vars: { dir: string; ports: Readonly<Record<string, number>> }): string =>
  text.replaceAll('{run:dir}', vars.dir).replace(/\{port:([^{}]*)\}/g, (whole, name: string) => {
    const port = Object.hasOwn(vars.ports, name) ? vars.ports[name] : undefined
    return port === undefined ? whole : String(port)
  })
