import { describe, expect, it } from 'vitest'

import { mergeRunActions } from '../src/setup-build-actions.js'

describe('mergeRunActions order', () => {
  it('writes a check added before a kept one in the order typed, the kept one keeping its fields', () => {
    const original = [{ name: 'test', run: 'manage.py test', timeout: '5m' }]
    const wanted = [
      { name: 'collectstatic', run: 'manage.py collectstatic' },
      { name: 'test', run: 'manage.py test' },
    ]
    expect(mergeRunActions(original, wanted)).toEqual([
      { name: 'collectstatic', run: 'manage.py collectstatic' },
      { name: 'test', run: 'manage.py test', timeout: '5m' },
    ])
  })

  it('keeps a non-run action at its index after a reorder', () => {
    const original = [
      { name: 'a', run: 'a' },
      { name: 'ask', human: 'look' },
      { name: 'b', run: 'b' },
    ]
    const got = mergeRunActions(original, [
      { name: 'b', run: 'b' },
      { name: 'a', run: 'a' },
    ])
    expect(got).toEqual([{ name: 'b', run: 'b' }, original[1], { name: 'a', run: 'a' }])
  })

  it('puts extra wanted entries after the last slot and drops leftover slots', () => {
    const original = [
      { name: 'a', run: 'a' },
      { name: 'ask', human: 'x' },
    ]
    expect(
      mergeRunActions(original, [
        { name: 'a', run: 'a' },
        { name: 'c', run: 'c' },
      ]),
    ).toEqual([{ name: 'a', run: 'a' }, { name: 'c', run: 'c' }, original[1]])
    expect(
      mergeRunActions(
        [
          { name: 'a', run: 'a' },
          { name: 'b', run: 'b' },
        ],
        [{ name: 'b', run: 'b' }],
      ),
    ).toEqual([{ name: 'b', run: 'b' }])
  })
})
