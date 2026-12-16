import { describe, expect, it } from 'vitest'

import {
  ACT_SCHEMA,
  ACTION_WORDS,
  PAGE_ACTIONS,
  STEP_TABLE,
  currentTab,
  newestOther,
  translationPrompt,
} from '../src/index.ts'

const doRow = STEP_TABLE.split('\n').find((l) => l.startsWith('- `do: <instruction>`')) ?? ''
const prompt = translationPrompt('1. x', [1])
const doLine = prompt.split('\n').find((l) => l.startsWith('- `do: <instruction>`')) ?? ''

describe('the do: actions are one list', () => {
  it("the schema's enum is the list", () => {
    const props = ACT_SCHEMA['properties'] as { action: { enum: string[] } }
    expect(props.action.enum).toEqual([...PAGE_ACTIONS])
  })
  it.each([
    ['STEP_TABLE', doRow],
    ["the translation's rules", doLine],
  ])('%s names every action in the schema once, in its words, and no other', (_n, line) => {
    const props = ACT_SCHEMA['properties'] as { action: { enum: (keyof typeof ACTION_WORDS)[] } }
    for (const a of props.action.enum) expect(line).toContain(ACTION_WORDS[a])
    expect(line).toContain(props.action.enum.map((a) => ACTION_WORDS[a]).join(', '))
    expect(line).not.toContain('Not a key chord')
    expect(Object.keys(ACTION_WORDS).sort()).toEqual([...props.action.enum].sort())
  })
  it('a file is not off the page any more', () => {
    expect(prompt).not.toContain('a command line, a file')
    expect(prompt).toContain('another application')
  })
})

describe('which tab a step acts on', () => {
  const tab = (closed = false) => ({ isClosed: () => closed })
  it('a switch takes the newest other open page', () => {
    const [a, b, c] = [tab(), tab(), tab(true)]
    expect(newestOther([a, b, c], a)).toBe(b)
    expect(newestOther([a], a)).toBeNull()
  })
  it('a current tab that closed itself goes back to the first', () => {
    const first = tab()
    expect(currentTab(first, tab(true))).toBe(first)
    const open = tab()
    expect(currentTab(first, open)).toBe(open)
  })
})
