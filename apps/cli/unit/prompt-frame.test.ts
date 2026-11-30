import { readFileSync } from 'node:fs'
import { PassThrough, Writable } from 'node:stream'
import { stripVTControlCharacters } from 'node:util'

import { paint } from '@lingtai/env/colour'
import { Effect } from 'effect'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { liveAsk, wizardFrame, wrapPlain } from '../src/prompt.ts'
import { questionEffect } from '../src/question.ts'

/** #1558: what the wizard draws — accent questions, muted help, plain answers, every line in the gutter. */
const tty = { stdinIsTTY: true, stdoutIsTTY: true, json: false }

function terminal(columns = 80) {
  const input = Object.assign(new PassThrough(), { isTTY: true, setRawMode: () => input })
  let out = ''
  const output = Object.assign(
    new Writable({
      write(chunk, _enc, done) {
        out += String(chunk)
        done()
      },
    }),
    { isTTY: true, columns, rows: 24 },
  )
  const type = (text: string) => {
    for (const ch of text) input.emit('keypress', ch, { name: ch })
    input.emit('keypress', '\r', { name: 'return' })
  }
  return { input, output, text: () => out, type }
}
const settle = () => new Promise((r) => setTimeout(r, 20))

beforeEach(() => {
  vi.stubEnv('FORCE_COLOR', '1')
  vi.stubEnv('NO_COLOR', '')
  vi.stubEnv('TERM', 'xterm-256color')
})
afterEach(() => vi.unstubAllEnvs())

describe('a drawn question (#1558)', () => {
  it('paints the message accent and the why lines muted, and the answer carries neither', async () => {
    const t = terminal()
    const asked = liveAsk('', { message: 'which port', defaultValue: '', why: ['it is the one free'] }, tty, {
      ...t,
      frame: wizardFrame(t.output),
    })
    await settle()
    t.type('8080')
    expect(await asked).toBe('8080')
    expect(t.text()).toContain(paint.accent('which port'))
    expect(t.text()).toContain(paint.muted('it is the one free'))
    expect(t.text()).not.toContain(paint.accent('8080'))
    expect(t.text()).not.toContain(paint.muted('8080'))
  })

  it('wraps a long question with the bar on every line', async () => {
    const t = terminal(40)
    const message = 'a question that is much longer than forty columns wide, so it has to wrap somewhere'
    const asked = liveAsk('', { message, defaultValue: 'x' }, tty, { ...t, frame: wizardFrame(t.output) })
    await settle()
    t.type('')
    await asked
    const lines = stripVTControlCharacters(t.text()).split('\n')
    const start = lines.findIndex((l) => l.startsWith('◆'))
    const drawn = lines.slice(start, start + 3)
    expect(drawn[0]).toMatch(/^◆ {2}\S/)
    expect(drawn[1]).toMatch(/^│ {2}\S/)
    expect(drawn[2]).toMatch(/^│ {2}\S/)
    for (const l of drawn) expect(l.length).toBeLessThanOrEqual(40)
  })

  it('hard-breaks a word longer than the width', () => {
    expect(wrapPlain('abcdefghijklmnopqrstuvwxyz', 10)).toEqual(['abcdefghij', 'klmnopqrst', 'uvwxyz'])
  })
})

describe('a long message in each prompt kind (#1577)', () => {
  const message = 'use this setup? the writer you chose pushes will appear as that account, so choose with care here'
  const draw = async (shape: Parameters<typeof liveAsk>[1]) => {
    const t = terminal(40)
    const asked = liveAsk('', shape, tty, { ...t, frame: wizardFrame(t.output) })
    await settle()
    t.type('')
    await asked
    return stripVTControlCharacters(t.text()).split('\n')
  }
  const kinds: [string, NonNullable<Parameters<typeof liveAsk>[1]>][] = [
    ['select', { message, defaultValue: 'yes', choices: ['yes', 'no'] }],
    ['text', { message, defaultValue: 'x' }],
    ['secret', { message, defaultValue: '', secret: true }],
  ]
  for (const [kind, shape] of kinds) {
    it(`${kind}: one bar on each continuation line, never a doubled one`, async () => {
      const lines = await draw(shape)
      expect(lines.some((l) => l.includes('│  │'))).toBe(false)
      const start = lines.findIndex((l) => l.startsWith('◆'))
      expect(lines[start + 1]).toMatch(/^│ {2}\S/)
      expect(lines[start + 2]).toMatch(/^│ {2}\S/)
    })
  }

  it('select: a word is never cut across two lines', async () => {
    const lines = await draw(kinds[0]![1])
    const start = lines.findIndex((l) => l.startsWith('◆'))
    const drawn = lines
      .slice(start)
      .filter((l) => /^[◆│] {2}/.test(l))
      .slice(0, 4)
    const words = new Set(message.split(' '))
    for (const l of drawn)
      for (const w of l.replace(/^[◆│] {2}/, '').split(' '))
        if (w !== '' && w.length > 1) expect(words.has(w)).toBe(true)
  })
})

describe('the frame closes before the card (#1577)', () => {
  it('close draws └ when open, nothing when not, and closes', () => {
    const t = terminal()
    const frame = wizardFrame(t.output)
    frame.close()
    expect(t.text()).toBe('')
    frame.open()
    frame.close()
    expect(stripVTControlCharacters(t.text())).toBe('└\n')
    expect(frame.isOpen()).toBe(false)
  })
})

describe('the store question, a secret that answers in words', () => {
  const ask = async (typed: string, answered: (a: string) => string) => {
    const t = terminal()
    const asked = liveAsk(
      '',
      { message: 'a Postgres URL for the log', defaultValue: '', secret: true, answered },
      tty,
      {
        ...t,
        frame: wizardFrame(t.output),
      },
    )
    await settle()
    t.type(typed)
    await asked
    return stripVTControlCharacters(t.text())
  }
  const row = (a: string) => (a === '' ? 'SQLite' : `Postgres · ${new URL(a).hostname}`)

  it('shows SQLite on Enter, with no empty bar around it beyond clack’s one separator', async () => {
    const text = await ask('', row)
    const lines = text.split('\n')
    const at = lines.findIndex((l) => l.startsWith('│  SQLite'))
    expect(at).toBeGreaterThan(0)
    expect(lines[at - 1]).toMatch(/^◇ {2}a Postgres/)
    expect(text).not.toMatch(/│ *\n│ *\n/)
  })

  it('shows Postgres and the host, and never the password', async () => {
    const text = await ask('postgres://u:secret@h/db', row)
    expect(text).toContain('Postgres · h')
    expect(text).not.toContain('secret')
  })

  it('says set or skipped for a secret that has no words of its own', async () => {
    expect(await ask('tok', (t) => (t === '' ? 'skipped' : 'set'))).toContain('│  set')
  })
})

describe('the frame', () => {
  it('puts every logged line behind the bar while open, and logs bare while closed', () => {
    const t = terminal(40)
    const frame = wizardFrame(t.output)
    const bare = vi.spyOn(console, 'log').mockImplementation(() => {})
    frame.log('before')
    expect(bare).toHaveBeenCalledWith('before')
    bare.mockRestore()
    frame.open()
    frame.log('claude token   set in env\nsecond')
    frame.log(paint.pass('painted'))
    const lines = stripVTControlCharacters(t.text()).split('\n')
    expect(lines.slice(0, 3)).toEqual(['│  claude token   set in env', '│  second', '│  painted'])
  })

  it('draws a refusal as └ in the fail colour, closes the frame, and leaves a closed one alone', () => {
    const t = terminal()
    const frame = wizardFrame(t.output)
    expect(frame.refuse('nope')).toBe(false)
    expect(t.text()).toBe('')
    frame.open()
    expect(frame.refuse('nope')).toBe(true)
    expect(stripVTControlCharacters(t.text())).toBe('└  nope\n')
    expect(t.text()).toContain(`  ${paint.fail('nope')}`)
    expect(frame.isOpen()).toBe(false)
  })

  it('end closes it without drawing', () => {
    const t = terminal()
    const frame = wizardFrame(t.output)
    frame.open()
    frame.end()
    expect(frame.isOpen()).toBe(false)
    expect(t.text()).toBe('')
  })
})

describe('wrapping every path (#1558)', () => {
  it('wraps why lines, painted logs and a final refusal inside the gutter at 40 columns', async () => {
    const t = terminal(40)
    const long = 'a help line that is longer than forty columns and so has to wrap'
    const asked = liveAsk('', { message: 'q', defaultValue: 'x', why: [long] }, tty, {
      ...t,
      frame: wizardFrame(t.output),
    })
    await settle()
    t.type('')
    await asked
    const frame = wizardFrame(t.output)
    frame.open()
    frame.log(paint.fail(long))
    frame.refuse(long)
    const lines = stripVTControlCharacters(t.text())
      .split('\n')
      .filter((l) => l !== '')
    for (const l of lines) {
      expect(l.length).toBeLessThanOrEqual(40)
      expect(l).toMatch(/^((│|◆|◇|└| ) |[│└]$)/)
    }
    expect(lines.filter((l) => l.includes('wrap')).length).toBeGreaterThan(2)
  })

  it('reopens a style on each wrapped line and closes it before the break', () => {
    const lines = wrapPlain(paint.accent('aaaa bbbb cccc dddd'), 10)
    expect(lines.length).toBeGreaterThan(1)
    for (const l of lines) expect(l.startsWith('\u001b[')).toBe(true)
    for (const l of lines) expect(l.endsWith('\u001b[0m')).toBe(true)
  })
})

describe('the store question through questionEffect', () => {
  it('asks as a secret and answers in words', async () => {
    const t = terminal()
    const frame = wizardFrame(t.output)
    const world = {
      ask: (p: string, shape?: Parameters<typeof liveAsk>[1]) => liveAsk(p, shape, tty, { ...t, frame }),
      log: () => {},
    }
    const done = Effect.runPromise(
      questionEffect(world, {
        name: 'store',
        flag: '--store',
        given: null,
        prompt: 'a Postgres URL',
        fallback: '',
        secret: true,
        answerLine: (a) => (a === '' ? 'SQLite' : `Postgres · ${new URL(a).hostname}`),
      }),
    )
    await settle()
    t.type('postgres://u:secret@h/db')
    await done
    const text = stripVTControlCharacters(t.text())
    expect(text).toContain('Postgres · h')
    expect(text).not.toContain('secret')
  })
})

describe('no yellow', () => {
  it('the readline prompt is accent, never signal', async () => {
    const seen: string[] = []
    await Effect.runPromise(
      questionEffect(
        {
          ask: (prompt) => {
            seen.push(prompt)
            return Promise.resolve('')
          },
          log: () => {},
        },
        { name: 'x', flag: '--x', given: null, prompt: 'which', fallback: 'a' },
      ),
    )
    expect(seen[0]).toBe(`${paint.accent('which')} [a]: `)
    expect(seen[0]).not.toContain('\u001b[33m')
  })

  it('no wizard source uses paint.signal', () => {
    const files = [
      'question',
      'prompt',
      'init',
      'add',
      'add-github',
      'machine-askers',
      'project-askers',
      'claude-token',
      'copilot-token',
      'github-auth',
      'github-app',
      'team',
      'first-project',
      'setup-end',
      'setup-card',
    ]
    for (const f of files) {
      expect(readFileSync(new URL(`../src/${f}.ts`, import.meta.url), 'utf8'), f).not.toContain('paint.signal')
    }
  })
})
