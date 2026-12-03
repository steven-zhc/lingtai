import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { strictShapeViolations } from '../test/strict-shape.ts'

const strict = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})

describe('strictShapeViolations', () => {
  it('is empty for a strict object', () => {
    expect(strictShapeViolations(strict({ a: { type: 'string' } }))).toEqual([])
  })

  it('flags an optional property, by path', () => {
    expect(strictShapeViolations(strict({ a: { type: 'string' }, b: { type: 'string' } }, ['a']))).toEqual([
      '$.properties.b: not in required',
    ])
  })

  it('flags a missing additionalProperties: false', () => {
    const { additionalProperties: _, ...loose } = strict({ a: { type: 'string' } })
    expect(strictShapeViolations(loose)).toEqual(['$: additionalProperties is not false'])
  })

  it('flags a non-object root', () => {
    expect(strictShapeViolations({ type: 'array', items: { type: 'string' } })).toEqual([
      '$: the root is not an object',
    ])
  })

  it('flags a loose object inside array items, anyOf, oneOf and $defs', () => {
    const loose = { type: 'object', properties: { x: { type: 'string' } }, required: ['x'] }
    const found = strictShapeViolations({
      ...strict({ list: { type: 'array', items: loose }, either: { anyOf: [loose, { type: 'null' }] } }),
      oneOf: [loose],
      $defs: { Shared: loose },
    })
    expect(found).toEqual(
      expect.arrayContaining([
        '$.properties.list.items: additionalProperties is not false',
        '$.properties.either.anyOf[0]: additionalProperties is not false',
        '$.oneOf[0]: additionalProperties is not false',
        '$.$defs.Shared: additionalProperties is not false',
      ]),
    )
    expect(found).toHaveLength(4)
  })

  it('does not flag a required nullable, and flags an optional one as optional', () => {
    const nullable = { anyOf: [{ type: 'string' }, { type: 'null' }] }
    expect(strictShapeViolations(strict({ a: nullable }))).toEqual([])
    expect(strictShapeViolations(strict({ a: nullable }, []))).toEqual(['$.properties.a: not in required'])
  })

  it('judges what zod generates: a nullable field is fine, an optional one is not', () => {
    const ok = z.toJSONSchema(z.strictObject({ a: z.string().nullable() }))
    const bad = z.toJSONSchema(z.strictObject({ a: z.string().nullable(), b: z.string().optional() }))
    const loose = z.toJSONSchema(z.object({ a: z.string() }), { io: 'input' })
    expect(strictShapeViolations(ok)).toEqual([])
    expect(strictShapeViolations(bad)).toEqual(['$.properties.b: not in required'])
    expect(strictShapeViolations({ ...loose, additionalProperties: undefined })).toEqual([
      '$: additionalProperties is not false',
    ])
  })

  it('terminates on a recursive $ref', () => {
    expect(strictShapeViolations({ ...strict({ next: { $ref: '#' } }) })).toEqual([])
  })
})
