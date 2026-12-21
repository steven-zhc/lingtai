import path from 'node:path'

import bash from 'highlight.js/lib/languages/bash'
import typescript from 'highlight.js/lib/languages/typescript'
import yaml from 'highlight.js/lib/languages/yaml'
import type { ComponentPropsWithoutRef } from 'react'
import ReactMarkdown, { type Components, type ExtraProps } from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'

import { PROJECT_SCRIPT } from './project-choice'
import { ShellTabs, type Tab } from './shell-tabs'

/**
 * Syntax colour for the languages used by `doc/` fences. Shell fences keep
 * their own names; highlight.js uses its Bash grammar for POSIX shells and
 * Fish. Registered by name so
 * nothing guesses a language — a fence that says `text` stays plain text.
 * Highlighting runs after sanitising, so the only markup it adds is its own
 * `hljs-*` spans, which the site's stylesheet colours from the palette.
 */
const HIGHLIGHT = {
  languages: { bash, sh: bash, zsh: bash, fish: bash, typescript, ts: typescript, yaml },
  detect: false,
}
/** An element's allowed attributes with more class names added. The default
 * schema already lists `className` for some (`ul`'s `contains-task-list`), and
 * a second `className` entry beside it is ignored, so the two are merged. */
const withClasses = (tag: string, ...names: string[]) => {
  const own = defaultSchema.attributes?.[tag] ?? []
  const isClass = (entry: (typeof own)[number]) => Array.isArray(entry) && entry[0] === 'className'
  const given = own.filter(isClass).flatMap((entry) => (entry as unknown[]).slice(1) as string[])
  return [...own.filter((entry) => !isClass(entry)), ['className', ...given, ...names]] as typeof own
}
const SANITIZE = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    div: [
      ...(defaultSchema.attributes?.div ?? []),
      ['className', 'shell-tabs', 'way-tabs', 'way-panel', 'b-panel', 'project-tabs', 'project-panel'],
    ],
    p: [...(defaultSchema.attributes?.p ?? []), ['className', 'subtitle', 'b-callout', 'b-band', 'b-foot']],
    details: [...(defaultSchema.attributes?.details ?? []), ['className', 'screenshot']],
    table: [...(defaultSchema.attributes?.table ?? []), ['className', 'chooser', 'b-keytable']],
    ol: withClasses('ol', 'b-chips', 'b-steps'),
    ul: withClasses('ul', 'b-cards', 'b-two', 'b-compare', 'b-pair', 'b-todo'),
    span: [...(defaultSchema.attributes?.span ?? []), ['className', 'b-tag', 'b-who', 'b-half']],
  },
}

/** The labels a page writes above each variant, in the order the tabs show
 * them: the same three as `shell-tabs.tsx`. Each is a whole command, so a
 * reader copies theirs and edits nothing. */
const SHELLS = [
  { label: 'zsh', lang: 'sh' },
  { label: 'bash', lang: 'sh' },
  { label: 'fish', lang: 'fish' },
] as const
type MarkdownNode = {
  type: string
  children?: MarkdownNode[]
  depth?: number
  value?: string
  position?: { start: { line: number } }
  lang?: string | null
  title?: string | null
  data?: { hName?: string; hProperties?: { className: string[] } }
  ordered?: boolean | null
  spread?: boolean | null
}

/** What a folded screenshot's closed line says, in each language. */
export const SCREENSHOT: Record<Lang, string> = { en: 'Show screenshot', zh: '看截图' }

/** A paragraph that is one image titled `"screenshot"` — `![…](img/x.png "screenshot")` —
 * is folded on the site under a line that opens it, so a page stays short and a
 * reader opens the picture only to compare. On GitHub the image shows as it is.
 * Anywhere on the page, a list item's included. */
function remarkScreenshots(lang: Lang) {
  const fold = (nodes: MarkdownNode[]) => {
    nodes.forEach((node, i) => {
      const image = node.children?.[0]
      if (
        node.type === 'paragraph' &&
        node.children?.length === 1 &&
        image?.type === 'image' &&
        image.title === 'screenshot'
      ) {
        image.title = null
        nodes[i] = {
          type: 'screenshot',
          data: { hName: 'details', hProperties: { className: ['screenshot'] } },
          children: [
            {
              type: 'screenshotLabel',
              data: { hName: 'summary' },
              children: [{ type: 'text', value: SCREENSHOT[lang] }],
            },
            image,
          ],
        }
      } else if (node.children) fold(node.children)
    })
  }
  return () => (tree: { children: MarkdownNode[] }) => fold(tree.children)
}

/** The tutorial's two ways through a step, as each language's page labels
 * them: the same order as the tabs `ShellTabs` draws for `way-tabs`. */
export const WAYS: Record<Lang, readonly [string, string]> = {
  en: ['Terminal', 'GitHub website'],
  zh: ['终端', 'GitHub 网页'],
}

/** The words around the two example projects' tabs, as each language's page
 * says them. The tab names are product names, written alike on both pages and
 * in the Markdown, and the stored choice is shared between languages. */
export const PROJECT_TABS: Record<Lang, { legend: string; holds: string; tabs: readonly [Tab, Tab] }> = {
  en: {
    legend: 'Choose your example project',
    holds: 'Your choice holds on every page',
    tabs: [
      { name: 'Express', value: 'express', detail: 'Node · MongoDB' },
      { name: 'Django', value: 'django', detail: 'Python · SQLite' },
    ],
  },
  zh: {
    legend: '选择示例项目',
    holds: '你的选择在每一页都有效',
    tabs: [
      { name: 'Express', value: 'express', detail: 'Node · MongoDB' },
      { name: 'Django', value: 'django', detail: 'Python · SQLite' },
    ],
  },
}

const boldOnly = (node: MarkdownNode | undefined, text: string) =>
  node?.type === 'paragraph' &&
  node.children?.length === 1 &&
  node.children[0]?.type === 'strong' &&
  node.children[0].children?.length === 1 &&
  node.children[0].children[0]?.type === 'text' &&
  node.children[0].children[0].value === text

/** A step that can be done two ways writes both, each under its bold label: the
 * terminal first, then the GitHub website, which runs to the next heading. On
 * GitHub the file reads as both, one after the other; the site shows them as two
 * tabs, the terminal open. */
function remarkWayTabs(lang: Lang) {
  const [terminal, website] = WAYS[lang]
  return () => (tree: { children: MarkdownNode[] }) => {
    for (let i = 0; i < tree.children.length; i++) {
      if (!boldOnly(tree.children[i], terminal)) continue
      const web = tree.children.findIndex((node, index) => index > i && boldOnly(node, website))
      if (web < 0) continue
      const next = tree.children.findIndex((node, index) => index > web && node.type === 'heading')
      const end = next < 0 ? tree.children.length : next
      const panel = (children: MarkdownNode[]): MarkdownNode => ({
        type: 'wayPanel',
        data: { hName: 'div', hProperties: { className: ['way-panel'] } },
        children,
      })
      tree.children.splice(i, end - i, {
        type: 'wayTabs',
        data: { hName: 'div', hProperties: { className: ['way-tabs'] } },
        children: [panel(tree.children.slice(i + 1, web)), panel(tree.children.slice(web + 1, end))],
      })
    }
  }
}

/** Group a page's labelled code fences, one per shell, into tabs for the site
 * only. The Markdown source keeps every variant visible when read on GitHub. */
/** Whether `group` is the three labelled fences, one per shell, that become
 * shell tabs. */
const isShellGroup = (group: MarkdownNode[]) =>
  SHELLS.every(({ label: text, lang }, index) => {
    const label = group[index * 2]
    const code = group[index * 2 + 1]
    return (
      label?.type === 'paragraph' &&
      label.children?.length === 1 &&
      label.children[0]?.type === 'strong' &&
      label.children[0].children?.length === 1 &&
      label.children[0].children[0]?.type === 'text' &&
      label.children[0].children[0].value?.toLowerCase() === text &&
      code?.type === 'code' &&
      code.lang === lang
    )
  })

function remarkShellTabs() {
  return (tree: { children: MarkdownNode[] }) => {
    const size = SHELLS.length * 2
    for (let i = 0; i <= tree.children.length - size; i++) {
      const group = tree.children.slice(i, i + size)
      if (!isShellGroup(group)) continue
      tree.children.splice(i, size, {
        type: 'shellTabs',
        data: { hName: 'div', hProperties: { className: ['shell-tabs'] } },
        children: group.filter((_, index) => index % 2 === 1),
      })
    }
  }
}
import { docImageSrc, headingsOf, resolveHref } from '@/lib/docs'
import { t, type Lang } from '@/lib/lang'

/** The pages set as the tutorial: the overview, which chooses a way, and each way. */
export const TUTORIAL_PAGES = [
  'tutorial',
  'tutorial/github-team',
  'tutorial/github-solo',
  'tutorial/local-team',
  'tutorial/local-solo',
]

const cellText = (node: MarkdownNode | undefined): string =>
  node?.value ?? (node?.children ?? []).map(cellText).join('')

/** The overview's table whose header reads `| | Team | Solo |` is the chooser:
 * on GitHub it stays a table, and the site draws each cell as a card that opens
 * its page. */
function remarkChooser() {
  return (tree: { children: MarkdownNode[] }) => {
    for (const node of tree.children) {
      const header = node.type === 'table' ? node.children?.[0]?.children : undefined
      if (header?.map((cell) => cellText(cell).trim()).join('|') !== '|Team|Solo') continue
      node.data = { hProperties: { className: ['chooser'] } }
    }
  }
}

const labelsIn = (nodes: MarkdownNode[], text: string) => nodes.some((node) => boldOnly(node, text))

const PROJECT_OPEN = /^<!--\s*site:\s*project\s*-->$/
const PROJECT_CLOSE = /^<!--\s*\/site:\s*project\s*-->$/

/**
 * `<!-- site: project -->`, a `**Express**` part, a `**Django**` part, then
 * `<!-- /site: project -->`: one example written twice, drawn as two tabs on the
 * site and read as both, one after the other, on GitHub. It closes explicitly
 * because a block often sits mid-section. It runs last, so what the other
 * plugins grouped is already a node and a forbidden nesting is plain structure.
 * Anything not well formed throws, which fails the static export by name.
 */
function remarkProjectTabs(source: string) {
  const [express, django] = PROJECT_TABS.en.tabs.map((tab) => tab.name) as [string, string]
  return () => (tree: { children: MarkdownNode[] }) => {
    const where = (node: MarkdownNode | undefined) => `${source}:${node?.position?.start.line ?? '?'}`
    const kind = (node: MarkdownNode) => {
      const text = node.type === 'html' ? (node.value?.trim() ?? '') : ''
      return PROJECT_OPEN.test(text) ? 'open' : PROJECT_CLOSE.test(text) ? 'close' : null
    }
    // Every marker first, so a marker swallowed by another block is named for
    // where it is and not reported as a missing one.
    const walk = (node: MarkdownNode) => {
      for (const child of node.children ?? []) {
        if (kind(child) !== null && node !== tree)
          throw new Error(
            `${where(child)}: a project marker inside a ${node.type}; it must stand at the top level of the page`,
          )
        walk(child)
      }
    }
    walk(tree as MarkdownNode)
    for (let i = 0; i < tree.children.length; i++) {
      const at = tree.children[i] as MarkdownNode
      const k = kind(at)
      if (k === null) continue
      if (k === 'close') throw new Error(`${where(at)}: a closing project marker with no opening one`)
      const end = tree.children.findIndex((node, index) => index > i && kind(node) !== null)
      const close = tree.children[end]
      if (close === undefined || kind(close) !== 'close')
        throw new Error(
          `${where(at)}: a project block ${close === undefined ? 'has no closing marker' : `is opened again at ${where(close)} before it closes`}`,
        )
      const inside = tree.children.slice(i + 1, end)
      // The shell and way tabs are only built on some pages, so what would
      // become them is refused as written too, and a page's slug decides nothing.
      const tabs = inside.find((node) => node.type === 'shellTabs' || node.type === 'wayTabs')
      if (tabs !== undefined) throw new Error(`${where(tabs)}: tabs inside a project block`)
      const size = SHELLS.length * 2
      const written =
        inside.find((_, index) => isShellGroup(inside.slice(index, index + size))) ??
        (Object.values(WAYS).some(([first, second]) => labelsIn(inside, first) && labelsIn(inside, second))
          ? inside[0]
          : undefined)
      if (written !== undefined) throw new Error(`${where(written)}: tabs inside a project block`)
      const labels = (name: string) => inside.flatMap((node, index) => (boldOnly(node, name) ? [index] : []))
      const [a, b] = [labels(express), labels(django)]
      if (a.length !== 1 || b.length !== 1)
        throw new Error(
          `${where(at)}: a project block needs one **${express}** and one **${django}** label, found ${a.length} and ${b.length}`,
        )
      if (a[0] !== 0 || (b[0] ?? 0) < 2 || (b[0] ?? 0) === inside.length - 1)
        throw new Error(
          `${where(at)}: a project block runs **${express}** first, then **${django}**, each with something under it`,
        )
      const part = (children: MarkdownNode[]): MarkdownNode => ({
        type: 'projectPanel',
        data: { hName: 'div', hProperties: { className: ['project-panel'] } },
        children,
      })
      const cut = b[0] as number
      tree.children.splice(i, end - i + 1, {
        type: 'projectTabs',
        position: at.position,
        data: { hName: 'div', hProperties: { className: ['project-tabs'] } },
        children: [part(inside.slice(1, cut)), part(inside.slice(cut + 1))],
      })
    }
  }
}

/** The blocks a page can ask for, each by the comment written just above it. */
const BLOCKS = ['callout', 'chips', 'cards', 'panel', 'steps', 'band', 'keytable', 'compare', 'pair', 'todo'] as const
type Block = (typeof BLOCKS)[number]
const MARKER = /^<!--\s*site:\s*([a-z]+)((?:\s+[a-z]+="[^"]*")*)\s*-->$/

const classed = (node: MarkdownNode, ...className: string[]) => {
  node.data = { ...node.data, hProperties: { className } }
}
const span = (className: string, value: string): MarkdownNode => ({
  type: 'blockSpan',
  data: { hName: 'span', hProperties: { className: [className] } },
  children: [{ type: 'text', value }],
})

/**
 * A page asks for a block with an HTML comment on the line above it —
 * `<!-- site: cards -->` above a list. GitHub hides the comment and shows the
 * list; the site draws the list as cards. The words stay the file's, so the
 * English and the Chinese page are drawn alike. What each block takes:
 *
 * - `callout`: a paragraph, its bold the question in large type.
 * - `chips`: an ordered list, drawn as a row of numbered steps.
 * - `cards`: a list, each item a card; its leading bold the title, a paragraph
 *   that starts in italics its footer. `tag="…"` puts a label on every card.
 * - `panel`: everything up to the next heading, in one box; a list in it is a
 *   checklist.
 * - `steps`: an ordered list, as numbered steps with arrows between them;
 *   `who="A|B|C"` names who does each.
 * - `band`: a paragraph split at its `;` (or `,`) into two halves.
 * - `keytable`: a table whose first column names each row.
 * - `compare`: a list of two, side by side, the first the one not to copy.
 * - `pair`: a list of two, side by side, two equal choices: neither is the wrong one.
 * - `todo`: a list, as empty boxes to tick.
 */
function remarkBlocks() {
  return (tree: { children: MarkdownNode[] }) => {
    for (let i = 0; i < tree.children.length; i++) {
      const found = tree.children[i]?.type === 'html' ? MARKER.exec(tree.children[i]?.value?.trim() ?? '') : null
      const block = found?.[1] as Block | undefined
      const next = tree.children[i + 1]
      if (found === null || block === undefined || !BLOCKS.includes(block) || next === undefined) continue
      const attr = Object.fromEntries([...(found[2] ?? '').matchAll(/([a-z]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]))
      tree.children.splice(i, 1)
      if (block === 'panel') {
        const end = tree.children.findIndex((node, at) => at > i && node.type === 'heading')
        const stop = end < 0 ? tree.children.length : end
        tree.children.splice(i, stop - i, {
          type: 'blockPanel',
          data: { hName: 'div', hProperties: { className: ['b-panel'] } },
          children: tree.children.slice(i, stop),
        })
        continue
      }
      if (block === 'band') {
        const text = next.children?.length === 1 ? next.children[0]?.value : undefined
        const halves = text?.replace(/[。.]$/, '').split(/[;；,，]\s*/)
        if (halves?.length !== 2) continue
        next.children = halves.map((half) => span('b-half', half))
      }
      if (block === 'cards' && attr.tag !== undefined) {
        for (const item of next.children ?? []) item.children?.unshift(span('b-tag', attr.tag))
      }
      if (block === 'steps' && attr.who !== undefined) {
        const who = attr.who.split('|')
        next.children?.forEach((item, at) => item.children?.unshift(span('b-who', who[at] ?? '')))
      }
      if (block === 'cards' || block === 'compare' || block === 'pair') {
        // A card is a column of paragraphs: a tight list would put its words
        // straight into the flex box, one line per bold or code span.
        next.spread = true
        for (const item of next.children ?? []) {
          item.spread = true
          // `**Queued**: open` reads as one sentence on GitHub; on a card the
          // bold is the title, so the `:` or `,` after it would open the body.
          const lead = item.children?.[0]
          const after =
            lead?.type === 'paragraph' && lead.children?.[0]?.type === 'strong' ? lead.children[1] : undefined
          if (after?.type === 'text' && after.value !== undefined) {
            const body = after.value.replace(/^[\s:;,.：；，。]+/, '')
            if (body !== after.value) after.value = body.charAt(0).toUpperCase() + body.slice(1)
          }
          for (const part of item.children ?? []) {
            if (part.type === 'paragraph' && part.children?.[0]?.type === 'emphasis') classed(part, 'b-foot')
          }
        }
      }
      if (block === 'cards' && (next.children?.length ?? 0) !== 3) classed(next, 'b-cards', 'b-two')
      else classed(next, `b-${block}`)
    }
  }
}

/**
 * The page's subtitle: the paragraph straight after the `h1` that is one
 * emphasis and nothing else. The file stays plain Markdown for GitHub; the site
 * only marks the paragraph so the stylesheet can draw it under the title.
 */
function remarkSubtitle() {
  return (tree: { children: MarkdownNode[] }) => {
    const at = tree.children.findIndex((node) => node.type === 'heading' && node.depth === 1)
    const next = at < 0 ? undefined : tree.children[at + 1]
    if (next?.type !== 'paragraph' || next.children?.length !== 1 || next.children[0]?.type !== 'emphasis') return
    next.data = { hProperties: { className: ['subtitle'] } }
  }
}

/**
 * A file from `doc/`, rendered.
 *
 * The file is not rewritten, reformatted, or summarised. Links and anchors
 * follow the repository source; a page's shell variants are grouped
 * into tabs for the site while every one remains in its Markdown source.
 *
 * **Links are resolved.** A doc file's links are written for somebody reading
 * the repository: `decisions-archive/0022-the-seams.md`, `../../packages/domain/src/events.ts`.
 * Rendered as they stand they 404 here. The alternative — editing the files to
 * suit the site — is the fork this exists to refuse, so the links are rewritten
 * at render instead and the files stay written for the repository. See
 * `resolveHref`.
 *
 * **Headings get the anchor GitHub would have given them.** `#the-layers` and
 * `design.md#8-deliberately-not-building` are written in these files and land
 * nowhere here, because nothing in this pipeline gives a heading an `id`. The
 * id is derived from the heading, in GitHub's dialect (`slugify`), so the
 * anchors in the files go on meaning what they meant — again without the files
 * being touched. It is also what the contents beside the page points at.
 *
 * **Raw HTML stays out.** `react-markdown` drops HTML nodes unless `rehype-raw`
 * is added, and it is not added; `rehype-sanitize` runs anyway. These files are
 * the repository's own and are as trusted as the build that reads them, which
 * is exactly why the guard belongs here rather than in a judgement about the
 * source: a pipeline that is safe because of who wrote today's input is a
 * pipeline that is unsafe the first time that changes.
 */
type HeadingProps = ComponentPropsWithoutRef<'h2'> & ExtraProps

export function Document({
  slug,
  source,
  body,
  published,
  lang,
}: {
  /** The document's own route, which is what decides how the page is set. */
  slug: string
  /**
   * Its path under `doc/`, which relative links are resolved against — the
   * file's directory and not the route's, since `plugins/index.md` is served at
   * `/docs/plugins/` and a link beside it means the file beside it.
   */
  source: string
  body: string
  /** Every file the site projects, so a link can tell a page from a blob. */
  published: string[]
  /** The page's language: a link to another page of the site stays inside it. */
  lang: Lang
}) {
  const isPublished = (file: string) => published.includes(file)
  // By source line, and not by counting headings as they render: the id a
  // heading gets here and the id the contents links to have to be the same id,
  // and the only thing both sides can agree on without one of them assuming the
  // order the other ran in is where the heading is in the file.
  const ids = new Map(headingsOf(body).map((h) => [h.line, h.id]))
  const heading = (Tag: 'h2' | 'h3' | 'h4') =>
    function Heading({ node, children, ...rest }: HeadingProps) {
      const id = ids.get(node?.position?.start.line ?? -1)
      return (
        <Tag id={id} {...rest}>
          {children}
          {id !== undefined && (
            <a className="anchor" href={`#${id}`} aria-label={t(lang).anchorLabel}>
              #
            </a>
          )}
        </Tag>
      )
    }

  /**
   * A TL;DR row says what kind of row it is, so the stylesheet can colour the
   * two that carry a warning — *refuses* and *watch out* — differently from the
   * three that describe. The label is the document's own word; this reads it and
   * adds a data attribute, and rewrites nothing.
   */
  const rowKind = (node: unknown): string | undefined => {
    const cell = (node as { children?: unknown[] } | undefined)?.children?.find(
      (child) => (child as { type?: string }).type === 'element',
    )
    const text = (n: unknown): string =>
      typeof n === 'object' && n !== null && 'value' in n
        ? String((n as { value: unknown }).value)
        : ((n as { children?: unknown[] } | null)?.children ?? []).map(text).join('')
    const label = text(cell).trim().toLowerCase()
    return { does: 'does', 'write it at': 'where', needs: 'needs', refuses: 'refuses', 'watch out': 'watch' }[label]
  }

  const components: Components = {
    div({ node, children, className, ...rest }) {
      if (className === 'shell-tabs') return <ShellTabs>{children}</ShellTabs>
      if (className === 'project-tabs')
        return (
          <>
            {/* Only a page with a block carries it; it runs before the block's first frame. */}
            <script dangerouslySetInnerHTML={{ __html: PROJECT_SCRIPT }} />
            <ShellTabs
              project
              tabs={PROJECT_TABS[lang].tabs}
              legend={PROJECT_TABS[lang].legend}
              holds={PROJECT_TABS[lang].holds}
            >
              {children}
            </ShellTabs>
          </>
        )
      if (className === 'way-tabs')
        return (
          <ShellTabs
            tabs={[
              { name: WAYS[lang][0], value: 'terminal' },
              { name: WAYS[lang][1], value: 'web' },
            ]}
            legend={lang === 'zh' ? '选择做法' : 'Choose how'}
          >
            {children}
          </ShellTabs>
        )
      return (
        <div className={className} {...rest}>
          {children}
        </div>
      )
    },
    tr({ node, children, ...rest }) {
      return (
        <tr data-row={rowKind(node)} {...rest}>
          {children}
        </tr>
      )
    },
    h2: heading('h2'),
    h3: heading('h3'),
    h4: heading('h4'),
    a({ href, children, ...rest }) {
      return (
        <a href={resolveHref(source, href ?? '', isPublished, lang)} {...rest}>
          {children}
        </a>
      )
    },
    img({ src, alt, ...rest }) {
      const written = typeof src === 'string' ? src : ''
      // A raster image is the local file when `doc/` has it and its R2 copy when not
      // (#1470); an SVG diagram stays in git. A URL, or a path that climbs out of
      // `doc/`, is `resolveHref`'s as before.
      const under = path.posix.normalize(path.posix.join(path.posix.dirname(source), written))
      if (written !== '' && !/^[a-z]+:/i.test(written) && !/^[#/]/.test(written) && !under.startsWith('../')) {
        return <img src={docImageSrc(under)} alt={alt ?? ''} {...rest} />
      }
      return <img src={resolveHref(source, written, isPublished)} alt={alt ?? ''} {...rest} />
    },
  }

  return (
    <div className={TUTORIAL_PAGES.includes(slug) ? 'prose tutorial-prose' : 'prose'}>
      <ReactMarkdown
        remarkPlugins={[
          remarkGfm,
          remarkSubtitle,
          remarkBlocks,
          remarkScreenshots(lang),
          ...(TUTORIAL_PAGES.includes(slug) || slug === 'install' ? [remarkShellTabs] : []),
          ...(TUTORIAL_PAGES.includes(slug) ? [remarkWayTabs(lang), remarkChooser] : []),
          remarkProjectTabs(source),
        ]}
        rehypePlugins={[
          [rehypeSanitize, SANITIZE],
          [rehypeHighlight, HIGHLIGHT],
        ]}
        components={components}
      >
        {body}
      </ReactMarkdown>
    </div>
  )
}
