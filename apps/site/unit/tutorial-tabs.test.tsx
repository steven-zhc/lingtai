import { readFileSync } from 'node:fs'

import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { Document } from '../src/app/docs/document'

describe('tutorial shell examples', () => {
  it('offers one selectable group on the site while preserving each command', () => {
    const body = `**zsh**

\`\`\`sh
echo zsh
\`\`\`

**bash**

\`\`\`sh
echo bash
\`\`\`

**fish**

\`\`\`fish
echo fish
\`\`\``
    const html = renderToStaticMarkup(
      <Document slug="install" source="install.md" body={body} published={[]} lang="en" />,
    )

    expect(html).toContain('type="radio"')
    expect(html).toMatch(/<input[^>]*checked=""[^>]*value="zsh"/)
    expect(html).toContain('value="bash"')
    expect(html).toContain('value="fish"')
    const text = html.replace(/<[^>]*>/g, '')
    for (const shell of ['zsh', 'bash', 'fish']) expect(text).toContain(`echo ${shell}`)
    expect(html).not.toContain('<p><strong>zsh</strong></p>')
  })

  it("groups the install page's three PATH commands, each copied as is", () => {
    const body = readFileSync(new URL('../../../doc/install.md', import.meta.url), 'utf8')
    const html = renderToStaticMarkup(
      <Document slug="install" source="install.md" body={body} published={[]} lang="en" />,
    )
    expect(html.match(/class="shell-tabs"/g)?.length).toBe(1)
    const text = html.replace(/<[^>]*>/g, '')
    expect(text).toContain('~/.zshrc')
    expect(text).toContain('~/.bashrc')
    expect(text).toContain('fish_add_path')
  })

  it('turns a Terminal / GitHub website pair into two tabs, the terminal first, up to the next heading', () => {
    const body =
      '## Step\n\n**Terminal**\n\n```sh\ngh repo fork x\n```\n\n**GitHub website**\n\n1. Click **Fork**.\n\n## Next\n\nafter'
    const html = renderToStaticMarkup(
      <Document slug="tutorial" source="tutorial.md" body={body} published={[]} lang="en" />,
    )
    expect(html.match(/class="shell-tabs"/g)?.length).toBe(1)
    expect(html).toContain('data-shell="terminal"')
    expect(html).toContain('data-shell="web"')
    expect(html.indexOf('gh repo fork')).toBeLessThan(html.indexOf('Click'))
    expect(html.indexOf('after')).toBeGreaterThan(html.lastIndexOf('</fieldset>'))
    expect(html).not.toContain('<strong>Terminal</strong>')
  })

  it('reads the Chinese labels on the Chinese page', () => {
    const body = '**终端**\n\n```sh\nx\n```\n\n**GitHub 网页**\n\n点 Fork'
    const html = renderToStaticMarkup(
      <Document slug="tutorial" source="tutorial.md" body={body} published={[]} lang="zh" />,
    )
    expect(html).toContain('data-shell="web"')
    expect(html).toContain('GitHub 网页')
  })

  it('publishes the first tutorial with two way tabs, steps 1 and 3, in both languages', () => {
    for (const [file, lang] of [
      ['../../../doc/tutorial.md', 'en'],
      ['../../../doc/zh/tutorial.md', 'zh'],
    ] as const) {
      const body = readFileSync(new URL(file, import.meta.url), 'utf8')
      const html = renderToStaticMarkup(
        <Document slug="tutorial" source="tutorial.md" body={body} published={[]} lang={lang} />,
      )
      expect(html.match(/class="shell-tabs"/g)?.length, file).toBe(2)
      expect(html).not.toContain('&lt;details&gt;')
    }
  })

  it('renders the second page with the diagram on the site build', () => {
    const body = readFileSync(new URL('../../../doc/tutorial-more.md', import.meta.url), 'utf8')
    const html = renderToStaticMarkup(
      <Document
        slug="tutorial-more"
        source="tutorial-more.md"
        body={body}
        published={['tutorial-more.md']}
        lang="en"
      />,
    )
    expect(html).not.toContain('&lt;details&gt;')
    expect(html).toContain('/img/docs/recipe.svg')
  })
})

describe('page subtitle', () => {
  const render = (slug: string, body: string) =>
    renderToStaticMarkup(<Document slug={slug} source={`${slug}.md`} body={body} published={[]} lang="en" />)

  it('marks an emphasis-only paragraph after the h1, through the sanitizer', () => {
    const html = render('requirements', '# Requirements\n\n*What Lingtai needs — a choice; short*\n\nBody text.')
    expect(html).toContain('<p class="subtitle"><em>What Lingtai needs — a choice; short</em></p>')
  })

  it('marks the subtitle on the tutorial and leaves the intro as the next paragraph', () => {
    const html = render('tutorial', '# Tutorial\n\n*Get one ticket to land*\n\nIntro here.')
    expect(html).toContain('<p class="subtitle">')
    expect(html).toContain('<p>Intro here.</p>')
  })

  it('does not mark bold, mixed or non-adjacent paragraphs', () => {
    expect(render('x', '# T\n\n**bold**\n\nBody')).not.toContain('subtitle')
    expect(render('x', '# T\n\n*em* and more\n\nBody')).not.toContain('subtitle')
    expect(render('x', '# T\n\nBody\n\n*em*')).not.toContain('subtitle')
  })

  it('draws nothing on a plugin page without one', () => {
    const body = readFileSync(new URL('../../../doc/plugins/agent.md', import.meta.url), 'utf8')
    expect(render('plugins/agent', body)).not.toContain('class="subtitle"')
  })
})
