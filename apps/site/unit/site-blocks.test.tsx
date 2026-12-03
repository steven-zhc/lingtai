import { readFileSync } from 'node:fs'

import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { Document } from '../src/app/docs/document'

const page = (file: string) =>
  readFileSync(new URL(`../../../doc/${file}`, import.meta.url), 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '')

const draw = (body: string, lang: 'en' | 'zh' = 'en', slug = 'fit') =>
  renderToStaticMarkup(<Document slug={slug} source={`${slug}.md`} body={body} published={[]} lang={lang} />)

/** A page asks for a block with `<!-- site: NAME -->` above a list, paragraph
 * or table. GitHub hides the comment; the site draws the block, and draws the
 * English and the Chinese page alike because the comment is in both. */
describe('the blocks a page asks for', () => {
  for (const [lang, dir] of [
    ['en', ''],
    ['zh', 'zh/'],
  ] as const) {
    it(`draws ${dir}fit.md`, () => {
      const html = draw(page(`${dir}fit.md`), lang)
      expect(html).toContain('<ol class="b-chips">')
      expect(html).toContain('<p class="b-callout">')
      expect(html).toContain('<ul class="b-cards">')
      expect(html.match(/class="b-tag"/g)).toHaveLength(3)
      expect(html.match(/class="b-foot"/g)).toHaveLength(3)
      expect(html).toMatch(/<div class="b-panel"><p>[\s\S]*<ul>/)
      expect(html).toContain('<ol class="b-steps">')
      expect(html.match(/class="b-who"/g)).toHaveLength(3)
      expect(html.match(/class="b-half"/g)).toHaveLength(2)
      expect(html).not.toContain('site:')
    })

    it(`draws ${dir}tickets.md`, () => {
      const html = draw(page(`${dir}tickets.md`), lang, 'tickets')
      expect(html).toContain('<p class="b-callout">')
      expect(html.match(/<ul class="b-cards">/g)).toHaveLength(2)
      expect(html).toContain('<table class="b-keytable">')
      expect(html).toContain('<ul class="b-compare">')
      expect(html).toContain('<ul class="b-todo">')
      expect(html.match(/class="b-foot"/g)).toHaveLength(5)
    })
  }

  it('draws a cards block of two items in two columns', () => {
    expect(draw('<!-- site: cards -->\n- **A.** one\n- **B.** two\n')).toContain('<ul class="b-cards b-two">')
  })

  it('draws a pair as two equal choices, footers marked as in cards', () => {
    const html = draw('<!-- site: pair -->\n- **Team.** one\n\n  *Pick it when* others work here.\n- **Solo.** two\n')
    expect(html).toContain('<ul class="b-pair">')
    expect(html).toContain('<p class="b-foot">')
  })

  it('leaves a list with no comment above it, or an unknown name, as it was', () => {
    expect(draw('- one\n- two\n')).not.toContain('b-')
    expect(draw('<!-- site: nothing -->\n- one\n')).not.toContain('b-')
    expect(draw('<!-- a note -->\n- one\n')).not.toContain('b-')
  })
})
