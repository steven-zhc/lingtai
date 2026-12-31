/**
 * What acceptance can check (ADR 0134 §2): one list, with each ability's limit and whether it has been measured.
 * Pure data and three functions. Nothing reads `use` yet: the runner, the translation and the cases prompt are
 * unchanged, and every entry is off.
 */
import { createHash } from 'node:crypto'

import { subjectOf, type Step } from './cases.ts'
import { LOOK_MODEL, STEP_MODEL, type JsonSchema } from './ports.ts'
import {
  ACT_SCHEMA,
  COUNT_SCHEMA,
  EXTRACT_SCHEMA,
  JUDGE_SCHEMA,
  PLACE_SCHEMA,
  actPrompt,
  countPrompt,
  extractPrompt,
  lookPrompt,
  placePrompt,
  stateFamily,
} from './run.ts'
import { paramsPrompt } from './seed-loop.ts'
import type { Seed } from './seeds.ts'

export type AbilityId =
  | 'text'
  | 'value'
  | 'count'
  | 'state'
  | 'style'
  | 'layout'
  | 'appearance'
  | 'open'
  | 'act'
  | 'given'

/** One call to a model: the prompt the production builder gives over fixed inputs, its schema and its model. */
export type AbilityAsk = {
  prompt: string
  schema: JsonSchema | null
  /** `null` where the model is the recipe's (a seed's), so it is not known here. */
  model: string | null
}

/** `prompt` is `null` for an entry that asks nothing, as `promptIdOf` is. */
export type Passed = { prompt: string | null; models: readonly (string | null)[]; at: string }

export type Ability = {
  id: AbilityId
  kind: 'ability' | 'action'
  surface: 'browser'
  checks: string
  cannot: string
  slots: readonly { name: string; means: string }[]
  finds: 'code' | 'model'
  decides: 'code' | 'model'
  /** Examples as the full step line. */
  right: readonly string[]
  wrong: readonly { example: string; why: string }[]
  /** The most false alarms allowed, or null while undecided. */
  falseAlarms: number | null
  asks: readonly AbilityAsk[]
  /** False where the form parses and the runner skips it. */
  built: boolean
  use: 'off' | 'record' | 'on'
  passed: Passed | null
}

const IN = {
  snapshot: '<snapshot>',
  description: '<description>',
  instruction: '<instruction>',
  question: '<question>',
  path: '<screenshot path>',
  a: '<element A>',
  b: '<element B>',
  address: '<address>',
  sentence: '<sentence>',
} as const

const SEED: Seed = {
  name: 'example-seed',
  description: 'one example record',
  params: { NAME: 'the name, such as Dune' },
  optional: [],
  oneOf: [],
  needs: [],
  repeats: null,
  body: '',
  dir: '<dir>',
  run: '<run>',
  takenIf: '<taken-if>',
  takenWhen: '<taken-when>',
}

const stepAsk = (prompt: string, schema: JsonSchema): AbilityAsk => ({ prompt, schema, model: STEP_MODEL })
const lookAsk: AbilityAsk = {
  prompt: lookPrompt({ question: IN.question, path: IN.path }),
  schema: JUDGE_SCHEMA,
  model: LOOK_MODEL,
}
const extractAsk = stepAsk(
  extractPrompt({ description: IN.description, snapshot: IN.snapshot, address: null }),
  EXTRACT_SCHEMA,
)

const entry = (e: Omit<Ability, 'surface' | 'use' | 'passed' | 'built'> & { built?: false }): Ability => ({
  surface: 'browser',
  built: true,
  use: 'off',
  passed: null,
  ...e,
})

export const ABILITIES: readonly Ability[] = [
  entry({
    id: 'text',
    kind: 'ability',
    checks: 'Whether the visible text of the whole page contains, or does not contain, some words.',
    cannot: 'Say where the words are, or read text that is not drawn on the page, such as an image.',
    slots: [
      { name: 'expected', means: 'the words that must, or must not, be on the page' },
      { name: 'op', means: 'contains or does not contain' },
    ],
    finds: 'code',
    decides: 'code',
    right: ['check: the page contains "Welcome"', 'check: the page does not contain "Error"'],
    wrong: [
      { example: 'check: the page = "Welcome"', why: 'a check on the page takes contains or does not contain only' },
    ],
    falseAlarms: null,
    asks: [],
  }),
  entry({
    id: 'value',
    kind: 'ability',
    checks: 'The text, the value or the address of one element or of the page address, against what is expected.',
    cannot: 'Read how it looks, or an element the description does not single out.',
    slots: [
      { name: 'description', means: 'the element, or the address, whose value is read' },
      { name: 'op', means: 'one of =, !=, contains, does not contain, matches' },
      { name: 'expected', means: 'the value to compare with' },
    ],
    finds: 'model',
    decides: 'code',
    right: ['check: the title of "Book 1" = "Dune"', 'check: the address contains "/books"'],
    wrong: [{ example: 'check: the book looks tidy', why: 'it has no operator and no value to compare with' }],
    falseAlarms: null,
    asks: [extractAsk],
  }),
  entry({
    id: 'count',
    kind: 'ability',
    checks: 'How many elements the description matches on the page.',
    cannot: 'Count what is not on the page yet, or things the description does not tell apart.',
    slots: [
      { name: 'description', means: 'the things to count' },
      { name: 'expected', means: 'the number, a non-negative integer' },
    ],
    finds: 'model',
    decides: 'code',
    right: ['check: the rows of the books table count = 3'],
    wrong: [
      { example: 'check: the rows of the books table count = three', why: 'count = needs a non-negative integer' },
    ],
    falseAlarms: null,
    asks: [stepAsk(countPrompt({ description: IN.description, snapshot: IN.snapshot }), COUNT_SCHEMA)],
  }),
  entry({
    id: 'state',
    kind: 'ability',
    checks: 'Whether one element is selected, pressed or expanded, as the page declares in its ARIA state.',
    cannot: 'Tell a state the page draws but does not declare.',
    slots: [
      { name: 'description', means: 'the element whose state is read' },
      { name: 'expected', means: 'selected, pressed or expanded, unquoted' },
    ],
    finds: 'model',
    decides: 'code',
    right: ['check: the "Bold" button = pressed', 'check: the "Details" section != expanded'],
    wrong: [
      {
        example: 'check: the "Bold" button = "pressed"',
        why: 'a quoted word is text on the page, so it is read as a value',
      },
    ],
    falseAlarms: null,
    asks: [extractAsk],
  }),
  entry({
    id: 'style',
    kind: 'ability',
    checks: 'A computed style of one element, such as its colour.',
    cannot: 'Run today: the form parses and the runner skips it.',
    slots: [
      { name: 'property', means: 'the CSS property' },
      { name: 'description', means: 'the element' },
      { name: 'expected', means: 'the value' },
    ],
    finds: 'model',
    decides: 'code',
    right: ['check: style color of the "Save" button = "rgb(255, 0, 0)"'],
    wrong: [
      { example: 'check: style color of the "Save" button contains "red"', why: 'a style check takes = or != only' },
    ],
    falseAlarms: null,
    asks: [],
    built: false,
  }),
  entry({
    id: 'layout',
    kind: 'ability',
    checks: 'Whether two elements share an edge, or one has the same space on both sides inside another.',
    cannot: 'Say whether the result looks good, or compare more than two elements.',
    slots: [
      { name: 'a', means: 'the first element' },
      { name: 'b', means: 'the second element, or the window' },
      { name: 'edge or axis', means: 'the edge they share, or left and right / above and below' },
    ],
    finds: 'model',
    decides: 'code',
    right: ['check: align left of "Name" and "Email"', 'check: same space left and right of the logo in the window'],
    wrong: [{ example: 'check: align left of "Name"', why: 'align takes two elements' }],
    falseAlarms: 1,
    asks: [stepAsk(placePrompt({ a: IN.a, b: IN.b, snapshot: IN.snapshot }), PLACE_SCHEMA)],
  }),
  entry({
    id: 'appearance',
    kind: 'ability',
    checks: 'A question about the screen, answered YES or NO by a model from a screenshot.',
    cannot: 'Be exact: it is a judgement, and it can be wrong either way.',
    slots: [{ name: 'question', means: 'what the screenshot must show' }],
    finds: 'model',
    decides: 'model',
    right: ['look: the page shows a red error banner'],
    wrong: [{ example: 'look:', why: 'a look needs a question' }],
    falseAlarms: null,
    asks: [lookAsk],
  }),
  entry({
    id: 'open',
    kind: 'action',
    checks: 'Navigates to a path on the application, at a window size if one is given.',
    cannot: 'Set any page setting other than the window size, or open another site.',
    slots: [
      { name: 'path', means: 'the path on the application' },
      { name: 'size', means: 'the window, each side 200–7680' },
    ],
    finds: 'code',
    decides: 'code',
    right: ['do: open /books', 'do: open /books at 390×800'],
    wrong: [{ example: 'do: open /books at 100×800', why: 'a window side must be 200–7680' }],
    falseAlarms: null,
    asks: [],
  }),
  entry({
    id: 'act',
    kind: 'action',
    checks: 'One action on one element of the page, such as a click or typing.',
    cannot: 'Do two things in one step, run a command, or upload a file.',
    slots: [{ name: 'instruction', means: 'the one action and the element it is on' }],
    finds: 'model',
    decides: 'code',
    right: ['do: click the "Save" button'],
    wrong: [{ example: 'do: run the seed script', why: 'a step is one action on the page, never a shell command' }],
    falseAlarms: null,
    asks: [stepAsk(actPrompt({ instruction: IN.instruction, snapshot: IN.snapshot }), ACT_SCHEMA)],
  }),
  entry({
    id: 'given',
    kind: 'action',
    checks: 'Sets up the state a seed of the project makes, before the case acts.',
    cannot: 'Make state no seed makes.',
    slots: [
      { name: 'seed', means: 'the name of a seed the project has' },
      { name: 'sentence', means: 'what the state is, from which the model chooses the seed params' },
    ],
    finds: 'model',
    decides: 'code',
    right: ['given: book —— a book called Dune exists'],
    wrong: [{ example: 'given: —— a book exists', why: 'it names no seed' }],
    falseAlarms: null,
    asks: [{ prompt: paramsPrompt([SEED], IN.sentence), schema: null, model: null }, lookAsk],
  }),
]

/** The entry a parsed step belongs to, in the order the runner reads a check; `null` for a step that is not run. */
export function abilityOf(step: Step): AbilityId | null {
  switch (step.kind) {
    case 'check':
      if (subjectOf(step.description) === 'page') return 'text'
      if (step.op === 'count =') return 'count'
      if (stateFamily(step) !== null) return 'state'
      return 'value'
    case 'do':
      return 'act'
    case 'open':
      return 'open'
    case 'given':
      return 'given'
    case 'style':
      return 'style'
    case 'align':
    case 'space':
      return 'layout'
    case 'look':
      return 'appearance'
    case 'untranslated':
      return null
    default: {
      const unreachable: never = step
      return unreachable
    }
  }
}

/** The first 12 hex digits of the SHA-256 of what an entry asks without its models; `null` where it asks nothing. */
export function promptIdOf(a: Pick<Ability, 'asks'>): string | null {
  if (a.asks.length === 0) return null
  const body = JSON.stringify(a.asks.map(({ prompt, schema }) => ({ prompt, schema })))
  return createHash('sha256').update(body).digest('hex').slice(0, 12)
}

export type Measured = 'never' | 'measured' | 'changed' | 'unknown'

/**
 * Whether an entry's passed result still holds. `models` are the ones in effect, in the order of `asks`; an
 * `undefined` is the entry's own model.
 */
export function measured(a: Ability, models?: readonly (string | null | undefined)[]): Measured {
  if (a.passed === null) return 'never'
  if (promptIdOf(a) !== a.passed.prompt) return 'changed'
  const inEffect = a.asks.map((ask, i) => models?.[i] ?? ask.model)
  if (inEffect.some((m) => m === null)) return 'unknown'
  const was = a.passed.models
  if (inEffect.length !== was.length || inEffect.some((m, i) => m !== was[i])) return 'changed'
  return 'measured'
}
