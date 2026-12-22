import type { ProjectState } from '@lingtai/domain'
/**
 * `addProject` and the rules the board's step 2 leans on (#971): a project
 * already added is refused before anything is written, a refusal names itself,
 * a registration that fails leaves the recipe and says so, and its retry
 * registers. Fake files and ports (0060 §1) — nothing here touches a disk.
 */
import { HOME_FOLDERS } from '@lingtai/env'
import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { recipePath, ProjectFiles } from '@lingtai/project'
import { type RecipeFiles } from '@lingtai/recipe'
import {
  keptSentence,
  LINGTAI_BASE,
  refusalOf,
  reservedNameRefusal,
  type SetupForm,
  SetupWriteError,
} from '@lingtai/setup'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { addProject, exclusiveAdd, previewOf } from '../src/add-from-page.ts'

const WHO = () => ({ by: 'human:me', store: createMemoryEventStore() })
const HOME = '/home/me/.lingtai'

const FORM: SetupForm = {
  project: 'chapter-garden',
  target: { kind: 'github', owner: 'acme', repo: 'chapter-garden' },
  base: 'main',
  remote: null,
  install: 'pnpm install --frozen-lockfile',
  checks: [{ name: 'test', run: 'pnpm test' }],
  writer: 'claude-code',
  reviewer: 'none',
  discuss: '',
  signedIn: [],
  tickets: 'github',
  kinds: ['bug', 'feature'],
  heldBy: '',
  closeOnEnd: true,
  personApprovesMerge: false,
  limits: { turns: 300, wall: '2h', refusalFixes: 2, conflictResolutions: 2, newAttempts: 0 },
  turnsUnbounded: false,
  mode: 'solo',
  personal: '',
  login: null,
  sandbox: null,
}

function files(): RecipeFiles & { store: Map<string, string> } {
  const store = new Map<string, string>()
  return {
    store,
    read: async (p) => store.get(p) ?? null,
    replace: async (p, t) => {
      store.set(p, t)
    },
  }
}

/** An in-memory stand-in for the file locker: one holder per key, refused while held. */
const held = new Set<string>()
const locker = {
  tryLock: async (key: string) => {
    if (held.has(key)) return { ok: false as const, holder: null }
    held.add(key)
    return { ok: true as const, lock: { release: async () => void held.delete(key) } }
  },
}

const run = <A>(e: Effect.Effect<A, never>) => Effect.runPromise(e)
const runWith = <A>(f: ReturnType<typeof files>, e: Effect.Effect<A, never>) =>
  Effect.runPromise(e.pipe(Effect.provideService(ProjectFiles, f)))

describe('addProject (#971)', () => {
  it('refuses a project already added and writes nothing', async () => {
    const f = files()
    const out = await run(
      addProject(FORM, {
        locker,
        home: HOME,
        ...WHO(),

        projects: async () => [{ project: 'Chapter-Garden', removed: null } as ProjectState],
        register: () => Effect.void,
      }).pipe(Effect.provideService(ProjectFiles, f)),
    )
    expect(out).toEqual({ ok: false, say: expect.stringContaining('is already added') })
    expect(f.store.size).toBe(0)
  })

  it('refuses a removed project, in any case, with the removed sentence naming the archive, and writes nothing', async () => {
    const removed = { by: 'human:me', archive: 'removed/chapter-garden', seq: 9n, at: new Date('2026-12-01T10:00:00Z') }
    for (const held of ['chapter-garden', 'Chapter-Garden', 'CHAPTER-GARDEN']) {
      const f = files()
      let registered = 0
      const out = await run(
        addProject(FORM, {
          locker,
          home: HOME,
          ...WHO(),
          projects: async () => [{ project: held, owner: 'someone', removed } as ProjectState],
          register: () => Effect.sync(() => void registered++),
        }).pipe(Effect.provideService(ProjectFiles, f)),
      )
      expect(out).toEqual({ ok: false, say: expect.stringContaining('was removed on 2026-12-01 by human:me') })
      expect((out as { say: string }).say).toContain(`${HOME}/removed/chapter-garden`)
      expect((out as { say: string }).say).not.toContain('is already added')
      expect(f.store.size).toBe(0)
      expect(registered).toBe(0)
    }
  })

  it('refuses an empty base by name before any write', async () => {
    const f = files()
    const out = await run(
      addProject(
        { ...FORM, base: '' },
        { home: HOME, ...WHO(), projects: async () => [], register: () => Effect.void },
      ).pipe(Effect.provideService(ProjectFiles, f)),
    )
    expect(out).toEqual({ ok: false, say: expect.stringContaining('no base branch') })
    expect(f.store.size).toBe(0)
  })

  it('refuses GitHub tickets on a local directory', async () => {
    const out = await run(
      addProject(
        {
          ...FORM,
          target: { kind: 'local', path: '/work/x' },
          base: LINGTAI_BASE,
          remote: '/work/x',
          tickets: 'github',
        },
        { home: HOME, ...WHO(), projects: async () => [], register: () => Effect.void },
      ).pipe(Effect.provideService(ProjectFiles, files())),
    )
    expect(out).toEqual({ ok: false, say: expect.stringContaining('no owner') })
  })

  it('keeps the recipe when the registration fails, and a retry registers', async () => {
    const f = files()
    const path = recipePath(FORM.project, HOME)
    let registrations = 0
    const ports = (fail: boolean) => ({
      locker,
      home: HOME,
      ...WHO(),
      projects: async () => [] as ProjectState[],
      register: () => {
        registrations++
        return fail ? Effect.fail(new Error('the App is not installed')) : Effect.void
      },
    })

    const first = await runWith(f, addProject(FORM, ports(true)))
    expect(first).toEqual({ ok: false, say: `the App is not installed. ${keptSentence(path)}` })
    expect(f.store.has(path)).toBe(true)

    const second = await runWith(f, addProject(FORM, ports(false)))
    expect(second).toEqual({ ok: true, project: FORM.project, path })
    expect(registrations).toBe(2)
  })
})

describe('addProject under two tabs and a retry (#971)', () => {
  it('serialises two adds: the second is refused while the first runs, or after it', async () => {
    const f = files()
    const registered: ProjectState[] = []
    const ports = (marker: string) => ({
      locker,
      home: HOME,
      ...WHO(),
      projects: async () => [...registered],
      register: () =>
        Effect.promise(async () => {
          await new Promise((r) => setTimeout(r, 10))
          registered.push({ project: FORM.project, removed: null } as ProjectState)
          void marker
        }),
    })
    const [a, b] = await Promise.all([
      runWith(f, addProject(FORM, ports('a'))),
      runWith(f, addProject({ ...FORM, kinds: ['bug'] }, ports('b'))),
    ])
    expect(a.ok).toBe(true)
    expect(b.ok).toBe(false)
    expect(f.store.get(recipePath(FORM.project, HOME))).not.toContain('kinds: [bug]')
  })

  it('a retry with default answers clears what the failed attempt wrote', async () => {
    const f = files()
    const path = recipePath(FORM.project, HOME)
    const ports = (fail: boolean) => ({
      locker,
      home: HOME,
      ...WHO(),
      projects: async () => [] as ProjectState[],
      register: () => (fail ? Effect.fail(new Error('no')) : Effect.void),
    })
    const loud: SetupForm = {
      ...FORM,
      personApprovesMerge: true,
      heldBy: 'agent:hold',
      limits: { turns: 500, wall: '9h', refusalFixes: 7, conflictResolutions: 7, newAttempts: 3 },
    }
    await runWith(f, addProject(loud, ports(true)))
    expect(f.store.get(path)).toContain('agent:hold')
    await runWith(f, addProject(FORM, ports(false)))
    const text = f.store.get(path)!
    expect(text).not.toContain('agent:hold')
    expect(text).not.toContain('human:')
    expect(text).not.toMatch(/rounds: 7|newAttempts: 3|wall: 9h|turns: 500/)
  })
})

describe('exclusiveAdd refusal (#971)', () => {
  it('is a SetupWriteError, so callers never say a recipe was kept', async () => {
    const busy = { tryLock: async () => ({ ok: false as const, holder: null }) }
    const err = await Effect.runPromise(Effect.flip(exclusiveAdd('x', Effect.void, busy)))
    expect(err).toBeInstanceOf(SetupWriteError)
  })
})

describe('previewOf (#971)', () => {
  it('is the text applySetup would write, and writes nothing', async () => {
    const f = files()
    const out = await run(previewOf(FORM, { home: HOME }).pipe(Effect.provideService(ProjectFiles, f)))
    expect(out).toEqual({ text: expect.stringContaining('agent: claude-code'), notes: [] })
    expect(f.store.size).toBe(0)
  })
})

describe('a check whose command carries ":" (#971)', () => {
  it('is written under a name the recipe accepts', async () => {
    const out = await run(
      previewOf(
        {
          ...FORM,
          checks: [
            { name: 'lint:check', run: 'pnpm lint:check' },
            { name: 'pnpm lint:check', run: 'pnpm lint:check' },
          ],
        },
        { home: HOME },
      ).pipe(Effect.provideService(ProjectFiles, files())),
    )
    expect(out).toEqual({ text: expect.stringContaining('lint-check'), notes: [] })
  })
})

describe('two checks whose names collide once ":" is replaced (#971)', () => {
  it('get distinct action names', async () => {
    const out = await run(
      previewOf(
        {
          ...FORM,
          checks: [
            { name: 'lint:check', run: 'pnpm lint:check' },
            { name: 'lint-check', run: 'pnpm lint-check' },
          ],
        },
        { home: HOME },
      ).pipe(Effect.provideService(ProjectFiles, files())),
    )
    expect(out).toEqual({ text: expect.stringContaining('lint-check-2'), notes: [] })
  })
})

describe('a team project (#1325)', () => {
  const TEAM: SetupForm = { ...FORM, mode: 'team', personal: 'steven-zhc/mac', login: 'steven-zhc' }
  const ports = (makePersonal: NonNullable<Parameters<typeof addProject>[1]['makePersonal']>, log: string[] = []) => ({
    locker,
    home: HOME,
    ...WHO(),
    projects: async () => [] as ProjectState[],
    register: () => {
      log.push('register')
      return Effect.void
    },
    makePersonal,
  })

  it('makes an absent branch before the recipe is written, and writes mode, branch and login', async () => {
    const f = files()
    const log: string[] = []
    const out = await runWith(
      f,
      addProject(
        TEAM,
        ports((form) => {
          log.push(`make ${form.personal} written=${f.store.size}`)
          return Effect.succeed('made' as const)
        }, log),
      ),
    )
    expect(out).toMatchObject({ ok: true })
    expect(log).toEqual(['make steven-zhc/mac written=0', 'register'])
    const text = f.store.get(recipePath(TEAM.project, HOME)) ?? ''
    expect(text).toContain('mode: team')
    expect(text).toContain('personal: steven-zhc/mac')
    expect(text).toContain('login: steven-zhc')
  })

  it('a failed create writes no recipe and registers nothing', async () => {
    const f = files()
    const log: string[] = []
    const out = await runWith(
      f,
      addProject(
        TEAM,
        ports(() => Effect.fail(new Error('403 forbidden')), log),
      ),
    )
    expect(out).toEqual({ ok: false, say: '403 forbidden' })
    expect(f.store.size).toBe(0)
    expect(log).toEqual([])
  })

  it('uses a branch that exists as it is', async () => {
    const f = files()
    const out = await runWith(
      f,
      addProject(
        TEAM,
        ports(() => Effect.succeed('exists' as const)),
      ),
    )
    expect(out).toMatchObject({ ok: true })
    expect(f.store.size).toBe(1)
  })

  it('a solo project never asks for a branch', async () => {
    const f = files()
    let asked = 0
    await runWith(
      f,
      addProject(
        FORM,
        ports(() => {
          asked++
          return Effect.succeed('made' as const)
        }),
      ),
    )
    expect(asked).toBe(0)
  })
})

describe('a project named after a folder of the home (#1929)', () => {
  it.each(Object.keys(HOME_FOLDERS))(
    "%s is refused in any case, with the CLI's sentence, and nothing is written",
    async (name) => {
      for (const spelled of [name, name.toUpperCase(), name.charAt(0).toUpperCase() + name.slice(1)]) {
        const form = { ...FORM, project: spelled, target: { kind: 'github' as const, owner: 'acme', repo: spelled } }
        const sentence = reservedNameRefusal(spelled)
        expect(sentence).toContain(`${name} is a folder of the Lingtai home`)
        expect(refusalOf(form)).toBe(sentence)
        const f = files()
        expect(await run(previewOf(form, { home: HOME }).pipe(Effect.provideService(ProjectFiles, f)))).toEqual({
          refused: sentence,
        })
        const out = await run(
          addProject(form, { home: HOME, ...WHO(), projects: async () => [], register: () => Effect.void }).pipe(
            Effect.provideService(ProjectFiles, f),
          ),
        )
        expect(out).toEqual({ ok: false, say: sentence })
        expect(f.store.size).toBe(0)
      }
    },
  )

  it('env-tools is not refused for its name', async () => {
    expect(refusalOf({ ...FORM, project: 'env-tools' })).toBeNull()
  })
})
