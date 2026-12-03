/**
 * The recipe's `verify:` block (#1644): what resolves, what each refusal says, and that a recipe without the
 * block keeps the hash it had before the key existed.
 */
import { describe, expect, it } from 'vitest'

import { RECIPE_PATH, acceptanceOn, resolveRecipe, verifyOf } from '../src/index.ts'

const BASE = `
version: 2
branch:
  main: develop
repo:
  submodules: true
source:
  kinds: [bug, feature]
  exclude: [blocked]
env:
  required: [DATABASE_URL, CLERK_SECRET_KEY]
  plantAt: apps/web/.env.local
steps:
  proposed:
    - name: build
      run: pnpm verify
runtime:
  agent: claude-code
`

const ENV = `
    web:
      runs-on: local
      start: node serve.js
      ready: http://127.0.0.1:{port}/
      run: ai
`

const withVerify = (block: string): string => `${BASE}verify:\n${block}`
const environments = (extra = ''): string => `  environments:\n${ENV}${extra}`

const resolve = (text: string) =>
  resolveRecipe(async (path, ref) => (`${ref}:${path}` === `develop:${RECIPE_PATH}` ? text : null), 'develop')

const refusal = (text: string): Promise<string> =>
  resolve(text).then(
    () => '',
    (e: Error) => e.message,
  )

describe('the verify block', () => {
  it('resolves, and an environment gets its inner defaults', async () => {
    const r = await resolve(withVerify(environments()))
    const web = r.recipe.verify?.environments?.web
    expect(web?.workdir).toBe('.')
    expect(web?.timeout).toBe('120s')
  })

  it('has no default inside the block: the accessor supplies scripts, example and environments', async () => {
    const r = await resolve(withVerify(environments()))
    expect(r.recipe.verify?.scripts).toBeUndefined()
    expect(r.recipe.verify?.example).toBeUndefined()
    const bare = await resolve(BASE)
    expect(bare.recipe.verify).toBeUndefined()
    expect(verifyOf(bare.recipe)).toEqual({
      scripts: 'e2e/tickets/{{issue}}.md',
      example: 'e2e/example.md',
      environments: {},
    })
    expect(verifyOf(r.recipe).scripts).toBe('e2e/tickets/{{issue}}.md')
    expect(acceptanceOn(bare.recipe)).toBe(false)
    expect(acceptanceOn(r.recipe)).toBe(true)
  })

  it('leaves the hash of a recipe without the block where it was', async () => {
    const r = await resolve(BASE)
    expect(r.recipe).not.toHaveProperty('verify')
    // `resolve.test.ts` pins one literal digest for a recipe with no `verify:`; it stays green only if absent adds nothing.
    const withBlock = await resolve(withVerify(environments()))
    expect(withBlock.configHash).not.toBe(r.configHash)
  })

  it('refuses runs-on other than local, naming 0.18', async () => {
    expect(await refusal(withVerify(environments().replace('runs-on: local', 'runs-on: docker')))).toContain(
      'only `local` until 0.18',
    )
  })

  it('refuses run other than ai, naming 0.18', async () => {
    expect(await refusal(withVerify(environments().replace('run: ai', 'run: sh')))).toContain('only `ai` until 0.18')
  })

  it('refuses a scripts path with no {{issue}}', async () => {
    expect(await refusal(withVerify('  scripts: e2e/one.md\n'))).toContain('has no {{issue}}')
  })

  describe.each(['scripts', 'example', 'workdir', 'seed'])('the %s path', (field) => {
    const block = (path: string): string => {
      if (field === 'scripts' || field === 'example') return `  ${field}: ${JSON.stringify(path)}\n`
      return environments().replace('      run: ai', `      run: ai\n      ${field}: ${JSON.stringify(path)}`)
    }
    const text = (path: string): string => withVerify(block(path.replace('X', '{{issue}}')))
    it.each([
      ['/etc/X.md', 'absolute'],
      ['../X.md', '".." segment'],
      ['e2e//X.md', 'empty segment'],
    ])('refuses %s', async (path, why) => {
      expect(await refusal(text(path))).toContain(why)
    })
  })

  it('refuses an env value that reads a LINGTAI_ variable of the conductor', async () => {
    const msg = await refusal(
      withVerify(
        environments().replace('      run: ai', '      run: ai\n      env:\n        DB: "$LINGTAI_DATABASE_URL"'),
      ),
    )
    expect(msg).toContain('LINGTAI_DATABASE_URL')
    expect(msg).toContain('one-off values')
    const braced = await refusal(
      withVerify(environments().replace('      run: ai', '      run: ai\n      env:\n        DB: "x${LINGTAI_HOME}"')),
    )
    expect(braced).toContain('LINGTAI_HOME')
  })

  it('allows an env key that starts with LINGTAI_ — a one-off value for the application', async () => {
    const r = await resolve(
      withVerify(
        environments().replace('      run: ai', '      run: ai\n      env:\n        LINGTAI_HOME: "{tmp}/home"'),
      ),
    )
    expect(r.recipe.verify?.environments?.web?.env).toEqual({ LINGTAI_HOME: '{tmp}/home' })
  })

  it('refuses a timeout that is not a duration', async () => {
    expect(
      await refusal(withVerify(environments().replace('      run: ai', '      run: ai\n      timeout: soon'))),
    ).toContain('positive duration')
  })
})
