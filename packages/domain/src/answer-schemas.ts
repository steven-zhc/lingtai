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

export const ANSWER_SCHEMAS = {
  review: () => REVIEW_ANSWER_JSON_SCHEMA,
  triage: () => TRIAGE_ANSWER_JSON_SCHEMA,
  findingsJudge: () => JUDGE_ANSWER_JSON_SCHEMA,
  routeJudge: (offer: readonly string[]) => judgeRouteJsonSchemaFor(offer),
} as const
