// given: functions for the prototype. Copied to apps/board/e2e-seed.ts in the
// checkout under test so @lingtai/* resolve from there, and run as
//   LINGTAI_HOME=<home> node apps/board/e2e-seed.ts <name> '<json>'
// It appends through the store's own validation, never through the domain's
// command guards: a fixture states a history, it does not replay decisions.
import { eventStore } from '@lingtai/event-store'
import { prStream, projectStream } from '@lingtai/domain'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const RECIPE = `version: 2
mode: team
branch: { main: main, personal: lingtai-base }
source: { kinds: [feature], tickets: db }
env: { plantAt: .env.local }
runtime: { agent: claude-code }
`

type Ev = { type: string; actor: string; data: Record<string, unknown> }

const versions = new Map<string, number>()
async function append(stream: string, events: Ev[]) {
  const at = versions.get(stream) ?? (await eventStore.read(stream)).length
  await eventStore.append(stream, at, events)
  versions.set(stream, at + events.length)
}

const sha = (n: number, salt: string) => (salt + String(n)).padEnd(40, '0').slice(0, 40)

/** A registered team project with no PRs yet. */
async function project({ project }: { project: string }) {
  const dir = join(process.env.LINGTAI_HOME!, project)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'recipe.yml'), RECIPE)
  await append(projectStream(project), [
    {
      type: 'ProjectConfigured',
      actor: 'conductor',
      data: { project, owner: null, base: 'main', configHash: 'seed', fromSha: 'seed' },
    },
  ])
}

/** PRs that ended: each `merged` or `closed`, in the order of their numbers. */
async function prHistory({ project: p, merged = [], closed = [] }: { project: string; merged?: number[]; closed?: number[] }) {
  await project({ project: p })
  const all = [...merged.map((n) => [n, 'merged'] as const), ...closed.map((n) => [n, 'closed'] as const)].sort((a, b) => a[0] - b[0])
  for (const [n, how] of all) {
    const head = sha(n, 'a')
    await append(prStream(p, n), [
      { type: 'PrSubmitRequested', actor: 'human:seed', data: { by: 'human:seed' } },
      {
        type: 'PrInProgress',
        actor: 'conductor',
        data: {
          because: 'submit', branch: 'lingtai-base', main: 'main', frozenSha: head,
          prBranch: `lingtai-base-pr-${head.slice(0, 7)}`,
          tickets: [{ ticket: String(100 + n), mergeCommit: sha(n, 'c'), title: `ticket ${100 + n}` }],
        },
      },
      how === 'merged'
        ? { type: 'PrMerged', actor: 'conductor', data: { how: 'git', headSha: head, mergeSha: null } }
        : { type: 'PrClosed', actor: 'conductor', data: { headSha: head } },
    ])
    await append(projectStream(p), [{ type: 'ProjectPrNumbered', actor: 'conductor', data: { n } }])
  }
}

const seeds: Record<string, (a: any) => Promise<void>> = { project, prHistory }
const [name, json] = process.argv.slice(2)
const fn = seeds[name!]
if (!fn) {
  console.error(`no seed named ${name}; have ${Object.keys(seeds).join(', ')}`)
  process.exit(2)
}
await fn(JSON.parse(json || '{}'))
process.exit(0)
