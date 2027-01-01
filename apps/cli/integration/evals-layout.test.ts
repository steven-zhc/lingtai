/**
 * `pnpm evals --dry layout` against the twenty real cases, in a real Chromium (#1995): every right answer is graded right.
 *
 * Run only this file: `pnpm exec vitest run --project integration apps/cli/integration/evals-layout.test.ts`.
 */
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { chromiumReady, evalsMain, realDeps } from '../src/evals/run.ts'

const hasChromium = await Effect.runPromise(chromiumReady())

describe.skipIf(!hasChromium)('pnpm evals --dry layout', () => {
  it('grades every right answer right', async () => {
    const out: string[] = []
    const deps = { ...realDeps(new AbortController().signal), out: (l: string) => void out.push(l) }
    const code = await Effect.runPromise(evalsMain(['--dry', 'layout'], deps))
    expect(out.join('\n')).toContain('20 / 20 道对')
    expect(code).toBe(0)
  }, 300_000)
})
