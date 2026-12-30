/**
 * `pnpm evals layout --dry` against the four real cases, in a real Chromium (#1995): every case grades right.
 * Written, not run, by the attempt that made it: Chromium and a local port are not in an attempt's sandbox.
 *
 * Run only this file: `pnpm exec vitest run --project integration apps/cli/integration/evals-layout.test.ts`.
 */
import { fileURLToPath } from 'node:url'

import { launchBrowser, loadPlaywright, chromiumInstalled as isInstalled } from '@lingtai/verify/playwright'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { readCases } from '../src/evals/layout.ts'
import { evalsMain } from '../src/evals/run.ts'

const chromiumInstalled = await Effect.runPromise(loadPlaywright.pipe(Effect.flatMap(isInstalled)))
const casesDir = fileURLToPath(new URL('../../../evals/layout/cases', import.meta.url))

describe.skipIf(!chromiumInstalled)('pnpm evals layout --dry', () => {
  it('grades every case right', async () => {
    const { serveDir } = await import('../src/evals/run.ts')
    const out: string[] = []
    const controller = new AbortController()
    const code = await Effect.runPromise(
      evalsMain(['layout', '--dry'], {
        casesDir,
        read: () => readCases(casesDir),
        launch: () => launchBrowser(),
        serve: serveDir,
        out: (l) => void out.push(l),
        signal: controller.signal,
        abort: () => controller.abort(),
      }),
    )
    expect(out.join('\n')).toContain('4 of 4 right')
    expect(code).toBe(0)
  }, 300_000)
})
