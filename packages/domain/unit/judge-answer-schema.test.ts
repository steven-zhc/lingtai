/**
 * `JUDGE_ANSWER_JSON_SCHEMA` (#1671): generated from `JudgeAnswer`, and held to the strict shape by
 * `conductor/unit/answer-schemas.test.ts`, which walks every answer schema.
 */
import { describe, expect, it } from 'vitest'

import { JUDGE_ANSWER_JSON_SCHEMA } from '../src/wait.ts'

type Node = Record<string, any>

describe('JUDGE_ANSWER_JSON_SCHEMA', () => {
  it('is an object at the root with no generator statement', () => {
    expect(JUDGE_ANSWER_JSON_SCHEMA.type).toBe('object')
    expect(JUDGE_ANSWER_JSON_SCHEMA).not.toHaveProperty('$schema')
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
