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

/** What the cases check answers (#1713): the step lines the runner cannot do, and why; empty means the cases pass. */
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
  },
  required: ['refused'],
  additionalProperties: false,
} as const

export const ANSWER_SCHEMAS = {
  casesCheck: () => CASES_CHECK_ANSWER_JSON_SCHEMA,
  ticketFile: () => TICKET_FILE_ANSWER_JSON_SCHEMA,
  review: () => REVIEW_ANSWER_JSON_SCHEMA,
  triage: () => TRIAGE_ANSWER_JSON_SCHEMA,
  findingsJudge: () => JUDGE_ANSWER_JSON_SCHEMA,
  routeJudge: (offer: readonly string[]) => judgeRouteJsonSchemaFor(offer),
} as const
