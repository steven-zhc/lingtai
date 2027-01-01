import { describe, expect, it } from 'vitest'

import { DIRTY_ARGS } from '../src/evals/run.ts'

describe('what counts as uncommitted for a full run', () => {
  it('lists untracked files one by one and leaves a result and a live file out', () => {
    expect(DIRTY_ARGS).toEqual([
      'status',
      '--porcelain',
      '--untracked-files=all',
      '--',
      '.',
      ':(exclude,glob)evals/*/results/**',
      ':(exclude,glob)evals/*/live.json',
    ])
  })
})
