# Design note: #1605, unpriced runs show their tokens in the terminal

The ticket already gives the shape. This note covers three things it does not: one helper decides how the unpriced part is worded, how that wording reaches a board component that cannot import code, and what the run log says when a run is unpriced and reported no tokens.

## 1. One helper builds the unpriced part, in `packages/conductor/src/day-ceiling.ts`

Add `unknownUsage: Usage` to `DaySpend` (`day-ceiling.ts:26-38`). Make it required, start it at `[]` beside `unknownWhy` (`:56`), and fold it with `addUsage` in the `row.estimatedUsd === null` branch (`:66-71`). `DayRow.usage` is already there (`:24`). It is required rather than optional because a missing field would be read as "no tokens", and that is the claim this ticket exists to stop.

Export one function next to `unknownWhyText` (`:111`):

```ts
/** `588k in · 6.2k out unpriced`, or `N unpriced` when the unpriced runs reported no tokens. */
export const unpricedWords = (day: Pick<DaySpend, 'unknown' | 'unknownUsage'>): string => {
  const tokens = day.unknown === 0 ? undefined : narrowTokens(day.unknownUsage)
  return tokens === undefined ? `${day.unknown} unpriced` : `${tokens} unpriced`
}
```

`daySpendText` (`:102`) changes `` `+ ${day.unknown} unpriced` `` to `` `+ ${unpricedWords(day)}` `` and keeps `unknownWhyText` after it. That keeps the doc comment's rule (`:93-94`, *"+ 0 unknown" is a claim and leaving it out is not*): with no unpriced run, the part still reads `+ 0 unpriced`.

The CLI, doctor and both board places must all use this helper. If each wrote its own words, the page would show two forms of one figure, which is what the ticket's item 5 forbids.

`ceilingReached` (`:123-124`) is not touched. `unknownUsage` is never added to cents anywhere.

**Fixtures.** Several test files build `DaySpend` as a literal: `apps/board/unit/footer.test.tsx:14`, `apps/board/unit/day-reading.test.tsx:27`, `apps/cli/unit/doctor.test.ts:105` and `:579`, `apps/cli/unit/doctor-titles.test.ts:140` and `:322`, and `packages/conductor/unit/day-ceiling.test.ts:34`. Each needs `unknownUsage: []`. Expect `tsc` to name each one; it is a mechanical edit.

## 2. The board footer gets the words as data, not as an import

`apps/board/src/app/footer.tsx` says in its header comment that it is *"Pure, with no import but React and types: #906 mounts it in a client component, and a server-only import reaching a `"use client"` graph is seen only by the Next build."* So the footer must not import `unpricedWords`, and must not import `narrowTokens` from `@lingtai/domain` either.

`tsc` and `pnpm test` cannot catch that mistake. Only `apps/release/integration/build.test.ts` would, and that runs after the merge (#230 is what a late catch looks like).

Follow the precedent the same comment names: *"`DaySpendReading.figure` carries its answer here as data."*

- Add `unpriced: string | null` to `DaySpendReading` (`apps/board/src/lib/day-spend.ts:27-38`).
- Set it in `dayReading` (`:69-77`) to `day.unknown > 0 ? unpricedWords(day) : null`.
- Set it to `null` wherever a failed read builds the reading.
- `footer.tsx:93` prints `{day.unpriced !== null ? ` + ${day.unpriced}` : null}`.

`nearCeiling` (`day-spend.ts:122`) is server-side and already imports from `@lingtai/conductor` (`:7`), so it calls `unpricedWords(day)` directly.

Both board places keep their current rule of printing the part only when `unknown > 0`. This ticket changes the words, not when they appear.

## 3. The pass's `spent` and `costWords`

`spent` (`packages/conductor/src/conduct.ts:2249`) becomes `{ usd: 0, unknown: 0, usage: [] as Usage }`. The `cost` type at `:672` gains `usage: Usage`, with its comment saying the field holds the unpriced runs' usage only.

Both counting sites add to `usage` only in the branch that increments `unknown`:

- `runSpentFrom` (`:3567-3569`) adds `outcome.usage ?? []`. `RunOutcome.usage` may be undefined; see the guard at `:5390`.
- `emit` (`:5011-5015`) adds `(event.data as { usage?: Usage }).usage ?? []`.

These two paths do not overlap. The comment at `:5010` says *"An action's dispatch bills through here (`runActionPipeline`), not `runSpentFrom`"*, and `runSpentFrom`'s rows go through `appendNow`, not `emit`. So adding usage at both places counts each run once, the same way `unknown` is counted today.

`costWords` (`apps/cli/src/conduct.ts:828-832`) works out `narrowTokens(cost.usage)`. When that is `undefined`, it falls back to today's words (`unpriced` / `$x + N unpriced`). Otherwise it prints `T unpriced` or `$x + T unpriced`.

## 4. `spentWords` and a run with no usage

`spentWords` (`conduct.ts:380-382`) becomes `spentWords(outcome: Pick<RunOutcome, 'costUsd' | 'usage'>)`, and both log lines at `:5399-5400` pass `outcome`:

| Run | Log line |
|---|---|
| Priced | `$0.06`, as today |
| Unpriced, reported tokens | `302k in · 3.4k out (model auto)` |
| Unpriced, no usage reported | `unpriced (no usage reported)` |

For the model, use `modelsOf(usage).join(', ')` (`packages/domain/src/spend.ts:170`). `modelOf` turns an absent model into `auto` (`:167`), so the copilot run reads `(model auto)` and the codex run reads `(model gpt-6-sol)`.

The ticket leaves the no-usage case open; here is the decision. The log line says `unpriced (no usage reported)`. That is the same reason text `unpricedReason` gives the status list (`no usage reported`, as in `packages/conductor/unit/day-ceiling.test.ts:34`), so the run log and `lingtai status` name the cause in the same words. It never prints `0 in · 0 out`.

Check whether anything else calls `spentWords` (`grep -rn spentWords packages apps`) before changing its signature.

## Tests (unit only)

- **`packages/conductor/unit/day-ceiling.test.ts`:** cover the ticket's two Foundry rows, a `usage: []` row, and a day with no unpriced run.
  - Assert `unpricedWords` gives `588k in · 6.2k out unpriced`.
  - Assert the sentence still reads `+ 0 unpriced` when there is no unpriced run.
  - Assert `ceilingReached` gives the same answer for the same rows.
  - The arithmetic: in is 302,508 + 286,282 → `588k`; out is 3,401 + 1,196 + 1,621 → `6.2k` (reasoning counts as out, `spend.ts:100`).
- **`spentWords` and `costWords`:** test them as pure functions. Do not drive a pass to test them.
- **`apps/board/unit/day-reading.test.tsx`:** pin `reading.unpriced`.
- **`apps/board/unit/footer.test.tsx`:** render the footer with `unpriced` set to a fixed string. The footer only places the string; it does not format it.

The Next build check from section 2 cannot be run inside the pass. What stands in for it is that `footer.tsx`'s imports stay `react` plus type-only imports, and a reviewer should check the diff for exactly that.
