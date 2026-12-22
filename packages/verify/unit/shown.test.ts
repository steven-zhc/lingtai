import { describe, expect, it } from 'vitest'

import { type ElementFacts, newestOpened, shownOf } from '../src/playwright.ts'

const facts = (f: Partial<ElementFacts>): ElementFacts => ({
  tag: 'div',
  type: '',
  value: '',
  checked: false,
  selected: [],
  text: 'page text',
  ...f,
})

describe('shownOf', () => {
  it('reads a text-like input and a textarea by value', () => {
    for (const type of ['text', 'search', 'email', 'number', 'url', 'tel', 'password']) {
      expect(shownOf(facts({ tag: 'input', type, value: 'demo' }))).toEqual({ text: 'demo', state: false })
    }
    expect(shownOf(facts({ tag: 'textarea', type: 'textarea', value: 'a\nb' })).text).toBe('a\nb')
  })
  it('reads a select by its chosen options, joined by ", "', () => {
    expect(shownOf(facts({ tag: 'select', value: 'v', selected: ['Blue'] })).text).toBe('Blue')
    expect(shownOf(facts({ tag: 'select', selected: ['a', 'b'] })).text).toBe('a, b')
  })
  it('reads a checkbox or radio as a state', () => {
    expect(shownOf(facts({ tag: 'input', type: 'checkbox', checked: true }))).toEqual({ text: 'checked', state: true })
    expect(shownOf(facts({ tag: 'input', type: 'radio' }))).toEqual({ text: 'not checked', state: true })
  })
  it('reads anything else by its text', () => {
    expect(shownOf(facts({}))).toEqual({ text: 'page text', state: false })
    expect(shownOf(facts({ tag: 'input', type: 'submit', value: 'Go', text: '' })).text).toBe('')
    expect(shownOf(facts({ tag: 'div', text: 'edit me' })).text).toBe('edit me')
  })
})

describe('newestOpened', () => {
  it('is null when the page opened nothing', () => {
    expect(newestOpened(['first'], 'first')).toBeNull()
  })
  it('is the later of two opened tabs, the first page not counted', () => {
    expect(newestOpened(['first', 'a', 'b'], 'first')).toBe('b')
  })
  it('does not count a closed tab, which pages() no longer lists', () => {
    expect(newestOpened(['first', 'a'], 'first')).toBe('a')
  })
})
