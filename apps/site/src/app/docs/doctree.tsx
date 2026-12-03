import Link from 'next/link'

import { chapterTitle, type TreeGroup } from '@/lib/docs'
import { localise, sectionWords, t, type Lang } from '@/lib/lang'

/**
 * Every published page, beside the page — so that going from `agent:` to `run:`
 * is one click and not *back to the parent, then down again*.
 *
 * The group holding the current page is open and the others are collapsed: the
 * tree is for finding a neighbour, and on a site that may one day publish 75
 * decisions an open tree would be the page's longest scroll. `<details>` rather
 * than script, so it works in a static export with nothing loaded.
 */
export function DocTree({ groups, current, lang }: { groups: TreeGroup[]; current: string; lang: Lang }) {
  return (
    <nav className="doctree" aria-label={t(lang).documentation}>
      {groups.map((group) => {
        const holdsCurrent = group.entries.some((entry) => entry.slug === current)
        return (
          <details key={group.id} open={holdsCurrent || groups.length === 1}>
            <summary>{sectionWords(lang, group.id)?.label ?? group.label}</summary>
            <ul>
              {group.entries.map((entry) => (
                <li key={entry.slug} className={entry.way ? 'way' : undefined}>
                  <Link
                    href={localise(lang, `/docs/${entry.slug}/`)}
                    title={entry.title}
                    aria-current={entry.slug === current ? 'page' : undefined}
                  >
                    {chapterTitle(entry.n, entry.title)}
                  </Link>
                </li>
              ))}
            </ul>
          </details>
        )
      })}
    </nav>
  )
}
