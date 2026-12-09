/**
 * The ticket's folder (#1722): where the design note and the cases live, read off a recipe's `ticket:` action at
 * `design` and nowhere else, and what the recipe refuses by name where it still says `file:` or `verify.cases`.
 */
import { describe, expect, it } from 'vitest'

import {
  CASES_FILE,
  DEFAULT_TICKET_FOLDER,
  RECIPE_PATH,
  casesPathOf,
  designPathOf,
  resolveRecipe,
  ticketFolderOf,
} from '../src/index.ts'

const recipeWith = (design: unknown[]) => ({ steps: { design } })

describe('the ticket folder', () => {
  it('is the default where the design list names none', () => {
    expect(DEFAULT_TICKET_FOLDER).toBe('tickets/{{issue}}')
    expect(ticketFolderOf(recipeWith([]))).toBe('tickets/{{issue}}')
    expect(ticketFolderOf(recipeWith([{ name: 'draft', agent: 'claude-code' }]))).toBe('tickets/{{issue}}')
    expect(ticketFolderOf({ steps: {} })).toBe('tickets/{{issue}}')
    expect(ticketFolderOf(undefined)).toBe('tickets/{{issue}}')
  })

  it('is the default for `ticket:` with no value and for `{}`', () => {
    expect(ticketFolderOf(recipeWith([{ name: 'keep', ticket: null }]))).toBe('tickets/{{issue}}')
    expect(ticketFolderOf(recipeWith([{ name: 'keep', ticket: {} }]))).toBe('tickets/{{issue}}')
  })

  it('is the default for a recorded recipe that still says `file:`', () => {
    expect(ticketFolderOf(recipeWith([{ name: 'keep', file: 'doc/design/{{issue}}.md' }]))).toBe('tickets/{{issue}}')
  })

  it('is the one written, without a trailing slash', () => {
    expect(ticketFolderOf(recipeWith([{ name: 'keep', ticket: 'work/{{issue}}' }]))).toBe('work/{{issue}}')
    expect(ticketFolderOf(recipeWith([{ name: 'keep', ticket: 'work/{{issue}}/' }]))).toBe('work/{{issue}}')
  })

  it('puts the design note and the cases inside it', () => {
    const recipe = recipeWith([{ name: 'keep', ticket: 'work/{{issue}}/' }])
    expect(designPathOf(recipe)).toBe('work/{{issue}}/design.md')
    expect(casesPathOf(recipe)).toBe(`work/{{issue}}/${CASES_FILE}`)
    expect(casesPathOf(recipeWith([]))).toBe('tickets/{{issue}}/cases.md')
  })
})

const BASE = `
version: 2
branch:
  main: develop
repo:
  submodules: true
source:
  kinds: [bug, feature]
env:
  required: [DATABASE_URL]
  plantAt: apps/web/.env.local
runtime:
  agent: claude-code
steps:
  design:
    - name: draft
      agent: claude-code
      prompt: ""
`
const resolve = (text: string) =>
  resolveRecipe(async (path, ref) => (`${ref}:${path}` === `develop:${RECIPE_PATH}` ? text : null), 'develop')
const refusal = (text: string): Promise<string> =>
  resolve(text).then(
    () => '',
    (e: Error) => e.message,
  )

describe('a recipe naming the folder', () => {
  it.each(['      ticket: tickets/{{issue}}\n', '      ticket:\n', '      ticket: {}\n'])(
    'resolves with `ticket:` written as %j',
    async (line) => {
      const r = await resolve(`${BASE}    - name: keep the note\n${line}`)
      expect(r.recipe.steps.design).toHaveLength(2)
    },
  )

  it('refuses `file:` at design by name, saying what to write and the default', async () => {
    const said = await refusal(`${BASE}    - name: keep the note\n      file: doc/design/{{issue}}.md\n`)
    expect(said).toContain('`file:` is retired')
    expect(said).toContain('ticket: tickets/{{issue}}')
  })

  it('refuses `verify.cases` by name, pointing at `ticket:`', async () => {
    const said = await refusal(`${BASE}verify:\n  cases: e2e/cases/{{issue}}.md\n`)
    expect(said).toContain('verify.cases')
    expect(said).toContain('`ticket:`')
  })
})
