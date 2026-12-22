/**
 * **Every answer schema Lingtai sends a runtime** (#1673), in one table. `conductor/unit/answer-schemas.test.ts`
 * holds each entry to the strict shape and to its parser, and is typed over this table's keys, so a schema added
 * here with no sample and parser there fails `pnpm typecheck`. A schema sent to a runtime belongs here.
 *
 * Its own file because `events.ts` imports `wait.ts`, and `wait.ts` could not import `REVIEW_ANSWER_JSON_SCHEMA`
 * back without a cycle. Each entry is a function because the route judge's is built per call, from its offer.
 */
import { REVIEW_ANSWER_JSON_SCHEMA } from './events.ts'
import { JUDGE_ANSWER_JSON_SCHEMA, judgeRouteJsonSchemaFor, TRIAGE_ANSWER_JSON_SCHEMA } from './wait.ts'

/** What the `TICKET.md` call answers (#1724): one or two sentences, and the domain objects the change touched. */
export const TICKET_FILE_ANSWER_JSON_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string' },
    domain: { type: 'array', items: { type: 'string' } },
  },
  required: ['summary', 'domain'],
  additionalProperties: false,
} as const

/**
 * What the form check answers (#1713, 0132 §2): the sentences it refuses and why, and the step each of the others is
 * translated into. Every requested line is in exactly one of the two.
 */
export const CASES_CHECK_ANSWER_JSON_SCHEMA = {
  type: 'object',
  properties: {
    refused: {
      type: 'array',
      items: {
        type: 'object',
        properties: { line: { type: 'integer' }, why: { type: 'string' } },
        required: ['line', 'why'],
        additionalProperties: false,
      },
    },
    steps: {
      type: 'array',
      items: {
        type: 'object',
        properties: { line: { type: 'integer' }, step: { type: 'string' } },
        required: ['line', 'step'],
        additionalProperties: false,
      },
    },
  },
  required: ['refused', 'steps'],
  additionalProperties: false,
} as const

/**
 * What the small model answers when asked which steps of the cases check each claim of the ticket's use cases (#1885):
 * for every use case, its claims as copied from its text, each with the lines of the cases that check it.
 */
export const COVERAGE_ANSWER_JSON_SCHEMA = {
  type: 'object',
  properties: {
    useCases: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          claims: {
            type: 'array',
            items: {
              type: 'object',
              properties: { claim: { type: 'string' }, lines: { type: 'array', items: { type: 'integer' } } },
              required: ['claim', 'lines'],
              additionalProperties: false,
            },
          },
        },
        required: ['title', 'claims'],
        additionalProperties: false,
      },
    },
  },
  required: ['useCases'],
  additionalProperties: false,
} as const

/**
 * What the cases agent answers in a fix round after a red `verify:` (#1714): *the cases stand*, or the lines it
 * changes, each quoting the ticket, or the lines whose translation is wrong. One flat object, since a runtime's forced tool call takes an object at the root.
 */
export const CASES_REVIEW_ANSWER_JSON_SCHEMA = {
  type: 'object',
  properties: {
    answer: { type: 'string', enum: ['stand', 'change', 'retranslate'] },
    why: { type: 'string' },
    edits: {
      type: 'array',
      items: {
        type: 'object',
        properties: { line: { type: 'integer' }, now: { type: 'string' }, quote: { type: 'string' } },
        required: ['line', 'now', 'quote'],
        additionalProperties: false,
      },
    },
    // `retranslate`: the sentence is right and its translation is wrong. Each names the line, what is wrong with the
    // step it was translated to, and the sentence of the ticket the step fails to carry.
    mistranslated: {
      type: 'array',
      items: {
        type: 'object',
        properties: { line: { type: 'integer' }, why: { type: 'string' }, quote: { type: 'string' } },
        required: ['line', 'why', 'quote'],
        additionalProperties: false,
      },
    },
  },
  required: ['answer', 'why', 'edits', 'mistranslated'],
  additionalProperties: false,
} as const

/** What a judge at `acceptance-red` answers (#1825, 0108 §25): one object per failed line. The set of lines is not expressible here, so `linesIn` is still the last check. */
export const linesJudgeJsonSchemaFor = (causes: readonly string[]) =>
  ({
    type: 'object',
    properties: {
      lines: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            line: { type: 'integer' },
            cause: { type: 'string', enum: [...causes] },
            why: { type: 'string' },
            // #1826: null unless the cause is `tooling`, where `linesIn` holds it to the evidence shown.
            tooling: {
              anyOf: [
                {
                  type: 'object',
                  properties: {
                    part: { type: 'string', enum: ['seed', 'translation', 'runner'] },
                    quote: { type: 'string' },
                    read: { type: 'string' },
                    expected: { type: 'string' },
                  },
                  required: ['part', 'quote', 'read', 'expected'],
                  additionalProperties: false,
                },
                { type: 'null' },
              ],
            },
          },
          required: ['line', 'cause', 'why', 'tooling'],
          additionalProperties: false,
        },
      },
    },
    required: ['lines'],
    additionalProperties: false,
  }) as const

export const ANSWER_SCHEMAS = {
  linesJudge: (causes: readonly string[]) => linesJudgeJsonSchemaFor(causes),
  casesReview: () => CASES_REVIEW_ANSWER_JSON_SCHEMA,
  casesCheck: () => CASES_CHECK_ANSWER_JSON_SCHEMA,
  coverage: () => COVERAGE_ANSWER_JSON_SCHEMA,
  ticketFile: () => TICKET_FILE_ANSWER_JSON_SCHEMA,
  review: () => REVIEW_ANSWER_JSON_SCHEMA,
  triage: () => TRIAGE_ANSWER_JSON_SCHEMA,
  findingsJudge: () => JUDGE_ANSWER_JSON_SCHEMA,
  routeJudge: (offer: readonly string[]) => judgeRouteJsonSchemaFor(offer),
} as const
