/** The card draws descriptor rows and ancillary facts; it makes no recipe decisions. */
import { resolveSource } from '@lingtai/recipe'
import { attemptsAtOnce, type CeilingRead } from '@lingtai/recipe/settings'
import type { SetupRow } from '@lingtai/setup'
import { describe, expect, it, vi } from 'vitest'

import { labelNames } from '../src/add-labels.ts'
import type { DoctorReport } from '../src/doctor.ts'
import { stripColour } from '../src/output.ts'
import {
  cardRecipe,
  derivedRows,
  formatTrialTime,
  previewLines,
  renderReadyLine,
  renderSetupCard,
  type SetupCardFacts,
} from '../src/setup-card.ts'

const item = (id: string, label: string, text: string, group: SetupRow['group'], changed = false): SetupRow => ({
  id,
  label,
  text,
  group,
  changed,
})
const FACTS: SetupCardFacts = {
  command: 'init',
  project: 'garden',
  updated: false,
  home: '/Users/me/lingtai',
  homeIsNew: true,
  userHome: '/Users/me',
  runtimes: [{ id: 'codex', signedIn: true, state: 'signed-in', detail: '' }],
  machine: [item('store', 'log', 'SQLite', 'machine'), item('ceiling', 'spend', 'up to $100 a day', 'machine')],
  rows: [
    item('where', 'code', '/repo  local', 'project'),
    item('sandbox', 'sandbox', 'on · api.example.com', 'project'),
    item('writer', 'writes', 'codex', 'attempt'),
    item('checks', 'checks', 'pnpm test', 'attempt'),
    item('trial', 'trial', '✓ 41s', 'attempt'),
    item('tickets', 'tickets', 'GitHub', 'tickets'),
    item('conflict-resolutions', 'conflict resolutions', '2', 'limits'),
  ],
}

describe('renderSetupCard', () => {
  it('draws supplied rows in their groups, including sandbox and spend', () => {
    const out = stripColour(renderSetupCard(FACTS))
    for (const value of [
      'this machine',
      'this project',
      'each attempt',
      'on · api.example.com',
      'up to $100 a day',
      'pnpm test',
      'codex ✓',
      '~/lingtai  new',
      '✓ 41s',
    ])
      expect(out).toContain(value)
  })
  it('uses semantic change flags for rerun headings, never rendered arrows', () => {
    const same = stripColour(renderSetupCard({ ...FACTS, updated: true }))
    expect(same).toContain('garden  unchanged')
    expect(same).not.toContain('→')
    const changed = stripColour(
      renderSetupCard({
        ...FACTS,
        updated: true,
        machine: [item('ceiling', 'spend', 'up to $100 a day → up to $150 a day', 'machine', true)],
        rows: [item('writer', 'writes', 'codex → claude-code', 'attempt', true)],
      }),
    )
    expect(changed).toMatch(/writes +codex → claude-code/)
    expect(changed).toMatch(/spend +up to \$100 a day → up to \$150 a day/)
    expect(changed).not.toMatch(/unchanged|updated/)
    expect(stripColour(renderSetupCard({ ...FACTS, updated: false }))).not.toContain('unchanged')
  })
  it('keeps labels, left behind, trial and next instructions', () => {
    const out = stripColour(
      renderSetupCard({
        ...FACTS,
        labels: { slug: 'o/r', created: ['bug'], missing: [{ name: 'type: bug', why: 'denied' }] },
        leftBehind: [{ what: 'old branch is kept', command: 'git log old' }],
        next: 'lingtai ticket new --project p',
        rows: [
          ...FACTS.rows!.filter((r) => r.id !== 'trial'),
          item('trial', 'trial', '✗ pnpm test — kept as written', 'attempt'),
        ],
      }),
    )
    for (const value of [
      'made bug',
      "gh label create 'type: bug' --repo o/r",
      'old branch is kept',
      'git log old',
      'lingtai ticket new --project p',
      'pnpm test — kept as written',
    ])
      expect(out).toContain(value)
  })
  it('draws a machine-only card and formats trial time', () => {
    const { rows: _r, project: _p, ...machine } = FACTS
    const out = renderSetupCard(machine)
    expect(out).not.toContain('this project')
    expect(out).not.toContain('each attempt')
    expect(formatTrialTime(125000)).toBe('2m 05s')
    expect(formatTrialTime(100)).toBe('<1s')
  })
})

describe('the list before use this setup? and the card', () => {
  const ROWS: SetupRow[] = [
    item('where', 'code', '/repo  local', 'project'),
    item('writer', 'writes', 'codex, its default model → claude-code, sonnet', 'attempt', true),
    item('trial', 'trial', 'not run — no checks', 'attempt'),
    item('tickets', 'tickets', 'GitHub', 'tickets'),
    item('conflict-resolutions', 'conflict resolutions', '2', 'limits'),
    item('budget', 'budget', 'no dollar ceiling per agent run', 'limits'),
  ]
  const fromProject = (lines: string[]): string[] => lines.slice(lines.indexOf('this project'))

  it('draws the same row lines, in the same groups, whatever colour is on', () => {
    const list = stripColour(previewLines(ROWS).join('\n')).split('\n')
    expect(list.filter((l) => !l.startsWith('  ') && l !== '')).toEqual([
      'this project',
      'each attempt',
      'tickets',
      'limits',
    ])
    const card = stripColour(renderSetupCard({ ...FACTS, rows: ROWS })).split('\n')
    expect(fromProject(card)).toEqual(list)
    expect(previewLines(ROWS)).toEqual(fromProject(renderSetupCard({ ...FACTS, rows: ROWS }).split('\n')))
  })

  it('starts every value at the card’s column, the widest label plus two', () => {
    const lines = stripColour(previewLines(ROWS).join('\n'))
      .split('\n')
      .filter((l) => l.startsWith('  '))
    expect(lines).toHaveLength(ROWS.length)
    const column = 'conflict resolutions'.length + 2
    for (const [i, line] of lines.entries()) {
      const row = ROWS[i]!
      expect(line).toBe(`  ${row.label.padEnd(column)}${row.text}`)
    }
  })

  it('draws a changed row as old → new in the same column as the others', () => {
    const lines = stripColour(previewLines(ROWS).join('\n')).split('\n')
    const writes = lines.find((l) => l.includes('writes'))!
    expect(writes.indexOf('codex')).toBe(lines.find((l) => l.includes('tickets  '))!.indexOf('GitHub'))
    expect(writes).toContain('codex, its default model → claude-code, sonnet')
  })

  it('draws no group that has no rows, and nothing for no rows', () => {
    expect(previewLines([])).toEqual([])
    expect(previewLines([item('where', 'code', '/repo', 'project')])).toEqual([
      'this project',
      expect.stringContaining('code'),
    ])
  })
})

describe('the rows both drawings derive: at once and labels (#1580)', () => {
  const recipe = (mode: 'solo' | 'team', tickets: 'github' | 'db') =>
    resolveSource(
      `
version: 2
${mode === 'team' ? 'mode: team\nbranch: { main: main, personal: lingtai-team }\npr: {}' : 'branch: { main: main }'}
repo: { submodules: false }
source: { kinds: [bug, feature], tickets: ${tickets}, exclude: [], ${mode === 'team' ? 'assignee: { login: me }' : ''} }
env: { required: [], plantAt: .env.local }
steps: {}
runtime: { agent: claude-code, limits: { run: { turns: 10, wall: 2m }, attempt: { refusalFixes: 2, conflictResolutions: 2 }, ticket: { newAttempts: 0 } } }
`,
      'r.yml',
      'r.yml',
    ).recipe
  const ROWS: SetupRow[] = [
    item('where', 'code', '/repo  local', 'project'),
    item('tickets', 'tickets', 'GitHub', 'tickets'),
    item('conflict-resolutions', 'conflict resolutions', '2', 'limits'),
  ]
  const draftFacts = (ceiling: CeilingRead | undefined, mode: 'solo' | 'team', tickets: 'github' | 'db') => {
    const draft = recipe(mode, tickets)
    return {
      ...(ceiling === undefined ? {} : { atOnce: attemptsAtOnce(draft, ceiling) }),
      ...(tickets === 'github' ? { labels: { will: labelNames(draft) } } : {}),
    }
  }
  const lines = (out: string[]) => stripColour(out.join('\n')).split('\n')
  const fromProject = (out: string[]) => out.slice(out.indexOf('this project'))

  it('draws at once under limits and labels under tickets, aligned with the other rows', () => {
    const out = lines(previewLines(ROWS, derivedRows(draftFacts('set', 'solo', 'github'))))
    expect(out).toEqual([
      'this project',
      '  code                  /repo  local',
      '',
      'tickets',
      '  tickets               GitHub',
      '  labels                makes bug, feature, lingtai:hold where missing',
      '',
      'limits',
      '  conflict resolutions  2',
      '  at once               2',
    ])
  })

  it('says lingtai:pr-fix too in team mode, and never says made before the write', () => {
    const out = lines(previewLines(ROWS, derivedRows(draftFacts('set', 'team', 'github')))).join('\n')
    expect(out).toContain('makes bug, feature, lingtai:hold, lingtai:pr-fix where missing')
    expect(out).not.toMatch(/made/)
  })

  it('reads the same at once in the list and on the card, drawn from the same facts', () => {
    for (const [ceiling, text] of [
      ['unset', '2'],
      [{ unread: 'config.yml is not valid' }, 'unknown — config.yml is not valid'],
    ] as const) {
      const facts = draftFacts(ceiling, 'solo', 'db')
      const list = lines(previewLines(ROWS, derivedRows(facts)))
      expect(list).toContain(`  at once               ${text}`)
      const card = lines(renderSetupCard({ ...FACTS, rows: ROWS, atOnce: facts.atOnce }).split('\n'))
      expect(fromProject(card)).toEqual(list)
    }
  })

  it('draws no at once row without a ceiling to read', () => {
    const out = lines(previewLines(ROWS, derivedRows(draftFacts(undefined, 'solo', 'github')))).join('\n')
    expect(out).not.toContain('at once')
    expect(out).toContain('labels')
  })

  it('draws no labels row for a local (db) draft, in either drawing', () => {
    const facts = draftFacts('set', 'solo', 'db')
    expect(lines(previewLines(ROWS, derivedRows(facts))).join('\n')).not.toContain('labels')
    expect(stripColour(renderSetupCard({ ...FACTS, rows: ROWS, atOnce: facts.atOnce }))).not.toContain('labels')
  })

  it('closes the promise on the card: what was made, and what was already there', () => {
    const made = derivedRows({ labels: { slug: 'o/r', created: ['bug'], missing: [], existed: ['feature'] } })
    expect(made.tickets).toEqual([['labels', 'made bug']])
    const there = derivedRows({
      labels: { slug: 'o/r', created: [], missing: [], existed: ['bug', 'feature', 'lingtai:hold'] },
    })
    expect(there.tickets).toEqual([['labels', 'bug, feature, lingtai:hold — already there']])
    expect(derivedRows({ labels: { slug: 'o/r', created: [], missing: [], existed: [] } })).toEqual({})
  })

  it('draws a later run’s at once as the draft’s value alone, never old → new', () => {
    const card = stripColour(
      renderSetupCard({ ...FACTS, updated: true, rows: ROWS, atOnce: draftFacts('set', 'solo', 'db').atOnce! }),
    )
    expect(card).toMatch(/\n {2}at once {15}2$/)
    expect(card).not.toContain('→')
  })
})

describe('cardRecipe', () => {
  it('reads the recipe as written', () => {
    const text = `version: 2
env:
  plantAt: .env.local
branch:
  main: main
repo:
  remote: /tmp/code
source:
  kinds: [bug]
  tickets: db
steps:
  implement:
    - name: write
      agent: claude-code
      model: sonnet
      prompt: p
  build:
    - name: check
      run: npm run check
  review:
    - name: read
      agent: codex
      prompt: p
  proposed:
    - name: approve
      human: approve
`
    const card = cardRecipe(resolveSource(text, '/r.yml', '/r.yml').recipe, '/tmp/code')
    expect(card).toMatchObject({
      base: 'main',
      remote: '/tmp/code',
      tickets: 'db',
      kinds: ['bug'],
      writer: { agent: 'claude-code', model: 'sonnet' },
      reviewer: { agent: 'codex', model: null },
      checks: ['npm run check'],
    })
  })
})

describe('renderReadyLine without a recipe (#755)', () => {
  const REPORT = { ok: 27, notChecked: 10, deferred: 3 }

  it('drops the recipe part on every outcome', () => {
    const lines = [
      renderReadyLine({ report: REPORT, toFix: { problems: 0, warnings: 0 } }),
      renderReadyLine({ report: REPORT, toFix: { problems: 0, warnings: 2 } }),
      renderReadyLine({ report: REPORT, toFix: { problems: 2, warnings: 0 } }),
      renderReadyLine({ threw: 'boom' }),
    ].map(stripColour)
    for (const line of lines) expect(line).not.toContain('recipe:')
    expect(lines[0]).toBe('✓ ready — doctor: all 27 passed · 10 not checked here · 3 not implemented yet')
    expect(lines[2]).toBe('✗ not ready')
  })
})

describe('renderReadyLine', () => {
  const result = (status: 'pass' | 'warn' | 'fail', fix: string) =>
    ({ name: fix, status, detail: 'd', fix, areas: [] }) as unknown as DoctorReport['results'][number]
  const report = (results: DoctorReport['results']): DoctorReport =>
    ({ results, ok: 27, failed: 0, skipped: 0, deferred: 3, notChecked: 10, warned: 0 }) as unknown as DoctorReport

  const ready = (r: DoctorReport) => {
    const bad = r.results.filter((x) => x.status === 'fail').length
    const warn = r.results.filter((x) => x.status === 'warn').length
    return { report: r, toFix: { problems: bad, warnings: warn } }
  }

  it('is ready with doctor’s count when nothing is left to fix', () => {
    const line = stripColour(renderReadyLine(ready(report([])), '/r.yml'))
    expect(line).toMatch(/^✓ ready — doctor: all 27 passed · .*recipe: \/r\.yml$/)
  })

  it('is ready with the warning count on warnings alone', () => {
    const line = stripColour(renderReadyLine(ready(report([result('warn', 'a'), result('warn', 'b')])), '/r.yml'))
    expect(line).toBe('✓ ready · 2 warnings · recipe: /r.yml')
  })

  it('is not ready on a failure, and never says ready', () => {
    const line = stripColour(renderReadyLine(ready(report([result('fail', 'a'), result('warn', 'b')])), '/r.yml'))
    expect(line).toBe('✗ not ready · recipe: /r.yml')
    expect(line).not.toContain('✓ ready')
  })

  it('is not ready when doctor threw', () => {
    const line = stripColour(renderReadyLine({ threw: 'boom' }, '/r.yml'))
    expect(line).toBe('✗ not ready — doctor did not finish (boom) · recipe: /r.yml')
    expect(line).not.toContain('✓ ready')
  })
})

describe('the at once row (#1555)', () => {
  const row = (atOnce?: SetupCardFacts['atOnce']): string[] =>
    stripColour(renderSetupCard({ ...FACTS, ...(atOnce === undefined ? {} : { atOnce }) }))
      .split('\n')
      .filter((l) => l.includes('at once'))
  it('says the number under limits, and unknown where the ceiling was unread', () => {
    expect(row({ atOnce: 2, unread: null })).toHaveLength(1)
    expect(row({ atOnce: 2, unread: null })[0]).toMatch(/at once +2$/)
    expect(row({ atOnce: 2, unread: 'unparsable' })[0]).toMatch(/at once +unknown — unparsable$/)
  })
  it('sits in the limits group', () => {
    const out = stripColour(renderSetupCard({ ...FACTS, atOnce: { atOnce: 2, unread: null } }))
    expect(out.indexOf('limits')).toBeLessThan(out.indexOf('at once'))
  })
  it('is absent where the fact is', () => {
    expect(row()).toEqual([])
  })
})

describe('the next row where no discussion runtime is usable (#1616)', () => {
  const next = (rows: SetupRow[], given?: string): string[] =>
    stripColour(renderSetupCard({ ...FACTS, ...(given === undefined ? {} : { next: given }), rows }))
      .split('\n')
      .filter((l) => /^\s+next\s/.test(l))
  const none = item('discuss', 'discuss agent', 'none usable — discussions wait for one', 'attempt')

  it('names the three commands instead of the first ticket', () => {
    const [line] = next([...FACTS.rows!, none], 'lingtai ticket new --project p')
    expect(line).toMatch(/next +lingtai token claude · codex login · lingtai token copilot$/)
    expect(next([...FACTS.rows!, none], 'lingtai ticket new --project p')).toHaveLength(1)
  })

  it('names them even where there was no first-ticket command', () => {
    expect(next([...FACTS.rows!, none])).toHaveLength(1)
  })

  it('leaves the first-ticket command alone where a runtime answers', () => {
    const answered = item('discuss', 'discuss agent', 'codex', 'attempt')
    expect(next([...FACTS.rows!, answered], 'lingtai ticket new --project p')[0]).toMatch(
      /next +lingtai ticket new --project p$/,
    )
  })
})

describe('the card in plain mode and in colour', () => {
  const rows = [
    item('where', 'code', '/repo  local', 'project'),
    item('writer', 'writes', 'codex', 'attempt'),
    { ...item('tickets', 'tickets', 'GitHub', 'tickets'), notes: ['first note', 'second note'] },
  ]
  const facts: SetupCardFacts = {
    ...FACTS,
    runtimes: [
      { id: 'claude-code', signedIn: true, state: 'signed-in', detail: '' },
      { id: 'codex', signedIn: false, state: 'did-not-start', detail: '' },
      { id: 'antigravity', signedIn: false, state: 'signed-out', detail: '' },
    ],
    rows,
  }

  it('prints the same lines with no escape codes, and words rather than ? for a runtime that did not start', () => {
    vi.stubEnv('TERM', 'xterm-256color') // TERM=dumb outranks FORCE_COLOR, so the test must not inherit it
    vi.stubEnv('FORCE_COLOR', '1')
    vi.stubEnv('NO_COLOR', '')
    const coloured = renderSetupCard(facts)
    vi.unstubAllEnvs()
    vi.stubEnv('NO_COLOR', '1')
    vi.stubEnv('FORCE_COLOR', '')
    const plain = renderSetupCard(facts)
    vi.unstubAllEnvs()
    expect(coloured).toContain('\x1b')
    expect(plain).not.toContain('\x1b')
    expect(plain).toBe(stripColour(coloured))
    const lines = plain.split('\n')
    expect(lines.find((l) => l.includes('agents'))).toMatch(/claude-code ✓ {2}codex did not start {2}antigravity ✗$/)
    expect(plain).not.toContain('?')
    const first = lines.find((l) => l.includes('first note'))!
    const row = lines.find((l) => l.includes('GitHub'))!
    expect(first.indexOf('first note')).toBe(row.indexOf('GitHub'))
  })
})
