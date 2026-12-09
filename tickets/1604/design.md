## Design: #1604, showing an unpriced run's tokens on the board

### The decisions the ticket leaves open

**1. `billText` keeps returning a string, and a new `billTitle` gives the ⓘ.**
`billText(bill, { width: 'wide' | 'narrow' | 'word', fetchedNote? })` returns the text. `billTitle(bill): string | undefined` returns what goes in the `title`: the breakdown, the model or `auto`, and the reason. Most callers interpolate the string today, and changing the return to an object would touch all of them for no gain.
- The default width is `narrow`. History and the attempt summary pass `wide`, and the record tab passes `word`.
- `record-tab-row.tsx` is `'use client'` (`record-tab-row.tsx:1`). It receives `cost` as a string from `layout.tsx:303`, so add a `costTitle?: string` prop beside it, computed on the server. Never pass a `Bill` to it.

**2. The shape of `Bill`.** Add two fields beside `unknown` in `apps/board/src/lib/spend.ts:39-50`:
- `usage: Usage`: the unpriced rows' usage, summed with `addUsage`.
- `why: string[]`: one entry per unknown run.

`billOf` (`spend.ts:144-161`) fills both in the `bill.unknown += 1` branch. The reason is `unpricedReason(row, [])`.
- The empty snapshot follows `daySpend` (`packages/conductor/src/day-ceiling.ts:47`, `snapshot: readonly RateRow[] = []`). The board reads no rate snapshot today: `unpricedReason` has no caller in `apps/board`, only `day-ceiling.ts:69`. Adding a snapshot read to every page is not this ticket's job.
- The cost: a model that has been priced since the row was reduced reads as "not on the rate card" until a rebuild, where with a snapshot it would say `REPRICED_REASON`. Its stored estimate is null either way, so it is unpriced in both.
- `unknownBill(n)` gets `usage: []` and `why: n × 'no spend recorded for this attempt'`.
- `addBill` concatenates `why` and runs `addUsage` on the usages.
- `emptyBill` must be updated as well. `history.ts:473` and other places build `Bill` literals by hand, and `tsc` will list every one of them.

**3. Unpriced runs with no tokens, in the same bill as runs with tokens.** Example: two codex runs plus one attempt killed before it returned. Some unpriced runs have nothing to show (`usage: []`, or no row at all), and that has to stay visible.
- `tokenless` = the number of `why` entries equal to `NO_USAGE_REASON` or the no-row reason.
- The narrow text appends ` + N unpriced` for that count: `302k in · 3.4k out + 1 unpriced`.
- When `in` and `out` are both absent, the whole unpriced part is the word: `unpriced`, or `N unpriced` after money.
- This keeps the rule on `billText` (`spend.ts:181-182`): "No row of this table is `$0.00` for a bill that has an unknown run in it". No run is hidden.

**4. Number rule detail.** Drop a trailing `.0` (`4k`, `1M`, not `4.0k`).
- That is what makes the ticket's mixed example `306k in · 4k out` reachable from a `Usage` like `{ fresh: 306_000, output: 4_000 }`.
- Fixture totals worked out under the rule:
  - copilot: in 302,508 → `302k`, out 3,401 → `3.4k`
  - codex: in 286,282 → `286k`, out 2,817 → `2.8k`

**5. Where the ⓘ sentences come from.** The domain formatter writes one line per `Usage` entry, with that entry's own breakdown:
- an entry with no `model` gets the *auto* sentence (*model chosen by the agent; it does not say which*);
- an entry with a model gets the *not on the rate card, which refreshes daily* sentence.

It does **not** import `NO_MODEL_REASON` from `rate-card.ts`: `rate-card.ts` imports `spend.ts`, so that would be a cycle. `billTitle` then adds any `why` that the entries do not already explain: *no usage reported*, *no spend recorded for this attempt*, or `REPRICED_REASON`. A `modelFrom: 'config'` entry is shown as its model (`packages/domain/src/spend.ts:33-36`).

### Where the code goes

**The formatter: `packages/domain/src/spend.ts`.** It imports only `zod`, so it is client-safe. Add `"./spend": "./src/spend.ts"` to `packages/domain/package.json`'s exports, beside `"./rate-card"` (`package.json:10`). Three pure functions over a `Usage`:
- `tokensIn` / `tokensOut`: return `undefined` when no class on that side was reported.
- `narrowTokens`: the `302k in · 3.4k out` text.
- `tokenLines`: one line per entry, with breakdown, model or `auto`, and the sentence.

Unit tests go in `packages/domain/unit/`, using the two Foundry `Usage` values from the ticket as fixtures.

**The PR page: `apps/board/src/lib/prs.ts`.**
- **Remove `spend` from `ticketFacts` and from `PrPageInput.facts`** (`pr-page.ts:447`), and delete `spendOfTickets` (`prs.ts:462-485`).
  - `generatedBody` reads only `open` from facts (`pr-page.ts:757`), so the description does not change.
  - The only remaining reader of `facts.spend` is the sum at `prs.ts:609`.
- `readPrDetail` calls `ticketRows(project, n, tickets)` directly. This is the same `spendSlot` promise (`prs.ts:497`), so it adds no query.
  - It drops rows whose `streamId` starts with `pr-`, which is the filter `spendOfTickets` applied at `prs.ts:469`.
  - Then it computes `totalBill(billOf(rows))`.
  - A `null` result (the read failed) is that part's failure.
- Replace `spendByPr` (`prs.ts:315-331`) with `billsByPr(project, ns): Effect<Map<number, Bill>, Error>`. It does the same single read, then `billOf` + `totalBill` per stream.
  - `readPrPage` (`prs.ts:360`) uses it and lets it fail as today.
  - `readPrDetail` (`prs.ts:605`) keeps its `orElseSucceed(() => null)`, which means *could not be read*.
- `PrPageInput.spend` / `spendParts` become `{ total, tickets, pr }`, each `Bill | null`. Null means the read failed and nothing else.
  - The total is `null` if either part is `null`. Facts then shows `spend could not be read` and still renders the part that was read.
  - Delete `money()` and `spendFact()` (`pr-page.ts:488-493`), and the meta-line string at `:946`.
  - Facts entries gain an optional `title`, rendered by `pr-detail.tsx`.
- `PrBoardInput.spend` (`pr-board.ts:318`) becomes `ReadonlyMap<number, Bill>`. The conflict card's `usd(spent)` (`pr-board.ts:233`, `:584`) becomes `billText(bill ?? emptyBill())`.
  - A PR stream with no rows is an empty bill and reads `—`, as `billText`'s table already says. This replaces the word `unknown`, which until now meant "no reported row".

**History: `apps/board/src/lib/history.ts`.**
- `RunFinished` (`:427`) becomes `${turns} turns, ${duration}`, using the duration helper already in that file.
- `RunSpent` (`:470-479`) builds its single-run `Bill` from `d.costUsd`, `d.usage` and `unpricedReason({ at, usage }, [])`, then renders `wide`.
  - `RunSpent` carries no estimate; that lives only in the projection. So a codex run on a model the card *does* list shows its tokens here and `~$ est.` on the ticket page. That is correct: History renders the event.

### Client graph: checked, safe as built

`pr-board.ts` and `pr-page.ts` are imported from `'use client'` files, but only with `import type`:
- `pr-buttons.tsx:9`: `import type { Button } from '@/lib/pr-board.ts'`
- `pr-summary-editor.tsx:10`: `import type { PageSummary } from '@/lib/pr-page.ts'`

`pr-page.ts` already reaches `lib/spend.ts` through `history.ts:53`. A value import of `billText` into either file is therefore safe **only while those client imports stay `import type`**: keep them that way.

Nothing in the unit half sees a server-only module reaching a client graph. Only `apps/release/integration/build.test.ts` (the Next build) does, and it runs after the merge. The unit-level stand-in is `grep -n "^import [^t]" apps/board/src/app/pr-buttons.tsx apps/board/src/app/pr-summary-editor.tsx`, which must show no import of `pr-board` or `pr-page`.

### Tests that move

- Any assertion on `unpriced (N runs)`, `spend unknown`, a `facts[].spend`, or `spendOfTickets` changes once, in this ticket.
- Assert on `narrowTokens`, `billText` and `billTitle` with fixed `Usage` values. Do not assert on whole rendered pages.
- `grep -rn "spend unknown\|unpriced (" apps/board/src` should return nothing once the work is done.
