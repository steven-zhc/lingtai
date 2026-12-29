/**
 * The footer's tip (#1992): a list of tips by page, the page's kind from its
 * path, and one pure function that picks. Its one value import is the
 * selectors from `search.ts`, which the palette already puts in the client graph.
 *
 * Text in a tip is an array of parts: a plain string, a key (`kbd`), or a key
 * written for both platforms (`kbd2`: Mac then PC), as the bar writes ⌘K.
 */
import { FILTER_SELECTOR, goSelector } from '@/lib/search'

export type PageKind = 'board' | 'prs' | 'ticket' | 'usecases' | 'report' | 'other'

export type Part = string | { kbd: string } | { kbd2: [string, string] }

export interface Tip {
  id: string
  /** `'all'` is every page. */
  on: 'all' | readonly PageKind[]
  /** A selector that must match something on the page for the tip to be offered. */
  only?: string
  /** The keys the tip names, each tied by a test to the function that reads it. */
  keys: readonly string[]
  parts: readonly Part[]
}

/** Selectors the keys act on: the very strings `palette.tsx` queries. */
const FILTER = FILTER_SELECTOR
const GO_P = goSelector('p')
/** A use case's step with a picture: `use-case-row.tsx` draws the thumbnail only then. */
export const PICTURE = '.ucrow a.thumb'

export const TIPS: readonly Tip[] = [
  {
    id: 'search',
    on: 'all',
    keys: ['mod-k'],
    parts: [{ kbd2: ['⌘K', 'Ctrl K'] }, ' to search tickets, PRs, projects and recipes.'],
  },
  { id: 'hash', on: 'all', keys: ['#'], parts: ['Type ', { kbd: '#' }, ' and a number to jump to a ticket or PR.'] },
  {
    id: 'newtab',
    on: 'all',
    keys: ['mod-enter'],
    parts: ['In search, ', { kbd2: ['⌘↵', 'Ctrl ↵'] }, ' opens a result in a new tab.'],
  },
  {
    id: 'go-s',
    on: ['board'],
    only: FILTER,
    keys: ['g s'],
    parts: ['Type ', { kbd: 'G S' }, ' to switch project.'],
  },
  {
    id: 'go-p',
    on: ['board'],
    only: GO_P,
    keys: ['g p'],
    parts: ['Type ', { kbd: 'G P' }, " to open this project's PRs."],
  },
  {
    id: 'go-t',
    on: ['prs', 'ticket', 'usecases'],
    keys: ['g t'],
    parts: ['Type ', { kbd: 'G T' }, ' to go back to the tickets.'],
  },
  {
    id: 'pictures',
    on: ['usecases'],
    only: PICTURE,
    keys: ['ArrowLeft', 'ArrowRight', 'Escape'],
    parts: [
      "Click a step's picture, then ",
      { kbd: '←' },
      ' ',
      { kbd: '→' },
      ' to move between them and ',
      { kbd: 'Esc' },
      ' to close.',
    ],
  },
  {
    id: 'dates',
    on: ['report'],
    keys: [],
    parts: ['Set ', { kbd: 'from' }, ' and ', { kbd: 'to' }, ' to report on any days.'],
  },
]

/**
 * The page's kind from its path alone (`usePathname` has no query). `/` and a
 * project's tickets are one page; `/backlog`, `/landed` and the rest are `other`
 * and get only the every-page tips. A ticket number is digits, so
 * `/p/x/ticket/landed` is not a ticket.
 */
export function kindOf(pathname: string): PageKind {
  if (pathname === '/') return 'board'
  if (pathname === '/report') return 'report'
  const m = /^\/p\/[^/]+\/(.*)$/.exec(pathname)
  if (m === null) return 'other'
  const rest = (m[1] ?? '').replace(/\/$/, '')
  if (rest === 'ticket') return 'board'
  if (rest === 'pr' || rest === 'recipe' || /^pr\/(\d+|next)$/.test(rest)) return 'prs'
  if (/^ticket\/\d+\/use-cases$/.test(rest)) return 'usecases'
  if (/^ticket\/\d+(\/attempt\/\d+)?$/.test(rest)) return 'ticket'
  return 'other'
}

/** Whether the tip applies to the page: its page, and its condition met. */
const offered = (t: Tip, kind: PageKind, has: (selector: string) => boolean): boolean =>
  t.on !== 'all' && !t.on.includes(kind) ? false : t.only === undefined || has(t.only)

/**
 * One tip for the page: where it has tips of its own that apply, one of them two
 * times in three, otherwise one of every page's. `random` is `Math.random`'s shape.
 */
export function pickTip(
  kind: PageKind,
  has: (selector: string) => boolean,
  random: () => number,
  tips: readonly Tip[] = TIPS,
): Tip | null {
  const mine = tips.filter((t) => t.on !== 'all' && offered(t, kind, has))
  const every = tips.filter((t) => t.on === 'all' && offered(t, kind, has))
  const useMine = mine.length > 0 && (every.length === 0 || random() < 2 / 3)
  const from = useMine ? mine : every
  if (from.length === 0) return null
  return from[Math.min(from.length - 1, Math.floor(random() * from.length))] ?? null
}

export interface Held {
  path: string
  tip: Tip | null
}

/** The tip held for a path: kept while the path is the same, picked again only when it changes. */
export function nextTip(held: Held | null, path: string, pick: () => Tip | null): Held {
  return held !== null && held.path === path ? held : { path, tip: pick() }
}
