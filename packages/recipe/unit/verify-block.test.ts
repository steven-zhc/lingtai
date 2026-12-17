/**
 * The recipe's `verify:` block (#1644): what resolves, what each refusal says, and that a recipe without the
 * block keeps the hash it had before the key existed.
 */
import { describe, expect, it } from 'vitest'

import {
  RECIPE_PATH,
  RecordedVerifyBlock,
  VerifyBlock,
  acceptanceOn,
  withoutRetiredKeys,
  resolveRecipe,
  verifyOf,
} from '../src/index.ts'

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
      ports:
        web: free
      ready: http://127.0.0.1:{port:web}/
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

  it('has no default inside the block: the accessor supplies example and environments', async () => {
    const r = await resolve(withVerify(environments()))
    expect(r.recipe.verify?.example).toBeUndefined()
    const bare = await resolve(BASE)
    expect(bare.recipe.verify).toBeUndefined()
    expect(verifyOf(bare.recipe)).toEqual({
      example: 'e2e/example.md',
      seeds: 'e2e/seeds',
      seedModel: 'claude-haiku-5-5',
      checkModel: 'haiku',
      environments: {},
    })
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

  it('refuses verify.cases by name, pointing at ticket:', async () => {
    const said = await refusal(withVerify('  cases: old/cases/{{issue}}.md\n'))
    expect(said).toContain('verify.cases')
    expect(said).toContain('`ticket:`')
  })

  describe.each(['example', 'seeds', 'workdir'])('the %s path', (field) => {
    const block = (path: string): string => {
      if (field === 'example' || field === 'seeds') return `  ${field}: ${JSON.stringify(path)}\n`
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

  it('refuses an env key that starts with LINGTAI_, by name (0127 §15)', async () => {
    const msg = await refusal(
      withVerify(
        environments().replace('      run: ai', '      run: ai\n      env:\n        LINGTAI_HOME: "{run:dir}/home"'),
      ),
    )
    expect(msg).toContain('env.LINGTAI_HOME')
    expect(msg).toContain("one of Lingtai's own names")
  })

  it('resolves a `verify:` action under `sandbox.required: true`: only agents run inside the sandbox (0127 §13)', async () => {
    const text = withVerify(environments())
      .replace('steps:\n  proposed:', 'steps:\n  build:\n    - name: cases\n      verify: web\n  proposed:')
      .replace('runtime:', 'sandbox:\n  enabled: true\n  required: true\nruntime:')
    const r = await resolve(text)
    expect(r.recipe.steps.build.map((a) => a.name)).toContain('cases')
    expect(r.recipe.sandbox).toMatchObject({ enabled: true, required: true })
  })

  it('refuses a timeout that is not a duration', async () => {
    expect(
      await refusal(withVerify(environments().replace('      run: ai', '      run: ai\n      timeout: soon'))),
    ).toContain('positive duration')
  })
})

describe('ports, ready, open and the placeholders (#1695)', () => {
  const withEnv = (lines: string): string =>
    withVerify(
      `  environments:\n    web:\n      runs-on: local\n      start: node serve.js\n      run: ai\n` +
        (lines.includes('ready') ? '' : '      ready: http://127.0.0.1:1/\n') +
        `${lines}\n`,
    )
  it('resolves ports, a list ready and open', async () => {
    const text = withVerify(
      `  environments:\n    web:\n      runs-on: local\n      start: node serve.js\n      ports:\n        web: free\n        api: 8080/tcp\n` +
        `      ready:\n        - http://127.0.0.1:{port:web}/\n        - http://127.0.0.1:{port:api}/\n` +
        `      open: http://127.0.0.1:{port:web}/app\n      run: ai\n`,
    )
    const r = await resolve(text)
    const web = r.recipe.verify?.environments?.web
    expect(web?.ports).toEqual({ web: 'free', api: '8080/tcp' })
    expect(web?.ready).toHaveLength(2)
    expect(web?.open).toBe('http://127.0.0.1:{port:web}/app')
  })
  it.each([
    ['{tmp}', '      env:\n        A: "{tmp}/x"', '{tmp} is retired'],
    ['a bare {port}', '      env:\n        A: "{port}"', 'bare {port}'],
    ['{run:other}', '      env:\n        A: "{run:other}"', 'only run placeholder'],
    ['an undeclared port', '      env:\n        A: "{port:api}"', 'does not declare'],
    ['an auto port', '      ports:\n        api: auto', 'ports.api'],
    ['a low port', '      ports:\n        api: 80', 'outside 1024'],
    ['an empty port', '      ports:\n        api: ""', 'ports.api'],
    ['a retired {tmp} in open', '      open: "http://x/{tmp}"', 'open: {tmp}'],
    ['an undeclared port in reset', '      reset: "dropdb a_{port:api}"', 'reset: '],
    ['an undeclared port in clean', '      clean: "dropdb a_{port:api}"', 'clean: '],
    ['a retired {tmp} in clean', '      clean: "rm {tmp}/x"', 'clean: {tmp} is retired'],
  ])('refuses %s', async (_name, lines, said) => {
    expect(await refusal(withEnv(lines))).toContain(said)
  })
  it('reset and clean resolve as optional strings, with {run:dir} and a declared {port:<name>}', async () => {
    const lines =
      '      ports:\n        db: free\n      reset: "psql -p {port:db} -f {run:dir}/reset.sql"\n      clean: "dropdb -p {port:db} x"'
    const r = await resolve(withEnv(lines))
    const web = r.recipe.verify?.environments?.['web']
    expect(web?.reset).toBe('psql -p {port:db} -f {run:dir}/reset.sql')
    expect(web?.clean).toBe('dropdb -p {port:db} x')
    expect((await resolve(withEnv(''))).recipe.verify?.environments?.['web']?.reset).toBeUndefined()
  })
  it('refuses {tmp} in a list ready, naming ready', async () => {
    expect(await refusal(withEnv('      ready:\n        - "http://x/{tmp}"'))).toContain('{tmp} is retired')
  })
  it('verify.seeds resolves without a default in the block, and the accessor says e2e/seeds', async () => {
    const r = await resolve(withVerify('  seeds: e2e/data\n'))
    expect(r.recipe.verify?.seeds).toBe('e2e/data')
    expect(verifyOf(r.recipe).seeds).toBe('e2e/data')
    expect((await resolve(withVerify(environments()))).recipe.verify?.seeds).toBeUndefined()
    expect(verifyOf((await resolve(withVerify(environments()))).recipe).seeds).toBe('e2e/seeds')
  })
  it('verify.seedModel resolves, and the accessor says claude-haiku-5-5 when the block does not', async () => {
    const r = await resolve(withVerify('  seedModel: claude-sonnet-5-5\n'))
    expect(r.recipe.verify?.seedModel).toBe('claude-sonnet-5-5')
    expect(verifyOf(r.recipe).seedModel).toBe('claude-sonnet-5-5')
    const bare = await resolve(withVerify(environments()))
    expect(bare.recipe.verify?.seedModel).toBeUndefined()
    expect(verifyOf(bare.recipe).seedModel).toBe('claude-haiku-5-5')
  })
  it('passes any checkModel string through, whatever runtime it is for, and refuses an empty one', () => {
    for (const ok of ['haiku', 'gpt-5-mini', 'o4-mini']) {
      expect(VerifyBlock.safeParse({ checkModel: ok }).success, ok).toBe(true)
    }
    for (const bad of ['', 'two words']) {
      expect(VerifyBlock.safeParse({ checkModel: bad }).success, bad).toBe(false)
    }
  })
  it('refuses a seedModel that is empty or has whitespace in it', () => {
    for (const bad of ['', 'claude haiku', ' x']) {
      expect(VerifyBlock.safeParse({ seedModel: bad }).success).toBe(false)
    }
    expect(RecordedVerifyBlock.safeParse({ seedModel: 'claude-haiku-5-5' }).success).toBe(true)
  })
  it('refuses a seedModel the claude-code runtime does not know, at resolve, naming it', async () => {
    for (const bad of ['claude-hiaku-5-5', 'haiku-5-5', 'gpt-4o', 'claude-haiku', 'claude-haiku-5-5x']) {
      expect(VerifyBlock.safeParse({ seedModel: bad }).success, bad).toBe(false)
    }
    const said = await refusal(withVerify('  seedModel: claude-hiaku-5-5\n'))
    expect(said).toContain('verify.seedModel')
    expect(said).toContain('claude-hiaku-5-5')
    for (const good of [
      'claude-haiku-5-5',
      'claude-sonnet-5-5',
      'claude-opus-5',
      'claude-haiku-4-5-20251001',
      'haiku',
      'sonnet[1m]',
    ]) {
      expect(VerifyBlock.safeParse({ seedModel: good }).success, good).toBe(true)
    }
  })
  it('refuses seed: in an environment by name, pointing at verify.seeds and SEED.md', async () => {
    const said = await refusal(
      withVerify(environments().replace('      run: ai', '      run: ai\n      seed: e2e/env/seed/index.ts')),
    )
    expect(said).toContain('verify.environments.web.seed')
    expect(said).toContain('verify.seeds')
    expect(said).toContain('SEED.md')
  })
  it('RecordedVerifyBlock reads what VerifyBlock refuses, so an attempt begun before stays readable', () => {
    const old = {
      environments: {
        web: { 'runs-on': 'local', start: 's', ready: 'http://x:{port}/', run: 'ai', env: { A: '{tmp}/h' } },
      },
    }
    expect(VerifyBlock.safeParse(old).success).toBe(false)
    expect(RecordedVerifyBlock.safeParse(old).success).toBe(true)
  })
})

describe('the retired verify.scripts', () => {
  it('is refused at resolve, naming the ticket folder', async () => {
    const said = await refusal(withVerify('  scripts: e2e/tickets/{{issue}}.md\n'))
    expect(said).toContain('verify.scripts')
    expect(said).toContain('`ticket:`')
  })
})

describe('withoutRetiredKeys', () => {
  it('strips an environment seed, so an attempt recorded with one stays readable', () => {
    const recorded = {
      environments: {
        web: { 'runs-on': 'local', start: 's', ready: 'http://x/', run: 'ai', seed: 'e2e/env/seed/index.ts' },
      },
    }
    expect(VerifyBlock.safeParse(recorded).success).toBe(false)
    expect(RecordedVerifyBlock.safeParse(recorded).success).toBe(false)
    expect(RecordedVerifyBlock.safeParse(withoutRetiredKeys(recorded)).success).toBe(true)
  })

  it('drops `cases` and `scripts` without reading them, so a block that named one stays readable', () => {
    const recorded = { cases: 'a/{{issue}}.md', scripts: 42, example: 'x.md' }
    expect(RecordedVerifyBlock.safeParse(recorded).success).toBe(false)
    expect(withoutRetiredKeys(recorded)).toEqual({ example: 'x.md' })
    expect(RecordedVerifyBlock.safeParse(withoutRetiredKeys(recorded)).success).toBe(true)
  })
})
