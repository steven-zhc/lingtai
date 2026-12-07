/** The seeds against the memory store: the history a seed states is one the record functions can reach. */
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { listPrs, readDraft } from '@lingtai/project'
import { parseSeedMd } from '@lingtai/verify'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { argsOf, projectArgs } from '../seeds/lib/args.ts'
import { projectNamed } from '../seeds/lib/main.ts'
import { homeOf, prHistory, project } from '../seeds/lib/seeds.ts'

const recipes: string[] = []
const run = (name: string, args: unknown) => {
  const store = createMemoryEventStore()
  const env = { store, recipe: (p: string) => Effect.sync(() => void recipes.push(p)) }
  const seed = name === 'project' ? project : prHistory
  return { store, done: Effect.runPromise(seed(args as never, env)) }
}

describe('prHistory', () => {
  it('reads PR 1 merged, PR 2 closed, and PR 2 ticket handed back to the draft', async () => {
    const { store, done } = run('prHistory', { project: 'demo', merged: [1], closed: [2] })
    await done
    const prs = await Effect.runPromise(listPrs('demo', store))
    expect(prs.map((p) => [p.n, p.status])).toEqual([
      [1, 'merged'],
      [2, 'closed'],
      [3, 'draft'],
    ])
    const draft = await Effect.runPromise(readDraft('demo', store))
    expect(draft.map((t) => t.ticket)).toEqual(['102'])
    expect(recipes).toContain('demo')
  })

  it('keeps every ticket a closed PR handed back when a later PR is closed', async () => {
    const { store, done } = run('prHistory', { project: 'demo', closed: [1, 2] })
    await done
    const draft = await Effect.runPromise(readDraft('demo', store))
    expect(draft.map((t) => t.ticket).sort()).toEqual(['101', '102'])
  })

  it('accepts a closed PR whose tickets a later merged PR took', async () => {
    const { store, done } = run('prHistory', { project: 'demo', closed: [1], merged: [2] })
    await done
    const draft = await Effect.runPromise(readDraft('demo', store))
    expect(draft.map((t) => t.ticket)).toEqual([])
  })

  it('fails by name when a record function refuses', async () => {
    const { done } = run('prHistory', { project: 'twice', merged: [1, 1] })
    await expect(done).rejects.toThrow(/prHistory/)
  })
})

describe('the entry', () => {
  it('refuses to run without LINGTAI_HOME', () => {
    expect(homeOf({})).toEqual({ refused: expect.stringContaining('LINGTAI_HOME is not set') })
    expect(homeOf({ LINGTAI_HOME: '' })).toHaveProperty('refused')
    expect(homeOf({ LINGTAI_HOME: '/t/home' })).toBe('/t/home')
  })

  it('has a SEED.md the reader accepts in each seed directory, listed in example.md', async () => {
    const { readdirSync, readFileSync, existsSync } = await import('node:fs')
    const root = new URL('../seeds/', import.meta.url)
    const example = readFileSync(new URL('../example.md', import.meta.url), 'utf8')
    const dirs = readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && existsSync(new URL(`${d.name}/SEED.md`, root)))
      .map((d) => d.name)
    expect(dirs.sort()).toEqual(['pr-history', 'project'])
    for (const name of dirs) {
      const seed = parseSeedMd(`/seeds/${name}`, readFileSync(new URL(`${name}/SEED.md`, root), 'utf8'))
      expect(seed).not.toHaveProperty('reason')
      expect((seed as { taken: { kind: string } | null }).taken?.kind).toBe('if')
      expect(example).toContain(`- \`${name}\``)
    }
  })
})

describe('argsOf', () => {
  it('reads the fields the JSON carried', () => {
    expect(argsOf(['--project', 'demo', '--merged', '1', '--closed', '2', '--closed', '4'])).toEqual({
      project: 'demo',
      merged: [1],
      closed: [2, 4],
    })
    expect(projectArgs(['--project', 'demo'])).toEqual({ project: 'demo' })
  })

  it('refuses an unknown flag, a bad number and a missing project by name', () => {
    expect(argsOf(['--project', 'demo', '--nope', '1'])).toHaveProperty('refused')
    expect(argsOf(['--project', 'demo', '--merged', 'x'])).toEqual({ refused: expect.stringContaining('--merged') })
    expect(argsOf(['--project', 'demo', '--closed', '0'])).toHaveProperty('refused')
    expect(argsOf(['--merged', '1'])).toEqual({ refused: expect.stringContaining('--project') })
  })
})

describe('projectNamed', () => {
  it('attributes an invocation to the project parseArgs would use: the last one', () => {
    expect(projectNamed(['--project', 'alpha', '--project', 'beta', '--unknown', '1'])).toBe('beta')
    expect(projectNamed(['--project=alpha', '--project', 'beta'])).toBe('beta')
    expect(projectNamed(['--project', 'alpha', '--project=beta'])).toBe('beta')
    expect(projectNamed(['--merged', '1'])).toBeNull()
  })
})
