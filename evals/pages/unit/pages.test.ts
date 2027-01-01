/**
 * The saved copies of the two pages, read as text. A saved page is not compared with the script: a case keeps its
 * page when the script changes later (#2019).
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const casesDir = fileURLToPath(new URL('../../layout/cases', import.meta.url))
const read = (name: string): string => readFileSync(`${casesDir}/${name}/page.html`, 'utf8')
const count = (s: string, re: RegExp): number => [...s.matchAll(re)].length

describe.each(['align/row-by-title-and-member', 'align/absent-among-near-names'])('saved loans page %s', (name) => {
  const html = read(name)
  const rows = html.split('\n').filter((l) => l.startsWith('<tr><td><a'))

  it('has 70 rows and 70 title links, and one heading "Loans"', () => {
    expect(rows).toHaveLength(70)
    expect(count(html, /<a href="[^"]*">[^<]+<\/a>/g)).toBe(70)
    expect(count(html, /<h[1-6][^>]*>Loans</g)).toBe(1)
  })

  it('has exactly nine "The Salt Road", and Jon Marsh lent one in row 50 only', () => {
    expect(count(html, />The Salt Road</g)).toBe(9)
    const salt = rows.flatMap((r, i) => (r.includes('>The Salt Road<') ? [i + 1] : []))
    expect(salt).toContain(50)
    const jonSalt = salt.filter((i) => rows[i - 1]!.includes('<td>Jon Marsh</td>'))
    expect(jonSalt).toEqual([50])
  })

  it('has Jon Marsh beside another title', () => {
    const others = rows.filter((r) => r.includes('<td>Jon Marsh</td>') && !r.includes('>The Salt Road<'))
    expect(others).toHaveLength(1)
  })

  it('has 70 of each button, and only row 50 has "Return" lower', () => {
    expect(count(html, />Renew</g)).toBe(70)
    expect(count(html, />Return</g)).toBe(70)
    const lowered = rows.flatMap((r, i) => (r.includes('top:3px') ? [i + 1] : []))
    expect(lowered).toEqual([50])
    expect(rows[49]).toContain('<button style="position:relative;top:3px">Return</button>')
    expect(html).not.toContain('top:3px">Renew')
  })

  it('has "Rose" nowhere, hidden text and title included', () => {
    expect(html).not.toContain('Rose')
  })
})

describe.each(['space/hours-of-one-branch', 'align/edit-under-notices'])('saved branches page %s', (name) => {
  const html = read(name)
  const sections = html.split('<section ').slice(1)

  it('has the panels in order, each with Opening hours, Staff and Notices in order', () => {
    expect(sections.map((s) => /<h2[^>]*>([^<]+)</.exec(s)![1])).toEqual([
      'Old Mill',
      'North Quay',
      'Green Hill',
      'Castle Gate',
      'Market Row',
      'Old Mill Lane',
    ])
    for (const s of sections) {
      expect([...s.matchAll(/<h3[^>]*>([^<]+)</g)].map((m) => m[1])).toEqual(['Opening hours', 'Staff', 'Notices'])
    }
  })

  it('has one "Edit" in each group, 18 in all', () => {
    for (const s of sections) {
      const groups = s.split('role="group"').slice(1)
      expect(groups).toHaveLength(3)
      for (const g of groups) expect(count(g, /<button>Edit<\/button>/g)).toBe(1)
    }
    expect(count(html, />Edit</g)).toBe(18)
  })

  it('has North Quay\'s "Opening hours" group second, inside North Quay, with a solid background', () => {
    const groupTags = [...html.matchAll(/<div[^>]*role="group"[^>]*aria-labelledby="[^"]*-hours"[^>]*>/g)]
    expect(groupTags).toHaveLength(6)
    const second = sections[1]!
    expect(second).toContain('<h2 id="branch-2">North Quay</h2>')
    const tag = /<div[^>]*role="group"[^>]*-hours"[^>]*>/.exec(second)![0]
    expect(tag).toMatch(/background:#[0-9a-f]{6}[";]/)
  })

  it('has the third "Edit" under Old Mill\'s Notices', () => {
    const edits = [...html.matchAll(/>Edit</g)].map((m) => m.index!)
    const notices = html.indexOf('>Notices<')
    const nextGroup = html.indexOf('</section>', notices)
    expect(edits[2]).toBeGreaterThan(notices)
    expect(edits[2]).toBeLessThan(nextGroup)
    expect(html.indexOf('>Old Mill<')).toBeLessThan(notices)
  })
})

describe('the two copies of a page', () => {
  it('are one file', () => {
    expect(read('align/row-by-title-and-member')).toBe(read('align/absent-among-near-names'))
    expect(read('space/hours-of-one-branch')).toBe(read('align/edit-under-notices'))
  })
})
