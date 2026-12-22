/** Reads files: tickets/1821's UC4 resolves against the committed steps with nothing untranslated (#1846). */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { parseSentences, readSteps, resolve } from '../src/index.ts'

const dir = join(import.meta.dirname, '..', '..', '..', 'tickets', '1821')

describe('tickets/1821 cases', () => {
  it('UC4 has no untranslated step', async () => {
    const parsed = parseSentences(await readFile(join(dir, 'cases.md'), 'utf8'))
    if (!parsed.ok) throw new Error(`bad cases: ${JSON.stringify(parsed.refusals)}`)
    const steps = readSteps(await readFile(join(dir, 'cases.steps.json'), 'utf8'))
    if (!steps.ok) throw new Error(steps.reason)
    const uc4 = resolve(parsed.useCases, steps.entries).find((u) => u.name.startsWith('UC4'))
    expect(uc4).toBeDefined()
    expect(uc4!.steps.filter((s) => s.kind === 'untranslated')).toEqual([])
  })
})
