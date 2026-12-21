import { readdirSync, readFileSync } from 'node:fs'

import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { Document } from '../src/app/docs/document'
import { PROJECT_SCRIPT } from '../src/app/docs/project-choice'

const draw = (body: string, lang: 'en' | 'zh' = 'en', slug = 'fit') =>
  renderToStaticMarkup(<Document slug={slug} source={`${slug}.md`} body={body} published={[]} lang={lang} />)

const block = `Before.

<!-- site: project -->

**Express**

Express words.

\`\`\`sh
npm start
\`\`\`

**Django**

Django words.

<!-- /site: project -->

After.`

describe('the project block', () => {
  it('draws one tab row over both parts, Express checked, and drops the labels', () => {
    const html = draw(block)
    expect(html.match(/class="shell-tabs project-tabs"/g)?.length).toBe(1)
    expect(html).toMatch(/<input[^>]*checked=""[^>]*value="express"/)
    expect(html).toContain('value="django"')
    expect(html).toContain('Node · MongoDB')
    expect(html).toContain('Your choice holds on every page')
    expect(html).toContain('Express words.')
    expect(html).toContain('Django words.')
    expect(html).toContain('npm start')
    expect(html).not.toContain('<p><strong>Express</strong></p>')
    expect(html).not.toContain('site: project')
  })

  it('says the surrounding words in Chinese and keeps the product names', () => {
    const html = draw(block, 'zh')
    expect(html).toContain('你的选择在每一页都有效')
    expect(html).toContain('value="django"')
  })

  it('refuses what is not well formed, naming the file', () => {
    const open = '<!-- site: project -->'
    const close = '<!-- /site: project -->'
    const bad: Record<string, string> = {
      'no closing marker': `${open}\n\n**Express**\n\na\n\n**Django**\n\nb`,
      'a closing marker alone': `${close}`,
      'one label': `${open}\n\n**Express**\n\na\n\n${close}`,
      'labels swapped': `${open}\n\n**Django**\n\nb\n\n**Express**\n\na\n\n${close}`,
      'an empty part': `${open}\n\n**Express**\n\n**Django**\n\nb\n\n${close}`,
      'shell tabs inside': `${open}\n\n**Express**\n\n**zsh**\n\n\`\`\`sh\na\n\`\`\`\n\n**bash**\n\n\`\`\`sh\nb\n\`\`\`\n\n**fish**\n\n\`\`\`fish\nc\n\`\`\`\n\n**Django**\n\nb\n\n${close}`,
      'inside a panel': `<!-- site: panel -->\n\n${open}\n\n**Express**\n\na\n\n**Django**\n\nb\n\n${close}\n\n## Next`,
    }
    for (const [name, body] of Object.entries(bad)) {
      expect(() => draw(body, 'en', 'install'), name).toThrow(/fit\.md|install\.md/)
    }
  })

  it('refuses a block swallowed by a way tab', () => {
    const body = `**Terminal**\n\ndo\n\n**GitHub website**\n\n${block}\n\n## Next`
    expect(() => draw(body, 'en', 'tutorial')).toThrow(/tutorial\.md:\d+/)
  })
})

describe('the head script', () => {
  const run = (getItem: () => string | null) => {
    const document = { documentElement: { dataset: {} as Record<string, string> } }
    const writes: string[] = []
    const localStorage = { getItem, setItem: () => writes.push('set'), removeItem: () => writes.push('remove') }
    new Function('document', 'localStorage', PROJECT_SCRIPT)(document, localStorage)
    return { dataset: document.documentElement.dataset, writes }
  }

  it('puts a stored Django on <html> and writes nothing', () => {
    const { dataset, writes } = run(() => 'django')
    expect(dataset.project).toBe('django')
    expect(dataset.js).toBe('')
    expect(writes).toEqual([])
  })

  it('falls back to Express for a value that names no tab, nothing, or a throwing store', () => {
    expect(run(() => 'fish').dataset.project).toBe('express')
    expect(run(() => null).dataset.project).toBe('express')
    expect(
      run(() => {
        throw new Error('denied')
      }).dataset.project,
    ).toBe('express')
  })
})

describe('every published page', () => {
  const root = new URL('../../../doc/', import.meta.url)
  const files = (dir: string): string[] =>
    readdirSync(new URL(dir, root), { withFileTypes: true }).flatMap((entry) =>
      entry.isDirectory()
        ? entry.name === 'design' || entry.name.startsWith('decisions') || entry.name === 'experiments'
          ? []
          : files(`${dir}${entry.name}/`)
        : entry.name.endsWith('.md')
          ? [`${dir}${entry.name}`]
          : [],
    )
  it('draws in both languages without a refused project block', () => {
    for (const file of files('')) {
      const body = readFileSync(new URL(file, root), 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '')
      const lang = file.startsWith('zh/') ? 'zh' : 'en'
      const slug = file.replace(/^zh\//, '').replace(/(\/index)?\.md$/, '')
      expect(() => draw(body, lang, slug), file).not.toThrow()
    }
  })
})
