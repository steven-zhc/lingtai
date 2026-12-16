import { describe, expect, it } from 'vitest'

import { designedSeedsIn, seedsOfDesignNote } from '../src/designed-seeds.ts'

const ended = (step: string, actions: unknown[]) => ({
  type: 'StepEnded',
  data: { runId: 'r', outcome: { step, round: 1, actions } },
})
const drafted = (document: string, plugin = 'file', locator: string | null = 'tickets/7/design.md') => ({
  plugin,
  name: 'the note',
  onSha: 'a'.repeat(40),
  evidence: 'e',
  yields: 'design',
  result: { _tag: 'Drafted', design: locator === null ? { document } : { document, locator } },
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
  it('an agent draft nobody kept, with no locator, authorises nothing', () => {
    const draft = drafted('---\nseeds: [ticket]\n---\nnote', 'agent', null)
    expect(designedSeedsIn([ended('design', [draft])])).toEqual([])
    // Nor does it displace a note that was kept.
    expect(designedSeedsIn([ended('design', [drafted('---\nseeds: [a]\n---\n')]), ended('design', [draft])])).toEqual([
      'a',
    ])
  })
  it('an agent draft followed by the file that kept it reads the kept list', () => {
    const doc = '---\nseeds: [ticket]\n---\nnote'
    expect(designedSeedsIn([ended('design', [drafted(doc, 'agent', null), drafted(doc)])])).toEqual(['ticket'])
  })
  it('a later draft nobody kept, in the same step, does not hide the note an earlier action kept', () => {
    const kept = drafted('---\nseeds: [pr-history]\n---\nnote')
    const unkept = drafted('---\nseeds: [ticket]\n---\nnote', 'agent', null)
    const earlier = ended('design', [drafted('---\nseeds: [ticket]\n---\n')])
    expect(designedSeedsIn([earlier, ended('design', [drafted('x', 'agent', null), kept, unkept])])).toEqual([
      'pr-history',
    ])
  })
  it('a file that kept nothing (an empty document) replaces an earlier list', () => {
    expect(
      designedSeedsIn([
        ended('design', [drafted('---\nseeds: [a]\n---\n')]),
        ended('design', [drafted('', 'file', null)]),
      ]),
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
