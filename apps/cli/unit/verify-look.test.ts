import type { Runtime } from '@lingtai/agent'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { readerSettings } from '../src/discuss.ts'
import { runtimeModel } from '../src/verify.ts'

describe('readerSettings (#1643)', () => {
  const s = readerSettings('/private/var/res').permissions
  it('allows Read on one directory and nothing else', () => {
    expect(s.allow).toEqual(['Read(//private/var/res/**)'])
  })
  it('denies what the deny-all list does, less Read', () => {
    expect(s.deny).not.toContain('Read')
    expect(s.deny).toEqual(expect.arrayContaining(['Bash', 'Edit', 'Write', 'Glob', 'Grep', 'WebFetch', 'Task']))
    expect(s.deny).toHaveLength(11)
    expect(s.defaultMode).toBe('default')
  })
})

describe('runtimeModel routing (#1643)', () => {
  const fake = (name: string, seen: string[]): Runtime =>
    ({
      run: (r: { cwd: string }) => {
        seen.push(`${name}:${r.cwd}`)
        return Effect.succeed({
          exitCode: 0,
          turns: 1,
          durationMs: 1,
          costUsd: 0,
          failure: null,
          text: null,
          sessionId: '',
        })
      },
    }) as unknown as Runtime
  const seen: string[] = []
  const model = runtimeModel(
    fake('plain', seen),
    { cwd: '/p', settingsPath: '/p.json' },
    {},
    { runtime: fake('reader', seen), where: { cwd: '/l', settingsPath: '/l.json' }, results: '/res' },
  )
  const ask = (read?: string) =>
    Effect.runPromise(
      model.ask({
        prompt: 'p',
        schema: {},
        model: 'm',
        signal: new AbortController().signal,
        callId: 'c',
        ...(read === undefined ? {} : { read }),
      }),
    )

  it('sends a call with no read to the tool-free runtime', async () => {
    await ask()
    expect(seen.pop()).toBe('plain:/p')
  })
  it('sends a read inside the results to the reader', async () => {
    await ask('/res/a-attachment.png')
    expect(seen.pop()).toBe('reader:/l')
  })
  it('refuses a read outside the results without spawning anything', async () => {
    for (const p of ['/etc/hosts', '/res/../etc/hosts', '/res', '/resx/a.png']) {
      const a = await ask(p)
      expect(a.answer).toBeNull()
      expect(a.failure).toContain('outside this run')
    }
    expect(seen).toEqual([])
  })
})
