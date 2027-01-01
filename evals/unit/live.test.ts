/**
 * `live.json` names the version in use, so it has to be the one in the code (ADR 0133 §7). Free, and it asks for no run:
 * where it is red, the message is the command. An eval with no `live.json` has nothing to hold.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { liveMismatch } from '../adopt.ts'
import { type Eval, type Live, type RunResult, promptHashOf } from '../define.ts'

const root = fileURLToPath(new URL('..', import.meta.url))
const names = readdirSync(root).filter((f) => existsSync(`${root}/${f}/entry.ts`))
const json = <T>(path: string): T | null => (existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as T) : null)

describe('live.json', () => {
  it.each(names)('of %s is what the code has now', async (name) => {
    const { default: entry } = (await import(`../${name}/entry.ts`)) as { default: Eval<never, never, never> }
    const live = json<Live>(`${root}/${name}/live.json`)
    if (live === null) return
    const result = json<RunResult>(`${root}/${name}/results/${live.run}.json`)
    expect(liveMismatch(live, result, { promptHash: promptHashOf(entry), model: entry.runtime.model }, name)).toBeNull()
  })
})
