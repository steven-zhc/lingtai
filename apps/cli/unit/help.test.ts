/** `lingtai --help` and `lingtai <command> --help` (0121 §6–8, #617). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { COMMANDS, GROUPS, PROJECTION_NAMES, type CommandName } from '../src/commands.ts'
import { commandHelp, helpCommand, rootHelp, subcommandsOf } from '../src/help.ts'
import { routeOf } from '../src/migrated.ts'
import { stripColour, width } from '../src/output.ts'
import { PROJECTIONS } from '../src/projection.ts'

/** 0121 §7's table, written out here so changing a group is a change in two places. */
const ADR_GROUPS: Record<(typeof GROUPS)[number], string[]> = {
  everyday: [
    'add',
    'run',
    'status',
    'now',
    'pr',
    'attach',
    'backlog',
    'report',
    'ticket',
    'board',
    'env',
    'end',
    'verify',
    'seed',
  ],
  'waiting on you': ['approve', 'answer', 'ask', 'fix-refusal', 'redo-step', 'start-new-attempt', 'close'],
  daemon: ['start', 'daemon', 'service', 'restart', 'shutdown', 'pause', 'resume', 'ceiling', 'account'],
  'install and upkeep': [
    'init',
    'version',
    'upgrade',
    'rollback',
    'uninstall',
    'doctor',
    'clean',
    'remove',
    'projection',
    'events',
    'token',
  ],
}

const saved = { ...process.env }
beforeEach(() => {
  process.env['NO_COLOR'] = '1'
})
afterEach(() => {
  vi.restoreAllMocks()
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k]
  Object.assign(process.env, saved)
})

function capture(argv: string[]): { code: number; out: string; err: string } {
  let out = ''
  let err = ''
  vi.spyOn(process.stdout, 'write').mockImplementation((t: string | Uint8Array) => ((out += String(t)), true))
  vi.spyOn(process.stderr, 'write').mockImplementation((t: string | Uint8Array) => ((err += String(t)), true))
  return { code: helpCommand(argv), out, err }
}

const names = COMMANDS.map((c) => c.name)

describe('the definitions', () => {
  it('are 0121 §7’s table, each command in exactly one group', () => {
    for (const group of GROUPS) {
      expect(COMMANDS.filter((c) => c.group === group).map((c) => c.name)).toEqual(ADR_GROUPS[group])
    }
    expect(new Set(names).size).toBe(names.length)
  })

  it.each(names)('%s routes to something that answers it', (name) => {
    expect(routeOf([name])).toBe('effect')
    // `version`'s help is `@effect/cli`'s (#617); every other command's is the definition's (0121 §6).
    expect(routeOf([name, '--help'])).toBe(name === 'version' ? 'effect' : 'help')
  })

  it('carry a task, usage and an example, and name the projections', () => {
    for (const c of COMMANDS) {
      expect(c.task.length).toBeGreaterThan(0)
      expect(c.usage.length).toBeGreaterThan(0)
      expect(c.examples.length).toBeGreaterThan(0)
    }
    expect(PROJECTION_NAMES).toEqual(PROJECTIONS.map((p) => p.name))
    expect(commandHelp('projection')).toContain(PROJECTION_NAMES.join(', '))
  })
})

describe('examples', () => {
  it('show an id as a placeholder, not a ticket or run of the tutorial', () => {
    for (const c of COMMANDS) {
      for (const example of c.examples) {
        expect(example, c.name).not.toContain('chapter-garden')
        expect(example, c.name).not.toMatch(/(--issue|--if-head|attach|accept|decline) [0-9a-f]+\b/)
      }
    }
  })
})

describe('lingtai --help', () => {
  it('lists every command once, under its own group', () => {
    const lines = rootHelp().split('\n')
    for (const group of GROUPS) {
      const at = lines.indexOf(group)
      expect(at).toBeGreaterThanOrEqual(0)
      const rest = lines.slice(at + 1)
      const block = rest.slice(0, rest.indexOf('') === -1 ? undefined : rest.indexOf(''))
      expect(block.map((l) => l.trim().split(/\s+/)[0])).toEqual(ADR_GROUPS[group])
    }
    for (const name of names) {
      expect(lines.filter((l) => l.startsWith('  ') && l.trim().split(/\s+/)[0] === name)).toHaveLength(1)
    }
    expect(lines.at(-1)).toBe('next: lingtai <command> --help')
  })

  it('exits 0 for a question and 2 for nothing, which a script must keep failing on', () => {
    expect(capture(['--help'])).toMatchObject({ code: 0, err: '' })
    expect(capture(['help']).out).toBe(`${rootHelp()}\n`)
    expect(capture([])).toMatchObject({ code: 2, out: '' })
  })

  it('refuses an unknown command by name, on stderr, with exit 2', () => {
    const r = capture(['bogus', '--help'])
    expect(r.code).toBe(2)
    expect(r.err).toContain('unknown command "bogus"')
    expect(r.out).toBe('')
  })
})

describe('lingtai <command> --help', () => {
  it.each(names.filter((n) => n !== 'version'))('%s: exits 0 with no project, no network and nothing run', (name) => {
    process.env['HOME'] = '/nonexistent'
    const r = capture([name, '--help'])
    expect(r.code).toBe(0)
    expect(r.err).toBe('')
    expect(r.out).toContain(`lingtai ${name}`)
    expect(r.out).toContain('examples')
    expect(r.out).not.toContain('no --help')
  })

  it('answers init, upgrade and uninstall, which refused --help before (#549)', () => {
    for (const name of ['init', 'upgrade', 'uninstall']) {
      const r = capture([name, '--help'])
      expect(r.code).toBe(0)
      expect(r.out).not.toContain('no --help')
    }
  })

  it('treats --help after other arguments as the question, not as a reason', () => {
    expect(capture(['shutdown', 'deploying', '--help']).out).toContain('lingtai shutdown')
  })

  it('says whether the command reads or changes', () => {
    expect(commandHelp('status')).toContain('reads only')
    expect(commandHelp('approve')).toContain('changes state')
  })
})

describe('layout', () => {
  const screens: [string, () => string][] = [
    ['root', rootHelp],
    ...names.map((n): [string, () => string] => [n, () => commandHelp(n as CommandName)]),
  ]

  it('fits 80 columns at the root', () => {
    for (const line of rootHelp().split('\n')) expect(width(line), line).toBeLessThanOrEqual(80)
  })

  it.each(screens)('%s is plain under NO_COLOR, and the same text with colour forced', (_name, render) => {
    const plain = render()
    expect(plain).not.toContain('\u001b')
    delete process.env['NO_COLOR']
    process.env['FORCE_COLOR'] = '1'
    process.env['TERM'] = 'xterm-256color' // FORCE_COLOR does not override TERM=dumb
    expect(stripColour(render())).toBe(plain)
  })
})

const isInvocation = (line: string): boolean => line.startsWith('lingtai ')

describe('usage layout', () => {
  const widths = [70, 100, 140, undefined] as const

  it.each(widths)('wraps prose to min(columns, 100), or 80 redirected, never an invocation (columns %s)', (columns) => {
    const bound = Math.min(columns ?? 80, 100)
    for (const c of COMMANDS) {
      if (c.name === 'version') continue
      const out = commandHelp(c.name, { columns }).split('\n')
      for (const line of out) {
        const text = line.trim()
        if (isInvocation(text) || text.startsWith('lingtai ') || (/^\S+ /.test(text) && !line.startsWith(' '))) continue
        if (/^\s*pnpm /.test(line)) continue
        // a single word longer than the room overflows; anything else fits
        if (width(line) > bound) expect(text.includes(' '), `${c.name}: ${line}`).toBe(false)
      }
      for (const usage of c.usage.filter(isInvocation)) expect(out, `${c.name}: ${usage}`).toContain(`  ${usage}`)
    }
  })

  it('puts a blank line before every block after the first, and paints each invocation', () => {
    delete process.env['NO_COLOR']
    process.env['FORCE_COLOR'] = '1'
    process.env['TERM'] = 'xterm-256color' // FORCE_COLOR does not override TERM=dumb
    for (const c of COMMANDS) {
      if (c.name === 'version') continue
      const lines = commandHelp(c.name, { columns: 100 }).split('\n')
      lines.length = lines.findIndex((l) => /^(reads only|changes state)/.test(stripColour(l)))
      const starts = lines.flatMap((l, i) => (stripColour(l).startsWith('  lingtai ') ? [i] : []))
      for (const i of starts) {
        expect(lines[i], c.name).toContain('\u001b[')
        const before = stripColour(lines[i - 1] ?? '')
        expect(before === '' || before.startsWith('  lingtai ') || before === 'usage', `${c.name}: ${lines[i]}`).toBe(
          true,
        )
      }
    }
  })

  it('has no hand-wrapped prose: an unfinished line is never continued by another, however it is indented', () => {
    const indent = (s: string): number => s.length - s.trimStart().length
    // a flag entry starts at the flags' own indent; anything else beginning with `-` is a wrapped flag name
    const entry = (l: string): boolean => indent(l) === 2 && l.trim().startsWith('-')
    // a flag with nothing after it: its description is the lines hung beneath, which is the layout and not a wrap
    const flagAlone = (l: string): boolean => l.trim().startsWith('-') && !/\S {2,}\S/.test(l.trim())
    for (const c of COMMANDS) {
      c.usage.forEach((line, i) => {
        const next = c.usage[i + 1]
        if (next === undefined || isInvocation(line) || isInvocation(next) || line.trim() === '') return
        if (flagAlone(line) || /[.:;?)]$/.test(line.trimEnd())) return
        const where = `${c.name}: ${line} / ${next}`
        if (entry(next)) return
        expect(next.trim().startsWith('-'), where).toBe(false)
        expect(indent(next) > indent(line), where).toBe(false)
        if (indent(next) === indent(line)) expect(/^[a-z]/.test(next.trim()), where).toBe(false)
      })
    }
  })
})

describe('a subcommand answers alone', () => {
  const listed = [
    'pr',
    'backlog',
    'ticket',
    'board',
    'env',
    'service',
    'projection',
    'token',
    'verify',
    'seed',
  ] as const

  it.each(listed)('%s: each subcommand word prints only the blocks that name it', (name) => {
    const words = subcommandsOf(name)
    expect(words.length, name).toBeGreaterThan(0)
    for (const word of words) {
      // the usage section's blocks: what sits between the `usage` heading and the reads/changes line
      const blocksOf = (text: string): string[] =>
        (text.split('\nusage\n')[1] ?? '').split(/\n(?:reads only|changes state)/)[0]!.split('\n\n')
      const named = (b: string): boolean =>
        b.split('\n').some((l) => {
          if (!l.startsWith('  lingtai ')) return false
          const third = l
            .replace(/\s*\[[^\]]*\]/g, '')
            .trim()
            .split(/\s+/)[2]
          return third?.split('|').includes(word) ?? false
        })
      const out = commandHelp(name, { subcommand: word, columns: 100 })
      // a block is chosen whole, so the answer is exactly the blocks that name the word (and the command's note)
      const chosen = blocksOf(out).filter((b) => b.trim() !== '')
      expect(chosen.filter(named).length, `${name} ${word}`).toBeGreaterThan(0)
      for (const b of chosen) {
        if (!b.split('\n').some((l) => l.startsWith('  lingtai '))) continue // the command's note, after the last block
        expect(named(b), `${name} ${word}: ${b.split('\n')[0]}`).toBe(true)
      }
    }
  })

  it('seed run shows seed run and none of the other verbs, and the whole help still shows them', () => {
    const one = capture(['seed', 'run', '--help'])
    expect(one.code).toBe(0)
    expect(one.out).toContain('lingtai seed run')
    for (const verb of ['write', 'merge', 'drop', 'list', 'show']) expect(one.out).not.toContain(`lingtai seed ${verb}`)
    const all = capture(['seed', '--help']).out
    for (const verb of ['run', 'write', 'merge', 'drop', 'list', 'show']) expect(all).toContain(`lingtai seed ${verb}`)
  })

  it('help seed run is seed run --help', () => {
    expect(capture(['help', 'seed', 'run']).out).toBe(capture(['seed', 'run', '--help']).out)
  })

  it.each(['install', 'start', 'shutdown', 'restart', 'uninstall'])('service %s answers, without status', (word) => {
    expect(subcommandsOf('service')).toContain(word)
    const r = capture(['service', word, '--help'])
    expect(r.out).not.toContain('no subcommand')
    expect(r.out).toContain('install|start|shutdown [why]|restart [why]|uninstall')
    expect(r.out).not.toContain('lingtai service status')
  })

  it('service status answers without the lifecycle line', () => {
    const r = capture(['service', 'status', '--help'])
    expect(r.out).not.toContain('no subcommand')
    expect(r.out).toContain('lingtai service status [--json]')
    expect(r.out).not.toContain('install|start')
  })

  it('an unknown subcommand says so and then shows the whole help, exit 0', () => {
    const r = capture(['seed', 'nosuch', '--help'])
    expect(r.code).toBe(0)
    expect(r.out.split('\n')[0]).toBe('lingtai seed has no subcommand "nosuch"')
    expect(r.out).toContain('lingtai seed write')
  })

  it('a positional on a command with a bare invocation is not an unknown subcommand', () => {
    const r = capture(['pr', 'lingtai', '--help'])
    expect(r.out).not.toContain('no subcommand')
    expect(r.out).toContain('lingtai pr submit')
  })
})
