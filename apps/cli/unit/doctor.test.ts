/**
 * `lingtai doctor` is green on a SQLite-only machine with no GitHub App and no
 * projects — the state #330's epic asks for and nothing pinned (#349).
 *
 * No database, no `~/.claude`, no spawned process: `runDoctor`'s `reach`
 * parameter (#242, #349) is what makes that possible. Without it, the rows
 * that take no parameter — the two projection rows, the daemon pair, the
 * lock, the orphans sweep, the issue titles, the settings read and the
 * runtime probe — would reach outside this process even on the SQLite
 * branch: `chosenStore()` throws under the unit project (no
 * `LINGTAI_TEST_SQLITE_PATH`, since `globalSetup` is the integration
 * project's own), the settings row would read this machine's real
 * `~/.claude/settings.json`, and the runtime row would spawn `claude auth
 * status`.
 */
import type { Runtime } from '@lingtai/agent'
import type { ProjectFilter } from '@lingtai/conductor'
import { currentRecipeEffect } from '@lingtai/conductor/projects'
import { emptyControl, type ProjectState } from '@lingtai/domain'
import type { StoreChoice } from '@lingtai/env'
import type { LogQueries } from '@lingtai/event-store'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import type { UnconvergedUpdate } from '@lingtai/event-store/queries'
import type { GhRun } from '@lingtai/github'
import { ProjectFiles } from '@lingtai/project'
import type { Projection } from '@lingtai/projector'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  areaOf,
  type DoctorReach,
  ghLogin,
  bunRow,
  nodeRow,
  postgresOnlyRows,
  holdLabelRow,
  recipeRow,
  runDoctor as runDoctorEffect,
  schemaChecks,
  seaRow,
  snapshotCensus,
  spendToday,
  unconvergedRow,
} from '../src/doctor.ts'
import { gatingFailures } from '../src/restart.ts'
import { fakeSandbox } from '../test/sandbox-fakes.ts'

// `runDoctor` is an Effect; these tests read the report it yields.
const runDoctor = (...a: Parameters<typeof runDoctorEffect>) => Effect.runPromise(runDoctorEffect(...a))

/** `database.store: sqlite`, as `storeChoice()` reads it off a written `config.yml`. */
const wroteSqlite = (): StoreChoice => ({
  store: 'sqlite',
  path: '<unused>',
  where: 'config.yml',
  from: '<home>/config.yml',
})

/** Every `LogQueries` method answering an empty log — never Postgres, never a file. */
const emptyLog = {
  projectStreams: async () => [],
  endedWithoutEndActions: async () => [],
  typeCounts: async () => [],
  rowsOfType: async () => [],
  unconvergedUpdates: async () => [],
  subscriberFailures: async () => [],
} satisfies LogQueries

/** One runtime, signed in — `runtime: signed in` asks every one of `everyRuntime()`'s. */
const signedInRuntime = {
  capabilities: { id: 'claude-code' },
  checkAuth: async () => ({ state: 'signed-in', loggedIn: true, detail: 'signed in' }),
} as unknown as Runtime

/**
 * Every seam the fileBacked branch would otherwise reach outside the process
 * for, answered the way a newcomer's first machine answers them: no daemon
 * has ever run, no lock is held, nothing is left over, no project has a card
 * yet, and no `~/.claude/settings.json` exists.
 */
const reach: DoctorReach = {
  status: () => Effect.succeed(null),
  pause: () => Effect.succeed(null),
  lags: () => Effect.succeed([]),
  shapes: (p: Projection) => Effect.succeed({ projection: p.name, matched: [], absent: [], drift: [] }),
  lockHolder: () => Effect.succeed(null),
  orphans: () => Effect.succeed([]),
  diskSpace: () => Effect.succeed({ listing: { items: [], unreadable: [] }, free: 100 * 1024 ** 3 }),
  snapshots: () => Effect.succeed([]),
  titles: () => Effect.succeed([]),
  settings: () => Effect.succeed(null),
  accounts: () => Effect.succeed([]),
  runtimes: () => [signedInRuntime],
  // No store is opened: today is empty and no ceiling is set.
  spend: () =>
    Effect.succeed({
      day: {
        reportedCents: 0,
        reportedRuns: 0,
        estimatedCents: 0,
        estimatedRuns: 0,
        fetchedRuns: 0,
        unknown: 0,
        unknownUsage: [],
        unknownWhy: [],
      },
      ceilingUsd: undefined,
    }),
  // Never reached on this machine: `isSea()` is false under vitest, so this
  // stands in for the probe without spawning Node or writing a scratch SEA.
  sea: () => ({ can: true }),
  bun: () => Effect.succeed({ answered: '1.3.6\n' }),
  ...fakeSandbox(),
  // Never reached on this machine: `load` below resolves to no projects, so
  // nothing in `declaredEnvironment` or
  // `projectFiltersOnce` calls either of these.
  recipe: () => {
    throw new Error('no project is registered — nothing should resolve a recipe')
  },
  agentEnv: () => {
    throw new Error('no project is registered — nothing should resolve an agent environment')
  },
}

const find = (results: Effect.Success<ReturnType<typeof runDoctorEffect>>['results'], name: string) => {
  const row = results.find((r) => r.name === name)
  if (!row) throw new Error(`no row named ${name}`)
  return row
}

describe('lingtai doctor — the settings row (#718)', () => {
  const settingsRow = async (raw: string) => {
    const report = await runDoctor(
      {},
      () => undefined,
      wroteSqlite,
      emptyLog,
      async () => [],
      {
        ...reach,
        settings: () => Effect.succeed(raw),
      },
    )
    return find(report.results, 'runtime: other settings in scope')
  }

  it('is info when the file carries keys, naming them', async () => {
    const row = await settingsRow(JSON.stringify({ hooks: {}, permissions: {} }))
    expect(row.status).toBe('info')
    expect(row.detail.split('\n')[0]).toBe('~/.claude/settings.json also applies to every run (hooks, permissions)')
  })

  it('stays warn when the file does not parse', async () => {
    expect((await settingsRow('{ nope')).status).toBe('warn')
  })
})

describe('lingtai doctor — the orphan row (#925)', () => {
  it('names the report-once ones as a person to remove, by path, and the rest as the daemon', async () => {
    const base = { expected: 'e', actual: 'a', action: 'reported' as const }
    const report = await runDoctor(
      {},
      () => undefined,
      wroteSqlite,
      emptyLog,
      async () => [],
      {
        ...reach,
        orphans: () =>
          Effect.succeed([
            { ...base, stream: 'run-mystery', path: '/x/runs/run-mystery.log', once: true },
            { ...base, stream: 'run-stale', path: '/x/worktrees/run-stale', action: 'removed' as const },
          ]),
      },
    )
    const detail = find(report.results, 'worktrees: reconciliation').detail
    expect(detail).toMatch(/a person removes: \/x\/runs\/run-mystery\.log/)
    expect(detail).toMatch(/lingtai daemon removes on startup: run-stale/)
  })
})

describe('lingtai doctor — a SQLite-only machine, no GitHub App, no projects', () => {
  it('fails no row', async () => {
    const report = await runDoctor(
      {},
      () => {
        throw new Error('the machine file was asked for a database.url — this machine wrote sqlite')
      },
      wroteSqlite,
      emptyLog,
      async () => [],
      reach,
    )

    const failed = report.results.filter((r) => r.status === 'fail')
    expect(failed.map((r) => `${r.name}: ${r.detail}`)).toEqual([])
  })

  it('warns on exactly the rows named here, each with why', async () => {
    // Empty on this machine: `settings: null` takes the `ok` path
    // (doctor.ts's settingsSources), and nothing else here warns. A row added
    // later that warns on this exact world has to be named here, with why —
    // that is the ticket's second `Done when`.
    const expectedWarns: Record<string, string> = {}

    const report = await runDoctor(
      {},
      () => undefined,
      wroteSqlite,
      emptyLog,
      async () => [],
      reach,
    )
    const warned = new Set(report.results.filter((r) => r.status === 'warn').map((r) => r.name))
    expect(warned).toEqual(new Set(Object.keys(expectedWarns)))
  })

  it('actually takes the SQLite branch, so the first assertion is not vacuous', async () => {
    const report = await runDoctor(
      {},
      () => undefined,
      wroteSqlite,
      emptyLog,
      async () => [],
      reach,
    )

    expect(find(report.results, 'environment').status).toBe('skip')
    expect(find(report.results, "store: the machine's written choice").status).toBe('ok')
    expect(find(report.results, 'log: reachable').status).toBe('ok')
    for (const row of postgresOnlyRows()) {
      expect(find(report.results, row.name).status, row.name).toBe('skip')
    }
  })

  it('skips github: app credentials rather than asking GitHub anything', async () => {
    const report = await runDoctor(
      {},
      () => undefined,
      wroteSqlite,
      emptyLog,
      async () => [],
      reach,
    )
    expect(find(report.results, 'github: app credentials').status).toBe('skip')
  })
})

/**
 * `unconvergedRow` and `recipeRow` grading a project reconcile has dropped
 * (`#389`) — pulled out of `unconverged` and `recipeRow`'s own read so a test
 * can hand them rows directly, the way `apps/cli/integration/doctor-recipe.test.ts`
 * already does for `recipeRow`'s other branches.
 */
const PROBLEM = 'RECIPE INVALID — source.kinds.3'
const UNRESOLVED_PROJECT: ProjectFilter = { project: 'broken', ok: false, problem: PROBLEM }

describe('unconvergedRow, a divergence whose project reconcile has dropped', () => {
  it('is ok with nothing to report when there are no rows', () => {
    expect(unconvergedRow([], new Map(), new Map()).status).toBe('ok')
  })

  it('stays warn, with the recompute sentence, when every row belongs to a resolving project', () => {
    const rows: UnconvergedUpdate[] = [{ project: 'lingtai', issue: '1', change: 'labels' }]
    const row = unconvergedRow(rows, new Map(), new Map())
    expect(row.status).toBe('warn')
    expect(row.detail).toContain('the next reconcile recomputes and writes the difference')
  })

  it('is fail, naming the project and its recipe problem, once a row belongs to one', () => {
    const rows: UnconvergedUpdate[] = [{ project: 'broken', issue: '42', change: 'labels' }]
    const unresolved = new Map([['broken', PROBLEM]])
    const row = unconvergedRow(rows, new Map(), unresolved)
    expect(row.status).toBe('fail')
    expect(row.detail).toContain('broken')
    expect(row.detail).toContain(PROBLEM)
    // Never this sentence for the blocked row — it would be a lie about a
    // project reconcile is not touching at all.
    expect(row.detail).not.toContain('The next reconcile recomputes and writes the difference (lingtai daemon)')
  })

  it('keeps the recompute sentence for the rows besides a blocked one, when both kinds are present', () => {
    const rows: UnconvergedUpdate[] = [
      { project: 'broken', issue: '42', change: 'labels' },
      { project: 'lingtai', issue: '1', change: 'closed' },
    ]
    const unresolved = new Map([['broken', 'RECIPE INVALID — source.kinds.3']])
    const row = unconvergedRow(rows, new Map(), unresolved)
    expect(row.status).toBe('fail')
    expect(row.detail).toContain('The next reconcile recomputes the rest')
  })
})

describe('holdLabelRow', () => {
  const excluding = (...exclude: string[]) => ({ project: 'p', ok: true, exclude }) as unknown as ProjectFilter

  it('warns, naming both labels, when only the old hold is excluded', () => {
    const row = holdLabelRow(excluding('agent:hold', 'agent:blocked'))
    expect(row?.status).toBe('warn')
    expect(`${row?.title} ${row?.detail}`).toContain('agent:hold')
    expect(`${row?.title} ${row?.detail}`).toContain('lingtai:hold')
  })

  it('says nothing when both are excluded, or neither, or the recipe did not resolve', () => {
    expect(holdLabelRow(excluding('agent:hold', 'Lingtai:Hold'))).toBeNull()
    expect(holdLabelRow(excluding('agent:blocked'))).toBeNull()
    expect(holdLabelRow(UNRESOLVED_PROJECT)).toBeNull()
  })
})

describe('recipeRow, a recipe that will not resolve', () => {
  it('says reconcile cannot converge its labels, closes or leftover arms either', () => {
    const row = recipeRow(UNRESOLVED_PROJECT, '')
    expect(row.status).toBe('fail')
    expect(row.detail).toContain('nothing will be taken from this project')
    expect(row.detail).toContain('reconcile cannot converge its labels, closes or leftover arms either')
  })
})

/**
 * Called directly with strings rather than through `runDoctor` (#430): its
 * first rows would make the assertion depend on `process.version`, which on
 * the conducting machine is 26 and would never take the failing branch.
 */
describe('nodeRow, running below or at the floor .node-version names', () => {
  it('fails, naming the floor and the remedy, when running below it', () => {
    const row = nodeRow('22.13.0', '26')
    expect(row.status).toBe('fail')
    expect(row.detail).toContain('26')
    expect(row.detail).toContain('install node 26 and rerun')
    expect(row.restartAnswers).toBeUndefined()
  })

  it('is ok on the floor itself', () => {
    expect(nodeRow('26.5.0', '26').status).toBe('ok')
  })

  it('is ok above the floor', () => {
    expect(nodeRow('27.0.0', '26').status).toBe('ok')
  })

  it('fails, naming .node-version, when the file could not be read', () => {
    const row = nodeRow('26.0.0', undefined)
    expect(row.status).toBe('fail')
    expect(row.detail).toContain('.node-version')
  })
})

/**
 * #212: a version comparison passes Homebrew's 26.7.0, which cannot
 * `--build-sea`. `seaRow` takes the probe's answer rather than a version, so
 * this exercises the WARN branches the ticket exists for — `warn`, because
 * nothing a conductor, a daemon or a pass does ever builds a SEA.
 */
describe('seaRow, this Node probed for --build-sea', () => {
  it('is ok when the probe says it can', () => {
    const row = seaRow('/opt/homebrew/bin/node', '26.7.0', { can: true })
    expect(row.status).toBe('ok')
  })

  it('warns, naming the interpreter, the version, what Node said and the remedy, when SEA is compiled out', () => {
    const row = seaRow('/opt/homebrew/bin/node', '26.7.0', {
      can: false,
      why: 'disabled',
      said: 'node: Single executable application is disabled.',
    })
    expect(row.status).toBe('warn')
    expect(row.detail).toContain('/opt/homebrew/bin/node')
    expect(row.detail).toContain('26.7.0')
    expect(row.detail).toContain('node: Single executable application is disabled.')
    expect(row.detail).toContain('brew unlink node')
  })

  it('warns, naming .node-version, when this Node is below 25.5', () => {
    const row = seaRow('/opt/homebrew/bin/node', '22.23.1', {
      can: false,
      why: 'unsupported',
      said: 'node: bad option: --build-sea',
    })
    expect(row.status).toBe('warn')
    expect(row.detail).toContain('.node-version')
  })

  it('warns, quoting what Node said, on any other failure', () => {
    const row = seaRow('/opt/homebrew/bin/node', '26.7.0', { can: false, why: 'failed', said: 'boom' })
    expect(row.status).toBe('warn')
    expect(row.detail).toContain('boom')
  })
})

/**
 * #500: an archive schema beside `public` — made by #448's reset procedure —
 * carries its own copy of every index, rule and trigger `pg_indexes`,
 * `pg_rules` and `pg_trigger` name across every schema. These three checks
 * must judge `public` alone.
 */
describe('schemaChecks, a second events schema beside public', () => {
  const uniqueIndex = (schemaname: string) => ({ schemaname })
  const rule = (schemaname: string, rulename: string) => ({ schemaname, rulename })
  const trigger = (schemaname: string) => ({ schemaname })

  it('is ok on all three when public is whole, archive alongside it notwithstanding', () => {
    const results = schemaChecks(
      [uniqueIndex('public'), uniqueIndex('archive_20261012')],
      [
        rule('public', 'lingtai_events_no_update'),
        rule('public', 'lingtai_events_no_delete'),
        rule('archive_20261012', 'lingtai_events_no_update'),
        rule('archive_20261012', 'lingtai_events_no_delete'),
      ],
      [trigger('public'), trigger('archive_20261012')],
      'public',
    )
    expect(results.map((r) => r.status)).toEqual(['ok', 'ok', 'ok'])
  })

  it('fails optimistic concurrency when only the archive has the unique index', () => {
    const results = schemaChecks(
      [uniqueIndex('archive_20261012')],
      [
        rule('public', 'lingtai_events_no_update'),
        rule('public', 'lingtai_events_no_delete'),
        rule('archive_20261012', 'lingtai_events_no_update'),
        rule('archive_20261012', 'lingtai_events_no_delete'),
      ],
      [trigger('public'), trigger('archive_20261012')],
      'public',
    )
    expect(results.find((r) => r.name === 'schema: optimistic concurrency')?.status).toBe('fail')
    expect(results.find((r) => r.name === 'schema: append-only')?.status).toBe('ok')
    expect(results.find((r) => r.name === 'schema: notify trigger')?.status).toBe('ok')
  })

  it('fails notify trigger when only the archive has it', () => {
    const results = schemaChecks(
      [uniqueIndex('public'), uniqueIndex('archive_20261012')],
      [
        rule('public', 'lingtai_events_no_update'),
        rule('public', 'lingtai_events_no_delete'),
        rule('archive_20261012', 'lingtai_events_no_update'),
        rule('archive_20261012', 'lingtai_events_no_delete'),
      ],
      [trigger('archive_20261012')],
      'public',
    )
    expect(results.find((r) => r.name === 'schema: optimistic concurrency')?.status).toBe('ok')
    expect(results.find((r) => r.name === 'schema: append-only')?.status).toBe('ok')
    expect(results.find((r) => r.name === 'schema: notify trigger')?.status).toBe('fail')
  })

  it('fails append-only and names only the public rule that is present, when public is missing one and the archive has both', () => {
    const results = schemaChecks(
      [uniqueIndex('public'), uniqueIndex('archive_20261012')],
      [
        rule('public', 'lingtai_events_no_delete'),
        rule('archive_20261012', 'lingtai_events_no_update'),
        rule('archive_20261012', 'lingtai_events_no_delete'),
      ],
      [trigger('public'), trigger('archive_20261012')],
      'public',
    )
    const appendOnly = results.find((r) => r.name === 'schema: append-only')
    expect(appendOnly?.status).toBe('fail')
    expect(appendOnly?.detail).toContain('lingtai_events_no_delete')
    expect(appendOnly?.detail).not.toContain('lingtai_events_no_update')
  })
})

describe('lingtai doctor — every check has a section', () => {
  it('uses Other for no row this machine produces, nor for a Postgres-only one', async () => {
    const report = await runDoctor(
      {},
      () => undefined,
      wroteSqlite,
      emptyLog,
      async () => [],
      reach,
    )
    const names = [
      ...report.results,
      ...postgresOnlyRows().map(({ name }) => ({ name, status: 'skip' as const, detail: '' })),
    ]
    const other = names.filter((r) => areaOf({ ...r, detail: '' }) === 'Other').map((r) => r.name)
    expect(other).toEqual([])
  })

  it('puts the discuss and triage rows of a loaded project under Projects', () => {
    for (const name of ['discuss: p signed in', 'discuss: p codex ready', 'triage: p codex ready']) {
      expect(areaOf({ name, status: 'ok', detail: '' })).toBe('Projects')
    }
  })
})

describe('snapshotCensus (#879)', () => {
  const row = (reducer: string, reducerVersion: number, rows: number, anchored: number, bytes = 2048) => ({
    reducer,
    reducerVersion,
    rows,
    anchored,
    bytes,
  })

  it('is ok and says so when the table is absent', async () => {
    const r = await Effect.runPromise(snapshotCensus(() => Effect.succeed([])))
    expect(r.status).toBe('ok')
    expect(r.detail).toBe('no snapshots yet')
  })

  it('is ok when every row is usable', async () => {
    const r = await Effect.runPromise(snapshotCensus(() => Effect.succeed([row('control', 8, 3, 3)])))
    expect(r.status).toBe('ok')
    expect(r.detail).toBe('3 snapshots, 3 usable (2 KB)')
  })

  it('reports an older version as void, naming reducer and version', async () => {
    const r = await Effect.runPromise(
      snapshotCensus(() => Effect.succeed([row('control', 1, 1, 1, 14_000), row('control', 8, 4, 4)])),
    )
    expect(r.status).toBe('info')
    expect(r.detail).toBe('5 snapshots, 4 usable (2 KB) · void: control v1 ×1 (14 KB, older version)')
  })

  it('reports an unanchored current-version row as void by anchor', async () => {
    const r = await Effect.runPromise(snapshotCensus(() => Effect.succeed([row('attempt', 15, 3, 1, 3000)])))
    expect(r.status).toBe('info')
    expect(r.detail).toContain('1 usable')
    expect(r.detail).toContain('attempt v15 ×2')
    expect(r.detail).toContain('anchor no longer holds')
  })

  it('counts a row both older and unanchored once, as older version', async () => {
    const r = await Effect.runPromise(snapshotCensus(() => Effect.succeed([row('control', 1, 2, 0)])))
    expect(r.detail).toContain('control v1 ×2')
    expect(r.detail).toContain('older version')
    expect(r.detail).not.toContain('anchor no longer')
  })

  it("keeps another build's rows apart from void", async () => {
    const r = await Effect.runPromise(
      snapshotCensus(() => Effect.succeed([row('control', 99, 1, 1), row('newfangled', 1, 2, 2)])),
    )
    expect(r.status).toBe('info')
    expect(r.detail).not.toContain('void')
    expect(r.detail).toContain('other code: control v99 ×1')
    expect(r.detail).toContain('newfangled v1 ×2')
  })

  it('is a warn, naming the error, when the read fails', async () => {
    const r = await Effect.runPromise(snapshotCensus(() => Effect.fail(new Error('connection reset'))))
    expect(r.status).toBe('warn')
    expect(r.detail).toContain('connection reset')
  })

  it('never adds a gating failure to a report', async () => {
    const report = await runDoctor(
      {},
      () => undefined,
      wroteSqlite,
      emptyLog,
      async () => [],
      {
        ...reach,
        snapshots: () => Effect.succeed([row('control', 1, 1, 1)]),
      },
    )
    expect(report.results.find((x) => x.name === 'snapshots')?.status).toBe('info')
    expect(gatingFailures(report.results)).toBe(gatingFailures(report.results.filter((x) => x.name !== 'snapshots')))
  })
})

describe('spendToday names the unknown runs', () => {
  const day = {
    reportedCents: 0,
    reportedRuns: 0,
    estimatedCents: 0,
    estimatedRuns: 0,
    fetchedRuns: 0,
    unknown: 2,
    unknownUsage: [],
    unknownWhy: [
      { reason: 'gpt-x', runs: 1 },
      { reason: 'no usage reported', runs: 1 },
    ],
  }

  it('is ok with the names and no ceiling', async () => {
    const r = await Effect.runPromise(
      spendToday(
        () => Effect.succeed({ day, ceilingUsd: undefined }),
        () => Effect.succeed(emptyControl),
      ),
    )
    expect(r.status).toBe('ok')
    expect(r.detail).toContain('+ 2 unpriced (gpt-x ×1, no usage reported ×1)')
  })

  it('warns with the names and a ceiling', async () => {
    const r = await Effect.runPromise(
      spendToday(
        () => Effect.succeed({ day, ceilingUsd: 50 }),
        () => Effect.succeed(emptyControl),
      ),
    )
    expect(r.status).toBe('warn')
    expect(r.detail).toContain('+ 2 unpriced (gpt-x ×1, no usage reported ×1)')
  })
})

describe('github: gh login', () => {
  const GH_MACHINE = { LINGTAI_HOME: '/nonexistent/lingtai-home', LINGTAI_GITHUB_AUTH: 'gh' }
  const hosts = (entry: unknown) => JSON.stringify({ hosts: { 'github.com': [entry] } })
  const signedIn =
    (scopes: string): GhRun =>
    async () => ({
      code: 0,
      stdout: hosts({ state: 'success', active: true, login: 'op', scopes }),
      stderr: '',
    })

  it('is absent on a machine that is not on gh', async () => {
    expect(
      await Effect.runPromise(ghLogin({ LINGTAI_HOME: '/nonexistent/lingtai-home' }, signedIn('repo,workflow'))),
    ).toBeNull()
  })

  it('is ok signed in with repo and workflow', async () => {
    const row = await Effect.runPromise(ghLogin(GH_MACHINE, signedIn('gist, repo, workflow')))
    expect(row).toMatchObject({ name: 'github: gh login', status: 'ok' })
  })

  it('fails naming gh auth login when signed out', async () => {
    const out: GhRun = async () => ({
      code: 1,
      stdout: hosts({ state: 'error', active: true }),
      stderr: '',
    })
    const row = await Effect.runPromise(ghLogin(GH_MACHINE, out))
    expect(row?.status).toBe('fail')
    expect(row?.fix).toBe('gh auth login')
  })

  it('fails naming the refresh command when workflow is missing', async () => {
    const row = await Effect.runPromise(ghLogin(GH_MACHINE, signedIn('repo')))
    expect(row?.status).toBe('fail')
    expect(row?.fix).toBe('gh auth refresh --hostname github.com --scopes workflow')
    expect(row?.detail).not.toContain('gh auth refresh')
  })

  it('skips the App credentials row on a gh machine instead of telling it to configure an App', async () => {
    const report = await runDoctor(
      GH_MACHINE,
      () => undefined,
      wroteSqlite,
      emptyLog,
      async () => [],
      {
        ...reach,
        gh: signedIn('repo,workflow'),
      },
    )
    expect(find(report.results, 'github: app credentials').detail).toContain('github.auth is gh')
    expect(find(report.results, 'github: gh login').status).toBe('ok')
  })
})

describe('lingtai doctor — the recipe row asks the sign-in probe once (#1122)', () => {
  it('hands the probe it was given to the one registered project, and spawns nothing', async () => {
    let probed = 0
    const state = { project: 'esctest', owner: null, base: 'main', refused: null } as unknown as ProjectState
    const text = `
version: 2
branch: { main: main }
repo: { remote: git@example.com:esctest/esctest.git }
source: { kinds: [bug], exclude: [], tickets: db }
env: { required: [], plantAt: .env.local }
runtime: { name: x, prompt: y, agent: claude-code }
steps: {}
`
    const report = await runDoctor(
      {},
      () => undefined,
      wroteSqlite,
      emptyLog,
      async () => [state],
      {
        ...reach,
        recipe: (s, c) =>
          currentRecipeEffect(s, c, undefined, {
            home: '/nonexistent-home',
            store: createMemoryEventStore(),
            host: 'skip',
            signedIn: async () => [],
          }).pipe(
            Effect.provideService(ProjectFiles, {
              read: async (p: string) => (p.endsWith('recipe.yml') ? text : null),
              replace: async () => {},
            }),
          ),
        agentEnv: async () => ({
          values: {},
          merged: {},
          names: [],
          missing: [],
          deferred: [],
          file: '<unused>',
          refusal: null,
        }),
        signedIn: () => {
          probed++
          return Promise.resolve([])
        },
      },
    )
    expect(find(report.results, 'recipe: esctest')).toBeDefined()
    expect(probed).toBe(1)
  })
})

describe('bunRow (#1479)', () => {
  it('fails a Bun below 1.3.6, naming the version', () => {
    const row = bunRow({ answered: '1.2.22\n' })
    expect(row.status).toBe('fail')
    expect(row.name).toBe('bun: at or above 1.3.6')
    expect(row.detail).toContain('1.2.22')
  })

  it('is ok at and above 1.3.6, and says it reads bun and not the binary', () => {
    for (const v of ['1.3.6', '1.4.5\n', '2.0.0']) expect(bunRow({ answered: v }).status).toBe('ok')
    expect(bunRow({ answered: '1.3.6' }).detail).toContain('not the binary')
  })

  it('fails when the version is unknown, with what bun said', () => {
    const failed = bunRow({ failed: 'spawn bun ENOENT' })
    expect(failed.status).toBe('fail')
    expect(failed.detail).toContain('spawn bun ENOENT')
    const odd = bunRow({ answered: 'what' })
    expect(odd.status).toBe('fail')
    expect(odd.detail).toContain('"what"')
    for (const suffixed of ['1.3.6-canary', '1.3.6 unexpected-output']) {
      expect(bunRow({ answered: suffixed }).status).toBe('fail')
    }
  })
})
