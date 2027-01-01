/**
 * Every eval's `live.json` against the code (ADR 0133 §7, §10, #2017): free, in `pnpm test`, and no git. Where a folder
 * has no `live.json` it passes, which is how `--adopt` lands. A prompt, an answer form or a model that changed since the
 * run `live.json` names turns it red, and the message says the two commands that settle it.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { describe, expect, it } from 'vitest'

import { liveMismatch, promptHashOf } from '../adopt.ts'
import type { Eval } from '../define.ts'

const evalsDir = join(dirname(fileURLToPath(import.meta.url)), '..')

const readOrNull = (path: string): string | null => {
  try {
    return readFileSync(path, 'utf8')
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}

const names = readdirSync(evalsDir)
  .filter((n) => {
    try {
      return statSync(join(evalsDir, n, 'entry.ts')).isFile()
    } catch {
      return false
    }
  })
  .sort()

describe("each eval's live.json is what the code has", () => {
  it('finds the evals', () => {
    expect(names).toContain('layout')
  })

  it.each(names)('%s', async (name) => {
    const entry = (await import(pathToFileURL(join(evalsDir, name, 'entry.ts')).href)) as {
      default: Eval<unknown, unknown, unknown>
    }
    const liveText = readOrNull(join(evalsDir, name, 'live.json'))
    let resultText: string | null = null
    if (liveText !== null) {
      try {
        const run = (JSON.parse(liveText) as { run?: unknown }).run
        if (typeof run === 'string' && /^[\d-]+$/.test(run)) {
          resultText = readOrNull(join(evalsDir, name, 'results', `${run}.json`))
        }
      } catch {
        // unreadable: `liveMismatch` says so
      }
    }
    const present = { promptHash: promptHashOf(entry.default.prompt), model: entry.default.runtime.model }
    expect(liveMismatch(name, liveText, resultText, present)).toBeNull()
  })
})
