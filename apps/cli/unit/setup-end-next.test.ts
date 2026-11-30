/** With doctor failing the card still carries the first-ticket row, and the closing fix is doctor's. */
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { firstTicketStep, nextRow } from '../src/next-steps.ts'
import { stripColour } from '../src/output.ts'
import { printSetupEndEffect } from '../src/setup-end.ts'

describe('printSetupEndEffect with doctor failing', () => {
  it('keeps the card next row and returns doctor’s command as the fix', async () => {
    const step = firstTicketStep({
      project: 'w',
      tickets: 'github',
      kinds: ['bug'],
      slug: 'acme/w',
      takes: { take: 'mine', login: 'sam' },
      forms: { kind: 'one', file: 'task.yml', name: 'Task' },
    })
    const lines: string[] = []
    const out = await Effect.runPromise(
      printSetupEndEffect(
        {
          log: (l) => lines.push(l),
          doctor: () =>
            Effect.succeed({
              report: { ok: 1, notChecked: 0, deferred: 0 } as never,
              toFix: { problems: 1, warnings: 0 },
              blocks: 'x',
              next: 'lingtai doctor --fix-it',
            }),
        },
        {
          command: 'add',
          project: 'w',
          updated: false,
          home: '/h',
          homeIsNew: false,
          userHome: '/u',
          runtimes: [],
          machine: [],
          rows: [{ id: 'trial', label: 'trial', text: 'none', group: 'attempt', changed: false }],
          ...nextRow(step),
        },
        [],
      ),
    )
    expect(stripColour(lines.join('\n'))).toContain(
      "open 'https://github.com/acme/w/issues/new?template=task.yml&assignees=sam'",
    )
    expect(out).toEqual({ failed: true, fix: 'lingtai doctor --fix-it' })
  })
})
