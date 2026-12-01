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

describe('printSetupEndEffect scoped to its project (#1592)', () => {
  const facts = {
    command: 'add',
    project: 'w',
    updated: false,
    home: '/h',
    homeIsNew: false,
    userHome: '/u',
    runtimes: [],
    machine: [],
    rows: [{ id: 'trial', label: 'trial', text: 'none', group: 'attempt', changed: false }],
  } as never
  const run = async (done: Record<string, unknown>) => {
    const lines: string[] = []
    const asked: (string | undefined)[] = []
    const out = await Effect.runPromise(
      printSetupEndEffect(
        {
          log: (l) => lines.push(l),
          doctor: (project) => {
            asked.push(project)
            return Effect.succeed({
              report: { ok: 3, notChecked: 0, deferred: 0 } as never,
              toFix: { problems: 0, warnings: 0 },
              blocks: '',
              ...done,
            })
          },
        },
        facts,
        [],
      ),
    )
    return { out, text: stripColour(lines.join('\n')), asked }
  }

  it('asks doctor about its own project', async () => {
    expect((await run({})).asked).toEqual(['w'])
  })

  it('another project’s problems leave it ready, with one line pointing at doctor and no fix', async () => {
    const { out, text } = await run({ elsewhere: 2 })
    expect(out).toEqual({ failed: false })
    expect(text).toContain('✓ ready')
    expect(text).toContain('2 problems in other projects — lingtai doctor')
  })

  it('says problem, not problems, for one', async () => {
    expect((await run({ elsewhere: 1 })).text).toContain('1 problem in other projects — lingtai doctor')
  })

  it('its own failure still makes it not ready, with doctor’s fix', async () => {
    const { out, text } = await run({
      toFix: { problems: 1, warnings: 0 },
      blocks: 'x',
      next: 'lingtai doctor --fix-it',
      elsewhere: 0,
    })
    expect(out).toEqual({ failed: true, fix: 'lingtai doctor --fix-it' })
    expect(text).toContain('✗ not ready')
    expect(text).not.toContain('other projects')
  })
})
