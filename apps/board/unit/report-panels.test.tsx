/**
 * `/report`'s panels, one test each, off hand-built slices of `Report` (#689).
 * Asserted on the static markup: a hover is an SVG `<title>`, so the exact
 * figures are in it, and no series wears one of the board's state colours.
 */
import { readFileSync } from 'node:fs'

import {
  report as buildReport,
  resolveWindow,
  type KindRow,
  type LandedFigures,
  type TopTicket,
} from '@lingtai/conductor/report'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { LandingsPanel, RoundsPanel, SpendPanel, SurvivalPanel } from '../src/app/report/charts.tsx'
import { ReportGrid } from '../src/app/report/grid.tsx'
import { Filters, KindsPanel, Tiles, TopPanel, WaitsPanel, WhereItWentPanel } from '../src/app/report/panels.tsx'
import { dayReading, type DaySpendReading } from '../src/lib/day-spend.ts'
import { reportQuery } from '../src/lib/report.ts'

const NOW = new Date(2026, 9, 28, 12)
const query = reportQuery({}, NOW)
const kinds = ['bug', 'feature']

const spread = { mean: 2, median: 1 }
const figures = (over: Partial<LandedFigures> = {}): LandedFigures => ({
  landed: 4,
  passes: spread,
  fixRounds: { mean: 1.5, median: 1 },
  waits: spread,
  machineMs: { mean: 600_000, median: 3_900_000 },
  cost: { meanReportedCents: 120, meanEstimatedCents: 30, medianCents: 100, medianIncludesEstimate: true, unknown: 1 },
  zeroOrOneShare: 0.5,
  fiveOrMoreShare: 0.25,
  ...over,
})
const money = { reportedCents: 500, estimatedCents: 40, unknown: 2 }
const today = dayReading({ reportedCents: 1200, estimatedCents: 300, unknown: 0 } as never, 50)
const unread: DaySpendReading = {
  text: 'today’s spend could not be read: boom',
  day: null,
  figure: null,
  unpriced: null,
  ceilingUsd: undefined,
}
const byPurpose = [
  { purpose: 'Work', money: { reportedCents: 300, estimatedCents: 100, unknown: 0 } },
  { purpose: 'Answering', money: { reportedCents: 100, estimatedCents: 100, unknown: 1 } },
  { purpose: 'Triage', money: { reportedCents: 50, estimatedCents: 0, unknown: 0 } },
  { purpose: 'Discussion', money: { reportedCents: 50, estimatedCents: 0, unknown: 0 } },
]

describe('the report page', () => {
  it('draws the fix rounds by bucket, stacked by kind, with the figures in the hover', () => {
    const out = renderToStaticMarkup(
      <RoundsPanel
        kinds={[...kinds, null]}
        buckets={[
          {
            bucket: '0',
            total: 3,
            kinds: [
              { kind: 'bug', count: 2 },
              { kind: 'feature', count: 1 },
            ],
          },
          { bucket: '1', total: 0, kinds: [] },
          { bucket: '2', total: 0, kinds: [] },
          { bucket: '3', total: 0, kinds: [] },
          { bucket: '4', total: 0, kinds: [] },
          { bucket: '5+', total: 1, kinds: [{ kind: null, count: 1 }] },
        ]}
      />,
    )
    expect(out).toContain('<title>0 fix rounds\nbug: 2\nfeature: 1\ntotal: 3</title>')
    expect(out).toContain('unclassified: 1')
    expect(out).toContain('rp-legend')
    expect(out).toContain('fill="var(--s1)"')
    expect(out).toContain('fill="var(--muted)"')
  })

  it('says so when nothing landed', () => {
    expect(renderToStaticMarkup(<RoundsPanel kinds={[]} buckets={[{ bucket: '0', total: 0, kinds: [] }]} />)).toContain(
      'no landed tickets in this window',
    )
    expect(
      renderToStaticMarkup(<LandingsPanel kinds={[]} days={[{ day: '2026-10-28', total: 0, kinds: [] }]} />),
    ).toContain('no landings in this window')
  })

  it('draws the landings per day, every day of the window', () => {
    const out = renderToStaticMarkup(
      <LandingsPanel
        kinds={kinds}
        days={[
          { day: '2026-10-27', total: 0, kinds: [] },
          { day: '2026-10-28', total: 2, kinds: [{ kind: 'bug', count: 2 }] },
        ]}
      />,
    )
    expect(out).toContain('<title>2026-10-28\nbug: 2\ntotal: 2</title>')
    expect(out).toContain('<title>2026-10-27\ntotal: 0</title>')
  })

  it('draws the survival curve as a step line capped at 7+, counted in the hover only', () => {
    const out = renderToStaticMarkup(
      <SurvivalPanel
        steps={[
          { k: 1, atRisk: 10, passed: 5, censored: 0, survival: 0.5 },
          { k: 2, atRisk: 5, passed: 3, censored: 1, survival: 0.2 },
          { k: 7, atRisk: 1, passed: 0, censored: 1, survival: 0.2, plus: true },
        ]}
      />,
    )
    expect(out).not.toContain('n=')
    expect(out).toContain('>7+<')
    expect(out).toContain('reviews done')
    expect(out).toContain('after 7 or more reviews')
    expect(out).toContain('still not passed after k reviews')
    expect(out).toContain('50%')
    expect(out).toContain(
      'after 2 reviews\n20% still not passed\n5 still counted at this review\n3 passed\n1 ended without passing',
    )
    expect(out).toMatch(/<path d="M[\d.]+,[\d.]+H[\d.]+V[\d.]+H/)
    expect(renderToStaticMarkup(<SurvivalPanel steps={[]} />)).toContain('no ticket began review')
  })

  it('draws the spend per day by purpose and keeps unknown runs out of "nothing"', () => {
    const day = (d: string, over = {}) => ({
      day: d,
      reportedCents: 0,
      estimatedCents: 0,
      unknown: 0,
      byPurpose: [],
      ...over,
    })
    const out = renderToStaticMarkup(
      <SpendPanel
        days={[
          day('2026-10-27', { unknown: 2 }),
          day('2026-10-28', {
            reportedCents: 300,
            estimatedCents: 50,
            byPurpose: [
              { purpose: 'Work', money: { reportedCents: 300, estimatedCents: 0, unknown: 0 } },
              { purpose: 'Triage', money: { reportedCents: 0, estimatedCents: 50, unknown: 0 } },
            ],
          }),
        ]}
      />,
    )
    expect(out).toContain('building: $3.00')
    expect(out).toContain('triage: ~$0.50 est.')
    expect(out).toContain('day: $3.00 + ~$0.50 est.')
    expect(out).toContain('2 unpriced')
    expect(out).toContain('>triage<')
    expect(out).not.toContain('Work: ')
    expect(out).not.toContain('Triage: ')
    const later = renderToStaticMarkup(
      <SpendPanel
        days={[
          day('2026-10-28', {
            reportedCents: 300,
            byPurpose: [
              { purpose: 'Work', money: { reportedCents: 100, estimatedCents: 0, unknown: 0 } },
              { purpose: 'Review2', money: { reportedCents: 200, estimatedCents: 0, unknown: 0 } },
            ],
          }),
        ]}
      />,
    )
    expect(later).toContain('building: $1.00')
    expect(later).toContain('Review2: $2.00')
    const collide = renderToStaticMarkup(
      <SpendPanel
        days={[
          day('2026-10-28', {
            reportedCents: 300,
            byPurpose: [
              { purpose: 'Work', money: { reportedCents: 100, estimatedCents: 0, unknown: 0 } },
              { purpose: 'building', money: { reportedCents: 200, estimatedCents: 0, unknown: 0 } },
            ],
          }),
        ]}
      />,
    )
    expect(collide).toContain('building: $1.00')
    expect(collide).toContain('building: $2.00')
    const onlyUnknown = renderToStaticMarkup(<SpendPanel days={[day('2026-10-27', { unknown: 1 })]} />)
    expect(onlyUnknown).not.toContain('nothing spent')
    expect(renderToStaticMarkup(<SpendPanel days={[day('2026-10-27')]} />)).toContain('nothing spent in this window')
  })

  it('shades the wait × cause table and heads the null column "no triage cause"', () => {
    const out = renderToStaticMarkup(
      <WaitsPanel
        cells={[
          { reason: 'ReviewFindings', cause: 'FixableLines', count: 4 },
          { reason: 'ReviewFindings', cause: null, count: 1 },
          { reason: 'BuildRed', cause: null, count: 2 },
          { reason: 'AgentCrashed', cause: 'NewCause', count: 1 },
          { reason: 'ProposedEscalated', cause: null, count: 1 },
        ]}
      />,
    )
    expect(out).toContain('agent stopped halfway')
    expect(out).toContain('a failure handed to you')
    expect(out).not.toContain('AgentCrashed')
    expect(out).toContain('NewCause')
    expect(out).toContain('not triaged')
    expect(out).toContain('Lines to fix')
    expect(out).not.toContain('FixableLines')
    expect(out).toContain('color-mix(in oklab, var(--accent)')
    expect(out.indexOf('ReviewFindings')).toBeLessThan(out.indexOf('BuildRed'))
    expect(renderToStaticMarkup(<WaitsPanel cells={[]} />)).toContain('no ticket stopped to wait')
  })

  it('shows the figure tiles, and a dash with a reason where there is no landed ticket', () => {
    const counts = { landed: 4, closed: 1, open: 2 }
    const intervals = { empty: 1, open: 0 }
    const out = renderToStaticMarkup(
      <Tiles
        report={{ counts, intervals, landed: figures(), spend: { total: money, days: [], byPurpose } }}
        day={today}
      />,
    )
    expect(out).toContain('25%')
    expect(out).toContain('1h 05m')
    expect(out).toContain('$5.40')
    expect(out).toContain('2 unpriced')
    const none = renderToStaticMarkup(
      <Tiles
        report={{
          counts: { landed: 0, closed: 0, open: 0 },
          intervals,
          landed: figures({
            landed: 0,
            fixRounds: { mean: null, median: null },
            machineMs: { mean: null, median: null },
            zeroOrOneShare: null,
            fiveOrMoreShare: null,
          }),
          spend: { total: { reportedCents: 0, estimatedCents: 0, unknown: 0 }, days: [], byPurpose: [] },
        }}
        day={today}
      />,
    )
    expect(none).toContain('title="no landed tickets in this window"')
    expect(none).toContain('—')
  })

  it('tabulates the kinds, unclassified included, each with its spend as three parts', () => {
    const row = (kind: string | null): KindRow => ({ ...figures(), kind, spend: money })
    const out = renderToStaticMarkup(<KindsPanel kinds={[row('bug'), row(null)]} />)
    expect(out).toContain('unclassified')
    expect(out).not.toContain('spent in the window')
    expect(out).toContain('$1.20 + ~$0.30 est. + 1 unpriced')
  })

  it('folds the purpose and wait lines under the summary line, and none when there are none', () => {
    const base: TopTicket = {
      ticket: 'ticket-lingtai-9',
      kind: 'bug',
      outcome: 'landed',
      passes: 1,
      fixRounds: 1,
      cost: money,
      purposeShares: [{ purpose: 'Answering', share: 1 }],
      waits: [{ reason: 'ProposedEscalated', cause: null, resolution: 'FixRefusal' }],
      sentence: 'summary line',
    }
    const out = renderToStaticMarkup(<TopPanel top={[base]} query={query} />)
    expect(out).toContain('summary line')
    expect(out).toContain('2 more lines')
    expect(out).toContain('fixing review findings 100%')
    expect(out).toContain('a decision after its fix rounds ran out')
    expect(out).toContain('a fix round granted')
    expect(out).toContain('most spend')
    const bare = renderToStaticMarkup(<TopPanel top={[{ ...base, purposeShares: [], waits: [] }]} query={query} />)
    expect(bare).not.toContain('<details')
    for (const old of ['answering refusals', 'refusal fix', 'where it went']) {
      expect(out).not.toContain(old)
    }
  })

  it('lists the top tickets, each a link to its task page, with the sentence unchanged', () => {
    const t: TopTicket = {
      ticket: 'ticket-lingtai-612',
      kind: 'bug',
      outcome: 'landed',
      passes: 3,
      fixRounds: 6,
      cost: money,
      purposeShares: [],
      waits: [],
      sentence: '60% building over 6 fix rounds · 3 passes',
    }
    const out = renderToStaticMarkup(<TopPanel top={[t]} query={query} />)
    expect(out).toContain('href="/p/lingtai/ticket/612"')
    expect(out).toContain('>#612<')
    expect(out).toContain('60% building over 6 fix rounds · 3 passes')
    expect(out).toContain('href="/report?sort=cost"')
    expect(renderToStaticMarkup(<TopPanel top={[]} query={query} />)).toContain('no ticket in this window')
  })

  it('has filters that are a plain GET form carrying the project, with unclassified as an empty kind', () => {
    const out = renderToStaticMarkup(
      <Filters query={reportQuery({ project: 'lingtai', kind: ['bug', ''] }, NOW)} kinds={['bug', 'feature', null]} />,
    )
    expect(out).toContain('method="get"')
    expect(out).toContain('name="project" value="lingtai"')
    expect(out).toMatch(/name="kind"[^>]*value=""/)
    expect(out).toMatch(/checked=""[^>]*value="bug"/)
    expect(out).not.toMatch(/checked=""[^>]*value="feature"/)
  })

  it('draws no series in a state colour', () => {
    const css = readFileSync(new URL('../src/app/globals.css', import.meta.url), 'utf8')
    const rules = css.slice(css.indexOf('/* /report (#689)'))
    const sources = ['charts.tsx', 'panels.tsx', 'page.tsx'].map((f) =>
      readFileSync(new URL(`../src/app/report/${f}`, import.meta.url), 'utf8'),
    )
    const lib = readFileSync(new URL('../src/lib/report.ts', import.meta.url), 'utf8')
    for (const text of [
      rules,
      lib.replace(/\/\*[\s\S]*?\*\//g, ''),
      ...sources.map((s) => s.replace(/\/\*[\s\S]*?\*\//g, '')),
    ]) {
      expect(text).not.toMatch(/--(signal|pass|fail)\b/)
    }
    expect(lib).not.toContain("from './kind-colour")
  })

  it('tiles spent today: unread is never a figure, no ceiling no meter, a filter says whose', () => {
    const base = { counts: { landed: 1, closed: 0, open: 0 }, intervals: { empty: 0, open: 0 }, landed: figures() }
    const spend = { total: { reportedCents: 1000, estimatedCents: 0, unknown: 0 }, days: [], byPurpose }
    const read = renderToStaticMarkup(<Tiles report={{ ...base, spend }} day={today} />)
    expect(read).toContain('role="meter"')
    expect(read).toContain('of $50')
    const lost = renderToStaticMarkup(<Tiles report={{ ...base, spend }} day={unread} />)
    expect(lost).toContain('could not be read')
    expect(lost).not.toContain('role="meter"')
    const open = renderToStaticMarkup(<Tiles report={{ ...base, spend }} day={{ ...today, ceilingUsd: undefined }} />)
    expect(open).not.toContain('role="meter"')
    expect(open).not.toContain('est. of $')
    const filtered = renderToStaticMarkup(
      <Tiles report={{ ...base, spend }} day={today} query={{ project: 'lingtai' }} />,
    )
    expect(filtered).toContain('the installation')
  })

  it('shows the answering share, and a dash where nothing was spent', () => {
    const base = { counts: { landed: 1, closed: 0, open: 0 }, intervals: { empty: 0, open: 0 }, landed: figures() }
    const out = renderToStaticMarkup(
      <Tiles
        report={{
          ...base,
          spend: { total: { reportedCents: 500, estimatedCents: 200, unknown: 1 }, days: [], byPurpose },
        }}
        day={today}
      />,
    )
    expect(out).toContain('29%')
    expect(out).toContain('median ~$1.00 per landed ticket + 1 unpriced')
    const zero = renderToStaticMarkup(
      <Tiles
        report={{
          ...base,
          spend: {
            total: { reportedCents: 0, estimatedCents: 0, unknown: 2 },
            days: [],
            byPurpose: [{ purpose: 'Answering', money: { reportedCents: 0, estimatedCents: 0, unknown: 2 } }],
          },
        }}
        day={today}
      />,
    )
    expect(zero).toContain('<span class="v">—</span>')
    expect(zero).toContain('nothing known spent in the window + 2 unpriced')
    expect(zero).not.toContain('>0%<')
  })

  it('keeps an absent purpose a zero and an unknown-only purpose unknown beside known spend', () => {
    const base = { counts: { landed: 1, closed: 0, open: 0 }, intervals: { empty: 0, open: 0 }, landed: figures() }
    const total = { reportedCents: 1000, estimatedCents: 0, unknown: 2 }
    const work = { purpose: 'Work', money: { reportedCents: 1000, estimatedCents: 0, unknown: 0 } }
    const absent = renderToStaticMarkup(
      <Tiles report={{ ...base, spend: { total, days: [], byPurpose: [work] } }} day={today} />,
    )
    expect(absent).toContain('<span class="v">0%</span>')
    expect(absent).toContain('$0.00 of $10.00')
    const unknownOnly = [work, { purpose: 'Answering', money: { reportedCents: 0, estimatedCents: 0, unknown: 2 } }]
    const tile = renderToStaticMarkup(
      <Tiles report={{ ...base, spend: { total, days: [], byPurpose: unknownOnly } }} day={today} />,
    )
    expect(tile).toContain('<span class="v">—</span>')
    expect(tile).not.toContain('$0.00 of')
    const panel = renderToStaticMarkup(<WhereItWentPanel byPurpose={unknownOnly} />)
    expect(panel).toContain('2 unpriced')
    expect(panel).not.toContain('>$0.00<')
    expect(panel).not.toContain('>0%<')
  })

  it('draws the donut with the total in the middle and no ring when nothing is known', () => {
    const out = renderToStaticMarkup(<WhereItWentPanel byPurpose={byPurpose} />)
    expect(out).toContain('<path')
    expect(out).toContain('opacity="0.45"')
    const unknown = renderToStaticMarkup(
      <WhereItWentPanel
        byPurpose={[{ purpose: 'Work', money: { reportedCents: 0, estimatedCents: 0, unknown: 2 } }]}
      />,
    )
    expect(unknown).not.toContain('<path')
  })

  it('draws where it went, triage and discussion as one row, unknown beside its purpose', () => {
    const out = renderToStaticMarkup(<WhereItWentPanel byPurpose={byPurpose} />)
    expect(out).toContain('>triage<')
    expect(out).toContain('$1.00')
    expect(out).toContain('+ 1 unpriced')
    const none = renderToStaticMarkup(
      <WhereItWentPanel
        byPurpose={[{ purpose: 'Work', money: { reportedCents: 0, estimatedCents: 0, unknown: 2 } }]}
      />,
    )
    expect(none).toContain('2 unpriced')
    expect(none).toContain('no known cost')
    expect(none).not.toContain('$0.00')
    expect(renderToStaticMarkup(<WhereItWentPanel byPurpose={[]} />)).toContain('nothing spent in the window')
  })
})

describe('the report grid', () => {
  it('splits spend into two panels and orders the rows by time, then by breakdown', () => {
    const window = resolveWindow('7d', NOW)
    const out = renderToStaticMarkup(
      <ReportGrid report={buildReport({ tickets: [], spend: [], window, project: null, kinds: null })} query={query} />,
    )
    const titles = ['Spend each day', 'Landed each day', 'Spend by purpose', 'By ticket type'].map((t) =>
      out.indexOf(`>${t}</h2>`),
    )
    expect(titles.every((i) => i >= 0)).toBe(true)
    expect([...titles].sort((a, b) => a - b)).toEqual(titles)
    expect(out).not.toContain('>Spend</h2>')
  })
})
