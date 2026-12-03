/**
 * `strictShapeViolations` (#1673): what `codex exec --output-schema`'s strict mode refuses, listed rather than
 * asserted, so a red test says *where*. Every object level wants `additionalProperties: false` and every property in
 * `required`; a nullable property is required and is fine (`events.ts`'s `ReviewAnswer`: "a decision, not a quirk").
 * The root must be an object, since a forced tool call needs one.
 *
 * `$ref` is not resolved: whatever a `$ref` reaches lives in `$defs`, and `$defs` is walked as one more place a
 * schema sits, so a sub-object reachable only through a reference is visited without a cycle guard.
 */
type Node = Record<string, unknown>

const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null && !Array.isArray(value)

export function strictShapeViolations(schema: unknown): string[] {
  const out: string[] = []
  if (!isNode(schema) || schema.type !== 'object') out.push('$: the root is not an object')
  walk(schema, '$', out)
  return out
}

function walk(node: unknown, path: string, out: string[]): void {
  if (!isNode(node)) return
  const properties = isNode(node.properties) ? node.properties : undefined
  if (node.type === 'object' || properties !== undefined) {
    if (node.additionalProperties !== false) out.push(`${path}: additionalProperties is not false`)
    const required = Array.isArray(node.required) ? node.required : []
    for (const key of Object.keys(properties ?? {}))
      if (!required.includes(key)) out.push(`${path}.properties.${key}: not in required`)
  }
  for (const [key, child] of Object.entries(properties ?? {})) walk(child, `${path}.properties.${key}`, out)
  walk(node.items, `${path}.items`, out)
  for (const word of ['anyOf', 'oneOf', 'allOf', 'prefixItems'] as const) {
    const branches = node[word]
    if (Array.isArray(branches)) branches.forEach((branch, i) => walk(branch, `${path}.${word}[${i}]`, out))
  }
  if (isNode(node.$defs))
    for (const [key, child] of Object.entries(node.$defs)) walk(child, `${path}.$defs.${key}`, out)
}
