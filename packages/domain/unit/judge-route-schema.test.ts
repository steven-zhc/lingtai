/** `judgeRouteJsonSchemaFor` (#1672): the strict shape a runtime's `--output-schema` wants, for a sample offer. */
import { describe, expect, it } from 'vitest'

import { judgeRouteJsonSchemaFor } from '../src/wait.ts'

describe('judgeRouteJsonSchemaFor', () => {
  const offer = ['implement', 'claim', 'waiting']
  const schema = judgeRouteJsonSchemaFor(offer) as Record<string, any>

  it('is a strict object at the root with no generator statement', () => {
    expect(schema.type).toBe('object')
    expect(schema).not.toHaveProperty('$schema')
    expect(schema.additionalProperties).toBe(false)
    expect([...schema.required].sort()).toEqual(Object.keys(schema.properties).sort())
    expect(JSON.stringify(schema)).not.toContain('oneOf')
  })

  it('makes next an enum of exactly the offer, in order', () => {
    expect(schema.properties.next.enum).toEqual(offer)
  })
})
