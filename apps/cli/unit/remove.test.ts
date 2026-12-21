/** `lingtai remove`'s printed lines (#1933): what was not touched, the board, and the env file named by path only. */
import { describe, expect, it } from 'vitest'

import { BOARD_KEEPS, NOT_TOUCHED, archiveLines } from '../src/remove.ts'

describe('archiveLines', () => {
  const report = {
    moved: ['foo', 'env/foo.env'],
    skipped: ['runs/foo'],
    failure: null,
    notMoved: [],
    envFile: '/h/removed/foo/env/foo.env',
    locksDeleted: ['add:foo'],
    locksLeft: [],
  }
  it('names the env file`s path and never its contents', () => {
    const text = archiveLines(report, '/h', 'removed/foo').join('\n')
    expect(text).toContain('/h/removed/foo/env/foo.env (mode 600, contents not shown)')
    expect(text).toContain('moved /h/foo → /h/removed/foo/foo')
    expect(text).toContain('deleted lock add:foo')
  })
  it('says where a failed move stopped and that a second run finishes it', () => {
    const text = archiveLines(
      { ...report, moved: ['foo'], failure: { at: 'env/foo.env', why: 'EXDEV' }, notMoved: ['env/foo.env'] },
      '/h',
      'removed/foo',
    ).join('\n')
    expect(text).toContain('stopped at env/foo.env: EXDEV')
    expect(text).toContain('not moved: /h/env/foo.env')
    expect(text).toContain('run `lingtai remove` again')
  })
  it('the closing sentences', () => {
    expect(NOT_TOUCHED).toBe('the repository, its branches, issues and labels were not touched')
    expect(BOARD_KEEPS).toContain('the board keeps')
  })
})
