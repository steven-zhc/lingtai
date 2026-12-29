import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { type BlockedLine, REPORT_URL_MAX, reportLink } from '../src/blocked-line.ts'

const line = (over: Partial<BlockedLine> = {}): BlockedLine => ({
  line: 12,
  sentence: 'the page says Merged',
  useCase: 'UC1',
  caseKey: 'k',
  stepIndex: 0,
  environment: 'e2e',
  part: 'runner',
  quote: 'boom',
  ...over,
})

const param = (link: string, k: string): string | null => new URL(link).searchParams.get(k)

describe('reportLink', () => {
  it('opens the bug form for each part Lingtai is at fault for', () => {
    const r = reportLink(line(), '1.2.3')
    const t = reportLink(line({ part: 'translation' }), '1.2.3')
    expect(r).toMatch(/^https:\/\/github\.com\/steven-zhc\/lingtai\/issues\/new\?template=bug\.yml&/)
    expect(param(r!, 'title')).toBe('acceptance: the runner failed on a step')
    expect(param(t!, 'title')).toBe('acceptance: the translation failed on a step')
    expect(param(r!, 'evidence')).toContain('Lingtai 1.2.3')
    expect(param(r!, 'problem')).toContain('This report is public.')
    expect(param(r!, 'done-when')).toBeNull()
  })

  it('gives a seed and an old line with a ticket no link, and never sends the project', () => {
    expect(reportLink(line({ part: 'seed' }), 'v')).toBeNull()
    expect(reportLink(line({ ticket: '12' }), 'v')).toBeNull()
    const link = reportLink(line(), 'v')!
    for (const private_ of ['UC1', 'e2e']) expect(decodeURIComponent(link)).not.toContain(private_)
  })

  it('keeps Markdown, #, &, brackets and line breaks whole, and no raw ) in the address', () => {
    const quote = '# head & [x](y)\n```js\nbad\n```\nline two (a)'
    const link = reportLink(line({ quote }), 'v')!
    expect(param(link, 'evidence')).toContain(`\`\`\`\`\n${quote}\n\`\`\`\``)
    expect(link).not.toMatch(/[()']/)
  })

  it('cuts a 20,000-character quote under the cap and says so, and survives an emoji at the cut', () => {
    const big = reportLink(line({ quote: 'x'.repeat(20_000) }), 'v')!
    expect(big.length).toBeLessThanOrEqual(REPORT_URL_MAX)
    expect(param(big, 'evidence')).toContain('… (cut)')
    for (let pad = 0; pad < 12; pad++) {
      const link = reportLink(line({ quote: `${'a'.repeat(pad)}${'😀'.repeat(3000)}` }), 'v')!
      expect(link.length).toBeLessThanOrEqual(REPORT_URL_MAX)
    }
    const sentence = reportLink(line({ sentence: 'y'.repeat(20_000), quote: 'z'.repeat(20_000) }), 'v')!
    expect(sentence.length).toBeLessThanOrEqual(REPORT_URL_MAX)
  })

  it('writes a path under a home as ~', () => {
    const link = reportLink(
      line({ quote: 'ENOENT /Users/alice/proj/a.ts and /home/bob/x and C:\\Users\\carol\\y' }),
      'v',
    )!
    const ev = param(link, 'evidence')!
    expect(ev).toContain('~/proj/a.ts')
    expect(ev).toContain('~/x')
    expect(ev).not.toMatch(/alice|bob|carol/)
  })

  it('writes a home path whose user name has a space as ~, and survives half an emoji', () => {
    const link = reportLink(line({ quote: 'x C:\\Users\\Alice Smith\\project\\a.ts and /Users/Bob Jones/p' }), 'v')!
    const ev = param(link, 'evidence')!
    expect(ev).not.toMatch(/Alice|Smith|Bob|Jones/)
    expect(ev).toContain('~/project\\a.ts')
    const split = `${'a'.repeat(1199)}😀`.slice(0, 1200)
    expect(() => reportLink(line({ quote: split }), 'v')).not.toThrow()
  })

  it('fills only fields the bug form has', () => {
    const form = readFileSync(new URL('../../../.github/ISSUE_TEMPLATE/bug.yml', import.meta.url), 'utf8')
    const ids = [...form.matchAll(/^\s+id: (\S+)$/gm)].map((m) => m[1])
    const keys = [...new URL(reportLink(line(), 'v')!).searchParams.keys()]
    expect(keys.filter((k) => k !== 'template' && k !== 'title' && !ids.includes(k))).toEqual([])
    expect(keys).toEqual(expect.arrayContaining(['problem', 'want', 'watch-out', 'evidence']))
  })
})
