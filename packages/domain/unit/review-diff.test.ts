import { describe, expect, it } from 'vitest'

import { hunksOf } from '../../actions/src/diff-hunks.ts'
import { reviewDiffOf } from '../src/review-diff.ts'

const r100 = (a: string, b: string) =>
  `diff --git a/${a} b/${b}\nsimilarity index 100%\nrename from ${a}\nrename to ${b}\n`

describe('reviewDiffOf (#1727)', () => {
  it('moves an R100 rename into the list and keeps an R087 whole', () => {
    const r087 =
      'diff --git a/p b/q\nsimilarity index 87%\nrename from p\nrename to q\n--- a/p\n+++ b/q\n@@ -1 +1 @@\n-a\n+b\n'
    const out = reviewDiffOf(r100('m', 'n') + r087)
    expect(out).not.toContain('similarity index 100%')
    expect(out.startsWith('1 file renamed with no change to their content:\n  m → n\n')).toBe(true)
    expect(out).toContain(r087)
  })

  it('keeps a rename that also changes mode', () => {
    const raw =
      'diff --git a/m b/n\nold mode 100644\nnew mode 100755\nsimilarity index 100%\nrename from m\nrename to n\n'
    expect(reviewDiffOf(raw)).toBe(raw)
  })

  it('trims a 30,000-character pair differing in one place, hunk header intact', () => {
    const side = 'w'.repeat(15000)
    const raw = `diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -3 +3 @@\n-${side}[x](old)${side}\n+${side}[x](new)${side}\n`
    const out = reviewDiffOf(raw)
    expect(out.length).toBeLessThan(2000)
    expect(out).toContain('@@ -3 +3 @@\n')
    expect(out).toContain('old')
    expect(out).toContain('new')
    expect(hunksOf(out)!.lines).toEqual(hunksOf(raw)!.lines)
  })

  it('keeps a long + only line whole', () => {
    const raw = `diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -0,0 +1 @@\n+${'z'.repeat(30000)}\n`
    expect(reviewDiffOf(raw)).toBe(raw)
  })

  it('caps the list and reads as a diff for hunksOf when only renames remain', () => {
    const raw = Array.from({ length: 1263 }, (_, i) => r100(`d/${i}`, `e/${i}`)).join('')
    const out = reviewDiffOf(raw)
    expect(out).toContain('1263 files renamed with no change to their content:')
    expect(out).toContain('  and 1243 more')
    expect(out.length).toBeLessThan(2000)
    expect(hunksOf(out)).not.toBeNull()
  })

  it('brings a #1723-shaped diff under the limit', () => {
    const renames = Array.from({ length: 1263 }, (_, i) => r100(`d/${i}.md`, `e/${i}.md`)).join('')
    const side = 'p'.repeat(12000)
    const edits = Array.from(
      { length: 18 },
      (_, i) =>
        `diff --git a/f${i} b/f${i}\n--- a/f${i}\n+++ b/f${i}\n@@ -1 +1 @@\n-${side}(a)${side}\n+${side}(b)${side}\n`,
    ).join('')
    const raw = renames + edits
    expect(raw.length).toBeGreaterThan(400_000)
    expect(reviewDiffOf(raw).length).toBeLessThan(400_000)
  })

  it('trims a long pair split by a no-newline marker', () => {
    const side = 'w'.repeat(220000)
    const raw = `diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1 +1 @@\n-${side}1${side}\n\\ No newline at end of file\n+${side}2${side}\n\\ No newline at end of file\n`
    const out = reviewDiffOf(raw)
    expect(out.length).toBeLessThan(2000)
    expect(out).toContain('\\ No newline at end of file')
    expect(hunksOf(out)!.lines).toEqual(hunksOf(raw)!.lines)
  })

  it('shapes a 130,000-line added file without exceeding the argument limit', () => {
    const body = Array.from({ length: 130000 }, (_, i) => `+l${i}`).join('\n')
    const raw = `diff --git a/f b/f\n--- /dev/null\n+++ b/f\n@@ -0,0 +1,130000 @@\n${body}\n`
    expect(reviewDiffOf(raw)).toBe(raw)
  })
})
