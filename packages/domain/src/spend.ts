/**
 * What a paid call consumed, as the runtime reported it — never as money.
 *
 * [0110](../../../doc/decisions/0110-tokens-on-the-event-money-at-display.md) §3:
 * five token counts, accumulated across turns and never summed into one number,
 * plus the model and mode a rate is looked up by. Every field is optional and
 * none defaults to zero — absent means *this runtime did not say*, and a
 * `.default(0)` here would report unknown cost as free (#198).
 *
 * `Usage` is an array because one call can bill more than one model — Claude
 * Code's `modelUsage` is already keyed by model id — and an entry's tokens can
 * only be priced against the rate of the model that earned them. Entries merge
 * by `(model, mode)`; a differently-keyed entry is a different line in the
 * bill, not a second count of the same one.
 */
import { z } from 'zod'

export const TokenCounts = z.object({
  /** Fresh input, billed at the full input rate. */
  fresh: z.number().optional(),
  /** Served from cache, billed at the cache-read rate. */
  cacheRead: z.number().optional(),
  /** Written to cache, billed at the cache-write rate. */
  cacheWrite: z.number().optional(),
  /** Output, billed at the output rate. */
  output: z.number().optional(),
  /** Reasoning output, billed at the output rate — reported by Codex alone. */
  reasoning: z.number().optional(),
})
export type TokenCounts = z.infer<typeof TokenCounts>

export const UsageEntry = z.object({
  /** The runtime's own model id. Absent where the runtime never names one, or, for Codex, where its config file names none. */
  model: z.string().optional(),
  /** Where `model` came from when it was not reported: `config` is the runtime's own config file, read at the start of the run. Recorded, not reported. */
  modelFrom: z.literal('config').optional(),
  /** A premium speed at the same model id (0073 §2). Absent where none applies. */
  mode: z.string().optional(),
  tokens: TokenCounts,
})
export type UsageEntry = z.infer<typeof UsageEntry>

export const Usage = z.array(UsageEntry)
export type Usage = z.infer<typeof Usage>

const TOKEN_FIELDS = ['fresh', 'cacheRead', 'cacheWrite', 'output', 'reasoning'] as const

/**
 * Two counts from the same call, added field by field.
 *
 * The leniency `costUsd` already has (`discuss.ts`'s `spend`): absent plus
 * absent is absent, and present plus absent is the present value alone. A
 * field present in neither operand must stay absent rather than become the `0`
 * that reports unknown cost as free.
 */
export function mergeTokenCounts(a: TokenCounts, b: TokenCounts): TokenCounts {
  const merged: TokenCounts = {}
  for (const field of TOKEN_FIELDS) {
    const x = a[field]
    const y = b[field]
    if (x === undefined && y === undefined) continue
    merged[field] = (x ?? 0) + (y ?? 0)
  }
  return merged
}

function keyOf(entry: UsageEntry): string {
  return `${entry.model ?? ''}\u0000${entry.mode ?? ''}`
}

/**
 * Every combination this project adds usage through: Codex's reducer per
 * `turn.completed`, a discussion's rounds, and a conversation's whole spend.
 * One hand-written sum outside this function is where a `?? 0` creeps in and
 * turns an absence into a free lunch.
 */
export function addUsage(a: Usage, b: Usage): Usage {
  const byKey = new Map<string, UsageEntry>()
  for (const entry of a) byKey.set(keyOf(entry), entry)
  for (const entry of b) {
    const key = keyOf(entry)
    const existing = byKey.get(key)
    byKey.set(
      key,
      existing === undefined ? entry : { ...existing, tokens: mergeTokenCounts(existing.tokens, entry.tokens) },
    )
  }
  return [...byKey.values()]
}

/**
 * Tokens in words, for a bill with no money in it ([0110](../../../doc/decisions/0110-tokens-on-the-event-money-at-display.md)
 * §7). Pure, and importable from a client graph: this file imports `zod` alone.
 *
 * `in` is fresh + cache read + cache write and `out` is output + reasoning, each
 * summed from the classes that were *reported*. A side nobody reported is
 * `undefined` — never `0`, which would say the runtime billed nothing.
 */
const IN_FIELDS = ['fresh', 'cacheRead', 'cacheWrite'] as const
const OUT_FIELDS = ['output', 'reasoning'] as const

function sumOf(usage: Usage, fields: readonly (typeof TOKEN_FIELDS)[number][]): number | undefined {
  let total: number | undefined
  for (const entry of usage) {
    for (const field of fields) {
      const n = entry.tokens[field]
      if (n !== undefined) total = (total ?? 0) + n
    }
  }
  return total
}

/** Input tokens reported, or `undefined` when no input class was. */
export const tokensIn = (usage: Usage): number | undefined => sumOf(usage, IN_FIELDS)

/** Output tokens reported, or `undefined` when no output class was. */
export const tokensOut = (usage: Usage): number | undefined => sumOf(usage, OUT_FIELDS)

/**
 * A count as short as it can be and no larger than it was: `k` with one decimal
 * under 10k and none above, `M` with one decimal; truncated, never rounded up
 * (302,508 is `302k`), and a trailing `.0` dropped (`4k`).
 */
export function shortCount(n: number): string {
  const whole = Math.floor(n)
  if (whole < 1_000) return String(whole)
  const unit = (value: number, size: number, suffix: string, decimals: boolean): string => {
    const text = decimals
      ? (Math.floor(value / (size / 10)) / 10).toFixed(1).replace(/\.0$/, '')
      : String(Math.floor(value / size))
    return `${text}${suffix}`
  }
  if (whole < 10_000) return unit(whole, 1_000, 'k', true)
  if (whole < 1_000_000) return unit(whole, 1_000, 'k', false)
  return unit(whole, 1_000_000, 'M', true)
}

/** `302k in · 3.4k out` — only the sides that were reported; `undefined` when neither was. */
export function narrowTokens(usage: Usage): string | undefined {
  const i = tokensIn(usage)
  const o = tokensOut(usage)
  const parts = [
    ...(i === undefined ? [] : [`${shortCount(i)} in`]),
    ...(o === undefined ? [] : [`${shortCount(o)} out`]),
  ]
  return parts.length === 0 ? undefined : parts.join(' · ')
}

const CLASS_WORDS: readonly (readonly [(typeof TOKEN_FIELDS)[number], string])[] = [
  ['fresh', 'fresh'],
  ['cacheRead', 'cache read'],
  ['cacheWrite', 'cache write'],
  ['output', 'output'],
  ['reasoning', 'reasoning'],
]

/** `fresh 71,596 · cache read 230,912 · cache write 0 · output 3,401` — a reported `0` is shown, an absent class is left out. `undefined` when nothing was reported. */
export function tokenBreakdown(tokens: TokenCounts): string | undefined {
  const parts = CLASS_WORDS.flatMap(([field, word]) => {
    const n = tokens[field]
    return n === undefined ? [] : [`${word} ${n.toLocaleString('en-US')}`]
  })
  return parts.length === 0 ? undefined : parts.join(' · ')
}

/** The model an entry is shown as: its own, or `auto` where the runtime names none. A model read from the runtime's config is the model. */
export const modelOf = (entry: UsageEntry): string => entry.model ?? 'auto'

/** The models of a usage, each once, in order; `auto` where an entry names none. */
export function modelsOf(usage: Usage): string[] {
  return [...new Set(usage.map(modelOf))]
}

/** The wide form: the summed breakdown and the model — `fresh 71,596 · output 3,401 · model auto`. `undefined` when nothing was reported. */
export function wideTokens(usage: Usage): string | undefined {
  const breakdown = tokenBreakdown(usage.reduce<TokenCounts>((sum, e) => mergeTokenCounts(sum, e.tokens), {}))
  if (breakdown === undefined) return undefined
  const models = modelsOf(usage)
  return `${breakdown} · model ${models.join(', ')}`
}

/** What a title says of a run whose runtime named no model. */
export const AUTO_SENTENCE = 'model chosen by the agent; it does not say which'

/**
 * One line per usage entry — its own breakdown, its model or `auto`, and why nothing priced it.
 *
 * `unlisted` is the models `unpricedReason` named: the ones that made a row unpriced. A named model
 * not in it is not the cause, and says only that another entry in its row was.
 */
export function tokenLines(usage: Usage, unlisted: ReadonlySet<string> = new Set()): string[] {
  return usage.flatMap((entry) => {
    const breakdown = tokenBreakdown(entry.tokens)
    if (breakdown === undefined) return []
    const why =
      entry.model === undefined
        ? AUTO_SENTENCE
        : unlisted.has(entry.model)
          ? `${entry.model} is not on the rate card, which refreshes daily`
          : `${entry.model} is not why this was unpriced`
    return [`${modelOf(entry)}: ${breakdown} — ${why}`]
  })
}
