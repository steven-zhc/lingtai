import { describe, expect, it } from 'vitest'

import { AcceptanceNotPassed } from '../src/action.ts'
import { type DescribedPr, prDescription } from '../src/pr-description.ts'

const pr = (tickets: DescribedPr['tickets']): DescribedPr => ({
  title: null,
  summary: 'A summary the agent wrote.',
  tickets,
  ticketsAreIssues: true,
})

describe('a PR body lists acceptance not passed (#1658)', () => {
  it('a clean PR has no section', () => {
    const { body } = prDescription(pr([{ ticket: '5', title: 'Five', open: true, acceptance: null }]))
    expect(body).not.toContain('Acceptance not passed')
  })

  it('a flagged ticket is listed with its use cases and screenshot', () => {
    const { body } = prDescription(
      pr([
        {
          ticket: '5',
          title: 'Five',
          open: true,
          acceptance: [
            {
              environment: 'web',
              why: 'red',
              casesPath: 'tickets/5/cases.md',
              reason: null,
              useCases: [{ name: 'A card opens', line: 3, status: 'failed', screenshot: '/runs/x/shot.png' }],
            },
          ],
        },
        { ticket: '6', title: 'Six', open: true, acceptance: null },
      ]),
    )
    expect(body).toContain('#5 — acceptance not passed')
    expect(body).toContain(
      'A card opens (line 3): failed — screenshot (on the conducting machine, not linked): `/runs/x/shot.png`',
    )
    expect(body).not.toContain('#6 —')
    // The agent's summary stays first and the list of tickets stays below it.
    expect(body.indexOf('A summary')).toBeLessThan(body.indexOf('Acceptance not passed'))
    expect(body.indexOf('Acceptance not passed')).toBeLessThan(body.indexOf('Closes #5'))
  })

  it('a landing says its dispute and ruling under the red heading, and an older row says nothing more (#1859)', () => {
    const row = (reason: string | null): DescribedPr['tickets'] => [
      {
        ticket: '5',
        title: 'Five',
        open: true,
        acceptance: [
          {
            environment: 'web',
            why: 'red',
            casesPath: 'tickets/5/cases.md',
            reason,
            useCases: [{ name: 'A card opens', line: 3, status: 'failed', screenshot: null }],
          },
        ],
      },
    ]
    const said = prDescription(pr(row('the implementer disputed: wrong\nruling: a person decides'))).body
    expect(said).toContain(
      '#5 — acceptance not passed\n  > the implementer disputed: wrong\n  > ruling: a person decides',
    )
    expect(said.indexOf('> ruling')).toBeLessThan(said.indexOf('A card opens (line 3)'))
    expect(prDescription(pr(row(null))).body).not.toContain('  > ')
  })

  it('a ticket that passed with blocked lines lists each, with its ticket or as a Lingtai issue (#1826)', () => {
    const base = {
      part: 'seed',
      quote: 'taken-if refused',
      useCase: 'A card opens',
      caseKey: 'k1',
      stepIndex: 0,
      environment: 'web',
      url: null,
    } as const
    const { body } = prDescription(
      pr([
        {
          ticket: '5',
          title: 'Five',
          open: true,
          acceptance: [
            {
              environment: 'web',
              why: 'blocked',
              casesPath: 'tickets/5/cases.md',
              reason: null,
              useCases: [
                {
                  name: 'A card opens',
                  line: 3,
                  status: 'failed',
                  screenshot: null,
                  blocked: [
                    { ...base, line: 4, sentence: 'open it', ticket: '1830', lingtaiIssue: false },
                    { ...base, line: 6, sentence: 'see it', part: 'runner', ticket: null, lingtaiIssue: true },
                  ],
                },
              ],
            },
          ],
        },
      ]),
    )
    expect(body).toContain('#5 — acceptance passed with lines blocked by tooling')
    expect(body).toContain('line 4 was not checked: a seed of the project\'s failed: "taken-if refused" — #1830')
    expect(body).toContain('line 6 was not checked. This is a fault in Lingtai, not in your code: "taken-if refused"')
  })

  it('a quote with Markdown and a newline stays one list line that renders literally (#1989)', () => {
    const { body } = prDescription(
      pr([
        {
          ticket: '5',
          title: 'Five',
          open: true,
          acceptance: [
            {
              environment: 'web',
              why: 'blocked',
              casesPath: 'tickets/5/cases.md',
              reason: null,
              useCases: [
                {
                  name: 'A card opens',
                  line: 3,
                  status: 'failed',
                  screenshot: null,
                  blocked: [
                    {
                      line: 4,
                      sentence: 'open it',
                      useCase: 'A card opens',
                      caseKey: 'k',
                      stepIndex: 0,
                      environment: 'web',
                      part: 'runner',
                      quote: 'bad `tick` and *star*\nsecond',
                    },
                  ],
                },
              ],
            },
          ],
        },
      ]),
    )
    expect(body).toContain('"bad \\`tick\\` and \\*star\\* second"')
    expect(body).toContain('[Report it to Lingtai](https://github.com/steven-zhc/lingtai/issues/new?template=bug.yml&')
  })

  it('a quote cannot close an issue, strike text through or decode an entity (#1989)', () => {
    const quote = 'expected subject "fixes #123", Closes #4, resolved #5 ~~gone~~ &lt;b&gt;'
    const { body } = prDescription(
      pr([
        {
          ticket: '5',
          title: 'Five',
          open: true,
          acceptance: [
            {
              environment: 'web',
              why: 'blocked',
              casesPath: 'tickets/5/cases.md',
              reason: null,
              useCases: [
                {
                  name: 'A card opens',
                  line: 3,
                  status: 'failed',
                  screenshot: null,
                  blocked: [
                    {
                      line: 4,
                      sentence: 'open it',
                      useCase: 'A card opens',
                      caseKey: 'k',
                      stepIndex: 0,
                      environment: 'web',
                      part: 'runner',
                      quote,
                    },
                  ],
                },
              ],
            },
          ],
        },
      ]),
    )
    expect(body.split('was not checked')[1]!.split('\n---')[0]).not.toMatch(/\b(fix|clos|resolv)(e[sd]?|ed|es)?\s+#\d/i)
    expect(body).toContain('\\~\\~gone\\~\\~ \\&lt;b\\&gt;')
  })

  it('no cases are listed with their reason, or say none was given', () => {
    const flagged = (reason: string | null) =>
      prDescription(
        pr([
          {
            ticket: '5',
            title: 'Five',
            open: true,
            acceptance: [
              { environment: 'web', why: 'no-cases', casesPath: 'tickets/5/cases.md', reason, useCases: [] },
            ],
          },
        ]),
      ).body
    expect(flagged('a copy change')).toContain('#5 — no acceptance cases: a copy change')
    expect(flagged(null)).toContain('no acceptance cases: no reason is recorded')
  })

  it('a url screenshot is a link', () => {
    const { body } = prDescription(
      pr([
        {
          ticket: '5',
          title: 'Five',
          open: true,
          acceptance: [
            {
              environment: 'web',
              why: 'red',
              casesPath: 'x.md',
              reason: null,
              useCases: [{ name: 'A', line: 1, status: 'failed', screenshot: 'https://img.example/a.png' }],
            },
          ],
        },
      ]),
    )
    expect(body).toContain('[screenshot](https://img.example/a.png)')
  })

  it('every environment that passed unGreen is listed, not the last alone', () => {
    const flag = (environment: string, name: string) => ({
      environment,
      why: 'red' as const,
      casesPath: 'x.md',
      reason: null,
      useCases: [{ name, line: 1, status: 'failed' as const, screenshot: null }],
    })
    const { body } = prDescription(
      pr([
        {
          ticket: '5',
          title: 'Five',
          open: true,
          acceptance: [flag('web', 'First use'), flag('mobile', 'Second use')],
        },
      ]),
    )
    expect(body).toContain('First use')
    expect(body).toContain('Second use')
    expect(body).toContain('(web)')
    expect(body).toContain('(mobile)')
  })

  it('an unread record is listed as unread, never taken as a pass', () => {
    const { body } = prDescription(pr([{ ticket: '5', title: 'Five', open: true, acceptance: 'unread' }]))
    expect(body).toContain('#5 — acceptance could not be read')
  })
})

describe('a PR body links screenshots through the board (#1676)', () => {
  const RUN = 'pass-0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d'
  const FILE = `/home/u/.lingtai/runs/proj/${RUN}/verify/1-0/allure-results/abc-attachment.png`
  const withShot = (screenshot: string, board: DescribedPr['board']) =>
    prDescription({
      ...pr([
        {
          ticket: '5',
          title: 'Five',
          open: true,
          acceptance: [
            {
              environment: 'web',
              why: 'red',
              casesPath: 'tickets/5/cases.md',
              reason: null,
              useCases: [{ name: 'A card opens', line: 3, status: 'failed', screenshot }],
            },
          ],
        },
      ]),
      board,
    }).body

  it('shows the reason cases were declined', () => {
    const { body } = prDescription(
      pr([
        {
          ticket: '5',
          title: 'Five',
          open: true,
          acceptance: [
            {
              environment: 'web',
              why: 'no-cases',
              casesPath: 'e2e/5.md',
              reason: 'a refactor with no page',
              useCases: [],
            },
          ],
        },
      ]),
    )
    expect(body).toContain('no acceptance cases: a refactor with no page')
  })

  it('links a verify/ screenshot when the host is reachable', () => {
    const body = withShot(FILE, { host: '10.1.2.3', origin: 'http://10.1.2.3:3000' })
    expect(body).toContain(`[screenshot](http://10.1.2.3:3000/api/verify/${RUN}/1-0/abc-attachment.png)`)
  })

  it.each([
    ['unset', null],
    ['absent', undefined],
    ['0.0.0.0', { host: '0.0.0.0', origin: 'http://127.0.0.1:3000' }],
    ['::', { host: '::', origin: 'http://[::1]:3000' }],
    ['localhost', { host: 'localhost', origin: 'http://localhost:3000' }],
    ['127.0.0.1', { host: '127.0.0.1', origin: 'http://127.0.0.1:3000' }],
    ['0:0:0:0:0:0:0:1', { host: '0:0:0:0:0:0:0:1', origin: 'http://[::1]:3000' }],
    ['::ffff:127.0.0.1', { host: '::ffff:127.0.0.1', origin: 'http://127.0.0.1:3000' }],
  ])('prints the path for host %s', (_name, board) => {
    const body = withShot(FILE, board)
    expect(body).toContain(`not linked): \`${FILE}\``)
    expect(body).not.toContain('/api/verify/')
  })

  it('prints a path outside verify/ even with a reachable host', () => {
    const body = withShot('/runs/x/shot.png', { host: '10.1.2.3', origin: 'http://10.1.2.3:3000' })
    expect(body).toContain('not linked): `/runs/x/shot.png`')
  })
})

describe('the cases a fix round changed (#1714)', () => {
  const pr = (amended: unknown): Parameters<typeof prDescription>[0] => ({
    title: null,
    summary: null,
    ticketsAreIssues: true,
    tickets: [{ ticket: '1714', title: 'cases', open: true, amended } as never],
  })

  it('lists each round, each changed line, and the sentence of the ticket behind it', () => {
    const { body } = prDescription(
      pr([
        {
          round: 1,
          edits: [
            { line: 5, now: 'check: the heading = "Hello"', quote: 'The heading says Hello\nwhen the page opens.' },
          ],
        },
        { round: 2, edits: [{ line: 9, now: '', quote: 'Nothing else is shown.' }] },
      ]),
    )
    expect(body).toContain('**Acceptance cases changed in fix rounds**')
    expect(body).toContain('#1714 — round 1')
    expect(body).toContain('line 5 is now `check: the heading = "Hello"`')
    expect(body).toContain('> The heading says Hello when the page opens.')
    expect(body).toContain('#1714 — round 2')
    expect(body).toContain('line 9 is now (removed)')
  })

  it('says so where the record could not be read, and writes nothing where no round changed the cases', () => {
    expect(prDescription(pr('unread')).body).toContain('the changes to its cases could not be read')
    expect(prDescription(pr(null)).body).not.toContain('Acceptance cases changed')
  })
})

describe('a PR body shows each sentence beside its translation (0132 §8)', () => {
  const ticket = (translated: unknown) =>
    ({ ticket: '1820', title: 'sentences', open: true, translated }) as DescribedPr['tickets'][number]

  it('lists every sentence with the step it was translated to', () => {
    const { body } = prDescription(
      pr([
        ticket([
          {
            sentence: 'the Upcoming line does not say Overdue',
            step: 'check: the line of "X" does not contain "Overdue"',
          },
          { sentence: 'open the board', step: 'do: open /board' },
        ]),
      ]),
    )
    expect(body).toContain('**Acceptance cases: each sentence and what it was translated to**')
    expect(body).toContain(
      '  - the Upcoming line does not say Overdue → `check: the line of "X" does not contain "Overdue"`',
    )
    expect(body).toContain('  - open the board → `do: open /board`')
  })

  it('has no section where nothing was translated, and says so where the record could not be read', () => {
    expect(prDescription(pr([ticket(null)])).body).not.toContain('translated to')
    expect(prDescription(pr([ticket([])])).body).not.toContain('translated to')
    expect(prDescription(pr([ticket('unread')])).body).toContain('its translated cases could not be read')
  })
})

describe('a PR body says acceptance was skipped on the verification path (#1858)', () => {
  it('names the files and the use cases that did not run', () => {
    const { body } = prDescription(
      pr([
        {
          ticket: '5',
          title: 'Five',
          open: true,
          acceptance: [
            {
              environment: 'web',
              why: 'verification-path',
              casesPath: 'tickets/5/cases.md',
              reason: null,
              files: ['packages/verify/src/cases.ts'],
              useCases: [{ name: 'A card opens', line: 3, status: 'skipped', screenshot: null }],
            },
          ],
        },
      ]),
    )
    expect(body).toContain('#5 — acceptance skipped: this change is the verification path')
    expect(body).toContain('`packages/verify/src/cases.ts`')
    expect(body).toContain('A card opens (line 3): skipped')
    expect(body).not.toContain('no acceptance cases')
  })
})

describe('a PR body lists the lines that could not be tested (#2005)', () => {
  const uc = (untested?: { line: number; step: string; reason: string }[], blocked = false) => ({
    name: 'A card opens',
    line: 3,
    status: 'passed' as const,
    screenshot: null,
    ...(untested === undefined ? {} : { untested }),
    ...(blocked
      ? {
          blocked: [
            {
              line: 7,
              sentence: 'open it',
              useCase: 'A card opens',
              caseKey: 'k1',
              stepIndex: 0,
              environment: 'web',
              part: 'runner' as const,
              quote: 'q',
              ticket: null,
              lingtaiIssue: true,
            },
          ],
        }
      : {}),
  })
  const body = (a: Record<string, unknown>) =>
    prDescription(
      pr([
        {
          ticket: '5',
          title: 'Five',
          open: true,
          acceptance: [
            { environment: 'web', why: 'untested', casesPath: 'c.md', reason: null, useCases: [uc()], ...a } as never,
          ],
        },
      ]),
    ).body

  it('one untested line is listed with its reason', () => {
    const b = body({ useCases: [uc([{ line: 5, step: 'check: align', reason: 'the stylesheet did not load' }])] })
    expect(b).toContain('#5 — acceptance passed with lines that could not be tested')
    expect(b).toContain('line 5 could not be tested: check: align — the stylesheet did not load')
    expect(b).not.toContain('no acceptance cases')
  })

  it('every check untested says nothing could be tested', () => {
    const b = body({ nothingTested: true, useCases: [uc([{ line: 5, step: 'check: a', reason: 'r' }])] })
    expect(b).toContain('#5 — not accepted: nothing could be tested')
    expect(b).toContain('line 5 could not be tested')
  })

  it('untested beside blocked keeps the blocked heading and lists both', () => {
    const b = body({ why: 'blocked', useCases: [uc([{ line: 5, step: 'check: a', reason: 'r' }], true)] })
    expect(b).toContain('acceptance passed with lines blocked by tooling')
    expect(b).toContain('line 5 could not be tested')
  })

  it('an address with characters markdown would read is escaped', () => {
    const b = body({
      useCases: [uc([{ line: 5, step: 'check: *a*', reason: 'https://cdn.example/a_b_c.css [x](y) did not load' }])],
    })
    expect(b).not.toContain('*a*')
    expect(b).not.toContain('[x](y)')
  })

  it('a row written before it has no untested lines and reads as it did', () => {
    const old = AcceptanceNotPassed.parse({
      environment: 'web',
      why: 'blocked',
      reason: null,
      useCases: [{ name: 'n', line: 3, status: 'passed', screenshot: null }],
    })
    expect(old.nothingTested).toBeUndefined()
    expect(old.useCases[0]!.untested).toBeUndefined()
  })
})
