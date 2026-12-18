import type { Currency } from '@lingtai/daemon'
/** The restart a change to the verification path owes (#1858), read without git. */
import { describe, expect, it } from 'vitest'

import { currencyRow } from '../src/doctor.ts'
import { newestOnVerificationPath, restartHintSentence } from '../src/verification-path-hint.ts'

const log = [
  '@@bbb2222',
  'apps/board/x.ts',
  '@@aaa1111',
  'packages/verify/src/cases.ts',
  'apps/board/y.ts',
  '@@ccc3333',
  'README.md',
].join('\n')

describe('the newest commit that changed the verification path', () => {
  it('is the newest with a match', () => {
    expect(newestOnVerificationPath(log)).toBe('aaa1111')
  })
  it('is null where none touched it', () => {
    expect(newestOnVerificationPath('@@a\nREADME.md\n@@b\napps/board/x.ts')).toBeNull()
    expect(newestOnVerificationPath('')).toBeNull()
  })
})

describe('doctor: currency carries the hint', () => {
  const behind: Currency = {
    running: 'abc1234def',
    dirty: false,
    base: 'origin/main',
    baseSha: 'f'.repeat(40),
    behind: [{ sha: 'aaa1111', subject: 'fix(verify): x' }],
    unknown: null,
  }
  it('titles the row with the hint, still a warn with the restart', () => {
    const row = currencyRow(behind, 'aaa1111')
    expect(row.status).toBe('warn')
    expect(row.title).toBe(restartHintSentence('aaa1111'))
    expect(row.fix).toContain('lingtai restart')
  })
  it('without a hint the title is the commit count, and a current daemon is ok', () => {
    expect(currencyRow(behind).title).toContain('1 commit(s) behind main')
    expect(currencyRow({ ...behind, behind: [] }, null).status).toBe('ok')
  })
})
