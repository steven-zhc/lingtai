import { describe, expect, it } from 'vitest'

import { lastLine, readAnswer } from '../src/seed-answer.ts'

const ran = (stdout: string, over: { exitCode?: number | null; timedOut?: boolean } = {}) => ({
  stdout,
  exitCode: over.exitCode === undefined ? 0 : over.exitCode,
  timedOut: over.timedOut ?? false,
})

describe('readAnswer', () => {
  it('taken-if: reads taken true and false, with the message', () => {
    expect(readAnswer('taken-if', ran('{"taken":true,"message":"there"}\n'))).toEqual({
      kind: 'taken',
      taken: true,
      message: 'there',
    })
    expect(readAnswer('taken-if', ran('{"taken": false}'))).toEqual({ kind: 'taken', taken: false, message: '' })
  })

  it('run: reads made true', () => {
    expect(readAnswer('run', ran('{"made":true,"message":"opened #3"}'))).toEqual({
      kind: 'made',
      message: 'opened #3',
    })
  })

  it('is read from the last non-blank line, trimmed, whatever came before it', () => {
    expect(readAnswer('taken-if', ran('log line\n  {"taken":true}  \n\n\n'))).toMatchObject({
      kind: 'taken',
      taken: true,
    })
    expect(lastLine('a\n\n b \n\n')).toBe('b')
    expect(lastLine('\n \n')).toBeNull()
  })

  it('is_error wins over any other key, from either command', () => {
    expect(readAnswer('taken-if', ran('{"taken":false,"is_error":true,"message":"429"}'))).toEqual({
      kind: 'is_error',
      message: '429',
    })
    expect(readAnswer('run', ran('{"made":true,"is_error":true}'))).toEqual({ kind: 'is_error', message: '' })
  })

  it('an ordinary exit code is ignored when a valid answer was printed', () => {
    expect(readAnswer('taken-if', ran('{"taken":true}', { exitCode: 1 }))).toMatchObject({ kind: 'taken' })
    expect(readAnswer('run', ran('{"made":true}', { exitCode: 2 }))).toMatchObject({ kind: 'made' })
  })

  it('a command ended by a signal is is_error whatever it printed first, taken true or false', () => {
    for (const exitCode of [null, 137, 143, 130]) {
      for (const line of ['{"taken":true}', '{"taken":false}']) {
        const a = readAnswer('taken-if', ran(line, { exitCode }))
        expect(a.kind).toBe('is_error')
        expect(a.message).toContain('signal')
      }
      expect(readAnswer('run', ran('{"made":true}', { exitCode })).kind).toBe('is_error')
    }
  })

  it('keys must match the command: made false, taken from run:, made from taken-if: are is_error quoting the line', () => {
    for (const [which, line] of [
      ['run', '{"made":false}'],
      ['run', '{"taken":true}'],
      ['taken-if', '{"made":true}'],
      ['taken-if', '{"taken":"yes"}'],
    ] as const) {
      const a = readAnswer(which, ran(line))
      expect(a.kind).toBe('is_error')
      expect(a.message).toContain(line)
    }
  })

  it('a last line that is not one JSON object is is_error, the line cut to 200 characters', () => {
    expect(readAnswer('run', ran('Process killed by signal')).message).toContain('not JSON: Process killed by signal')
    expect(readAnswer('run', ran('[1,2]')).message).toContain('not one JSON object')
    expect(readAnswer('run', ran('"x"')).message).toContain('not one JSON object')
    const long = readAnswer('taken-if', ran(`not json ${'y'.repeat(400)}`))
    expect(long.message).toContain('y'.repeat(190))
    expect(long.message).not.toContain('y'.repeat(200))
  })

  it('no output, a timeout and a signal are is_error', () => {
    expect(readAnswer('taken-if', ran('', { exitCode: 2 })).message).toContain('printed no answer')
    expect(readAnswer('taken-if', ran('{"taken":true}', { timedOut: true })).message).toContain('killed at the timeout')
    expect(readAnswer('run', ran('', { exitCode: null })).message).toContain('ended by a signal')
  })
})
