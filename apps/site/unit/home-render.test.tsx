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
