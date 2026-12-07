/** The router's claim (#616): `version` is `@effect/cli`'s, and every command is its. */
import { describe, expect, it } from 'vitest'

import { routeOf, versionFlagAsCommand } from '../src/migrated.ts'

describe('the seed shell’s route (#1698)', () => {
  it('re-executing the binary as a one-shot srt is its own route, with exactly a settings file and a script', () => {
    expect(routeOf(['__seed-shell', '/s.json', 'ls'])).toBe('seed-shell')
    expect(routeOf(['__seed-shell'])).toBe('unknown')
    expect(routeOf(['__seed-shell', '/s.json', 'ls', 'extra'])).toBe('unknown')
  })
})

describe('routeOf', () => {
  it.each([
    [['version']],
    [['version', '--json']],
    [['version', '--help']],
    [['status']],
    [['status', 'lingtai', '--json']],
    [['status', '--all', 'lingtai']],
    [['doctor']],
    [['doctor', '--json']],
    [['init']],
    [['init', '--store', 'sqlite', '--defaults']],
    [['add', 'owner/repo']],
    [['add', '--local', '.', '--defaults']],
    [['approve', 'lingtai', '--issue', '617']],
    [['start-new-attempt', 'lingtai', '--issue', '617', '--note', 'base moved']],
    [['fix-refusal', 'lingtai', '--issue', '617', '--if-head', '53fe949']],
    [['redo-step', 'lingtai', '--issue', '617', '--if-head', '53fe949']],
    [['close', 'lingtai', '--issue', '617', 'superseded by 9']],
    [['answer', 'lingtai', '--issue', '617', 'use the second option']],
    [['ask', 'lingtai', '--issue', '617', 'which groups?']],
    [['now', 'lingtai', '--issue', '617', '--json']],
    [['board']],
    [['board', 'status']],
    [['board', '--port', '1', '--no-open']],
    [['run', 'lingtai', '--issue', '624', '--no-merge']],
    [['attach', '2d6f1c']],
    [['ticket', 'list', '--json']],
    [['ticket', 'close', '3']],
    [['end', 'replay', 'lingtai']],
    [['backlog']],
    [['backlog', 'accept', 'lingtai', 'a1b2c3', '--kind', 'bug']],
    [['env', 'list', 'p']],
    [['projection', 'lag', '--json']],
    [['upgrade']],
    [['rollback', '0.9.0']],
    [['uninstall', '--yes']],
    [['start']],
    [['start', '--no-conduct', '--no-merge']],
    [['daemon', '--no-conduct']],
    [['service', 'status', '--json']],
    [['service', 'shutdown', 'moving the database']],
    [['restart', '--dirty', 'picking up #88']],
    [['shutdown', '--timeout', '10m']],
    [['pause', 'reviewing the recipe']],
    [['resume']],
  ])('sends %j to @effect/cli', (argv) => {
    expect(routeOf(argv)).toBe('effect')
  })

  it.each([
    [[], 'help'],
    [['--help'], 'help'],
    [['-h'], 'help'],
    [['help'], 'help'],
    [['init', '--help'], 'help'],
    [['add', '--help'], 'help'],
    [['upgrade', '--help'], 'help'],
    [['status', '--help'], 'help'],
    [['doctor', '--help'], 'help'],
    [['approve', '--help'], 'help'],
    [['start-new-attempt', '--help'], 'help'],
    [['fix-refusal', '--help'], 'help'],
    [['redo-step', '--help'], 'help'],
    [['close', '--help'], 'help'],
    [['answer', '--help'], 'help'],
    [['ask', '--help'], 'help'],
    [['now', '--help'], 'help'],
    [['shutdown', '-h'], 'help'],
    [['start', '--help'], 'help'],
    [['daemon', '--help'], 'help'],
    [['service', 'status', '--help'], 'help'],
    [['restart', '--help'], 'help'],
    [['pause', '--help'], 'help'],
    [['resume', '--help'], 'help'],
    [['board', 'start', '--help'], 'help'],
    [['run', '--help'], 'help'],
    [['attach', '--help'], 'help'],
    [['ticket', 'list', '--help'], 'help'],
    [['end', 'replay', '--help'], 'help'],
    [['backlog', '--help'], 'help'],
    [['env', '--help'], 'help'],
    [['projection', 'rebuild', '--help'], 'help'],
    // A whole argument, never a substring: this one is a question's text.
    [['ask', 'p', '--issue', '1', 'what --help'], 'effect'],
    [['--version'], 'unknown'],
    [['bogus'], 'unknown'],
  ])('routes %j to %s', (argv, route) => {
    expect(routeOf(argv)).toBe(route)
  })
})

describe('versionFlagAsCommand (#740)', () => {
  it.each([
    [['--version'], ['version']],
    [
      ['--version', '--json'],
      ['version', '--json'],
    ],
    [
      ['--version', '--help'],
      ['version', '--help'],
    ],
    [
      ['--version', 'bogus'],
      ['version', 'bogus'],
    ],
    [
      ['status', '--version'],
      ['status', '--version'],
    ],
    [['-v'], ['-v']],
    [[], []],
  ])('%j → %j', (argv, expected) => {
    expect(versionFlagAsCommand(argv)).toEqual(expected)
  })

  it('routes the rewritten --version to @effect/cli, and -v stays unknown', () => {
    expect(routeOf(versionFlagAsCommand(['--version']))).toBe('effect')
    expect(routeOf(['-v'])).toBe('unknown')
  })
})
