import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

import { imageType } from './doc-images.ts'
import { localise, type Lang } from './lang.ts'

/**
 * The docs are a projection of `doc/`, and never a copy.
 *
 * `tutorial/`, `reference.md`, `operating.md`, `decisions/` and
 * `experiments/` are written for the repository and are read from it at build
 * time. Nothing here forks them, and there is no second copy to fall behind:
 * a file edited on `main` is the page the next build serves.
 *
 * That is the same argument [0022](../../../../doc/decisions-archive/0022-the-seams.md)
 * made when it deleted the outbox and the queue cache — two writers to one
 * truth, and the one nobody was watching was the one that went stale.
 * Documentation that drifts from the repository is worse than none, because it
 * is confidently wrong.
 */

/**
 * The repository root, from the directory the build runs in.
 *
 * `process.cwd()` and not `import.meta.url`: Next compiles this module into a
 * chunk under `.next/`, and a path relative to *that* points somewhere that has
 * no `doc/` in it.
 *
 * **The nearest ancestor with a `doc/` in it, rather than `../..`.** pnpm runs a
 * package script with the package as the working directory, which is where that
 * arithmetic came from — and #225 moved the tests to one vitest run over the
 * whole workspace, where the working directory is the repository root and
 * `../..` climbed two levels out of the checkout. Searching upward is right
 * under `next build`, under `vitest` from either place, and under `node
 * scripts/*.ts`.
 */
function nearestRepoRoot(from: string): string {
  for (let dir = path.resolve(from); dir !== path.dirname(dir); dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, 'doc', 'README.md'))) return dir
  }
  return path.resolve(from, '../..')
}

export const repoRoot = nearestRepoRoot(process.cwd())
export const docRoot = path.join(repoRoot, 'doc')

/** Where a file that is not projected is read instead. */
export const GITHUB_BLOB = 'https://github.com/steven-zhc/lingtai/blob/main/'

/** Where a raster image that is not in `doc/` is read: the R2 bucket, keyed by the path under `doc/`. */
export const DOC_IMAGES_BASE = 'https://lingtai-img.hczhang.com/'

/**
 * The repository docs stay private to the build until their information
 * architecture is ready for visitors. Flip this one switch to restore the
 * generated index, document routes, and carried HTML drawings together.
 */
export const DOCS_PUBLIC = false

/**
 * What is public while `DOCS_PUBLIC` is off: the tutorial, which is the way in for
 * somebody about to install Lingtai, `requirements` — the page the tutorial sends a
 * first-time installer to for everything else Lingtai needs — `concepts` — the short model between the tutorial and the references (#546) — `cli` — the generated
 * command guide the tutorial ends on (#545) — `recipe` — the guide to the file `init` wrote (#544) — and `plugins` — the parent page and the
 * fourteen under it, which are the recipe's vocabulary and were written for a
 * reader who has never seen the source. `safety` is the page the home page's
 * sandbox band links to (#809). `checks-and-spend` is chapter 8, what is checked, who reviews, and what a run and a day may spend (#1386). `acceptance` is chapter 9, how a ticket's use cases are checked in a browser (#1764). `seeds` is chapter 10, how a `given:` line gets its data (#1765). `one-ticket` is chapter 11, one LocalLibrary ticket from its use cases to the landing (#1908). `when-it-fails` is what Lingtai does when something breaks, for a reader who has run the tutorial (#1295). `team` is chapter 4, the second day on the fork: CI, check again, a review that asks for a change, back to the draft (#1343, #1626). `upgrading-to-0.16` is the one page a project made before 0.16 needs to take it over without unholding a ticket (#1330). `upgrading-to-0.17` is the same for 0.17: the launchd jobs renamed, one new App permission, `file:` now `ticket:`, and what changes without anything to do (#1900). `tickets` is chapter 5, how to write a ticket an agent can work, taken from the old best-practices page (#1383). `tutorial` is a directory: the overview, `tutorial/index.md`, and the four ways through chapter 1 under it — GitHub or local, team or solo; `local` (chapter 3 until then) and `solo` (chapter 11) became two of them and are redirected. `fit` comes before install and says honestly when to use Lingtai and when an agent on its own is the better tool; unnumbered, like the ways. `install` is the page the tutorial sends a first-time reader to before chapter 1: install, `PATH`, check; not a chapter, so the book stays unnumbered here. Nothing else in `doc/` has been through
 * that edit yet. A slug, as `slugOf` gives them; one names itself and, as a
 * directory, everything beneath it.
 *
 * Everything that would otherwise 404 on the site — a link from the tutorial to
 * `operating.md`, say — resolves to the file on GitHub instead (`resolveHref`).
 */
export const PUBLIC_SLUGS = [
  'fit',
  'install',
  'tutorial',
  'tutorial-more',
  'team',
  'concepts',
  'board',
  'tickets',
  'when-it-fails',
  'recipe',
  'cli',
  'requirements',
  'safety',
  'agents',
  'checks-and-spend',
  'acceptance',
  'seeds',
  'one-ticket',
  'upgrading-to-0.16',
  'upgrading-to-0.17',
  'from-symphony',
  'plugins',
  'events',
]

export function isPublicSlug(slug: string): boolean {
  return PUBLIC_SLUGS.some((each) => slug === each || slug.startsWith(`${each}/`))
}

/**
 * Whether a page is one ADR 0112 §22 means to have in Chinese: the book (§13)
 * with the ways through chapter 1, and the reference pages `install`, `requirements`, `upgrading-to-0.16`, `upgrading-to-0.17` and `plugins/`.
 * Every other servable page is English only.
 */
export function isBilingual(slug: string): boolean {
  if (BOOK.some((row) => slugOf(row.file) === slug)) return true
  if (TUTORIAL_WAYS.some((file) => slugOf(file) === slug)) return true
  return (
    slug === 'install' ||
    slug === 'requirements' ||
    slug === 'upgrading-to-0.16' ||
    slug === 'upgrading-to-0.17' ||
    slug === 'plugins' ||
    slug.startsWith('plugins/')
  )
}

/** The files the site serves right now, relative to `doc/`. */
export async function servable(): Promise<string[]> {
  const all = await published()
  return DOCS_PUBLIC ? all : all.filter((f) => isPublicSlug(slugOf(f)))
}

export interface Section {
  id: string
  label: string
  /** One line: what this section is for, on the docs index. */
  note: string
  /** Which files it takes, relative to `doc/`. */
  files: string[] | { dir: string }
}

/**
 * What is published, named rather than swept up.
 *
 * A projection that publishes whatever it finds in a directory will one day
 * publish something nobody meant to — `doc/` holds a backlog script and a
 * market study as well as documentation. So the list is explicit.
 *
 * The cost of an allow-list is the thing it silently omits, which is the
 * failure this repository keeps naming: `lingtai doctor` prints an
 * unimplemented check as `skip` rather than leaving it out, because a check you
 * cannot see is a check you will forget you never had. `unpublished()` below is
 * this file paying that same cost — every markdown file in `doc/` that is not
 * in a section here is listed on the docs index, with a link to it on GitHub.
 */
/**
 * The book: the chapters ADR 0112 §13 lists, in that order, plus chapters 9, 10 and 11, `acceptance`
 * (#1764), `seeds` (#1765) and `one-ticket` (#1908), which §13 has not caught up with. `n` is the chapter's number, so chapter
 * 4 is 4 whatever the neighbours are.
 *
 * Only files that exist today. A chapter ticket adds its own row here and its
 * slug to `PUBLIC_SLUGS`; a row before its file fails the unit test, by name.
 */
export interface BookRow {
  n: number
  part: string
  file: string
}

export const BOOK: BookRow[] = [
  { n: -1, part: 'Get started', file: 'fit.md' },
  { n: 0, part: 'Get started', file: 'install.md' },
  { n: 1, part: 'Get started', file: 'tutorial/index.md' },
  { n: 2, part: 'Understand it', file: 'concepts.md' },
  { n: 3, part: 'Understand it', file: 'board.md' },
  { n: 4, part: 'Every day', file: 'team.md' },
  { n: 5, part: 'Every day', file: 'tickets.md' },
  { n: 6, part: 'Every day', file: 'when-it-fails.md' },
  { n: 7, part: 'Fit it to your project', file: 'recipe.md' },
  { n: 8, part: 'Fit it to your project', file: 'checks-and-spend.md' },
  { n: 9, part: 'Fit it to your project', file: 'acceptance.md' },
  { n: 10, part: 'Fit it to your project', file: 'seeds.md' },
  { n: 11, part: 'Fit it to your project', file: 'one-ticket.md' },
  { n: 12, part: 'Fit it to your project', file: 'safety.md' },
  { n: 13, part: 'Fit it to your project', file: 'agents.md' },
]

/** The ways through chapter 1, each its own page; the overview links to them. */
export const TUTORIAL_WAYS = [
  'tutorial/github-team.md',
  'tutorial/github-solo.md',
  'tutorial/local-team.md',
  'tutorial/local-solo.md',
]

/** The chapter number a file has in the book, or null. */
export function chapterOf(file: string): number | null {
  return BOOK.find((row) => row.file === file)?.n ?? null
}

/** `4 · Concepts` — how a book entry is named in the tree and on the index. */
export function chapterTitle(n: number | undefined | null, title: string): string {
  return n === undefined || n === null || n < 0 ? title : `${n} · ${title}`
}

/**
 * The chapters either side of `slug` in the book, counting only those in
 * `served` — never a link to a page that 404s. A slug that is not a served
 * chapter has neither.
 */
export function neighboursOf(
  slug: string,
  served: ReadonlySet<string>,
): { previous: BookRow | null; next: BookRow | null } {
  const rows = BOOK.filter((row) => served.has(slugOf(row.file)))
  const at = rows.findIndex((row) => slugOf(row.file) === slug)
  if (at === -1) return { previous: null, next: null }
  return { previous: rows[at - 1] ?? null, next: rows[at + 1] ?? null }
}

export const SECTIONS: Section[] = [
  {
    id: 'book',
    label: 'The book',
    note: 'Who it is for, install, then thirteen chapters, read in order.',
    // A tutorial way sits under the overview that chooses it, with no number of its own.
    files: BOOK.flatMap((row) => (row.file === 'tutorial/index.md' ? [row.file, ...TUTORIAL_WAYS] : [row.file])),
  },
  {
    id: 'reference',
    label: 'Reference',
    note: 'Look a thing up: the commands, what Lingtai needs, and moving a project to 0.16 or 0.17.',
    files: ['cli.md', 'requirements.md', 'upgrading-to-0.16.md', 'upgrading-to-0.17.md'],
  },
  {
    id: 'more',
    label: 'More',
    note: 'Pages off the reading path.',
    files: [
      'tutorial-more.md',
      'from-symphony.md',
      'why.md',
      'operating.md',
      'reference.md',
      'design.md',
      'roadmap.md',
    ],
  },
  {
    id: 'plugins',
    label: 'Plugins',
    // No backticks: a note is rendered as the text it is, beside the section's
    // heading, and the other three read as sentences rather than as markdown.
    note: 'One page per recipe key — what it does, which steps it may be declared at, and what a real one looks like. The parent page lists the twelve and is read off the closed set rather than kept by hand.',
    files: { dir: 'plugins' },
  },
  {
    id: 'decisions',
    label: 'Decisions',
    note: 'One decision per file, with its context and its consequences. Append-only in spirit — a decision that turns out wrong gets a superseding file, not an edit.',
    files: { dir: 'decisions' },
  },
  {
    id: 'experiments',
    label: 'Experiments',
    note: 'Things actually run against real data, with their results. A design claim backed by one of these is worth more than one backed by argument.',
    files: { dir: 'experiments' },
  },
]

/**
 * Some documents are drawings, and a drawing is not markdown.
 *
 * Each is hand-written HTML with its own diagrams and its own stylesheet, so
 * rendering one through this pipeline would mean rewriting it — which is the
 * fork this file exists to avoid. The build copies them to `public/doc/`
 * instead (`scripts/doc-assets.ts`) and the site links to them. Same bytes,
 * different route.
 *
 * **This list is the whole of what makes one reachable.** `doc-assets.ts`
 * copies what is here, `/docs` indexes what is here, and `resolveHref` sends a
 * link to the copy because the file is here — so a drawing added to `doc/` and
 * not to this list is one every link silently sends to GitHub instead.
 */
export const HTML_DOCS = [
  {
    file: 'architecture.html',
    label: 'Architecture',
    note: 'One page, six diagrams: which process am I in, who appends to the log, who is told when it changes, and where each piece of state lives.',
  },
  {
    file: 'architecture.zh.html',
    label: '架构',
    note: 'The architecture page, in Chinese. A change to either belongs in both.',
  },
  {
    file: 'the-attempt.html',
    label: 'The Attempt',
    note: 'One attempt from claim to end, and where a refusal goes.',
  },
  {
    file: 'the-attempt.zh.html',
    label: '一次尝试',
    note: 'The attempt page, in Chinese. Both are generated from one geometry, so a change belongs in both.',
  },
]

/**
 * The six the front page can offer once `DOCS_PUBLIC` is enabled, and no more.
 *
 * The index at `/docs` is generated and lists everything in `doc/`; six is a
 * choice about where a stranger should start, so it is written down rather than
 * derived. What it must not become is a list that outlives what it points at —
 * `unit/page.test.ts` checks that each `source` is still in `doc/` and that
 * each `href` is a page this site publishes, which is the same failure the
 * generated index exists to avoid, one level up.
 */
export const FRONT_PAGE_DOCS = [
  {
    title: 'Tutorial',
    href: '/docs/tutorial/',
    source: 'tutorial/index.md',
    note: 'From a clone to a merged ticket, on your own repository.',
  },
  {
    title: 'Architecture',
    href: '/doc/architecture.html',
    source: 'architecture.html',
    note: 'Six diagrams answering which process am I in, who appends to the log, and where each piece of state lives.',
  },
  {
    title: 'Reference',
    href: '/docs/reference/',
    source: 'reference.md',
    note: 'Every term, every event, every recipe key, and what each default is for.',
  },
  {
    title: 'Operating',
    href: '/docs/operating/',
    source: 'operating.md',
    note: 'Running it day to day: pausing, shutting down, watching a run, and what to do when one is stuck.',
  },
  {
    title: 'Decisions',
    href: '/docs/#decisions',
    source: 'decisions',
    note: 'One decision per file, with its context and its consequences. A decision that turns out wrong gets a superseding file, not an edit.',
  },
  {
    title: 'Experiments',
    href: '/docs/#experiments',
    source: 'experiments',
    note: 'Things actually run against real data, with their results — including the ones that did not work.',
  },
]

export interface DocPage {
  /** The route under `/docs/`, and the file's path under `doc/` without `.md`. */
  slug: string
  /** Its own `# ` heading, which is what the file calls itself. */
  title: string
  /** Path relative to `doc/`, so a page can say where it came from. */
  source: string
  body: string
}

export interface DocEntry {
  slug: string
  title: string
  source: string
  /** The first paragraph, for the index. Empty when the file opens on a heading. */
  lede: string
  /** The date the file states, which for a decision is when it was decided. */
  decided: string | null
}

/**
 * **A leading underscore means *not a page*** — the one convention a directory
 * section reads, and it names no file.
 *
 * `doc/plugins/_template.md` is the shape the twelve plugin pages follow, and it
 * is written to be filled in rather than read: published, it would be a
 * documentation page whose every section is an instruction to somebody writing
 * a different one. A section that takes a whole directory has no way to say that
 * about one file without a list beside it, which is the second copy this module
 * exists not to have — so the file says it itself, in its name.
 *
 * **It is skipped, not hidden.** `unpublished()` below walks `doc/` for markdown
 * nothing takes, so the template is on the docs index with a link to it on
 * GitHub, the same as `doc/design/` and `doc/research/`. The cost of an
 * allow-list is what it silently omits, and nothing here is omitted silently.
 */
async function markdownIn(dir: string): Promise<string[]> {
  const full = path.join(docRoot, dir)
  if (!existsSync(full)) return []
  const names = await readdir(full)
  return names
    .filter((n) => n.endsWith('.md') && !n.startsWith('_'))
    .sort()
    .map((n) => `${dir}/${n}`)
}

/** Every file a section takes, relative to `doc/`, in the order it takes them. */
export async function filesOf(section: Section): Promise<string[]> {
  if (Array.isArray(section.files)) {
    return section.files.filter((f) => existsSync(path.join(docRoot, f)))
  }
  return markdownIn(section.files.dir)
}

/** Every published file, relative to `doc/`. */
export async function published(): Promise<string[]> {
  const all: string[] = []
  for (const section of SECTIONS) all.push(...(await filesOf(section)))
  return all
}

/**
 * Every markdown file in `doc/` that no section takes.
 *
 * Not an error and not hidden. `doc/README.md` is the docs index itself, so it
 * is excluded here; anything else that turns up is something a person added and
 * this file has not been told about, and the index says so out loud rather than
 * dropping it.
 */
export async function unpublished(): Promise<string[]> {
  const taken = new Set(await published())
  const found: string[] = []
  const walk = async (dir: string) => {
    const here = path.join(docRoot, dir)
    for (const entry of await readdir(here, { withFileTypes: true })) {
      const rel = dir ? `${dir}/${entry.name}` : entry.name
      // `doc/zh/` is the translation layer, not a section: its files are the Chinese pages of files already listed.
      if (entry.isDirectory()) {
        if (!(dir === '' && entry.name === 'zh')) await walk(rel)
      } else if (entry.name.endsWith('.md') && rel !== 'README.md' && !taken.has(rel)) found.push(rel)
    }
  }
  await walk('')
  return found.sort()
}

/**
 * The route a file gets, and **a directory's `index.md` is the directory**.
 *
 * `doc/plugins/index.md` is `/docs/plugins/` rather than `/docs/plugins/index/`,
 * which is the convention every web server has and the one a person guesses:
 * the parent of the twelve plugin pages is the page you land on by removing the
 * last segment. `fileOf` reads it back, so the pair still round-trips and there
 * is no second table saying which slugs are directories.
 */
export function slugOf(file: string): string {
  return file.replace(/\/index\.md$/, '').replace(/\.md$/, '')
}

/** The file a slug came from. Null when the slug names nothing in `doc/`. */
export function fileOf(slug: string): string | null {
  // Refuse anything that climbs out of `doc/`. A slug arrives from a route
  // segment, and `..` in one is how a static export ends up with a page whose
  // content is `/etc/passwd`.
  for (const file of [`${slug}.md`, `${slug}/index.md`]) {
    const full = path.resolve(docRoot, file)
    if (!full.startsWith(docRoot + path.sep)) return null
    if (existsSync(full)) return file
  }
  return null
}

export async function readDoc(slug: string): Promise<DocPage | null> {
  const file = fileOf(slug)
  if (file === null) return null
  const body = await readFile(path.join(docRoot, file), 'utf8')
  return { slug, title: titleOf(body, slug), source: file, body }
}

export function titleOf(body: string, fallback: string): string {
  const heading = /^#\s+(.+)$/m.exec(body)
  return heading?.[1]?.trim() ?? fallback
}

/**
 * The first sentence of prose, for an index that would otherwise be 34 link
 * texts in a column.
 *
 * Taken from the file rather than written here, for the reason the whole module
 * exists: a summary maintained beside a document is a second copy of it.
 */
export function ledeOf(body: string): string {
  const afterTitle = body.replace(/^#\s+.+$/m, '')
  for (const block of afterTitle.split(/\n\s*\n/)) {
    const text = block.trim()
    if (text === '' || text.startsWith('#') || text.startsWith('|') || text.startsWith('```')) continue
    if (text.startsWith('>') || text.startsWith('-') || text.startsWith('*')) continue
    return flatten(text)
  }
  return ''
}

/** Markdown inline syntax removed, so a lede can sit in a `<p>` as plain text. */
function flatten(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[*_`]/g, '')
    .trim()
}

export async function entriesOf(section: Section): Promise<DocEntry[]> {
  const files = await filesOf(section)
  return Promise.all(
    files.map(async (file) => {
      const body = await readFile(path.join(docRoot, file), 'utf8')
      const slug = slugOf(file)
      return { slug, title: titleOf(body, slug), source: file, lede: ledeOf(body), decided: decidedOn(body) }
    }),
  )
}

/**
 * Where a link inside a document points once the document is a page.
 *
 * A doc file's links are written for somebody reading the repository: relative
 * paths to other documents, and to source files. Rendered as-is they would 404
 * on the site, and rewriting the files to suit the site is the fork this module
 * refuses. So the projection rewrites the *links* instead, at render:
 *
 * - another projected document → its route here
 * - a diagram in `doc/img/` → the asset route serving that same file
 * - anything else inside the repository → the file on GitHub, which is where
 *   `packages/domain/src/events.ts` actually is
 * - a drawing in `HTML_DOCS` → the copy the build put in `public/doc/`
 * - an absolute URL or a bare `#anchor` → untouched
 *
 * **`from` is the file and not the route**, because the two stopped being the
 * same string the day a directory got an `index.md`: `plugins/index.md` is
 * `/docs/plugins/`, and a `run.md` beside it is relative to the directory the
 * file is in rather than to the route it is served at.
 */
export function resolveHref(
  from: string,
  href: string,
  isPublished: (file: string) => boolean,
  lang: Lang = 'en',
): string {
  if (href === '' || /^[a-z]+:/i.test(href) || href.startsWith('#') || href.startsWith('//')) return href

  const fromDir = path.posix.dirname(from)
  const [target = '', hash] = href.split('#', 2)
  const suffix = hash === undefined ? '' : `#${hash}`
  // Relative to the document, then relative to `doc/`. A path that climbs out
  // of `doc/` — `../../packages/...`, which several ADRs use — comes back with
  // a leading `../` and is a repository path, not a doc path.
  const rel = path.posix.normalize(path.posix.join(fromDir === '.' ? '' : fromDir, target))

  if (rel.startsWith('../')) return GITHUB_BLOB + rel.replace(/^(\.\.\/)+/, '') + suffix
  // The manifest is a file on GitHub and a page here (#630).
  if (rel === 'events.json' && isPublicSlug('events')) return localise(lang, `/docs/events/${suffix}`)
  if (/^img\/[a-z0-9-]+\.svg$/.test(rel)) return `/img/docs/${rel.slice('img/'.length)}${suffix}`
  if (rel.endsWith('.md') && isPublished(rel)) return localise(lang, `/docs/${slugOf(rel)}/${suffix}`)
  if (DOCS_PUBLIC && HTML_DOCS.some((d) => d.file === rel)) return `/doc/${rel}${suffix}`
  return `${GITHUB_BLOB}doc/${rel}${suffix}`
}

/**
 * The `src` of an image whose path under `doc/` is already worked out: the local
 * file when there is one, and its R2 copy otherwise (#1470).
 *
 * Only a lower-case raster image is looked up. Anything else — an SVG, which stays
 * in git — gets what it always did, present or not. A local raster under `img/` is
 * `/img/docs/…` only when that route serves it (`imageType`), otherwise its R2 copy
 * (git does not carry rasters), so the page never points at a route that would 404. An `exists` that
 * throws counts as absent.
 */
export function docImageSrc(
  pathUnderDoc: string,
  exists: (file: string) => boolean = (file) => existsSync(path.join(docRoot, file)),
): string {
  // A query or a fragment is not part of the file's name: it is looked up without
  // it and carried through to whatever `src` comes out.
  const cut = pathUnderDoc.search(/[?#]/)
  const file = cut === -1 ? pathUnderDoc : pathUnderDoc.slice(0, cut)
  const suffix = cut === -1 ? '' : pathUnderDoc.slice(cut)
  const local = () => {
    const rest = file.slice('img/'.length)
    if (file.startsWith('img/') && imageType(rest) !== null) return `/img/docs/${rest}${suffix}`
    return resolveHref('README.md', pathUnderDoc, () => false)
  }
  if (!/\.(png|jpe?g|gif|webp)$/.test(file)) return local()
  // A raster is ignored by git, so GitHub never has it: one the route cannot serve
  // goes to R2, not to a blob link that would 404.
  const r2 = DOC_IMAGES_BASE + file + suffix
  let present = false
  try {
    present = exists(file)
  } catch {
    present = false
  }
  if (!present) return r2
  const served = local()
  return served.startsWith('/img/docs/') ? served : r2
}

/**
 * What `doc/README.md` says about each decision — `accepted`, or superseded by
 * a later one.
 *
 * Read out of the index table rather than restated here. The status of an ADR
 * lives in exactly one place in this repository, and a decisions list that
 * showed 0014 and 0016 as equals would be the site quietly disagreeing with the
 * repository about which decisions are in force.
 */
export async function statuses(): Promise<Map<string, string>> {
  const readme = path.join(docRoot, 'README.md')
  if (!existsSync(readme)) return new Map()
  const body = await readFile(readme, 'utf8')
  const rows = body.matchAll(/^\|\s*\[[^\]]*\]\(([^)]+\.md)\)\s*\|([^|]*)\|([^|]*)\|/gm)
  const out = new Map<string, string>()
  for (const row of rows) {
    const [, file, , status] = row
    if (file === undefined || status === undefined) continue
    out.set(slugOf(file), flatten(status))
  }
  return out
}

/**
 * The anchor a heading gets, in GitHub's dialect and not one of this site's own.
 *
 * `doc/operating.md` links to `#onboarding-a-repository` and `doc/design.md` to
 * `#8-deliberately-not-building`, and those anchors were written against the
 * files as GitHub renders them. A slug of this site's own devising would mean
 * either broken links here or an edit to the documents to suit the site, and
 * the second is the fork the module refuses. So: lower case, punctuation
 * dropped, spaces to hyphens — which is what GitHub does.
 *
 * Each space, not each run of them: `## event — 43 types` loses the em dash and
 * keeps the two spaces around it, so the anchor is `event--43-types`. It looks
 * like a typo and it is what a link copied from GitHub says.
 */
export function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .replace(/\s/gu, '-')
}

export interface Heading {
  depth: number
  text: string
  id: string
  /** 1-based, so the renderer can match a heading to its element by position. */
  line: number
}

/**
 * A document's own headings, which is the only table of contents there can be.
 *
 * `reference.md` is 559 lines and thirty terms; read as one scroll it is a
 * document you search rather than one you use. The contents that fixes that has
 * to come out of the file — a list of sections maintained beside it is a second
 * copy of its structure, and would be wrong the first time a term is added.
 *
 * `##` through `####`: `#` is the document's title, which the page shows
 * anyway. `####` earns its id rather than a line in the contents — `doc/operating.md`
 * links twice to `#### The layers`, so a projection that only gave `##` and
 * `###` an anchor would break a link that works in the repository. What the
 * contents *lists* is a separate question, and `Contents` answers it.
 * Headings inside a fenced code block are text that happens to start with a
 * hash, and are skipped.
 *
 * The line number is carried because it is what makes the ids here and the ids
 * in the rendered HTML the same ids. See `Document`.
 */
export function headingsOf(body: string): Heading[] {
  const out: Heading[] = []
  const seen = new Map<string, number>()
  const lines = body.split('\n')
  let fence: string | null = null

  for (let index = 0; index < lines.length; index += 1) {
    const raw = lines[index] ?? ''
    const marker = /^\s{0,3}(```+|~~~+)/.exec(raw)?.[1]
    if (marker !== undefined) {
      if (fence === null) fence = marker
      else if (marker.startsWith(fence[0] ?? '')) fence = null
      continue
    }
    if (fence !== null) continue

    const heading = /^(#{2,4})\s+(.+?)\s*#*\s*$/.exec(raw)
    const hashes = heading?.[1]
    const label = heading?.[2]
    if (hashes === undefined || label === undefined) continue

    const text = flatten(label)
    // A heading of only punctuation or emoji slugifies to nothing, and an empty id is no anchor.
    const base = slugify(text) || 'section'
    // GitHub's own de-duplication: a second `## Done when` in one file is
    // `#done-when-1`. Two headings sharing an id would send both contents
    // entries to the first one.
    const nth = seen.get(base) ?? 0
    seen.set(base, nth + 1)
    out.push({ depth: hashes.length, text, id: nth === 0 ? base : `${base}-${nth}`, line: index + 1 })
  }

  return out
}

/**
 * The date a document states, which for an ADR is the date it was decided.
 *
 * Taken from the file's own opening — `**2026-09-02. Accepted.**`, or
 * `**Status** accepted · 2026-09-02 · supersedes …`. Every ADR in this
 * repository carries one in its first few lines; the date is not stored here,
 * because a date maintained beside a document is a fact that can disagree with
 * it. Null when the file states none, and then the page says nothing rather
 * than guessing.
 */
export function decidedOn(body: string): string | null {
  const head = body.split('\n').slice(0, 12).join('\n')
  return /\b(20\d{2}-\d{2}-\d{2})\b/.exec(head)?.[1] ?? null
}

/**
 * Every decision by its number — `0016` → `decisions-archive/0016-the-settled-model`.
 *
 * Built from the directory, so a decision that names a decision in its status
 * links to it without either file being edited.
 */
export async function decisionsByNumber(): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  for (const file of await markdownIn('decisions')) {
    const number = /(\d{4})-/.exec(path.posix.basename(file))?.[1]
    if (number !== undefined) out.set(number, slugOf(file))
  }
  return out
}

export interface StatusPart {
  text: string
  /** Set when this part is a decision number the site has a page for. */
  href?: string
}

/**
 * `superseded by 0016` with the `0016` made a link, and nothing else changed.
 *
 * The status is `doc/README.md`'s sentence, carried word for word. The one
 * thing added is the link, because a reader told a decision was superseded and
 * not told where to has been told the least useful half of it — and being able
 * to follow *what replaced this* is the whole reason the ADRs are append-only.
 */
export function statusParts(status: string, hrefOf: (number: string) => string | null): StatusPart[] {
  const out: StatusPart[] = []
  for (const piece of status.split(/(\d{4})/)) {
    if (piece === '') continue
    const href = /^\d{4}$/.test(piece) ? hrefOf(piece) : null
    out.push(href === null ? { text: piece } : { text: piece, href })
  }
  return out
}

export interface TreeGroup {
  id: string
  label: string
  /** `way` marks a tutorial way, drawn under the chapter that chooses it. */
  entries: { slug: string; title: string; n?: number; way?: true }[]
}

/**
 * The navigation tree beside a document: every page the site serves, grouped
 * as the docs index groups them.
 *
 * **Derived, as everything here is.** It is `SECTIONS` filtered by `servable()`,
 * so a page that is published is in the tree and a page that is not cannot be —
 * there is no second list of what the sidebar shows. A directory's `index.md` is
 * first in its group, because it is the page that lists the others.
 *
 * **One exception, added by hand below the loop:** a public page that is not
 * markdown is not in `SECTIONS`, so it is not in `served`. `events` is the only
 * one (it is drawn from `doc/events.json`). A later such page needs the same
 * entry here, guarded by the rule that decides it is served.
 */
export async function treeOf(): Promise<TreeGroup[]> {
  const served = new Set((await servable()).map((file) => slugOf(file)))
  const groups: TreeGroup[] = []
  for (const section of SECTIONS) {
    const entries = (await entriesOf(section)).filter((entry) => served.has(entry.slug))
    if (entries.length === 0) continue
    const index = Array.isArray(section.files) ? null : section.files.dir
    entries.sort((a, b) => Number(b.slug === index) - Number(a.slug === index))
    groups.push({
      id: section.id,
      label: section.label,
      entries: entries.map((entry) => {
        const title = entry.title.replace(/`/g, '')
        if (section.id === 'book' && TUTORIAL_WAYS.includes(entry.source))
          return { slug: entry.slug, title, way: true as const }
        const n = section.id === 'book' ? chapterOf(entry.source) : null
        return n === null || n < 0 ? { slug: entry.slug, title } : { slug: entry.slug, title, n }
      }),
    })
  }
  if (isPublicSlug('events') || DOCS_PUBLIC) {
    const reference = groups.find((group) => group.id === 'reference')
    if (reference !== undefined) {
      const at = reference.entries.findIndex((entry) => entry.slug === 'cli')
      reference.entries.splice(at === -1 ? reference.entries.length : at + 1, 0, { slug: 'events', title: 'Events' })
    }
  }
  return groups
}

/**
 * The git blob id of `bytes`, as `git hash-object` answers it: `sha1("blob " + length + "\0" + bytes)`.
 *
 * The length is the byte length and the input is bytes, never a decoded string — a CRLF or a BOM
 * changes the answer, and a decode and re-encode would lose both.
 */
export function gitBlob(bytes: Uint8Array): string {
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')
}

export type Translation =
  | { state: 'missing' }
  | { state: 'malformed'; reason: string }
  | { state: 'found'; source: string; blob: string; body: string; title: string }

/** Reads a translation's front matter and strips it. `zhText` is null when `doc/zh/<file>` does not exist. */
export function readTranslation(file: string, zhText: string | null): Translation {
  if (zhText === null) return { state: 'missing' }
  const text = zhText.replace(/^\uFEFF/, '')
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text)
  if (match === null) return { state: 'malformed', reason: 'no front matter' }
  const fields = new Map<string, string>()
  for (const line of (match[1] ?? '').split(/\r?\n/)) {
    if (line.trim() === '') continue
    const pair = /^([a-z]+):[ \t]*(.*?)[ \t]*$/.exec(line)
    // A line that is not `key: value` (a merge marker, say) or a key given twice is ambiguous, never current.
    if (pair?.[1] === undefined) return { state: 'malformed', reason: `unrecognised front matter line: ${line}` }
    if (fields.has(pair[1])) return { state: 'malformed', reason: `duplicate front matter field: ${pair[1]}` }
    fields.set(pair[1], pair[2] ?? '')
  }
  const source = fields.get('source')
  const blob = fields.get('blob')
  if (source !== `doc/${file}`)
    return { state: 'malformed', reason: `source is ${source ?? 'missing'}, want doc/${file}` }
  if (blob === undefined || !/^[0-9a-f]{40}$/.test(blob))
    return { state: 'malformed', reason: 'blob is not 40 lower-case hex characters' }
  const body = text.slice(match[0].length)
  const title = /^#\s+(.+?)\s*#*\s*$/m.exec(body)?.[1] ?? ''
  return { state: 'found', source, blob, body, title: flatten(title) }
}

export type Found = Extract<Translation, { state: 'found' }>
export type Translated = Exclude<Translation, { state: 'found' }> | (Found & { current: boolean })

/**
 * `doc/zh/<file>` read against its English file. `found` carries `current`: whether the recorded blob is
 * still the English file's. Any read failure but a missing Chinese file is `malformed`, never `missing`.
 */
export async function translationOf(
  file: string,
  read: (relative: string) => Promise<Uint8Array> = (relative) => readFile(path.join(docRoot, relative)),
): Promise<Translated> {
  for (const rel of [file, `zh/${file}`]) {
    const full = path.resolve(docRoot, rel)
    if (!full.startsWith(docRoot + path.sep)) return { state: 'malformed', reason: 'path leaves doc/' }
  }
  let zh: string | null
  try {
    zh = new TextDecoder().decode(await read(`zh/${file}`))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') zh = null
    else return { state: 'malformed', reason: error instanceof Error ? error.message : String(error) }
  }
  const parsed = readTranslation(file, zh)
  if (parsed.state !== 'found') return parsed
  try {
    return { ...parsed, current: gitBlob(await read(file)) === parsed.blob }
  } catch (error) {
    return { state: 'malformed', reason: error instanceof Error ? error.message : String(error) }
  }
}

export type Notice = 'none' | 'behind' | 'pending' | 'english-only'

/**
 * What a `/zh/` page shows: the Chinese body when a usable translation exists, else the English one, and the
 * notice that says which. `malformed` reads as `missing` to a reader; its reason goes to `pnpm docs:zh`.
 */
export function pageBodyOf(
  english: { body: string; title: string },
  translation: Translated,
  bilingual: boolean,
): { body: string; title: string; notice: Notice; translated: boolean } {
  if (!bilingual) return { ...english, notice: 'english-only', translated: false }
  if (translation.state !== 'found') return { ...english, notice: 'pending', translated: false }
  return {
    body: translation.body,
    title: translation.title === '' ? english.title : translation.title,
    notice: translation.current ? 'none' : 'behind',
    translated: true,
  }
}
