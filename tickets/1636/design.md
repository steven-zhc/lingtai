# #1636: shape of the change

## No new reducer field

The reducer already keeps what this ticket counts. `PrState.prFixes` (`packages/domain/src/pr.ts:94-99`) holds one entry per head. `PrFixOpening` creates the entry with `issue: null` (`:431-437`), and `PrFixOpened` fills in the number (`:439-449`). Its comment says the entry is never reset: *"**Nothing clears it** — not `PrInProgress`, not `PrCiFollowing` — so a head revisited after another is not opened for twice."* The only place `prFixes: {}` is written is `emptyPr` (`:228`), which is the fold's seed (`:678`). So a submit or a rework does not reset it, which is what *the PR's whole life* in the ticket requires.

The ticket asks for two counting rules:

- count each `PrFixOpened`;
- a `PrFixOpening` with no `PrFixOpened` counts as one.

Together these are exactly **the number of entries in `prFixes`**. An entry with `issue: null` is an intent that never got its number. Count entries, not events, and do not add a field. The ticket's Edges line *"none beyond the reducer field"* therefore costs nothing.

## The rule: one pure function in `packages/domain/src/pr-fix.ts`

Put the rule in `pr-fix.ts`, next to `movesToProgress`, and not in `pr.ts`. Its header says it is the file a client graph may import: *"It imports types only, never the store, the projector or GitHub, so a client graph may import it"* (`pr-fix.ts:1-4`). The board already re-exports it through `apps/board/src/lib/pr-fix.ts:9-20`.

Add three things:

- `PR_FIX_LIMIT = 2`.
- A function over `PrState` that returns the spent pr-fixes as `{ headSha, issue: number | null }[]`, ordered by `at`, and whether the limit is reached.
- The one function that writes the sentence. Both the step's detail and the page use it, so the words cannot drift apart.

The sentence is *"Lingtai opened two pr-fixes and CI is still red"* followed by the two tickets. An entry with `issue: null` cannot be named by number. Name it by its head instead, for example *"a pr-fix for `abc1234` whose number was not recorded"*. Such an entry can be stranded: `openPrFix` only finds an issue by its marker for the head it is serving, the current `target` (`packages/conductor/src/pr.ts:652`, `:671`). So if the head moves after a failed create, nothing ever records that entry's number. It still counts, as the ticket decides. The page has to say something true about it rather than show `#null`.

**The limit applies only to a head with no entry.** The check is `state.prFixes[target] === undefined && <limit reached>`. If the current head already has an entry, the step is either finished with it (`:652` returns `''`) or resuming its own interrupted create. Resuming is how a restart avoids opening a duplicate (doc comment at `:629-633`). If the second entry were the current head's own intent, a limit check that ignored this would stop the second pr-fix from ever being created.

## The step: inside `openPrFix`, before anything is appended

`openPrFix` (`packages/conductor/src/pr.ts:635`) already answers the words appended to the `ci-red` detail. The caller joins them with `${detail}${opening}` and returns the `ci-red` wait (`:873-881`). So the limit is one more early return, and the call site does not change.

Put the check right after the `failureRead` guard at `:650` and **before** the unread check at `:651`. Two reasons:

- At the limit, the honest reason nothing was opened is the limit itself. A third red head with an unreadable log would otherwise say *"no pr-fix opened: <check>: unread"*. That implies fixing the read would open a third.
- An early return happens before `recordPrFixOpening`, `listIssuesSince` and `createIssue`. Nothing is appended and nothing is sent, which is what the ticket's Fix asks for.

Return the sentence in the existing shape, for example `` ` — no pr-fix opened: ${sentence}` ``. The `typeof opened === 'string'` branch at `:880` then puts it into the wait's detail unchanged.

**Also refuse a third in `prFixOpeningTransition`** (`packages/domain/src/pr.ts:1100-1108`), using the same function and the same "this head has no entry" condition. Today that transition guards only one-per-head (`:1106`). With this change, the log itself cannot hold a third entry, whoever calls it. In practice the step's own check runs first, against a state read by the only conductor walking PRs (0122). If the transition refusal were ever reached, it would surface as `openPrFix`'s *"the PR is no longer being followed on this head"* (`:672-677`). That message is inaccurate, but nothing reaches it. Do not reword it for this ticket.

## The page: a line with links, built from the state, not from parsing the detail

The wait's `detail` is plain text (`PageWait`, `apps/board/src/lib/pr-page.ts:220-225`), so it cannot carry links.

- **View:** add an optional field to `PrPageView` (`:227-263`), for example `fixLimit?: { text, links: { text, href }[] }`.
- **Where it is set:** in the non-conflict wait branch (`:791-805`), when `wait.reason === 'ci-red'`, the limit is reached, and `pr.prFixes[pr.wait.headSha] === undefined`. The wait carries its head: `openPrFix` builds one with `headSha: target` at `:657`, and `PrState.wait` is `PayloadOf<'PrWaiting'>` (`packages/domain/src/pr.ts:135`).
- **Links:** to Lingtai's own ticket page, through `ticketPath(ticketStream(project, String(issue)))`. That is how `fixingLines` builds each `fixing:` link (`apps/board/src/lib/pr-fix.ts:23-27`), with this comment: *"the address is `ticketPath`'s and nothing else's."*
- **Render:** in `pr-detail.tsx` inside `.prp-wait`, after the `lines` (`:341-345`), the same way the `fixing` links are drawn (`:331-335`).

**Do not change `addFix`, `movesToProgress` or `countsAsWaiting`.** `addFix` offers *New pr-fix ticket* whenever no fixing ticket is found (`pr-page.ts:741-745`). That offer is how the person's own pr-fix stays unlimited.

`movesToProgress` (`packages/domain/src/pr-fix.ts:107-108`) draws a PR In progress when any pr-fix ticket for it is open and not waiting. That covers one of the two earlier pr-fixes that is still running: for example, a person pushed a new head, it went red, and pr-fix #2 has not landed yet. That is correct, because a fix really is in flight. The limit line is still built whenever the PR is waiting, whichever column the board puts it in. When nothing is in flight, the PR is drawn waiting on you, as the ticket's Evidence says.

The board card (`pr-board.ts:539-604`) shows the wait's detail, which already carries the sentence. Links on the card are not asked for.

## Tests that stand in for the Done-when

- **Domain unit:** fold events, then call the counting function.
  - Two `PrFixOpened` give two.
  - One `PrFixOpening` plus one `PrFixOpened` (on different heads) gives two, with one `issue: null`.
  - No events give zero.
  - `prFixOpeningTransition` refuses a new head at two and allows the head that already has an entry.
- **Conductor unit:** in `packages/conductor/unit/pr-ci.test.ts`, next to the existing `PrFixOpening` case at `:751`, using the same memory store and fakes. Seed two `PrFixOpened` on other heads, then drive a red head through the re-run and the read. Assert:
  - no `PrFixOpening` event;
  - `createIssue` and `listIssuesSince` are never called;
  - the `ci-red` wait's detail contains the sentence and both `#` numbers.

  Add a second case where the current head already holds the second entry with `issue: null`. It must still create and record that issue, not refuse it.
- **Page:** in `apps/board/unit/pr-page.test.tsx` (it already builds `waitingPr('ci-red', …)` at `:658`), check that the view carries both links. In `pr-detail-page.test.tsx`, check that the sentence and the two `href`s render.

All of this is in the unit half. Nothing here depends only on `pnpm test:integration`.

## ADR

0131 §6 item 4 (*"At most two pr-fixes a PR. A third red waits on you, the page naming both tickets."*) was added by `72029d113`. That commit is on `main` and **is not in this worktree**: `doc/decisions/0131-a-pr-goes-from-draft-to-merged.md:189-221` here still has the older §6. Do not edit 0131 in this change. The decision reaches this branch when `main` is merged in, and this change does not contradict it.
