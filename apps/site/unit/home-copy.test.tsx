import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { DEMO_TICKET } from '@/app/demo-ticket'
import { HomePage } from '@/app/home'
import { parseBooks } from '@/lib/books'
import { HOME_COPY, type HomeCopy } from '@/lib/home-copy'

import { BOOKS_FILE_FIXTURE } from './books-fixture'

/**
 * #1662: every word on the front page comes from `HOME_COPY.en`. The dictionary below is made from it by
 * walking it, so it cannot drift: each string becomes `「its.path」`, each function returns that, and lists keep
 * their lengths. Rendered with it, nothing English may be left outside data.
 */

/** The dictionary with every value its own key, so a word that did not come from it is still English. */
function keyed(value: unknown, at: string): unknown {
  if (typeof value === 'string') return `「${at}」`
  if (typeof value === 'function') return () => `「${at}」`
  if (Array.isArray(value)) return value.map((v, i) => keyed(v, `${at}.${i}`))
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, keyed(v, at === '' ? k : `${at}.${k}`)]))
  }
  return value
}

const TEST_COPY = keyed(HOME_COPY.en, '') as HomeCopy

/** The markup of one element and everything in it, cut from the first opening tag that matches. */
function without(html: string, open: RegExp, close: string): string {
  let out = html
  for (let m = open.exec(out); m; m = open.exec(out)) {
    const end = out.indexOf(close, m.index)
    out = out.slice(0, m.index) + out.slice(end + close.length)
  }
  return out
}

const decode = (s: string) =>
  s
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')

/** The words left in a text once the keys and the data are taken out. */
function words(text: string, data: string[]): string[] {
  let t = decode(text).replace(/「[^」]*」/g, ' ')
  for (const d of data) t = t.split(d).join(' ')
  // A host or a path is data, not a word: `api.openai.com`, `~/.npmrc`.
  t = t.replace(/\S*(?:[A-Za-z]\.[A-Za-z]|\/)\S*/g, ' ')
  return t.match(/[A-Za-z][A-Za-z'’-]*/g) ?? []
}

describe('the front page says nothing that is not in the dictionary', () => {
  const books = parseBooks(structuredClone(BOOKS_FILE_FIXTURE))
  if (books === null) throw new Error('the books fixture does not parse')
  // Data, taken from where it comes from and never typed here: the demo ticket and the fixture's own titles.
  const data = [DEMO_TICKET.title, ...books.receipts.flatMap((r) => ('title' in r ? [r.title] : []))]

  for (const [name, withBooks] of [
    ['without the books', null],
    ['with the books', books],
  ] as const) {
    it(`leaves no English text node of three words or more, ${name}`, () => {
      let html = renderToStaticMarkup(<HomePage books={withBooks} lang="en" copy={TEST_COPY} />)
      // The chrome is #1660's; commands and code are not copy.
      html = without(html, /<header class="bar">/, '</header>')
      html = without(html, /<footer class="foot">/, '</footer>')
      html = without(html, /<div class="command[^"]*">/, '</div>')
      html = without(html, /<code[ >]/, '</code>')
      html = without(html, /<style[ >]/, '</style>')
      const left: string[] = []
      // Text nodes.
      for (const node of html.split(/<[^>]*>/)) {
        if (words(node, data).length >= 3) left.push(decode(node).replace(/\s+/g, ' ').trim())
      }
      // The words a reader does not see: alt, aria-label and title.
      for (const m of html.matchAll(/\s(?:alt|aria-label|title)="([^"]*)"/g)) {
        if (words(m[1]!, data).length >= 3) left.push(`${decode(m[0]).trim()}`)
      }
      expect(left, `English left inline:\n${left.join('\n')}`).toEqual([])
    })
  }

  it('makes the dictionary the whole of what it draws: every key is on the page', () => {
    const html = renderToStaticMarkup(<HomePage books={books} lang="en" copy={TEST_COPY} />)
    expect(html).toContain('「hero.title」')
    expect(html).toContain('「failurePaths.items.api.what」')
    expect(html).toContain('「why.ledger.rows.7.lingtai」')
    expect(html).toContain('「books.title」')
  })
})

describe('another dictionary can say different words', () => {
  it('takes translated lane names and subtitles, and stamps, without a cast', () => {
    const en = HOME_COPY.en
    const other: HomeCopy = {
      ...en,
      books: { ...en.books, stamps: { typical: 'a', landed: 'b', notLanded: 'c' } },
      replay: { ...en.replay, receipt: { ...en.replay.receipt, stamp: 'b' } },
      failurePaths: {
        ...en.failurePaths,
        stage: {
          ...en.failurePaths.stage,
          laneName: ['x', 'y', 'z'],
          laneSub: [
            ['1', '2'],
            ['3', '4'],
            ['5', '6'],
          ],
        },
      },
    }
    expect(other.failurePaths.stage.laneName).toEqual(['x', 'y', 'z'])
  })

  it('renders the stamps from the dictionary, so no stamp is English', () => {
    const html = renderToStaticMarkup(
      <HomePage books={parseBooks(structuredClone(BOOKS_FILE_FIXTURE))} lang="en" copy={TEST_COPY} />,
    )
    expect(html).toContain('「books.stamps.typical」')
    expect(html).toContain('「books.stamps.landed」')
    expect(html).toContain('「books.stamps.notLanded」')
    expect(html).toContain('「replay.receipt.stamp」')
  })
})

describe('what a script writes is not English inline either', () => {
  const dir = path.resolve(import.meta.dirname, '../src/app')

  /** The source with its comments taken out, so a sentence in a comment is not a word on the page. */
  const code = async (file: string) =>
    (await readFile(path.join(dir, file), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')

  /**
   * A quoted literal that reads as words: one capitalised word, or two or more words of letters. A class
   * list and the `'use client'` directive are not words a reader reads.
   */
  const spoken = (source: string) =>
    [...source.matchAll(/(['"`])((?:\\.|(?!\1)[^\\\n])*)\1/g)]
      .filter((m) => !/(?:className|class|id|role|type)=$/.test(source.slice(0, m.index)) && m[2] !== 'use client')
      .map((m) => m[2]!)
      .filter((s) => /^[A-Z][a-z]+$/.test(s) || /^[A-Za-z]+( [A-Za-z]+)+$/.test(s) || /^[A-Z]{3,}( [A-Z]+)*$/.test(s))

  it.each([
    'failure-paths-stage.tsx',
    'copy-command.tsx',
    'film.tsx',
    'shots.tsx',
    'route-arrow.tsx',
    'replay-receipt.tsx',
    'books-section.tsx',
    'receipt.tsx',
  ])('%s has no quoted literal that reads as words', async (file) => {
    const hits = spoken(await code(file))
    expect(hits, `English in ${file}:\n${hits.join('\n')}`).toEqual([])
  })
})

/** #1663: the Chinese front page. */
describe('the Chinese dictionary has the English one’s shape', () => {
  // The two keys only the Chinese page fills: `null` in English, a string in Chinese.
  const ONLY_CHINESE = new Set(['hero.source', 'hero.subtitle'])

  /** Every path where `a` and `b` differ in kind, in length, or in which keys they have. */
  function mismatches(a: unknown, b: unknown, at: string): string[] {
    if (ONLY_CHINESE.has(at)) return typeof b === 'string' ? [] : [`${at}: not a string in zh`]
    const kind = (v: unknown) => (v === null ? 'null' : Array.isArray(v) ? 'list' : typeof v)
    if (kind(a) !== kind(b)) return [`${at}: ${kind(a)} in en, ${kind(b)} in zh`]
    if (Array.isArray(a) && Array.isArray(b)) {
      const out = a.length === b.length ? [] : [`${at}: ${a.length} items in en, ${b.length} in zh`]
      return [...out, ...a.slice(0, b.length).flatMap((v, i) => mismatches(v, b[i], `${at}.${i}`))]
    }
    if (a !== null && typeof a === 'object' && b !== null && typeof b === 'object') {
      const ka = Object.keys(a)
      const kb = Object.keys(b)
      const at2 = (k: string) => (at === '' ? k : `${at}.${k}`)
      return [
        ...ka.filter((k) => !kb.includes(k)).map((k) => `${at2(k)}: missing in zh`),
        ...kb.filter((k) => !ka.includes(k)).map((k) => `${at2(k)}: extra in zh`),
        ...ka.filter((k) => kb.includes(k)).flatMap((k) => mismatches((a as never)[k], (b as never)[k], at2(k))),
      ]
    }
    return []
  }

  it('has every key, every list length and every kind of value the English one has', () => {
    const left = mismatches(HOME_COPY.en, HOME_COPY.zh, '')
    expect(left, `zh differs from en:\n${left.join('\n')}`).toEqual([])
  })

  it('sees a key that is missing, a list that is short and a value of another kind', () => {
    const zh = HOME_COPY.zh
    const { link: _link, ...edges } = zh.edges
    const broken = {
      ...zh,
      edges,
      replay: { ...zh.replay, scenes: zh.replay.scenes.slice(1) },
      setup: { ...zh.setup, start: 1 },
    }
    const left = mismatches(HOME_COPY.en, broken, '')
    expect(left).toEqual(
      expect.arrayContaining([
        'edges.link: missing in zh',
        'replay.scenes: 5 items in en, 4 in zh',
        'setup.start: string in en, number in zh',
      ]),
    )
  })

  it('fills the two Chinese-only keys, and leaves them null in English', () => {
    expect(HOME_COPY.en.hero.source).toBeNull()
    expect(HOME_COPY.en.hero.subtitle).toBeNull()
    expect(HOME_COPY.zh.hero.source).not.toBeNull()
    expect(HOME_COPY.zh.hero.subtitle).not.toBeNull()
  })
})

describe('the Chinese front page', () => {
  const books = parseBooks(structuredClone(BOOKS_FILE_FIXTURE))
  if (books === null) throw new Error('the books fixture does not parse')
  const render = (b: typeof books | null) => renderToStaticMarkup(<HomePage books={b} lang="zh" copy={HOME_COPY.zh} />)

  it('says the operator’s words, character for character', () => {
    // Typed here from the ticket, never read from the dictionary.
    const html = render(null)
    expect(html).toContain('支持 Claude Code、Codex 与 Copilot')
    expect(html).toContain('经始灵台，经之营之。<br/>庶民攻之，不日成之。')
    expect(html).toContain('<cite>——《诗经·大雅·灵台》</cite>')
    expect(html).toContain('<p class="hero-subtitle">群工并作，一台明鉴。</p>')
    expect(html).toContain(
      'Lingtai 管着每张票的一生：派给 agent 去做，出错交回去修，过了检查和评审才落地，最后留一张可核对的收据。',
    )
  })

  it('puts the source and the subtitle between the slogan and the lede', () => {
    const html = render(null)
    const at = (s: string) => html.indexOf(s)
    expect(at('</h1>')).toBeGreaterThan(0)
    expect(at('hero-source')).toBeGreaterThan(at('</h1>'))
    expect(at('hero-subtitle')).toBeGreaterThan(at('hero-source'))
    expect(at('class="lede"')).toBeGreaterThan(at('hero-subtitle'))
  })

  it('draws neither on the English page', () => {
    const html = renderToStaticMarkup(<HomePage books={null} lang="en" />)
    expect(html).not.toContain('hero-source')
    expect(html).not.toContain('hero-subtitle')
    expect(html).not.toContain('<cite>')
  })

  for (const [name, withBooks] of [
    ['without the books', null],
    ['with the books', books],
  ] as const) {
    it(`leaves no English text node of three words or more, ${name}`, () => {
      let html = render(withBooks)
      html = without(html, /<header class="bar">/, '</header>')
      html = without(html, /<footer class="foot">/, '</footer>')
      html = without(html, /<div class="command[^"]*">/, '</div>')
      html = without(html, /<code[ >]/, '</code>')
      html = without(html, /<style[ >]/, '</style>')
      // Data, and the names of the products, which are written as they are.
      const data = [
        DEMO_TICKET.title,
        ...books.receipts.flatMap((r) => ('title' in r ? [r.title] : [])),
        'Claude Code',
        'Codex',
        'Copilot',
      ]
      const left: string[] = []
      for (const node of html.split(/<[^>]*>/)) {
        if (words(node, data).length >= 3) left.push(decode(node).replace(/\s+/g, ' ').trim())
      }
      for (const m of html.matchAll(/\s(?:alt|aria-label|title)="([^"]*)"/g)) {
        if (words(m[1]!, data).length >= 3) left.push(`${decode(m[0]).trim()}`)
      }
      expect(left, `English left inline:\n${left.join('\n')}`).toEqual([])
    })
  }

  it('has a Chinese twin for each English word that CSS draws', async () => {
    const css = await readFile(path.resolve(import.meta.dirname, '../src/app/home.css'), 'utf8')
    for (const selector of ['.fp-chips', '.fp-bound', '.ledger td.lg-a', '.ledger td.lg-b']) {
      const escaped = selector.replace(/[.]/g, '\\.')
      expect(css, `${selector} has no :lang(zh-CN) rule`).toMatch(new RegExp(`${escaped}:lang\\(zh-CN\\)::before`))
    }
  })
})
