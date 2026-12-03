/**
 * **A route judge is run under `judgeRouteJsonSchemaFor` its own offer where the runtime enforces a schema, and
 * under none where it does not** (#1672). The findings judge's own is #1671's.
 *
 * Unit by [0060](../../../doc/decisions-archive/0060-the-gate-runs-unit-tests.md) §1.
 */
import type { Runtime } from '@lingtai/agent'
import { judgeRouteJsonSchemaFor } from '@lingtai/domain/wait'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { fakeGitHub, fakePorts, memoryStore, once, project, runtime } from '../test/one-attempt.ts'

const RECIPE = `
version: 2
branch: { main: main }
repo: { submodules: false }
source: { kinds: [bug], exclude: [] }
env: { required: [], plantAt: .env.local }
steps:
  review:
    - name: cold reviewer
      agent: claude-code
      prompt: look for races
  proposed:
    - name: the conflict, by an agent
      judge: claude-code
      when: conflict
    - name: the dispute, by an agent
      judge: claude-code
      when: fixer-disagrees
runtime:
  agent: claude-code
  limits: { run: { turns: 10, wall: 2m }, attempt: { refusalFixes: 1, conflictResolutions: 1 }, ticket: { newAttempts: 0 } }
`

const result = (text: string) =>
  Effect.succeed({ exitCode: 0, turns: 1, durationMs: 10, costUsd: 0.1, failure: null, text, sessionId: 'sess' })

describe('a route judge', () => {
  it.each([
    { accepts: true, schema: true },
    { accepts: false, schema: false },
  ])(
    'is run with a schema for its own offer only where the runtime accepts one: $accepts',
    async ({ accepts, schema }) => {
      const sent: unknown[] = []
      let fixes = 0
      const judging: Runtime = {
        ...runtime,
        capabilities: { ...runtime.capabilities, acceptsOutputSchema: accepts },
        run: (request) => {
          if (request.runId.includes(':judge:')) {
            sent.push('outputSchema' in request ? request.outputSchema : undefined)
            return result(`{"next": "implement", "why": "the objection does not hold"}`)
          }
          if (request.runId.includes(':fix:')) {
            fixes += 1
            return fixes === 1
              ? result(
                  `\`\`\`outcome\n${JSON.stringify({ outcome: 'Disputed', findings: [{ index: 1, why: 'no' }] })}\n\`\`\``,
                )
              : runtime.run(request)
          }
          if (!request.runId.includes(':review:')) return runtime.run(request)
          return result(
            JSON.stringify({
              findings: [
                { file: 'a.ts', line: 1, claim: 'a stray name', failureScenario: 'reads oddly', severity: 'minor' },
              ],
            }),
          )
        },
      }
      const store = memoryStore()
      await once(
        {
          project,
          client: fakeGitHub([], RECIPE),
          runtime: judging,
          issue: 7,
          hookBinary: '/tmp/fake/lingtai-hook',
          prompt: 'fix {{issue}}',
          merge: true,
          home: '/tmp/fake-home',
          store,
        },
        fakePorts([], store, true, {
          at: 'a'.repeat(40),
          implementerCommits: true,
          conflicts: { paths: ['src/fix.ts'], baseSha: 'a'.repeat(40), headSha: 'b'.repeat(40) },
          inTree: { conflicts: ['src/fix.ts'], ancestor: true },
        }),
      )

      expect(sent.length).toBeGreaterThan(0)
      for (const outputSchema of sent) {
        if (!schema) {
          expect(outputSchema).toBeUndefined()
          continue
        }
        const offer = (outputSchema as { properties: { next: { enum: string[] } } }).properties.next.enum
        expect(offer).toContain('implement')
        expect(outputSchema).toEqual(judgeRouteJsonSchemaFor(offer))
      }
    },
  )
})
