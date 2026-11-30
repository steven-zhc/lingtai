import { describe, expect, it } from 'vitest'

import { mergeCommands } from '../src/pr-wait.ts'
import { emptyPr } from '../src/pr.ts'

describe('mergeCommands (#1544)', () => {
  const state = { ...emptyPr, prBranch: 'lingtai-base-pr-1', main: 'main' }
  it('switches to main, then merges the PR branch with a merge commit', () => {
    expect(mergeCommands(state, '/path/comic-local')).toEqual([
      'git -C /path/comic-local switch main',
      'git -C /path/comic-local merge --no-ff lingtai-base-pr-1',
    ])
  })
  it('prints a ~/ path as recorded and quotes a path with a space', () => {
    expect(mergeCommands(state, '~/work/comic')[0]).toBe('git -C ~/work/comic switch main')
    expect(mergeCommands(state, '/a b/c')[0]).toBe("git -C '/a b/c' switch main")
  })
  it('takes main from the PR, else main', () => {
    expect(mergeCommands({ ...state, main: 'trunk' }, '/c')[0]).toBe('git -C /c switch trunk')
    expect(mergeCommands({ ...state, main: null }, '/c')[0]).toBe('git -C /c switch main')
  })
})
