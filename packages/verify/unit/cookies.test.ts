import { describe, expect, it } from 'vitest'

import { parseCookies } from '../src/cookies.ts'

const row = (...f: string[]) => f.join('\t')

describe('parseCookies', () => {
  it('reads a curl jar: comments and blanks skipped, #HttpOnly_ marks httpOnly, expiry 0 is a session cookie', () => {
    const text = [
      '# Netscape HTTP Cookie File',
      '',
      row('127.0.0.1', 'FALSE', '/', 'FALSE', '0', 'sid', 'abc'),
      '#HttpOnly_.example.com\tTRUE\t/app\tTRUE\t1900000000\tauth\tx y',
    ].join('\n')
    expect(parseCookies(text)).toEqual({
      cookies: [
        { name: 'sid', value: 'abc', domain: '127.0.0.1', path: '/', expires: -1, httpOnly: false, secure: false },
        {
          name: 'auth',
          value: 'x y',
          domain: '.example.com',
          path: '/app',
          expires: 1900000000,
          httpOnly: true,
          secure: true,
        },
      ],
    })
  })

  it('an empty file has no cookies', () => {
    expect(parseCookies('')).toEqual({ cookies: [] })
  })

  it('a row that is not seven fields is an error naming the line', () => {
    const r = parseCookies(`${row('a', 'FALSE', '/', 'FALSE', '0', 'n')}\n`)
    expect(r).toEqual({ error: expect.stringContaining('line 1') })
  })

  it('a bad secure or expiry field is an error', () => {
    expect('error' in parseCookies(row('a', 'FALSE', '/', 'MAYBE', '0', 'n', 'v'))).toBe(true)
    expect('error' in parseCookies(row('a', 'FALSE', '/', 'TRUE', 'soon', 'n', 'v'))).toBe(true)
  })
})
