/** The real disk port: a rename onto a temporary home, and the env file ends at mode 600. */
import { chmodSync, mkdtempSync, mkdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { archiveProject } from '@lingtai/project'
import { Effect } from 'effect'
import { expect, it } from 'vitest'

import { diskArchivePort } from '../src/remove.ts'

it('moves the project`s files under removed/<name> and sets the env file to 0600', async () => {
  const home = mkdtempSync(join(tmpdir(), 'lingtai-remove-'))
  mkdirSync(join(home, 'foo'))
  writeFileSync(join(home, 'foo', 'recipe.yml'), 'x')
  mkdirSync(join(home, 'env'))
  writeFileSync(join(home, 'env', 'foo.env'), 'SECRET=1', { mode: 0o644 })
  const report = await Effect.runPromise(archiveProject('foo', 'removed/foo', home, diskArchivePort()))
  expect(report.failure).toBeNull()
  expect(statSync(join(home, 'removed', 'foo', 'foo', 'recipe.yml')).isFile()).toBe(true)
  expect(statSync(join(home, 'removed', 'foo', 'env', 'foo.env')).mode & 0o777).toBe(0o600)
})

it('an env symlink to a 0755 file outside the archive leaves the target untouched', async () => {
  const home = mkdtempSync(join(tmpdir(), 'lingtai-remove-'))
  const repo = mkdtempSync(join(tmpdir(), 'lingtai-repo-'))
  const target = join(repo, 'env.sh')
  writeFileSync(target, 'echo hi')
  chmodSync(target, 0o755)
  mkdirSync(join(home, 'env'))
  symlinkSync(target, join(home, 'env', 'foo.env'))
  const report = await Effect.runPromise(archiveProject('foo', 'removed/foo', home, diskArchivePort()))
  expect(report.failure).toBeNull()
  expect(report.envMode).toBe('link')
  expect(statSync(target).mode & 0o777).toBe(0o755)
})

it('archives a dangling env symlink and finishes, and a second run has nothing left to fail on', async () => {
  const home = mkdtempSync(join(tmpdir(), 'lingtai-remove-'))
  mkdirSync(join(home, 'env'))
  symlinkSync('../elsewhere/foo.env', join(home, 'env', 'foo.env'))
  const report = await Effect.runPromise(archiveProject('foo', 'removed/foo', home, diskArchivePort()))
  expect(report.failure).toBeNull()
  expect(report.moved).toEqual(['env/foo.env'])
  expect(report.envMode).toBe('link')
  const again = await Effect.runPromise(archiveProject('foo', 'removed/foo', home, diskArchivePort()))
  expect(again.failure).toBeNull()
})

it('an env symlink to a file inside the archive sets that file to 0600, on every run', async () => {
  const home = mkdtempSync(join(tmpdir(), 'lingtai-remove-'))
  mkdirSync(join(home, 'foo'))
  writeFileSync(join(home, 'foo', 'secrets.env'), 'SECRET=1', { mode: 0o644 })
  mkdirSync(join(home, 'env'))
  symlinkSync('../foo/secrets.env', join(home, 'env', 'foo.env'))
  const report = await Effect.runPromise(archiveProject('foo', 'removed/foo', home, diskArchivePort()))
  expect(report.failure).toBeNull()
  expect(report.envMode).toBe('set')
  expect(statSync(join(home, 'removed', 'foo', 'foo', 'secrets.env')).mode & 0o777).toBe(0o600)
  chmodSync(join(home, 'removed', 'foo', 'foo', 'secrets.env'), 0o644)
  const again = await Effect.runPromise(archiveProject('foo', 'removed/foo', home, diskArchivePort()))
  expect(again.envMode).toBe('set')
  expect(statSync(join(home, 'removed', 'foo', 'foo', 'secrets.env')).mode & 0o777).toBe(0o600)
})

it('an env symlink to a file elsewhere in the Lingtai home, outside the archive, leaves it untouched', async () => {
  const home = mkdtempSync(join(tmpdir(), 'lingtai-remove-'))
  mkdirSync(join(home, 'shared'))
  const target = join(home, 'shared', 'x.env')
  writeFileSync(target, 'SECRET=1', { mode: 0o644 })
  mkdirSync(join(home, 'env'))
  symlinkSync('../shared/x.env', join(home, 'env', 'foo.env'))
  const report = await Effect.runPromise(archiveProject('foo', 'removed/foo', home, diskArchivePort()))
  expect(report.failure).toBeNull()
  expect(report.envMode).toBe('link')
  expect(statSync(target).mode & 0o777).toBe(0o644)
})

it('an env symlink to a directory inside the archive leaves the directory as it was', async () => {
  const home = mkdtempSync(join(tmpdir(), 'lingtai-remove-'))
  mkdirSync(join(home, 'foo', 'keys'), { recursive: true })
  mkdirSync(join(home, 'env'))
  symlinkSync('../foo/keys', join(home, 'env', 'foo.env'))
  const report = await Effect.runPromise(archiveProject('foo', 'removed/foo', home, diskArchivePort()))
  expect(report.failure).toBeNull()
  expect(report.envMode).toBe('link')
  expect(statSync(join(home, 'removed', 'foo', 'foo', 'keys')).mode & 0o777).toBe(0o755)
})
