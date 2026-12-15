import type { ProjectFilter } from '@lingtai/conductor'
import { paintOn } from '@lingtai/env/colour'
import { describe, expect, it } from 'vitest'

import { projectsSection } from '../src/daemon.ts'

const ESC = String.fromCharCode(27)
const plain = paintOn({ isTTY: false })

describe('projectsSection', () => {
  it('draws a heading, then a failed project as ✗ with its reason first, with no escape code', () => {
    const bad = { ok: false, project: 'lingtai', problem: 'source.kinds.3: bad' } as unknown as ProjectFilter
    const lines = projectsSection([bad], false, plain)
    expect(lines.join('\n')).not.toContain(ESC)
    expect(lines[0]).toBe('Projects')
    expect(lines[1]).toMatch(/^ {2}✗ lingtai$/)
    expect(lines[2]).toContain('recipe')
    expect(lines[2]).toContain('source.kinds.3: bad')
  })

  it('keeps the heading when nothing is registered', () => {
    const lines = projectsSection([], false, plain)
    expect(lines[0]).toBe('Projects')
    expect(lines[1]).toContain('no project registered')
  })
})
