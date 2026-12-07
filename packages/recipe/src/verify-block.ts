/**
 * The recipe's `verify:` block (#1644, ADR 0132 §1 and §6): where a project keeps its acceptance cases and the
 * environments they run in.
 *
 * **Optional on `Recipe` and never defaulted**, for the reason `sandbox:` is (`sandbox-block.ts`): a default would
 * put the block into every project's `configHash`. `cases`, `example` and `environments` carry no default
 * either; `verifyOf` in `settings.ts` applies them. Only `workdir` and `timeout` default, inside an environment
 * somebody wrote.
 *
 * **The schema holds only what the text alone decides.**
 */
import { PREFIX } from '@lingtai/env'
import { PORT_NAME, parsePortValue, placeholderRefusals } from '@lingtai/verify/placeholders'
import { z } from 'zod'

import { THE_PLACEHOLDER, positiveDuration, whyThePathEscapes } from './path-rules.ts'

/** Where the cases and the example live when the block does not say. */
export const DEFAULT_CASES = 'e2e/cases/{{issue}}.md'
export const DEFAULT_EXAMPLE = 'e2e/example.md'
/** Where the seed directories live when the block does not say (0132 §1, §12). */
export const DEFAULT_SEEDS = 'e2e/seeds'

/** The model that runs a `given:` line unless the recipe's `verify.seedModel` names another (0132 §12). */
export const DEFAULT_SEED_MODEL = 'claude-haiku-5-5'

/**
 * Whether `verify.seedModel` is *shaped* like a model the `claude-code` runtime is asked for: one of its aliases
 * (`haiku`, `sonnet`, `opus`, `fable`) or a full id, `claude-<family>-<version>` with an optional date and `[1m]`.
 * **This is syntax, not capability**: nothing in this tree lists the ids that exist, and a table here would refuse a
 * model the day it ships, so a well-formed id that does not exist (`claude-haiku-555-55`) passes. It catches the typo
 * that is not even shaped like one (`haiku-5-5`, `gpt-4o`) when the recipe resolves; whether the runtime has the model
 * is asked of the runtime itself, by one small call before the environment is started (`verify-machine.ts`).
 */
export const KNOWN_SEED_MODEL =
  /^(?:(?:haiku|sonnet|opus|fable)|claude-(?:haiku|sonnet|opus|fable)-\d+(?:-\d{1,2})?(?:-\d{8})?)(?:\[1m\])?$/

/** A variable of Lingtai's own named inside a value: `$LINGTAI_X` or `${LINGTAI_X}`. */
const namesOneOfOurs = (value: string): string | null => {
  const m = new RegExp(`\\$\\{?(${PREFIX}[A-Za-z0-9_]*)`).exec(value)
  return m === null ? null : m[1]!
}

/**
 * An environment's schema. `placeholders` is whether `{tmp}`, a bare `{port}` and an undeclared `{port:<name>}` are
 * refused: they are, in today's recipe at resolve, and are not in a block read back off a recorded
 * `StepsResolved`, which an earlier recipe wrote and which must stay readable (#1695).
 */
const environmentOf = (placeholders: boolean) =>
  z
    .strictObject({
      'runs-on': z.string(),
      workdir: z.string().default('.'),
      env: z.record(z.string(), z.string()).optional(),
      setup: z.string().optional(),
      reset: z.string().optional(),
      clean: z.string().optional(),
      start: z.string(),
      ports: z.record(z.string(), z.union([z.number().int(), z.string()])).optional(),
      ready: z.union([z.string(), z.array(z.string()).min(1)]),
      open: z.string().optional(),
      run: z.string(),
      timeout: z.string().default('120s'),
    })
    .superRefine((environment, ctx) => {
      if (environment['runs-on'] !== 'local') {
        ctx.addIssue({
          code: 'custom',
          path: ['runs-on'],
          message:
            `runs-on: ${environment['runs-on']} is not built — only \`local\` until 0.18 ` +
            '(`runs-on: docker` is 0132\'s "Not built yet")',
        })
      }
      if (environment.run !== 'ai') {
        ctx.addIssue({
          code: 'custom',
          path: ['run'],
          message: `run: ${environment.run} is not built — only \`ai\` until 0.18`,
        })
      }
      for (const field of ['workdir'] as const) {
        const value = environment[field]
        if (value === undefined) continue
        const why = whyThePathEscapes(value)
        if (why !== null) {
          ctx.addIssue({ code: 'custom', path: [field], message: `${field}: "${value}" is refused — ${why}` })
        }
      }
      if (!positiveDuration(environment.timeout)) {
        ctx.addIssue({ code: 'custom', path: ['timeout'], message: 'must be a positive duration, like 120s' })
      }
      for (const [key, value] of Object.entries(environment.env ?? {})) {
        const named = namesOneOfOurs(value)
        if (named === null) continue
        ctx.addIssue({
          code: 'custom',
          path: ['env', key],
          message:
            `env.${key} passes ${named} through from the conductor — every name Lingtai reads for itself begins ` +
            `"${PREFIX}" (#63) and an environment holds one-off values only (0132 §6). Write the value out, ` +
            `or use {run:dir} and {port:<name>}. A key that starts with ${PREFIX} is fine; a value that reads one is not.`,
        })
      }
      if (!placeholders) return
      const declared = new Set<string>()
      for (const [name, value] of Object.entries(environment.ports ?? {})) {
        if (!PORT_NAME.test(name)) {
          ctx.addIssue({
            code: 'custom',
            path: ['ports', name],
            message: `ports.${name}: a port name starts with a letter and holds letters, digits, "_" and "-"`,
          })
          continue
        }
        const parsed = parsePortValue(value)
        if (typeof parsed === 'string') {
          ctx.addIssue({ code: 'custom', path: ['ports', name], message: `ports.${name}: ${parsed}` })
          continue
        }
        declared.add(name)
      }
      const texts: [string, string][] = []
      for (const [key, value] of Object.entries(environment.env ?? {})) texts.push([`env.${key}`, value])
      if (environment.setup !== undefined) texts.push(['setup', environment.setup])
      if (environment.reset !== undefined) texts.push(['reset', environment.reset])
      if (environment.clean !== undefined) texts.push(['clean', environment.clean])
      texts.push(['start', environment.start])
      const readies = typeof environment.ready === 'string' ? [environment.ready] : environment.ready
      readies.forEach((url, i) => texts.push([Array.isArray(environment.ready) ? `ready[${i}]` : 'ready', url]))
      if (environment.open !== undefined) texts.push(['open', environment.open])
      for (const [field, text] of texts) {
        for (const said of placeholderRefusals(text, declared)) {
          ctx.addIssue({
            code: 'custom',
            path: field.startsWith('env.') ? ['env', field.slice(4)] : [field.replace(/\[\d+\]$/, '')],
            message: `${field}: ${said}`,
          })
        }
      }
    })

const Environment = environmentOf(true)
const RecordedEnvironment = environmentOf(false)

const blockOf = (environment: typeof Environment | typeof RecordedEnvironment) =>
  z
    .strictObject({
      cases: z.string().optional(),
      example: z.string().optional(),
      seeds: z.string().optional(),
      seedModel: z.string().regex(/^\S+$/, 'seedModel: a model id has no whitespace and is not empty').optional(),
      environments: z.record(z.string(), environment).optional(),
    })
    .superRefine((block, ctx) => {
      if (block.seedModel !== undefined && !KNOWN_SEED_MODEL.test(block.seedModel)) {
        ctx.addIssue({
          code: 'custom',
          path: ['seedModel'],
          message: `seedModel: "${block.seedModel}" is not a model the claude-code runtime knows — a full id is claude-<haiku|sonnet|opus|fable>-<version> (claude-haiku-5-5), or an alias (haiku)`,
        })
      }
      if (block.cases !== undefined) {
        const why = whyThePathEscapes(block.cases)
        if (why !== null) {
          ctx.addIssue({ code: 'custom', path: ['cases'], message: `cases: "${block.cases}" is refused — ${why}` })
        } else if (!block.cases.includes(THE_PLACEHOLDER)) {
          ctx.addIssue({
            code: 'custom',
            path: ['cases'],
            message: `cases: "${block.cases}" has no ${THE_PLACEHOLDER}, so every ticket would share one cases file`,
          })
        }
      }
      if (block.example !== undefined) {
        const why = whyThePathEscapes(block.example)
        if (why !== null) {
          ctx.addIssue({
            code: 'custom',
            path: ['example'],
            message: `example: "${block.example}" is refused — ${why}`,
          })
        }
      }
      if (block.seeds !== undefined) {
        const why = whyThePathEscapes(block.seeds)
        if (why !== null) {
          ctx.addIssue({ code: 'custom', path: ['seeds'], message: `seeds: "${block.seeds}" is refused — ${why}` })
        }
      }
    })

export const VerifyBlock = blockOf(Environment)

/** The block as an earlier recipe recorded it: structure only, so `{tmp}` and a bare `{port}` still read (#1695). */
export const RecordedVerifyBlock = blockOf(RecordedEnvironment)

export type VerifyBlock = z.infer<typeof VerifyBlock>
export type VerifyEnvironment = z.infer<typeof Environment>

/** Where scripts lived before the rename: the default an event written then, with no path of its own, ran under. */
export const RETIRED_DEFAULT_CASES_PATH = 'e2e/tickets/{{issue}}.md'

/**
 * Where an attempt's cases file was, read off the `verify` block its own `StepsResolved` recorded (0132 §7:
 * a recipe edited mid-attempt does not move it). **The one place the old key `scripts` is read**, and only out
 * of an event already in the log: `cases`, else `scripts`, else `fallback` — the default the event itself ran
 * under (`casesPath` on it, or `RETIRED_DEFAULT_CASES_PATH` where it has none), never today's. `rest` is the block
 * without `scripts` and each environment's `seed`, for `VerifyBlock` (which is strict and would refuse it).
 */
export function casesPathOfRecorded(raw: unknown, fallback: string = DEFAULT_CASES): { path: string; rest: unknown } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { path: fallback, rest: raw }
  const { scripts, ...rest } = raw as Record<string, unknown>
  const cases = rest['cases']
  const recorded = withoutRecordedSeed(rest)
  if (typeof cases === 'string') return { path: cases, rest: recorded }
  if (typeof scripts === 'string') return { path: scripts, rest: recorded }
  return { path: fallback, rest: recorded }
}

/**
 * The block as a recorded `StepsResolved` holds it, with `seed` removed from each environment: an attempt begun
 * before `seed:` was retired recorded one, and the strict schema would refuse it and turn the attempt unreadable
 * mid-flight (0132 §12). Like `casesPathOfRecorded`, the only place the old key is read.
 */
export function withoutRecordedSeed(raw: unknown): unknown {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return raw
  const block = raw as Record<string, unknown>
  const environments = block['environments']
  if (typeof environments !== 'object' || environments === null || Array.isArray(environments)) return raw
  const stripped: Record<string, unknown> = {}
  for (const [name, environment] of Object.entries(environments)) {
    if (typeof environment === 'object' && environment !== null && !Array.isArray(environment)) {
      const { seed: _seed, ...rest } = environment as Record<string, unknown>
      stripped[name] = rest
    } else stripped[name] = environment
  }
  return { ...block, environments: stripped }
}
