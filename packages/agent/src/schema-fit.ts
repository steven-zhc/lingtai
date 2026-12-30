/**
 * The pure half of ending a call at a misfit (#1994): trim the names in an answer, and say whether
 * the result fits a schema. No validator is a dependency, and the keywords below are all there is:
 * a schema that uses any other is `unknown-keyword`, and its answer is never repaired.
 */

export type Fit = 'fits' | 'misfit' | 'unknown-keyword'

const KNOWN = new Set(['type', 'enum', 'properties', 'required', 'additionalProperties', 'items', 'description'])

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

export interface Trimmed {
  readonly value: unknown
  /** Whether any name changed. */
  readonly changed: boolean
  /** Whether two keys became one. */
  readonly collided: boolean
}

/** Trim the name of every key, at every depth, through objects and arrays. */
export function trimKeys(input: unknown): Trimmed {
  let changed = false
  let collided = false
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk)
    if (!isObject(v)) return v
    const out: Record<string, unknown> = {}
    for (const [k, val] of Object.entries(v)) {
      const name = k.trim()
      if (name !== k) changed = true
      if (Object.hasOwn(out, name)) collided = true
      // defineProperty, never assignment: a key named `__proto__` is data here, not a prototype.
      Object.defineProperty(out, name, { value: walk(val), enumerable: true, writable: true, configurable: true })
    }
    return out
  }
  const value = walk(input)
  return { value, changed, collided }
}

const typeOk = (t: string, v: unknown): boolean => {
  switch (t) {
    case 'string':
      return typeof v === 'string'
    case 'number':
      return typeof v === 'number' && Number.isFinite(v)
    case 'integer':
      return typeof v === 'number' && Number.isInteger(v)
    case 'boolean':
      return typeof v === 'boolean'
    case 'null':
      return v === null
    case 'object':
      return isObject(v)
    case 'array':
      return Array.isArray(v)
    default:
      return false
  }
}

const sameValue = (a: unknown, b: unknown): boolean => {
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => sameValue(x, b[i]))
  if (isObject(a)) {
    if (!isObject(b)) return false
    const ka = Object.keys(a)
    return ka.length === Object.keys(b).length && ka.every((k) => Object.hasOwn(b, k) && sameValue(a[k], b[k]))
  }
  return a === b
}

/** Whether every keyword in the schema, in every sub-schema, is one this file knows, whatever the value. */
const knownSchema = (schema: unknown): boolean => {
  if (!isObject(schema)) return false
  for (const k of Object.keys(schema)) if (!KNOWN.has(k)) return false
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type]
    if (!types.every((t) => typeof t === 'string')) return false
  }
  if (schema.properties !== undefined) {
    if (!isObject(schema.properties)) return false
    if (!Object.values(schema.properties).every(knownSchema)) return false
  }
  if (schema.additionalProperties !== undefined && typeof schema.additionalProperties !== 'boolean') {
    if (!knownSchema(schema.additionalProperties)) return false
  }
  if (schema.items !== undefined && !knownSchema(schema.items)) return false
  return true
}

/** Whether `value` fits `schema`, for the keywords this file knows. */
export function fits(value: unknown, schema: unknown): Fit {
  if (!knownSchema(schema) || !isObject(schema)) return 'unknown-keyword'

  let unknown = false
  const sub = (v: unknown, s: unknown): boolean => {
    const r = fits(v, s)
    if (r === 'unknown-keyword') unknown = true
    return r === 'fits'
  }
  // A misfit is only reported once every sub-schema has been read, so an unknown keyword anywhere wins.
  let ok = true

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type]
    if (!types.every((t) => typeof t === 'string')) return 'unknown-keyword'
    if (!types.some((t) => typeOk(t as string, value))) ok = false
  }
  if (Array.isArray(schema.enum) && !schema.enum.some((e) => sameValue(e, value))) ok = false

  if (isObject(value)) {
    const props = isObject(schema.properties) ? schema.properties : {}
    if (schema.properties !== undefined && !isObject(schema.properties)) return 'unknown-keyword'
    if (Array.isArray(schema.required))
      for (const r of schema.required) if (!Object.hasOwn(value, String(r))) ok = false
    for (const [k, v] of Object.entries(value)) {
      if (Object.hasOwn(props, k)) {
        if (!sub(v, props[k])) ok = false
      } else if (schema.additionalProperties === false) ok = false
      else if (isObject(schema.additionalProperties) && !sub(v, schema.additionalProperties)) ok = false
    }
    // Sub-schemas of absent properties still count for unknown keywords.
    for (const [k, s] of Object.entries(props)) if (!Object.hasOwn(value, k)) sub(undefined, s)
  } else if (Array.isArray(value) && schema.items !== undefined) {
    for (const item of value) if (!sub(item, schema.items)) ok = false
  }

  if (unknown) return 'unknown-keyword'
  return ok ? 'fits' : 'misfit'
}

export type Repair =
  | { readonly repaired: true; readonly value: Record<string, unknown> }
  | { readonly repaired: false; readonly why: string }

/** The repair, or the reason there is none. */
export function repair(input: unknown, schema: unknown): Repair {
  if (!isObject(input)) return { repaired: false, why: 'the input is not an object' }
  const t = trimKeys(input)
  if (!t.changed) return { repaired: false, why: 'no name changed' }
  if (t.collided) return { repaired: false, why: 'two keys became one' }
  if (fits(t.value, schema) !== 'fits') return { repaired: false, why: 'the trimmed answer does not fit' }
  return { repaired: true, value: t.value as Record<string, unknown> }
}
