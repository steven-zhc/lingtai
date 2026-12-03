/**
 * The recipe's `verify:` block (#1644, ADR 0132 §1 and §6): where a project keeps its acceptance scripts and the
 * environments they run in.
 *
 * **Optional on `Recipe` and never defaulted**, for the reason `sandbox:` is (`sandbox-block.ts`): a default would
 * put the block into every project's `configHash`. `scripts`, `example` and `environments` carry no default
 * either; `verifyOf` in `settings.ts` applies them. Only `workdir` and `timeout` default, inside an environment
 * somebody wrote.
 *
 * **The schema holds only what the text alone decides.** Whether `seed` is executable is a run-time question.
 */
import { PREFIX } from '@lingtai/env'
import { z } from 'zod'

import { THE_PLACEHOLDER, positiveDuration, whyThePathEscapes } from './path-rules.ts'

/** Where scripts and the example live when the block does not say. */
export const DEFAULT_SCRIPTS = 'e2e/tickets/{{issue}}.md'
export const DEFAULT_EXAMPLE = 'e2e/example.md'

/** A variable of Lingtai's own named inside a value: `$LINGTAI_X` or `${LINGTAI_X}`. */
const namesOneOfOurs = (value: string): string | null => {
  const m = new RegExp(`\\$\\{?(${PREFIX}[A-Za-z0-9_]*)`).exec(value)
  return m === null ? null : m[1]!
}

const Environment = z
  .strictObject({
    'runs-on': z.string(),
    workdir: z.string().default('.'),
    env: z.record(z.string(), z.string()).optional(),
    setup: z.string().optional(),
    start: z.string(),
    ready: z.string(),
    seed: z.string().optional(),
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
    for (const field of ['workdir', 'seed'] as const) {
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
          `or use {tmp} and {port}. A key that starts with ${PREFIX} is fine; a value that reads one is not.`,
      })
    }
  })

export const VerifyBlock = z
  .strictObject({
    scripts: z.string().optional(),
    example: z.string().optional(),
    environments: z.record(z.string(), Environment).optional(),
  })
  .superRefine((block, ctx) => {
    if (block.scripts !== undefined) {
      const why = whyThePathEscapes(block.scripts)
      if (why !== null) {
        ctx.addIssue({ code: 'custom', path: ['scripts'], message: `scripts: "${block.scripts}" is refused — ${why}` })
      } else if (!block.scripts.includes(THE_PLACEHOLDER)) {
        ctx.addIssue({
          code: 'custom',
          path: ['scripts'],
          message: `scripts: "${block.scripts}" has no ${THE_PLACEHOLDER}, so every ticket would share one script`,
        })
      }
    }
    if (block.example !== undefined) {
      const why = whyThePathEscapes(block.example)
      if (why !== null) {
        ctx.addIssue({ code: 'custom', path: ['example'], message: `example: "${block.example}" is refused — ${why}` })
      }
    }
  })

export type VerifyBlock = z.infer<typeof VerifyBlock>
export type VerifyEnvironment = z.infer<typeof Environment>
