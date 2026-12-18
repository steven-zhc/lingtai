/**
 * A seed claim dies with its holder (#1838): a child takes `seed:p:verify-init` on the real file lock, is killed with
 * SIGKILL — no finalizer runs — and the parent takes the same claim at once. A real process and a real lock file.
 */
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { repoRoot } from '@lingtai/env'
import { createFileLocker } from '@lingtai/env/lock'
import { Effect } from 'effect'
import { afterEach, describe, expect, it } from 'vitest'

import { seedClaim } from '../src/seed-claim.ts'

const dirs: string[] = []
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true })
})

describe('a seed claim', () => {
  it('is free the moment its holder is killed, and names the holder while it lives', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lingtai-seed-claim-'))
    dirs.push(dir)
    const claimModule = pathToFileURL(join(repoRoot(), 'apps', 'cli', 'src', 'seed-claim.ts')).href
    const lockModule = pathToFileURL(join(repoRoot(), 'packages', 'env', 'src', 'lock.ts')).href
    // Beside the sources, so the child's bare `effect` import resolves the way theirs does.
    const home = mkdtempSync(join(repoRoot(), 'apps', 'cli', '.seed-claim-'))
    dirs.push(home)
    const script = join(home, 'child.mjs')
    writeFileSync(
      script,
      `import { createFileLocker } from ${JSON.stringify(lockModule)};\n` +
        `import { seedClaim } from ${JSON.stringify(claimModule)};\n` +
        `import { Effect } from 'effect';\n` +
        `const claim = seedClaim(createFileLocker({ dir: ${JSON.stringify(dir)} }), 'p', ${JSON.stringify(dir)});\n` +
        `await Effect.runPromise(Effect.scoped(Effect.gen(function* () {\n` +
        `  const a = yield* claim('verify-init');\n` +
        `  console.log(a.ok ? 'held' : 'refused');\n` +
        `  setInterval(() => {}, 1 << 30);\n` +
        `  yield* Effect.never;\n` +
        `})));\n`,
    )
    const child = spawn(process.execPath, [script], { stdio: ['ignore', 'pipe', 'inherit'], cwd: repoRoot() })
    const exited = new Promise<NodeJS.Signals | null>((resolve) =>
      child.once('exit', (_code, signal) => resolve(signal)),
    )
    await new Promise<void>((resolve, reject) => {
      let seen = ''
      child.stdout.on('data', (b: Buffer) => {
        seen += b.toString()
        if (seen.includes('held')) resolve()
        else if (seen.includes('refused')) reject(new Error('the child was refused'))
      })
      child.once('exit', () => reject(new Error(`the child ended before it held the claim: ${seen}`)))
    })

    const mine = seedClaim(createFileLocker({ dir }), 'p', dir)
    const refused = await Effect.runPromise(Effect.scoped(mine('verify-init')))
    expect(refused.ok).toBe(false)
    if (!refused.ok) expect(refused.holder).toContain(`pid ${child.pid}`)

    expect(child.kill('SIGKILL')).toBe(true)
    expect(await exited).toBe('SIGKILL')
    const taken = await Effect.runPromise(Effect.scoped(mine('verify-init')))
    expect(taken).toEqual({ ok: true })
  })
})
