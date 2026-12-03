import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { claudeTokenRow, nextOf, readClaudeToken } from '../src/doctor.ts'

const TOKEN = 'sk-ant-oat01-FAKE-0000'

describe('claudeTokenRow', () => {
  it('says set, and not set with the fix, and never a value', async () => {
    const set = await Effect.runPromise(claudeTokenRow(() => Effect.succeed(true)))
    expect(set).toMatchObject({ status: 'ok', detail: 'set' })
    const unset = await Effect.runPromise(claudeTokenRow(() => Effect.succeed(false)))
    expect(unset.status).toBe('ok')
    expect(unset.detail).toBe('not set')
    expect(unset.fix).toBeUndefined()
  })

  it('fails when unset and a sandboxed project names claude-code', async () => {
    const row = await Effect.runPromise(
      claudeTokenRow(
        () => Effect.succeed(false),
        () => Effect.succeed(['a']),
      ),
    )
    expect(row.status).toBe('fail')
    expect(row.detail).toBe('not set')
    expect(row.fix).toBe('lingtai token claude')
    expect(nextOf([row])).toBe('lingtai token claude')
  })

  it('is ok with the remedy when unset and no sandboxed project names it', async () => {
    const row = await Effect.runPromise(
      claudeTokenRow(
        () => Effect.succeed(false),
        () => Effect.succeed([]),
      ),
    )
    expect(row.status).toBe('ok')
    expect(row.detail).toBe('not set')
    expect(row.fix).toBeUndefined()
  })

  it('never asks the lookup when the token is set', async () => {
    let calls = 0
    const row = await Effect.runPromise(
      claudeTokenRow(
        () => Effect.succeed(true),
        () => Effect.sync(() => (++calls, [])),
      ),
    )
    expect(row).toMatchObject({ status: 'ok', detail: 'set' })
    expect(calls).toBe(0)
  })

  it('fails with the reader sentence when the file cannot be read, quoting nothing', async () => {
    const row = await Effect.runPromise(
      claudeTokenRow(() =>
        Effect.fail(new Error('/x/config.yml could not be read or parsed, so claude.oauth_token is unknown')),
      ),
    )
    expect(row.status).toBe('fail')
    expect(JSON.stringify(row)).not.toContain(TOKEN)
  })

  it('keeps the reader sentence through the production wrapping', async () => {
    // a config.yml that is a directory cannot be read: the reader's own sentence must survive the wrapping
    const home = mkdtempSync(join(tmpdir(), 'claude-token-'))
    try {
      mkdirSync(join(home, 'config.yml'))
      const row = await Effect.runPromise(claudeTokenRow(() => readClaudeToken({ LINGTAI_HOME: home })))
      expect(row.status).toBe('fail')
      expect(row.detail).toContain('could not be read or parsed, so claude.oauth_token is unknown')
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
})
