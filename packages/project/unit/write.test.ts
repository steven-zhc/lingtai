import { createMemoryEventStore } from '@lingtai/event-store/memory'
import { type RecipeFiles, RecipeInvalidError, resolveSource } from '@lingtai/recipe'
/**
 * `setRecipe` and `readRecipeKey` (#395): the writer around `editRecipe`
 * (#162). No filesystem — the file seam is a `Map`.
 */
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { ProjectFiles, recipePath, recipeValue } from '../src/index.ts'
import { seedRecipe } from '../test/seed-recipe.ts'

const HOME = '/home/me/.lingtai'

/** A comment above a top-level key, a trailing comment, a comment inside
 * `steps`, a block scalar `prompt:`, and `source.backoff`, which no test here
 * touches. */
const FIXTURE = `version: 2
# the repo this governs
branch:
  main: main
source:
  kinds: [bug]  # priority order
  # how long a backoff waits
  backoff: 2h
env:
  plantAt: .env.local
steps:
  design:
    # the architect reads the ticket before anything else runs
    - name: architect
      agent: claude-code
      prompt: |
        Read the ticket.
        Say what you plan to build.
  build:
    - name: test
      run: pnpm test
`

interface RecordingFiles extends RecipeFiles {
  replaced: { path: string; text: string }[]
}

function mapFiles(initial: Record<string, string> = {}): RecordingFiles {
  const store = new Map(Object.entries(initial))
  const replaced: { path: string; text: string }[] = []
  return {
    replaced,
    read: async (path) => store.get(path) ?? null,
    replace: async (path, text) => {
      replaced.push({ path, text })
      store.set(path, text)
    },
  }
}

const PATH = recipePath('app', HOME)

describe('setRecipe', () => {
  it('keeps every comment and every other key, byte for byte, setting steps.build on a recipe with comments', async () => {
    const files = mapFiles({ [PATH]: FIXTURE })
    const result = await Effect.runPromise(
      seedRecipe('app', [{ path: ['steps', 'build'], value: [{ name: 'lint', run: 'pnpm lint' }] }], {
        home: HOME,
        files,
      }),
    )

    const expected = `version: 2
# the repo this governs
branch:
  main: main
source:
  kinds: [bug]  # priority order
  # how long a backoff waits
  backoff: 2h
env:
  plantAt: .env.local
steps:
  design:
    # the architect reads the ticket before anything else runs
    - name: architect
      agent: claude-code
      prompt: |
        Read the ticket.
        Say what you plan to build.
  build:
    - name: lint
      run: pnpm lint
`
    expect(result).toEqual({ path: PATH, text: expected, written: true })
    expect(files.replaced).toEqual([{ path: PATH, text: expected }])
  })

  it('creates an absent file with only the keys set, and it resolves', async () => {
    const files = mapFiles()
    const changes = [
      { path: ['branch', 'main'], value: 'main' },
      { path: ['source', 'kinds'], value: ['bug'] },
      { path: ['env', 'plantAt'], value: '.env.local' },
      { path: ['steps', 'build'], value: [{ name: 'test', run: 'pnpm test' }] },
    ]
    const result = await Effect.runPromise(seedRecipe('app', changes, { home: HOME, files }))

    expect(result.written).toBe(true)
    expect(result.text).toContain('version: 2')
    expect(result.text).not.toMatch(/discuss:/)
    expect(result.text).not.toMatch(/exclude:/)
    expect(result.text).not.toMatch(/backoff:/)
    expect(files.replaced).toEqual([{ path: PATH, text: result.text }])

    const resolved = resolveSource(result.text, 'main', PATH)
    expect(resolved.recipe.branch.main).toBe('main')
    expect(resolved.recipe.source.kinds).toEqual(['bug'])
    expect(resolved.recipe.env.plantAt).toBe('.env.local')
  })

  it('refuses a write the resolver would refuse, and leaves the file unchanged', async () => {
    const absent = mapFiles()
    await expect(
      Effect.runPromise(
        seedRecipe('app', [{ path: ['steps', 'build'], value: [{ name: 't', run: 'x' }] }], {
          home: HOME,
          files: absent,
        }),
      ),
    ).rejects.toThrow(RecipeInvalidError)
    expect(absent.replaced).toEqual([])

    const misspelled = mapFiles({ [PATH]: FIXTURE })
    await expect(
      Effect.runPromise(seedRecipe('app', [{ path: ['steps', 'merg'], value: [] }], { home: HOME, files: misspelled })),
    ).rejects.toThrow(RecipeInvalidError)
    expect(misspelled.replaced).toEqual([])

    const emptied = mapFiles({ [PATH]: FIXTURE })
    await expect(
      Effect.runPromise(seedRecipe('app', [{ path: ['source', 'kinds'], value: [] }], { home: HOME, files: emptied })),
    ).rejects.toThrow(RecipeInvalidError)
    expect(emptied.replaced).toEqual([])

    // The three cases above are all refused by `editRecipe`'s own `Recipe.parse`
    // before `resolveSource` ever runs: a missing `repo`/`source`/`env`, `steps`
    // being a `z.strictObject`, and `source.kinds`'s own `.min(1)`. None of them
    // exercises the resolver's distinctive check — an unknown *top-level* key,
    // which `Recipe` (a plain `z.object`) would otherwise silently drop and only
    // `resolveSource`'s `unknownKeys` (resolve.ts) refuses by name.
    const mistyped = mapFiles({ [PATH]: FIXTURE })
    await expect(
      Effect.runPromise(
        seedRecipe('app', [{ path: ['reciep', 'base'], value: 'main' }], { home: HOME, files: mistyped }),
      ),
    ).rejects.toThrow(/reciep: a recipe has no such key/)
    expect(mistyped.replaced).toEqual([])
  })

  it('widens a narrow steps.* write to the whole block when the file inherits the rest from a preset', async () => {
    const PRESET_FIXTURE = `version: 2
extends: pnpm-workspace
branch:
  main: main
source:
  kinds: [bug]
env:
  plantAt: .env.local
`
    const files = mapFiles({ [PATH]: PRESET_FIXTURE })
    const result = await Effect.runPromise(
      seedRecipe('app', [{ path: ['steps', 'build'], value: [{ name: 'test', run: 'pnpm test' }] }], {
        home: HOME,
        files,
      }),
    )

    expect(result.written).toBe(true)
    const resolved = resolveSource(result.text, 'main', PATH)
    // The preset's install still runs, and the preset's own gate is gone only
    // because this change named `build` — not because writing `build` erased
    // every other step the preset supplied (#395's write.ts:117 finding).
    expect(resolved.recipe.steps.prepared).toEqual([
      { name: 'install', run: 'pnpm install --frozen-lockfile', timeout: '10m', env: [] },
    ])
    expect(resolved.recipe.steps.proposed).toEqual([])
    expect(resolved.recipe.steps.build).toEqual([{ name: 'test', run: 'pnpm test', timeout: '15m', env: [] }])
  })

  it('widens a narrow steps.* write even when this same call is what makes the file resolve at all', async () => {
    // The stub `extends: pnpm-workspace` but has not answered `source.kinds` or
    // `env.plantAt` yet, so it does not resolve on its own. A single setRecipe
    // call supplies both missing answers *and* `steps.build` together — the
    // scenario `widenStepsIfNeeded`'s old `resolveSource(existing, …)` got
    // wrong: resolving the raw file throws, and the catch used to hand the
    // narrow (preset-losing) change straight through.
    const STUB = `version: 2
extends: pnpm-workspace
branch:
  main: main
`
    const files = mapFiles({ [PATH]: STUB })
    const result = await Effect.runPromise(
      seedRecipe(
        'app',
        [
          { path: ['source', 'kinds'], value: ['bug'] },
          { path: ['env', 'plantAt'], value: '.env.local' },
          { path: ['steps', 'build'], value: [{ name: 'test', run: 'pnpm test' }] },
        ],
        { home: HOME, files },
      ),
    )

    expect(result.written).toBe(true)
    const resolved = resolveSource(result.text, 'main', PATH)
    expect(resolved.recipe.steps.prepared).toEqual([
      { name: 'install', run: 'pnpm install --frozen-lockfile', timeout: '10m', env: [] },
    ])
    expect(resolved.recipe.steps.proposed).toEqual([])
    expect(resolved.recipe.steps.build).toEqual([{ name: 'test', run: 'pnpm test', timeout: '15m', env: [] }])
    // Only the steps the preset actually supplied and the one this change
    // named are pinned — a step neither touches (`claim`, `admit`, …) is left
    // out rather than written as an explicit empty default (#395's
    // write.ts:139 finding).
    expect(result.text).not.toMatch(/claim:/)
    expect(result.text).not.toMatch(/admit:/)
  })

  it('widens a narrow steps.* write on a file created from scratch in the same call that names the preset', async () => {
    // No file at all: the #396–#399 onboarding flow collects every first-run
    // answer — `extends`, `repo.base`, `source.kinds`, `env.plantAt` and the
    // build command typed — into one `setRecipe` call, per tickets/395/design.md.
    // `existing` is null, which used to skip widening outright and silently
    // drop the preset's install and gate from the very first file written
    // (#395's write.ts:164 finding).
    const files = mapFiles()
    const result = await Effect.runPromise(
      seedRecipe(
        'app',
        [
          { path: ['extends'], value: 'pnpm-workspace' },
          { path: ['branch', 'main'], value: 'main' },
          { path: ['source', 'kinds'], value: ['bug'] },
          { path: ['env', 'plantAt'], value: '.env.local' },
          { path: ['steps', 'build'], value: [{ name: 'test', run: 'pnpm test' }] },
        ],
        { home: HOME, files },
      ),
    )

    expect(result.written).toBe(true)
    const resolved = resolveSource(result.text, 'main', PATH)
    expect(resolved.recipe.steps.prepared).toEqual([
      { name: 'install', run: 'pnpm install --frozen-lockfile', timeout: '10m', env: [] },
    ])
    expect(resolved.recipe.steps.proposed).toEqual([])
    expect(resolved.recipe.steps.build).toEqual([{ name: 'test', run: 'pnpm test', timeout: '15m', env: [] }])
  })

  it('is a no-op when a change sets the value the file already has', async () => {
    const files = mapFiles({ [PATH]: FIXTURE })
    const result = await Effect.runPromise(
      seedRecipe('app', [{ path: ['source', 'backoff'], value: '2h' }], { home: HOME, files }),
    )

    expect(result).toEqual({ path: PATH, text: FIXTURE, written: false })
    expect(files.replaced).toEqual([])
  })
})

describe('recipeValue', () => {
  it('returns the current value for a written key', async () => {
    const files = mapFiles({ [PATH]: FIXTURE })
    expect(
      await Effect.runPromise(
        recipeValue('app', ['source', 'kinds'], { home: HOME, store: createMemoryEventStore() }).pipe(
          Effect.provideService(ProjectFiles, files),
        ),
      ),
    ).toEqual(['bug'])
  })

  it('returns null for an unwritten key, and null for an absent file', async () => {
    const files = mapFiles({ [PATH]: FIXTURE })
    expect(
      await Effect.runPromise(
        recipeValue('app', ['runtime', 'agent'], { home: HOME, store: createMemoryEventStore() }).pipe(
          Effect.provideService(ProjectFiles, files),
        ),
      ),
    ).toBeNull()
    expect(
      await Effect.runPromise(
        recipeValue('app', ['source', 'kinds'], { home: HOME, store: createMemoryEventStore() }).pipe(
          Effect.provideService(ProjectFiles, mapFiles()),
        ),
      ),
    ).toBeNull()
  })
})

describe('setRecipe orders a created recipe`s steps (#978)', () => {
  const run = [{ name: 'x', run: 'true' }]
  const SAID = { 'steps.prepared': 'first', 'steps.build': 'third' }
  const keysUnderSteps = (text: string): string[] =>
    [...text.matchAll(/^ {2}([a-z]+):/gm)].map((m) => m[1]!).filter((k) => k !== 'plantAt' && k !== 'agent')

  it('writes the keys in the order the loop reaches them, each comment above its own key', async () => {
    const files = mapFiles()
    const changes = [
      { path: ['branch', 'main'], value: 'main' },
      { path: ['env', 'plantAt'], value: '.env.local' },
      { path: ['source', 'kinds'], value: ['bug'] },
      { path: ['steps', 'build'], value: run },
      { path: ['steps', 'prepared'], value: run },
    ]
    const { text } = await Effect.runPromise(seedRecipe('app', changes, { home: HOME, files, said: SAID }))
    const steps = text.slice(text.indexOf('steps:'))
    expect(steps.indexOf('prepared:')).toBeLessThan(steps.indexOf('build:'))
    expect(text).toMatch(/# first\n {2}prepared:/)
    expect(text).toMatch(/# third\n {2}build:/)
    expect(keysUnderSteps(text)).toContain('prepared')
  })

  it('leaves the order of a file that already exists', async () => {
    const existing =
      'version: 2\nbranch:\n  main: main\nenv:\n  plantAt: .env.local\nsource:\n  kinds: [bug]\nsteps:\n  build:\n    - name: x\n      run: "true"\n'
    const files = mapFiles({ [PATH]: existing })
    const { text } = await Effect.runPromise(
      seedRecipe('app', [{ path: ['steps', 'prepared'], value: run }], { home: HOME, files }),
    )
    expect(text.indexOf('build:')).toBeLessThan(text.indexOf('prepared:'))
  })
})
