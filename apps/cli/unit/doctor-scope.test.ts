/** #1592: a setup counts its own project's rows and the machine's, never another project's. */
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  type CheckResult,
  claudeTokenRow,
  copilotTokenRow,
  formatReport,
  holdLabelRow,
  inScope,
  limitsRow,
  nextOf,
  recipeRow,
  recipeSpellings,
  refusalsRow,
  tally,
  toFixSummary,
  unpricedRow,
  unsandboxedRow,
} from '../src/doctor.ts'

const recipe = { runtime: { limits: { run: { turns: 5, wall: '1h' } } }, steps: {} } as never
const unresolved = (project: string) => ({ project, ok: false, problem: 'bad' }) as never
const spelling = (project: string) => ({ project, ok: false, oldSpellings: ['x'] }) as never
const held = (project: string) => ({ project, ok: true, exclude: ['agent:hold'] }) as never

describe('per-project rows name their project', () => {
  it('every builder sets `project` on the row it makes', () => {
    const rows: [string, CheckResult | null | undefined][] = [
      ['recipeRow', recipeRow(unresolved('p'), 'claude-code')],
      ['recipeSpellings', recipeSpellings([spelling('p')])[0]],
      ['holdLabelRow', holdLabelRow(held('p'))],
      ['limitsRow', limitsRow('p', recipe, { id: 'codex', enforces: ['wall'] } as never)],
      ['unpricedRow', unpricedRow('p', 'antigravity', recipe, ['runtime.agent'])],
      ['unsandboxedRow', unsandboxedRow('p', 'antigravity', recipe)],
    ]
    for (const [builder, row] of rows) {
      expect(row, builder).toBeTruthy()
      expect(row!.project, builder).toBe('p')
    }
  })

  it('aggregate and machine rows name none', () => {
    expect(recipeSpellings(null)[0]?.project).toBeUndefined()
  })
})

const failFor = (project: string): CheckResult => limitsRow(project, recipe, { id: 'codex', enforces: [] } as never)

describe('scoping the summary and the next step', () => {
  it("project B's failing limits row leaves A at zero problems and no next", () => {
    const rows = [failFor('b')]
    expect(rows[0]?.status).toBe('fail')
    expect(toFixSummary({ results: rows }, 'a')).toEqual({ problems: 0, warnings: 0 })
    expect(nextOf(rows, 'a')).toBeUndefined()
    expect(toFixSummary({ results: rows }, 'b').problems).toBe(1)
    expect(nextOf(rows, 'b')).toBe('lingtai doctor --verbose')
  })

  it('with no project nothing is left out, and a machine row always counts', () => {
    const machine: CheckResult = { name: 'store', status: 'fail', detail: 'down' }
    expect(toFixSummary({ results: [failFor('b'), machine] }).problems).toBe(2)
    expect(toFixSummary({ results: [failFor('b'), machine] }, 'a').problems).toBe(1)
  })

  it("the short blocks of a setup draw none of another project's rows", () => {
    const results = [failFor('b')]
    const report = { results, ...tally(results) }
    const title = results[0]!.title ?? results[0]!.name
    expect(formatReport(report)).toContain(title)
    expect(formatReport(report, 'a')).not.toContain(title)
    expect(formatReport(report, 'a')).not.toContain('b')
    expect(formatReport(report, 'b')).toContain(title)
  })
})

describe('a recorded refusal belongs to the projects it names', () => {
  const read = [{ status: 'fail', title: 'b is refused', detail: 'b: bad', restartAnswers: false }] as never
  it("another project's refusal leaves a setup at zero problems, no next and no block", () => {
    const row = refusalsRow(read, ['b'])
    expect(row.projects).toEqual(['b'])
    expect(toFixSummary({ results: [row] }, 'a')).toEqual({ problems: 0, warnings: 0 })
    expect(nextOf([row], 'a')).toBeUndefined()
    const report = { results: [row], ...tally([row]) }
    expect(formatReport(report, 'a')).not.toContain('b is refused')
    expect(toFixSummary({ results: [row] }, 'b').problems).toBe(1)
    expect(formatReport(report, 'b')).toContain('b is refused')
    expect(toFixSummary({ results: [row] }).problems).toBe(1)
  })
})

describe('the token rows carry the projects that need them', () => {
  it('claude: counted only for a project among them', async () => {
    const row = await Effect.runPromise(
      claudeTokenRow(
        () => Effect.succeed(false),
        () => Effect.succeed(['b']),
      ),
    )
    expect(row).toMatchObject({ status: 'fail', projects: ['b'] })
    expect(toFixSummary({ results: [row] }, 'a').problems).toBe(0)
    expect(toFixSummary({ results: [row] }, 'b').problems).toBe(1)
    expect(inScope(row, 'a')).toBe(false)
  })

  it('copilot: counted only for a project among them', async () => {
    const row = await Effect.runPromise(
      copilotTokenRow(
        () => Effect.succeed('unset'),
        () => Effect.succeed(['b']),
      ),
    )
    expect(row).toMatchObject({ status: 'fail', projects: ['b'] })
    expect(toFixSummary({ results: [row] }, 'a').problems).toBe(0)
    expect(toFixSummary({ results: [row] }, 'b').problems).toBe(1)
  })

  it('a classic token and an unreadable one stay machine rows', async () => {
    const classic = await Effect.runPromise(copilotTokenRow(() => Effect.succeed('classic')))
    const unreadable = await Effect.runPromise(claudeTokenRow(() => Effect.fail(new Error('no'))))
    for (const row of [classic, unreadable]) {
      expect(row.status).toBe('fail')
      expect(row.projects).toBeUndefined()
      expect(inScope(row, 'a')).toBe(true)
    }
  })
})
