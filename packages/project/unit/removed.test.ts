/**
 * `ProjectRemoved` (ADR 0128 §9, #1930): a removed project is on no list, and `registerProject` and `changeRecipe` —
 * the floor under every add path — refuse its name before they write or append anything.
 */
import { emptyProject, isPending, isRegistered, projectStream, reduceProject } from '@lingtai/domain'
import type { Log } from '@lingtai/event-store'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { type RecipeFiles } from '@lingtai/recipe'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import {
  ProjectFiles,
  changeRecipe,
  loadAllProjectsEffect,
  loadProjectsEffect,
  recipePath,
  registerProject,
  removedSentence,
} from '../src/index.ts'

const HOME = '/home/me/.lingtai'
const configured = (project: string) => ({
  type: 'ProjectConfigured' as const,
  actor: 'conductor' as const,
  data: { project, owner: 'o', base: 'main', configHash: 'h', fromSha: 's' },
})
const removal = (project: string) => ({
  type: 'ProjectRemoved' as const,
  actor: 'human:me',
  data: { project, by: 'human:me', archive: `removed/${project}` },
})

async function storeWith(...projects: { name: string; removed: boolean }[]) {
  const store = createMemoryEventStore()
  for (const p of projects) {
    await store.append(projectStream(p.name), 0, [configured(p.name)])
    if (p.removed) await store.append(projectStream(p.name), 1, [removal(p.name)])
  }
  const log = {
    store,
    queries: { projectStreams: async () => projects.map((p) => projectStream(p.name)) },
  } as unknown as Log
  return { store, log }
}

describe('a removed project', () => {
  it('reduces as removed: neither registered nor pending, with the event`s seq and time', async () => {
    const { store } = await storeWith({ name: 'foo', removed: true })
    const events = await store.read(projectStream('foo'))
    const event = events.find((e) => e.type === 'ProjectRemoved')!
    const state = reduceProject(events)
    expect(state.removed).toEqual({ by: 'human:me', archive: 'removed/foo', seq: event.seq, at: event.at })
    expect(isRegistered(state)).toBe(false)
    expect(isPending(state)).toBe(false)
  })

  it('a project with no ProjectRemoved is registered as before', async () => {
    const { store } = await storeWith({ name: 'foo', removed: false })
    const state = reduceProject(await store.read(projectStream('foo')))
    expect(state.removed).toBeNull()
    expect(isRegistered(state)).toBe(true)
    expect(isPending(state)).toBe(false)
    expect(emptyProject.removed).toBeNull()
  })

  it('leaves loadProjectsEffect, and stays on loadAllProjectsEffect with removed set', async () => {
    const { log } = await storeWith({ name: 'foo', removed: true })
    expect((await Effect.runPromise(loadProjectsEffect(log))).map((p) => p.project)).toEqual([])
    const all = await Effect.runPromise(loadAllProjectsEffect(log))
    expect(all.map((p) => p.project)).toEqual(['foo'])
    expect(all[0]!.removed).not.toBeNull()
  })

  it('removing foo leaves foo-bar listed', async () => {
    const { log } = await storeWith({ name: 'foo', removed: true }, { name: 'foo-bar', removed: false })
    expect((await Effect.runPromise(loadProjectsEffect(log))).map((p) => p.project)).toEqual(['foo-bar'])
  })

  it('registerProject answers removed, even for another owner, and appends nothing', async () => {
    const { store } = await storeWith({ name: 'foo', removed: true })
    for (const owner of ['o', 'someone-else', null]) {
      const answer = await Effect.runPromise(
        registerProject('foo', { project: 'foo', owner, base: 'main', configHash: 'h2', fromSha: 's2' }, { store }),
      )
      expect(answer.kind).toBe('removed')
    }
    expect(await store.head(projectStream('foo'))).toBe(2)
  })

  it('removedSentence names the project, the date, who, and the archive under the home', async () => {
    const { store } = await storeWith({ name: 'foo', removed: true })
    const events = await store.read(projectStream('foo'))
    const event = events.find((e) => e.type === 'ProjectRemoved')!
    const state = reduceProject(events)
    const sentence = removedSentence('foo', state.removed!, HOME)
    expect(sentence).toContain('foo was removed on ')
    expect(sentence).toContain(event.at.toISOString().slice(0, 10))
    expect(sentence).toContain('human:me')
    expect(sentence).toContain(`${HOME}/removed/foo`)
    expect(sentence).toContain('choose another name')
  })

  it('changeRecipe refuses and writes no file, in any case of the name`s files port', async () => {
    const { store } = await storeWith({ name: 'foo', removed: true })
    const writes: string[] = []
    const files: RecipeFiles = {
      read: async () => null,
      replace: async (p) => {
        writes.push(p)
      },
    }
    const result = await Effect.runPromise(
      changeRecipe('foo', { changes: [] }, { by: 'human:me', store, home: HOME }).pipe(
        Effect.provideService(ProjectFiles, files),
      ),
    )
    expect(result).toMatchObject({ ok: false, reason: 'removed' })
    expect((result as { message: string }).message).toContain(`${HOME}/removed/foo`)
    expect(writes).toEqual([])
    expect(recipePath('foo', HOME)).not.toBe('')
    expect(await store.head(projectStream('foo'))).toBe(2)
  })
})
