import { lstat, readdir, readFile } from 'node:fs/promises'

import { stateDir } from '@lingtai/env'

import type { VerifyIo } from './verify-files.ts'

/** The real disk under `stateDir()`, for the `/api/verify` routes. */
export const realVerifyIo = (): VerifyIo => ({
  home: stateDir(),
  readdir: (path) => readdir(path, { withFileTypes: true }),
  lstat: (path) => lstat(path),
  readFile: (path) => readFile(path),
})
