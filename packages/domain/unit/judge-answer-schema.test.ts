/**
 * `JUDGE_ANSWER_JSON_SCHEMA` (#1671): generated from `JudgeAnswer`, and held to the strict shape a runtime's
 * `--output-schema` wants — so a later `.optional()` on `JudgeAnswer` goes red here rather than at a runtime.
 */
import { describe, expect, it } from 'vitest'

import { JUDGE_ANSWER_JSON_SCHEMA } from '../src/wait.ts'

type Node = Record<string, any>

function objectsIn(node: unknown, out: Node[] = []): Node[] {
  if (Array.isArray(node)) node.forEach((n) => objectsIn(n, out))
  else if (typeof node === 'object' && node !== null) {
    const n = node as Node
    if (n.type === 'object' || n.properties !== undefined) out.push(n)
    Object.values(n).forEach((v) => objectsIn(v, out))
  }
  return out
}

describe('JUDGE_ANSWER_JSON_SCHEMA', () => {
  it('is an object at the root with no generator statement', () => {
    expect(JUDGE_ANSWER_JSON_SCHEMA.type).toBe('object')
    expect(JUDGE_ANSWER_JSON_SCHEMA).not.toHaveProperty('$schema')
  })

  it('has additionalProperties false and every property required, at every object', () => {
    const objects = objectsIn(JUDGE_ANSWER_JSON_SCHEMA)
    expect(objects.length).toBeGreaterThan(1)
    for (const node of objects) {
      expect(node.additionalProperties).toBe(false)
      expect([...node.required].sort()).toEqual(Object.keys(node.properties).sort())
    }
  })

  it('carries the three causes a judge may answer', () => {
    const causes: Node[] = (JUDGE_ANSWER_JSON_SCHEMA as Node).properties.cause.oneOf
    expect(causes.map((c) => c.properties._tag.const).sort()).toEqual([
      'FixableLines',
      'UndecidedQuestion',
      'WrongApproach',
    ])
  })
})
