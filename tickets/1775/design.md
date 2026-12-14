The report already draws through `output.ts` except in the places the ticket names. #1771's `thing`/`things` are merged into this worktree (`551f50d02`, `be932cf12`), so all of this fits in `apps/cli/src/report.ts` and `apps/cli/unit/report.test.ts`. **Do not change `output.ts`.**

## Read the ADR from the commit, not the worktree

`f4d6fa947`, `8047fba82` and `c274a4e4b` are not ancestors of this HEAD. The local `doc/decisions/0121-…md` does not contain the "list of things" or "two levels of indent" rules yet. Read them with `git show c274a4e4b:doc/decisions/0121-the-cli-output-and-input-contract.md` (§1). In particular:

> the name in `accent` on its own line; the sentence under it, plain; its facts as an aligned key/value block with the keys `muted` … no command writes its own leading spaces or paints its own colour.

Don't edit 0121 here. Nothing below contradicts it.

## The one decision that isn't obvious: a muted id as a name that `thing()` paints accent

- **The conflict.** The ticket wants the id muted, and 0121 §2's table says `muted` is for "ids, clocks, hashes". But `thing()` always wraps the name in `ink.accent` (`output.ts:106`), and the ADR says a name is `accent`.
- **The fix.** Pass `name: paint.muted(t.ticket)` and let `thing()` wrap it. Every ink opens its codes and closes with a full reset (`colour.ts:70-71`, `` `${open}${text}${ESC}[0m` ``), so `accent(muted(id))` comes out as `\e[36m\e[2mid\e[0m\e[0m`. That is dim cyan: still a name, and visibly an id.
- **Width is safe.** `width()` strips SGR before measuring (`output.ts:47`).
- **What not to do.** Don't add a name-ink option to `Thing`. The ticket says to use #1771's renderer and not write another.
- **The same rule elsewhere.** Wherever a ticket id appears as a table cell (recovered, unread), pass `paint.muted(id)`.

## The most-fix-rounds block (`report.ts:261-283`)

`section('most fix rounds', things(top.map(…)))`. For each top ticket:

- **name:** the muted id, as above.
- **sentence:** `t.sentence`, which is 0123 §4's sentence (`packages/conductor/src/report.ts:469`, "The §4 sentence, a template over the ticket's own facts"). It is always present. `t.title` can be `null`, so it can't fill the sentence slot.
- **facts, in this order:**
  - `title` (only when it is not null)
  - `kind` (`kindName`)
  - `outcome`
  - `cost` (`moneyText(t.cost)`)
  - `spent on` (only when `purposeShares` is non-empty; the same ` · `-joined text as today)
  - one `waited` fact per wait, each with the same text as today minus the leading `waited for`. `keyValues` allows repeated keys.

The words stay the same; only where they sit changes. That keeps "figures must not change" true.

## The other edits in `renderReport`

- **`:185`:** `[heading(\`report for ${label}\`), '']`. The `no tickets and no spend in …` one-liner at `:182` stays as it is (0121 §1: "says so in one line").
- **`:192-198`:** the skipped-attempts line becomes a fourth pair in the `tickets` key/values, present only when `skipped > 0`. The key is `left out of machine time` and the value is `` `${skipped} attempt(s): ${empty} with no sign of life, ${open} still open` ``. Build the `counts` array conditionally rather than pushing anything outside the section.
- **`:284-301`:** two `table`s, each passed `options` so a narrow terminal falls back to key/value blocks (`output.ts:129`):
  - recovered: header `['ticket', 'title']`
  - unread: header `['ticket', 'why its state could not be read']`, with `u.unread` as the cell. The old `could not read this ticket's state:` prefix moves into the header.
- **`:340`** (named in the evidence): `` `${symbol.fail()} ${parsed.message}` `` on `err`. This is the existing house pattern (`cli.ts:83`, `attach.ts:67`). It applies to the text path only; the `--json` error document at `:339` stays byte-for-byte the same. The exit code stays 2.

`--json` (`:380-382`) doesn't touch `renderReport`, so the change can't reach it. Keep the existing JSON assertions (`report.test.ts:189-219`, `:258`, `:369`) unedited as the proof.

## Tests (`apps/cli/unit/report.test.ts`, unit only)

The `run()` helper already feeds fixed ports, so nothing reads the live log or the machine.

- **Update, don't delete,** the pinned strings at `:244`, `:249`, `:256`, `:316-318` and `:355`:
  - assert on lines (`r.out.split('\n')`) to pin the two-then-four-column indents of a thing (the name flush in the section at 2, facts at 4)
  - check that `waited` and `spent on` are keys
  - check that the skipped-attempts fact appears inside the `tickets` block, before `landed tickets`
- **Plain mode:** use `vi.stubEnv('NO_COLOR', '1')`. Assert there is no `\u001b` anywhere in the output, and that its text equals `stripColour` of the colour-on run (0121 §3: same text, not a different layout).
- **Colour on:** set `FORCE_COLOR=1` and also set `TERM` yourself (`7b1c94895`: `TERM=dumb` outranks `FORCE_COLOR`). Assert the heading is accent-wrapped and the top ticket's id is wrapped as `\e[36m\e[2m…`.
- **Narrow:** run with `columns: 20` and assert the recovered table falls back to key/value blocks.

Everything here is unit-level, so `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `HOME=/nonexistent pnpm test` cover it. Nothing depends on `pnpm test:integration`.
