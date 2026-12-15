/**
 * `lingtai backlog`'s refusals (`#137`) — the ones that stand between a
 * terminal and a batch decision nobody read.
 */
import type { BacklogEntry } from '@lingtai/projector'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { type BacklogListing, backlogCommand, describeEntry, renderBacklog, split } from '../src/backlog.ts'
import { stripColour } from '../src/output.ts'

const saved = { ...process.env }
beforeEach(() => {
  for (const name of ['NO_COLOR', 'FORCE_COLOR', 'TERM']) delete process.env[name]
})
afterEach(() => {
  for (const name of ['NO_COLOR', 'FORCE_COLOR', 'TERM']) {
    if (saved[name] === undefined) delete process.env[name]
    else process.env[name] = saved[name]
  }
})

const ticketOf = (e: ReturnType<typeof describeEntry>): string => stripColour(e.facts.find(([k]) => k === 'ticket')![1])

const ENTRY: BacklogEntry = {
  key: '0123456789ab',
  project: 'lingtai',
  issue: '49',
  taskId: 'ticket-lingtai-49',
  pr: null,
  runId: 'pass-1',
  step: 'proposed',
  action: 'review',
  onSha: 'a'.repeat(40),
  file: 'apps/cli/src/doctor.ts',
  line: 1204,
  severity: 'minor',
  claim: 'the detail names three issues and nothing else',
  failureScenario: 'a reader has to open GitHub before the line means anything',
  raisedSeq: '9',
  raisedAt: new Date(0),
  status: 'open',
  decidedBy: null,
  decidedAt: null,
  kind: null,
  proposedRef: null,
  proposedUrl: null,
  reason: null,
}

async function said(args: string[]): Promise<{ code: number; out: string }> {
  const lines: string[] = []
  const code = await Effect.runPromise(backlogCommand(args, (l) => lines.push(l)))
  return { code, out: lines.join('\n') }
}

describe('lingtai backlog', () => {
  it('decides one key at a time, and refuses a list', async () => {
    const r = await said(['accept', 'lingtai', 'aaaaaaaaaaaa', 'bbbbbbbbbbbb', '--kind', 'bug'])
    expect(r.code).toBe(2)
    expect(r.out).toContain('one key at a time')
  })

  it('reads an unquoted reason as one reason, not as a list of keys', () => {
    const { positional, flags } = split(['lingtai', '0123456789ab', '--reason', 'style', 'only'])
    expect(positional).toEqual(['lingtai', '0123456789ab'])
    expect(flags['reason']).toBe('style only')
    // And a second key before the flag is still a list.
    expect(split(['lingtai', 'a', 'b', '--reason', 'x']).positional).toEqual(['lingtai', 'a', 'b'])
  })

  it('refuses a decline with no reason', async () => {
    const r = await said(['decline', 'lingtai', 'aaaaaaaaaaaa', '--reason'])
    expect(r.code).toBe(2)
    expect(r.out).toContain('--reason')
  })

  // #258: the ticket a finding was raised against arrives with enough to
  // recognise it, and never as a number a reader has to go and look up.
  it('names the ticket a finding was raised against, and says so in words when the board has no title', () => {
    const withTitle = ticketOf(describeEntry(ENTRY, 'the end point runs on every outcome'))
    expect(withTitle).toContain('#49 the end point runs on every outcome')

    const without = ticketOf(describeEntry(ENTRY))
    expect(without).toContain('raised while working #49')
    // Never the bare number standing on its own, which is what the line was.
    expect(without).not.toMatch(/ {2}#49 {2}/)
    expect(describeEntry(ENTRY).name).toBe(ENTRY.key)
  })
})

describe('a finding raised resolving a PR names it as a person does (ADR 0131 §10)', () => {
  const onPr = { ...ENTRY, issue: null, taskId: null, pr: { stream: 'pr-lingtai-2', n: 2 } } as typeof ENTRY

  it('uses the name the listing read, never Lingtai’s n', () => {
    const line = ticketOf(describeEntry(onPr, null, 'PR #5'))
    expect(line).toContain("raised resolving PR #5's merge with main")
    expect(line).not.toContain('PR 2')
  })

  it('says a PR the log no longer holds, rather than numbering it', () => {
    const line = ticketOf(describeEntry(onPr))
    expect(line).toContain(`a PR of ${onPr.project} that the log no longer holds`)
    expect(line).not.toContain('PR 2')
  })
})

describe('the listing is drawn by output.ts', () => {
  const declined = {
    ...ENTRY,
    key: 'fedcba987654',
    status: 'declined',
    decidedBy: 'human:sam',
    reason: 'style only',
  } as typeof ENTRY
  const listing: BacklogListing = {
    project: null,
    all: true,
    entries: [
      { entry: ENTRY, title: 'every outcome ends the run' },
      { entry: declined, title: null },
    ],
  }

  it('plain mode is the same layout with no escape', () => {
    process.env['NO_COLOR'] = '1'
    const lines = renderBacklog(listing).join('\n').split('\n')
    expect(lines.join('\n')).not.toContain(String.fromCharCode(27))
    expect(lines).toEqual([
      'lingtai',
      '  0123456789ab',
      '    the detail names three issues and nothing else',
      '    ticket      #49 every outcome ends the run',
      '    where       apps/cli/src/doctor.ts:1204',
      '    fails when  a reader has to open GitHub before the line means anything',
      `    from        proposed:review in ${ENTRY.runId} at seq 9`,
      '',
      '  fedcba987654',
      '    the detail names three issues and nothing else',
      '    ticket      raised while working #49',
      '    where       apps/cli/src/doctor.ts:1204',
      '    fails when  a reader has to open GitHub before the line means anything',
      `    from        proposed:review in ${ENTRY.runId} at seq 9`,
      '    decided     declined by human:sam: style only',
    ])
  })

  it('draws the next line with a muted label in colour, plain otherwise', () => {
    process.env['NO_COLOR'] = '1'
    expect(renderBacklog({ ...listing, all: false }).at(-1)).toBe(
      'next: lingtai backlog accept <project> <key> --kind <kind>',
    )
  })

  it('keeps the key whole and mutes the run id in colour', () => {
    process.env['FORCE_COLOR'] = '1'
    const out = renderBacklog(listing).join('\n')
    expect(out).toContain(ENTRY.key)
    const ESC = String.fromCharCode(27)
    expect(out).toMatch(new RegExp(`${ESC}\\[[0-9;]*2[0-9;]*m${ENTRY.runId}${ESC}\\[`))
  })

  it('a refusal starts with ✗', async () => {
    process.env['NO_COLOR'] = '1'
    const r = await said(['accept', 'lingtai', 'a', 'b', '--kind', 'bug'])
    expect(r.out.startsWith('✗ one key at a time')).toBe(true)
  })
})
