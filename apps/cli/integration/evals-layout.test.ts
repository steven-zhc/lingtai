/**
 * `pnpm evals layout --dry` against the twenty real cases, in a real Chromium (#1995): every case grades right.
 * Written, not run, by the attempt that made it: Chromium and a local port are not in an attempt's sandbox.
 *
 * Run only this file: `pnpm exec vitest run --project integration apps/cli/integration/evals-layout.test.ts`.
 */
import { fileURLToPath } from 'node:url'

import { launchBrowser } from '@lingtai/verify/playwright'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { readCases } from '../src/evals/layout.ts'
import { chromiumReady, evalsMain, serveDir } from '../src/evals/run.ts'

const hasChromium = await Effect.runPromise(chromiumReady())
const casesDir = fileURLToPath(new URL('../../../evals/layout/cases', import.meta.url))

describe.skipIf(!hasChromium)('pnpm evals layout --dry', () => {
  it('grades every case right', async () => {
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
        installed: chromiumReady,
      }),
    )
    expect(out.join('\n')).toContain('20 of 20 right')
    expect(code).toBe(0)
  }, 300_000)
})
