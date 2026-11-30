/** A flag that takes a value and is given none is a usage error, exit 2 (#715). */
import { afterEach, describe, expect, it, vi } from 'vitest'

import { runCli } from '../test/cli.ts'

afterEach(() => vi.restoreAllMocks())

describe('a valueless flag on init and add', () => {
  it.each(['init', 'add'])('lingtai %s --store exits 2 and names the flag', async (command) => {
    let err = ''
    vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void (err += a.join(' ')))
    expect(await runCli(['node', 'lingtai', command, '--store'])).toBe(2)
    expect(err).toContain('--store takes a value')
  })
})

describe('add --claude-token', () => {
  it.each([['--claude-token', 'keep'], ['--claude-token'], ['--claude-token=keep']])(
    'is refused by name, pointing at the token command (%s)',
    async (...argv) => {
      let err = ''
      vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void (err += a.join(' ')))
      expect(await runCli(['node', 'lingtai', 'add', ...argv])).toBe(2)
      expect(err).toContain('--claude-token is not a flag of add')
      expect(err).toContain('lingtai token claude')
    },
  )
})
