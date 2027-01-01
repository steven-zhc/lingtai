/**
 * `pnpm evals --dry layout` against the twenty-four real cases, in a real Chromium (#1995, #2011): every case is right.
 * Written, not run, by the attempt that made it: Chromium and a local port are not in an attempt's sandbox.
 *
 * Run only this file: `pnpm exec vitest run --project integration apps/cli/integration/evals-layout.test.ts`.
 */
import { fileURLToPath } from 'node:url'

import { launchBrowser } from '@lingtai/verify/playwright'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { chromiumReady, evalsMain, serveDir } from '../src/evals/run.ts'

const hasChromium = await Effect.runPromise(chromiumReady())
const evalsDir = fileURLToPath(new URL('../../../evals', import.meta.url))

describe.skipIf(!hasChromium)('pnpm evals --dry layout', () => {
  it('grades every case right', async () => {
    const out: string[] = []
    const controller = new AbortController()
    const code = await Effect.runPromise(
      evalsMain(['--dry', 'layout'], {
        evalsDir,
        launch: () => launchBrowser(),
        serve: serveDir,
        out: (l) => void out.push(l),
        signal: controller.signal,
        installed: chromiumReady,
      }),
    )
    expect(out.join('\n')).toContain('对 24 / 共 24')
    expect(code).toBe(0)
  }, 300_000)
})
