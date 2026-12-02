import path from 'node:path'

import bash from 'highlight.js/lib/languages/bash'
import typescript from 'highlight.js/lib/languages/typescript'
import yaml from 'highlight.js/lib/languages/yaml'
import type { ComponentPropsWithoutRef } from 'react'
import ReactMarkdown, { type Components, type ExtraProps } from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import remarkGfm from 'remark-gfm'

import { ShellTabs } from './shell-tabs'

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
const SANITIZE = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), 'details', 'summary'],
  attributes: {
    ...defaultSchema.attributes,
    div: [...(defaultSchema.attributes?.div ?? []), ['className', 'shell-tabs']],
    p: [...(defaultSchema.attributes?.p ?? []), ['className', 'subtitle']],
  },
}

const SHELLS = [
  { label: 'posix shell (bash, zsh)', lang: 'sh' },
  { label: 'fish', lang: 'fish' },
] as const
type MarkdownNode = {
  type: string
  children?: MarkdownNode[]
  depth?: number
  value?: string
  lang?: string | null
  data?: { hName?: string; hProperties?: { className: string[] } }
}

/** GitHub renders Markdown inside `<details>`; project the same disclosure on
 * the site without enabling arbitrary raw HTML. */
function remarkTutorialDetails() {
  return (tree: { children: MarkdownNode[] }) => {
    for (let i = 0; i < tree.children.length; i++) {
      const opening = tree.children[i]
      if (opening?.type !== 'html') continue
      const match = opening.value?.trim().match(/^<details>\s*<summary>([^<]+)<\/summary>$/)
      if (!match) continue
      const end = tree.children.findIndex(
        (node, index) => index > i && node.type === 'html' && node.value?.trim() === '</details>',
      )
      if (end < 0) continue
      tree.children.splice(i, end - i + 1, {
        type: 'tutorialDetails',
        data: { hName: 'details' },
        children: [
          { type: 'paragraph', data: { hName: 'summary' }, children: [{ type: 'text', value: match[1] }] },
          ...tree.children.slice(i + 1, end),
        ],
      })
    }
  }
}

/** Group the tutorial's two labelled code fences for the site only. The
 * Markdown source keeps every variant visible when read on GitHub. */
function remarkShellTabs() {
  return (tree: { children: MarkdownNode[] }) => {
    for (let i = 0; i <= tree.children.length - 4; i++) {
      const group = tree.children.slice(i, i + 4)
      const matches = SHELLS.every(({ label: text, lang }, index) => {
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
      if (!matches) continue
      tree.children.splice(i, 4, {
        type: 'shellTabs',
        data: { hName: 'div', hProperties: { className: ['shell-tabs'] } },
        children: [group[1]!, group[3]!],
      })
    }
  }
}
import { docImageSrc, headingsOf, resolveHref } from '@/lib/docs'
import { localise, t, type Lang } from '@/lib/lang'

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
 * follow the repository source; the tutorial's shell variants are grouped
 * into tabs for the site while all three remain in its Markdown source.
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
        <a href={localise(lang, resolveHref(source, href ?? '', isPublished))} {...rest}>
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
    <div className={slug === 'tutorial' ? 'prose tutorial-prose' : 'prose'}>
      <ReactMarkdown
        remarkPlugins={[
          remarkGfm,
          remarkSubtitle,
          ...(slug === 'tutorial' ? [remarkShellTabs, remarkTutorialDetails] : []),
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
