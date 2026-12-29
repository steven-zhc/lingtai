import { describe, expect, it } from 'vitest'

import { type AriaAttrs, type ElementFacts, newestOpened, shownOf } from '../src/playwright.ts'

const facts = (f: Partial<ElementFacts>): ElementFacts => ({
  tag: 'div',
  type: '',
  value: '',
  checked: false,
  selected: [],
  text: 'page text',
  aria: [],
  ...f,
})

describe('shownOf', () => {
  it('reads a text-like input and a textarea by value', () => {
    for (const type of ['text', 'search', 'email', 'number', 'url', 'tel', 'password']) {
      expect(shownOf(facts({ tag: 'input', type, value: 'demo' }))).toEqual({ text: 'demo', state: false, aria: null })
    }
    expect(shownOf(facts({ tag: 'textarea', type: 'textarea', value: 'a\nb' })).text).toBe('a\nb')
  })
  it('reads a select by its chosen options, joined by ", "', () => {
    expect(shownOf(facts({ tag: 'select', value: 'v', selected: ['Blue'] })).text).toBe('Blue')
    expect(shownOf(facts({ tag: 'select', selected: ['a', 'b'] })).text).toBe('a, b')
  })
  it('reads a checkbox or radio as a state', () => {
    expect(shownOf(facts({ tag: 'input', type: 'checkbox', checked: true }))).toEqual({
      text: 'checked',
      state: true,
      aria: null,
    })
    expect(shownOf(facts({ tag: 'input', type: 'radio' }))).toEqual({ text: 'not checked', state: true, aria: null })
  })
  it('reads anything else by its text', () => {
    expect(shownOf(facts({}))).toEqual({ text: 'page text', state: false, aria: {} })
    expect(shownOf(facts({ tag: 'input', type: 'submit', value: 'Go', text: '' })).text).toBe('')
    expect(shownOf(facts({ tag: 'div', text: 'edit me' })).text).toBe('edit me')
  })
})

const attrs = (a: Partial<AriaAttrs>): AriaAttrs => ({
  current: null,
  selected: null,
  pressed: null,
  expanded: null,
  ...a,
})
const ariaOf = (...a: Partial<AriaAttrs>[]) => shownOf(facts({ aria: a.map(attrs) })).aria

describe('shownOf: the state the page declares (#1984)', () => {
  it('aria-current other than false is selected; false is not selected', () => {
    expect(ariaOf({ current: 'page' })).toEqual({ selected: 'selected' })
    expect(ariaOf({ current: 'true' })).toEqual({ selected: 'selected' })
    expect(ariaOf({ current: 'false' })).toEqual({ selected: 'not selected' })
  })
  it('an empty aria-current is false, as WAI-ARIA says', () => {
    expect(ariaOf({ current: '' })).toEqual({ selected: 'not selected' })
  })
  it('aria-selected true and false', () => {
    expect(ariaOf({ selected: 'true' })).toEqual({ selected: 'selected' })
    expect(ariaOf({ selected: 'false' })).toEqual({ selected: 'not selected' })
  })
  it('aria-pressed true, false and mixed', () => {
    expect(ariaOf({ pressed: 'true' })).toEqual({ pressed: 'pressed' })
    expect(ariaOf({ pressed: 'false' })).toEqual({ pressed: 'not pressed' })
    expect(ariaOf({ pressed: 'mixed' })).toEqual({ pressed: 'mixed' })
  })
  it('aria-expanded true and false', () => {
    expect(ariaOf({ expanded: 'true' })).toEqual({ expanded: 'expanded' })
    expect(ariaOf({ expanded: 'false' })).toEqual({ expanded: 'collapsed' })
  })
  it('an element with none declares nothing, never a negative', () => {
    expect(ariaOf(attrs({}))).toEqual({})
    expect(ariaOf()).toEqual({})
  })
  it('the nearest record that has any answers: self, then ancestor, then descendant', () => {
    expect(ariaOf({ current: 'page' }, { selected: 'false' })).toEqual({ selected: 'selected' })
    expect(ariaOf({}, { selected: 'false' }, { current: 'page' })).toEqual({ selected: 'not selected' })
    expect(ariaOf({}, {}, { current: 'page' })).toEqual({ selected: 'selected' })
  })
  it('a state of another family does not hide the requested one', () => {
    expect(ariaOf({ current: 'page' }, { expanded: 'true' })).toEqual({ selected: 'selected', expanded: 'expanded' })
  })
  it('a checkbox, a select and a text input are unchanged and declare no ARIA state', () => {
    const aria = [attrs({ current: 'page' })]
    expect(shownOf(facts({ tag: 'input', type: 'checkbox', aria })).aria).toBeNull()
    expect(shownOf(facts({ tag: 'select', aria })).aria).toBeNull()
    expect(shownOf(facts({ tag: 'textarea', aria })).aria).toBeNull()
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
