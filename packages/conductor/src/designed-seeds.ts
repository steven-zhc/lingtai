import { designDocumentIn } from '@lingtai/domain'
import { parse as parseYaml } from 'yaml'

/** `---` on the first line, a second `---` closes it: the fence `packages/verify/src/seeds.ts` reads a `SEED.md` by. */
const FRONTMATTER = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n([\s\S]*))?$/

/**
 * The `seeds:` list in a design note's frontmatter (#1828, 0132 §7). A note with no frontmatter, YAML that does
 * not parse, a missing `seeds` key or a value that is not a list reads as no list; entries that are not strings
 * are dropped. A name is recorded as written: the check compares paths, so a wrong one passes nothing real.
 */
export function seedsOfDesignNote(document: string): readonly string[] {
  const fenced = FRONTMATTER.exec(document.replace(/^﻿/, ''))
  if (fenced === null) return []
  let front: unknown
  try {
    front = parseYaml(fenced[1]!)
  } catch {
    return []
  }
  if (typeof front !== 'object' || front === null || Array.isArray(front)) return []
  const seeds = (front as Record<string, unknown>)['seeds']
  if (!Array.isArray(seeds)) return []
  return seeds.filter((s): s is string => typeof s === 'string').map((s) => s.trim())
}

/**
 * **The seeds the ticket's design named** (#1828): the `seeds:` list of the note `design` last kept
 * (`designDocumentIn`, the document as committed), so an edit to `design.md` in the worktree moves nothing. An
 * attempt with no design, or a note with no list, reads `[]`.
 */
export function designedSeedsIn(
  events: readonly { readonly type: string; readonly data: unknown }[],
): readonly string[] {
  const document = designDocumentIn(events)
  return document === null ? [] : seedsOfDesignNote(document)
}
