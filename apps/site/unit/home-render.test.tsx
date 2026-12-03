import path from 'node:path'

import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'

import { HomePage } from '@/app/home'
import { parseBooks } from '@/lib/books'

import { BOOKS_FILE_FIXTURE } from './books-fixture'

/**
 * The front page's rendered HTML, kept as a file (#1662). Moving its words into one dictionary
 * must not change one character of it, so this is compared against a snapshot taken before the move.
 * The shot images are data that depends on the machine — the local file when the raster is present,
 * its R2 copy when not — so both forms are reduced to the file's name.
 */
export function renderHome(): string {
  const books = parseBooks(structuredClone(BOOKS_FILE_FIXTURE))
  return renderToStaticMarkup(<HomePage books={books} lang="en" />)
    .replace(/"[^"]*\/(shot-[a-z0-9-]+\.png)"/g, '"IMG/$1"')
    .replace(/></g, '>\n<')
}

it('renders the front page exactly as the snapshot taken before the words moved', async () => {
  await expect(renderHome()).toMatchFileSnapshot(path.resolve(import.meta.dirname, 'home-render.snap.html'))
})

it('says the slogan and the lede the operator wrote, character for character', () => {
  const html = renderHome()
  expect(html).toContain('id="hero-title">Agents play. Lingtai conducts.</h1>')
  expect(html).toContain(
    'Lingtai runs each ticket&#x27;s whole life: it hands the work to an agent, sends a failure back to be fixed, lands it only past your checks and an AI review, and leaves a receipt you can check.',
  )
})

it('the link preview carries the new slogan and names Copilot', async () => {
  const { HOME_COPY } = await import('@/lib/home-copy')
  expect(HOME_COPY.en.og.alt).toBe('Lingtai — agents play, Lingtai conducts')
  expect(HOME_COPY.en.og.kicker).toBe('FOR CLAUDE CODE, CODEX AND COPILOT')
  expect(HOME_COPY.en.og.slogan).toBe('Agents play. Lingtai conducts.')
})
