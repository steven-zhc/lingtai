/** What Ctrl+C at a setup question says (#762): what is kept, how to go on, and how to start over. */
import { readdirSync, readFileSync } from 'node:fs'

import { type Entry, machineQuestions, machineRows, savedPhrases } from '@lingtai/setup'
import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { startOverFor } from '../src/init.ts'
import { runAgainTail, savedSentence, stoppedAtQuestion } from '../src/prompt.ts'
import type { AskShape } from '../src/question.ts'
import { walkProject } from '../test/project-list.ts'
import { question } from '../test/question.ts'

describe('stoppedAtQuestion', () => {
  it('names what was saved, the command to run again, and the start-over sentence', () => {
    const line = stoppedAtQuestion({
      kept: 'saved spend up to $80 a day; nothing of the project was written',
      startOver: 'to start over, delete x',
      command: 'lingtai init',
    })
    expect(line).toBe(
      'stopped at the question — saved spend up to $80 a day; nothing of the project was written. run lingtai init again to start over; what was saved is the default. to start over, delete x.',
    )
  })

  it('falls back on "run it" without a command, and on nothing was written', () => {
    expect(stoppedAtQuestion({})).toBe('stopped at the question — nothing was written. run it again to start over.')
  })

  it('lower-cases a nothing-written sentence, drops its full stop and says nothing about what was saved', () => {
    for (const kept of [
      'Nothing was written',
      'Nothing was written and nothing was registered',
      'Nothing was registered.',
    ])
      expect(stoppedAtQuestion({ kept, command: 'lingtai add' })).toBe(
        `stopped at the question — ${kept.replace(/^N/, 'n').replace(/\.$/, '')}. run lingtai add again to start over.`,
      )
  })

  it('does not say what was saved is the default when the ceiling saved is none', () => {
    const line = stoppedAtQuestion({
      kept: savedSentence(['spend no ceiling (a rerun offers 100 again)']),
      command: 'lingtai init',
    })
    expect(line).toContain('a rerun offers 100 again')
    expect(line).toContain('run lingtai init again to start over.')
    expect(line).not.toContain('what was saved is the default')
  })

  it('names lingtai add in add', () => {
    expect(runAgainTail('lingtai add')).toContain('run lingtai add again')
    expect(runAgainTail('lingtai add')).not.toContain('init')
  })
})

describe('savedSentence', () => {
  it('says nothing was written for no saved values', () => {
    expect(savedSentence([])).toBe('nothing was written')
  })
  it('lists saved values and that no project was written', () => {
    expect(savedSentence(['spend up to $80 a day', 'log SQLite'])).toBe(
      'saved spend up to $80 a day, log SQLite; nothing of the project was written',
    )
  })
})

describe('savedPhrases', () => {
  const ports = {
    path: '/h/config.yml',
    machine: { read: () => null, write: () => {} },
    say: () => {},
  } as unknown as Parameters<typeof machineQuestions>[0]
  const list = machineQuestions(ports, { githubRequired: false })
  const entry = (id: string, before: string | null, after: string): Entry => ({
    id,
    before: before === null ? null : { value: before, from: 'file' },
    after,
    wrote: true,
    pending: false,
    asked: true,
    applies: true,
  })

  it('is the new value in the card words, the right of the card row arrow', () => {
    const entries = [entry('ceiling', '50', '80')]
    const [phrase] = savedPhrases(list, entries)
    const [row] = machineRows(list, entries)
    expect(phrase).toMatch(/^spend up to \$80 a day$/)
    expect(row?.text.split(' → ')[1]).toBe(phrase?.replace(`${row?.label} `, ''))
  })

  it('names only the host of a Postgres store, never the user, password or path', () => {
    const [phrase] = savedPhrases(list, [entry('store', null, 'postgres://u:hunter2@db.example.com:5432/lingtai')])
    expect(phrase).toBe('log Postgres · db.example.com')
    expect(phrase).not.toMatch(/hunter2|u:|lingtai$/)
  })

  it('says a rerun offers 100 again when the ceiling saved is none', () => {
    expect(savedPhrases(list, [entry('ceiling', '80', 'none')])).toEqual([
      'spend no ceiling (a rerun offers 100 again)',
    ])
  })

  it('leaves out what was not written', () => {
    expect(savedPhrases(list, [{ ...entry('ceiling', '50', '80'), wrote: false }])).toEqual([])
  })
})

describe('question hands the shape on', () => {
  it('passes kept, startOver and command to ask, and keeps startOver out of the refusal', async () => {
    const shapes: (AskShape | undefined)[] = []
    const result = await question(
      {
        ask: async (_p, shape) => {
          shapes.push(shape)
          return null
        },
        log: () => {},
      },
      {
        name: 'the store',
        flag: '--store',
        given: null,
        prompt: 'p',
        kept: 'K',
        startOver: 'SO',
        command: 'lingtai init',
      },
    )
    expect(shapes[0]).toMatchObject({ kept: 'K', startOver: 'SO', command: 'lingtai init' })
    expect(result).toEqual({ refused: expect.stringContaining('K') })
    expect(JSON.stringify(result)).not.toContain('SO')
  })
})

describe('startOverFor', () => {
  const sqlite = { store: 'sqlite', path: '/h/lingtai.db', where: 'config.yml', from: '/h/config.yml' } as const
  const pg = {
    store: 'postgres',
    url: 'postgres://u:secret@h/db',
    directUrl: 'postgres://u:secret@h/db',
    where: 'config.yml',
    from: '/h/config.yml',
  } as const
  const base = { configPath: '/h/config.yml', startedWithConfig: false, wrote: true }

  it('names both files of a fresh SQLite home', () => {
    expect(startOverFor({ ...base, choice: sqlite }).startOver).toBe(
      'to start over, delete /h/config.yml and /h/lingtai.db, and the -wal and -shm files beside the database if they exist',
    )
  })

  it('never prints the Postgres URL', () => {
    const r = startOverFor({ ...base, choice: pg })
    expect(JSON.stringify(r)).not.toContain('secret')
    expect(r.startOver).toBe('to start over, delete /h/config.yml')
  })

  it('has no start-over when nothing was written, or on a home that already had a config.yml', () => {
    expect(startOverFor({ ...base, choice: pg, wrote: false })).toEqual({})
    expect(startOverFor({ ...base, choice: sqlite, startedWithConfig: true })).toEqual({})
  })
})

describe('no source line says a rerun continues from here', () => {
  it('apps/cli/src has none', () => {
    const dir = new URL('../src/', import.meta.url)
    const hits = readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.ts'))
      .filter((f) => readFileSync(new URL(f, dir), 'utf8').includes('continues from here'))
    expect(hits).toEqual([])
  })
})

describe('the project list without a terminal (0125 §9)', () => {
  const world = {
    ask: () => {
      throw new Error('no terminal may be asked')
    },
    log: () => {},
  }
  it('takes defaults for ordinary entries and skips the defaults switch', () =>
    Effect.runPromise(
      walkProject(world, {
        interactive: false,
        flags: { mode: 'solo', land: 'main' },
        buildFlags: ['none'],
      }),
    ).then(({ result }) => {
      expect(result.refused).toBeUndefined()
      expect(result.entries.every((e) => !e.asked)).toBe(true)
    }))
  it('an unknown login refuses by --login', () =>
    Effect.runPromise(
      walkProject(world, {
        interactive: false,
        ports: { knownLogin: null },
      }),
    ).then(({ result }) => expect(result.refused).toContain('--login')))
  it('making a personal branch refuses by --defaults', () =>
    Effect.runPromise(
      walkProject(world, {
        interactive: false,
        ports: { branchExists: (name) => Effect.succeed(name === 'main') },
      }),
    ).then(({ result }) => expect(result.refused).toContain('--defaults')))
  it('registering unseen defaults refuses by --defaults', () =>
    Effect.runPromise(
      walkProject(world, {
        interactive: false,
        flags: { mode: 'solo' },
      }),
    ).then(({ result }) => expect(result.refused).toContain('--defaults')))
})
