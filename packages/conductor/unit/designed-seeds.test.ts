import { describe, expect, it } from 'vitest'

import { designedSeedsIn, seedsOfDesignNote } from '../src/designed-seeds.ts'

const ended = (step: string, actions: unknown[]) => ({
  type: 'StepEnded',
  data: { runId: 'r', outcome: { step, round: 1, actions } },
})
const drafted = (document: string, plugin = 'file') => ({
  plugin,
  name: 'the note',
  onSha: 'a'.repeat(40),
  evidence: 'e',
  yields: 'design',
  result: { _tag: 'Drafted', design: { document, locator: 'tickets/7/design.md' } },
})

describe('seedsOfDesignNote (#1828)', () => {
  it('reads the list from the frontmatter', () => {
    expect(seedsOfDesignNote('---\nseeds: [pr-history, ticket]\n---\nThe shape.')).toEqual(['pr-history', 'ticket'])
    expect(seedsOfDesignNote('---\nseeds:\n  - a\n  - b\n---\n')).toEqual(['a', 'b'])
    expect(seedsOfDesignNote('---\nseeds: [a]\n---')).toEqual(['a'])
  })
  it.each([
    ['no frontmatter', 'The shape of it.'],
    ['an unclosed fence', '---\nseeds: [a]\n'],
    ['bad yaml', '---\nseeds: [a\n---\n'],
    ['no seeds key', '---\ntitle: x\n---\n'],
    ['a scalar', '---\nseeds: a\n---\n'],
    ['a list at the top', '---\n- a\n---\n'],
    ['a fence that is not first', 'Intro\n---\nseeds: [a]\n---\n'],
    ['empty', ''],
  ])('reads %s as no list', (_, doc) => {
    expect(seedsOfDesignNote(doc)).toEqual([])
  })
  it('drops entries that are not strings, and keeps a name as written', () => {
    expect(seedsOfDesignNote('---\nseeds: [a, 3, null, ., b/c]\n---\n')).toEqual(['a', '.', 'b/c'])
  })
})

describe('designedSeedsIn (#1828)', () => {
  it('reads the document the design step ended with', () => {
    expect(designedSeedsIn([ended('design', [drafted('---\nseeds: [ticket]\n---\nnote')])])).toEqual(['ticket'])
  })
  it('the latest drafted design wins, and one that only asked leaves the list standing', () => {
    const asked = ended('design', [
      {
        plugin: 'agent',
        name: 'the note',
        onSha: 'a'.repeat(40),
        evidence: 'e',
        yields: 'design',
        result: { _tag: 'NotReached' },
      },
    ])
    expect(
      designedSeedsIn([
        ended('design', [drafted('---\nseeds: [a]\n---\n')]),
        asked,
        ended('design', [drafted('---\nseeds: [b]\n---\n')]),
      ]),
    ).toEqual(['b'])
    expect(designedSeedsIn([ended('design', [drafted('---\nseeds: [a]\n---\n')]), asked])).toEqual(['a'])
  })
  it('a later design with no list replaces an earlier one', () => {
    expect(
      designedSeedsIn([ended('design', [drafted('---\nseeds: [a]\n---\n')]), ended('design', [drafted('plain')])]),
    ).toEqual([])
  })
  it('reads nothing from another step, from the acceptance agent, or from no design', () => {
    expect(designedSeedsIn([ended('implement', [drafted('---\nseeds: [a]\n---\n')])])).toEqual([])
    expect(designedSeedsIn([ended('design', [drafted('---\nseeds: [a]\n---\n', 'acceptance')])])).toEqual([])
    expect(
      designedSeedsIn([
        { type: 'RunStarted', data: {} },
        { type: 'StepEnded', data: 'junk' },
      ]),
    ).toEqual([])
    expect(designedSeedsIn([])).toEqual([])
  })
})
