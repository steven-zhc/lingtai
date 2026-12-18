/** The verification path (#1858): its list holds only files that exist, and a diff that reaches it skips acceptance. */
import { existsSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import type { ActionContext } from '../src/action.ts'
import { VERIFICATION_PATH, onVerificationPath } from '../src/verification-path.ts'
import { makeVerifyAction, type VerifyCasesRead, type VerifyPortDeps } from '../src/verify-action.ts'

// packages/actions/unit/ → the repository's own source tree, never a git checkout (0060 §1, as `tamper-watch.test.ts`).
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

const filesUnder = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? filesUnder(join(dir, e.name)) : [join(dir, e.name)],
  )

describe('every path on the verification path exists', () => {
  it.each(VERIFICATION_PATH.map((p) => [p]))('%s', (pattern) => {
    if (pattern.endsWith('/**')) {
      const dir = join(root, pattern.slice(0, -3))
      expect(existsSync(dir) && statSync(dir).isDirectory(), `${pattern} names no directory`).toBe(true)
      expect(filesUnder(dir).length).toBeGreaterThan(0)
    } else {
      expect(pattern.includes('*'), `${pattern}: only a trailing /** is held by this test`).toBe(false)
      expect(existsSync(join(root, pattern)), `${pattern} no longer exists — move it in the list too`).toBe(true)
    }
  })

  it('matches what it names and nothing around it', () => {
    expect(
      onVerificationPath([
        'packages/verify/src/cases.ts',
        'apps/cli/src/verify-machine.ts',
        'apps/cli/src/discuss.ts',
        'apps/board/src/app/page.tsx',
      ]),
    ).toEqual(['packages/verify/src/cases.ts', 'apps/cli/src/verify-machine.ts'])
  })
})

const context = { runId: 'pass-abc', cwd: '/tmp/wt', env: {}, fixRoundsLeft: 2 } as unknown as ActionContext

function build(changed: readonly string[] | null, read: VerifyCasesRead, ran: { n: number }) {
  const deps: VerifyPortDeps = {
    // The translation beside the cases is absent: `readSteps(null)` is no entries, so a run reaches `deps.run`.
    readCases: (path) => Effect.succeed(path.endsWith('.steps.json') ? ({ _tag: 'Absent' } as const) : read),
    run: () =>
      Effect.sync(() => {
        ran.n++
        return { _tag: 'Read', useCases: [] } as const
      }),
    brief: false,
    attemptCases: () => Effect.succeed('tickets/{{issue}}/cases.md'),
    changedFiles: () => Effect.succeed(changed),
    issue: '58',
  }
  return makeVerifyAction({ name: 'verify', environment: 'web' }, deps)
}

const cases: VerifyCasesRead = { _tag: 'Text', text: '# 58: t\n\n## A card opens\n- open the card\n' }

describe('verify skips a change to the verification path (#1858)', () => {
  it('a match passes without running, and names the files and the use cases', async () => {
    const ran = { n: 0 }
    const r = await Effect.runPromise(
      build(['packages/verify/src/cases.ts', 'apps/board/x.ts'], cases, ran).run(context),
    )
    expect(r.verdict).toBe('passed')
    expect(ran.n).toBe(0)
    expect(r.evidence).toContain('acceptance skipped: this change is the verification path')
    expect(r.acceptance?.why).toBe('verification-path')
    expect(r.acceptance?.files).toEqual(['packages/verify/src/cases.ts'])
    expect(r.acceptance?.useCases.map((u) => [u.name, u.status])).toEqual([['A card opens', 'skipped']])
  })

  it('a match with no cases written still passes', async () => {
    const r = await Effect.runPromise(
      build(['apps/cli/src/verify-machine.ts'], { _tag: 'Absent' }, { n: 0 }).run(context),
    )
    expect(r.verdict).toBe('passed')
    expect(r.acceptance?.useCases).toEqual([])
    expect(r.evidence).toContain('no cases were written')
  })

  it('no match runs the cases as before', async () => {
    const ran = { n: 0 }
    const r = await Effect.runPromise(build(['apps/board/x.ts'], cases, ran).run(context))
    expect(ran.n).toBe(1)
    expect(r.verdict).toBe('passed')
    expect(r.evidence).not.toContain('acceptance skipped')
  })

  it('a failed read (null) runs the cases as before, never a skip', async () => {
    const ran = { n: 0 }
    const r = await Effect.runPromise(build(null, cases, ran).run(context))
    expect(ran.n).toBe(1)
    expect(r.verdict).toBe('passed')
    expect(r.evidence).not.toContain('acceptance skipped')
    expect(r.acceptance?.why).not.toBe('verification-path')
  })
})
