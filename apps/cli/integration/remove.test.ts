/** The real disk port: a rename onto a temporary home, and the env file ends at mode 600. */
import { mkdtempSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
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
