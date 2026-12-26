## Where it goes

- **The read goes in `apps/board/src/lib/acceptance-read.ts`.** Add a new export beside `readAcceptance`, something like `readRoundSquares(io, { runId, events, below: top })`. It answers one entry per round below the top round, oldest first. The ticket's line numbers have moved:
  - `dirNames` is at `:46`.
  - `readExecution` is at `:94`.
  - `readAcceptance` is at `:184`.
  - The top round and its newest execution are chosen at `:241-243` (`const top = Math.max(...)`, `mine…sort((a, b) => a.k - b.k)`, `latest = mine[mine.length - 1]`). Use that same rule for every other round.
- **The rules go in `apps/board/src/lib/acceptance-view.ts`, and they are pure.** These are: which rounds there are, how a use case is matched across rounds, a square's colour, its title, and whether it is dashed. Unit-test them in `apps/board/unit/use-cases.test.ts`, which already tests the `#1961` view. The disk half can be unit-tested as well. That file already fakes `VerifyIo` in memory (`use-cases.test.ts:108-118`), and `VerifyIo` is all injected (`verify-files.ts:27-34`). No check here needs `pnpm test:integration`.
- **The promise lives on `UseCasesDetail` (`task.ts:2800`).** Add something like `squares: Promise<RoundSquares>`. `loadUseCasesTab` (`task.ts:2814`) starts it once `acceptanceOf` has returned, and never awaits it. Both routes get it through that one loader:
  - `/use-cases/page.tsx:22`
  - the ticket page through `tab-view.ts:34`
- **`use-cases-view.tsx` draws it** inside `Case`'s `<summary>` (`:27-31`), through `Deferred` (`app/deferred.tsx:28`). This is the page's existing seam for a value that arrives later: *"The task page is sent before GitHub has answered, and what only the answer knows arrives after it"* (`deferred.tsx:6-7`). Use one `Deferred` per case, all on the same promise. Follow the mock's markup: `.uc .hist i.r/.g`, placed with `margin-left: auto` (`doc/design/ticket-page-use-cases.html:47-49`).
- **Effect ratchet:** `apps/board` is not in `effect-ratchet.baseline.json`, so a new `async` reader there is not counted.

## Decisions the ticket leaves open

**1. Read only the rounds below the top one.** The page has already read the top round (`readAcceptance`), so its square comes from `view.cases[i].status` and from `view.stale`. It is not read again. This keeps the newest square in agreement with the pill and the facts line above it, and the stream does no read the page already made.

**2. Match a use case across rounds by name, not by `key`.** `key` is `` `${c.line}:${c.name}` `` wherever a line was written (`acceptance-view.ts:241`), and a fix round that edits the script moves lines. Matching on `key` would draw *did not exist yet* for every use case below an edit.
- Match on the name plus which occurrence of that name it is (`name#n`), the fallback `keyed` already uses for cases with no line.
- *"Never the name alone: cases may repeat a title"* (`acceptance-view.ts:25-27`) is why the occurrence index is kept.
- A use case renamed between rounds reads as new in its new name's earlier rounds. That is the honest answer.

**3. Which rounds get a square.** A round gets one when its directory is listed (`VERIFY_ROUND`, `/^\d+-\d+$/`, `verify-files.ts:12`) or when the log says acceptance ran in it:
- `verifiedOnSha(events, r) !== null` (`packages/domain/src/acceptance-spend.ts:44`), or
- a `RunSpent` whose `for._tag === 'Acceptance'` has that round (`acceptance-spend.ts:24-31`).

A round whose `verify` action was `NotReached` or `NeverStarted` was not an acceptance round, so it gets no square. A round the log names but whose directory has expired gets a hollow square titled *results removed* (`VERIFY_KEEP_MS`, 30 days, `verify-files.ts:7`), which keeps the count true. Rounds start at `0` (the fixture's `RunSpent` has `round: 0` and its directory is `0-1`, `use-cases.test.ts:101`, `:112`), so the title says the round's own number, not its position. Which round ran acceptance is settled by `StepEnded.data.outcome.round` together with `outcome.actions[].plugin === 'verify'` and `result._tag`. That is the field to read when this is checked against the log.

**4. The skeleton has the real number of squares.** The list of rounds is computed during the page's own render from:
- the events, which are already in memory, and
- the listing `readAcceptance` already made at `:228`.

Expose those names on its return (for example `AcceptanceView.listed: string[]`) rather than listing `verify/` a second time. The fallback then draws that many grey placeholder squares. Only the colours arrive later, and the title line does not shift.

**5. Read statuses only.** `readExecution` reads every `.txt` attachment as well (`acceptance-read.ts:109-112`). Add an option, or a sibling reader, that skips them and passes `() => null` to `parseResult`'s text lookup. This keeps the streamed read to one `lstat` plus one read per `-result.json`. Read the rounds in parallel. One round's failure stays inside its own square and does not reject the whole batch.

**6. Colour, per `AcceptanceCase.status` (a string, `acceptance-view.ts:32`):**
- `passed` is green.
- `failed` is red.
- `broken`, `skipped` and anything unknown are hollow. The view's rule is *"a use case that could not run is the environment's and is never red"* (`use-cases-view.tsx:9-10`).
- A use case missing from that round's newest execution is hollow, titled *did not exist yet*. If that execution had any `unreadable` file, the title is *could not be read* instead, because the missing result may be that file.
- A round whose newest execution has no `allure-results` (`readExecution` returns `null`, `:97`) or whose read throws is hollow for every case, titled with the reason.

**7. Stale is decided per round, not against the attempt's head.** Each fix round produces a new head. Comparing against the head the way `onThisCommit` does (`acceptance-view.ts:307`) would dash every square except the last, and the history would be useless.
- A lower round is dashed when its newest execution's `commit` file (read as at `:254-255`) differs from `verifiedOnSha(events, r)`, or when it recorded no commit. That matches `onThisCommit`'s *"`resultsSha` is null for a directory that recorded none (never this commit's)"* (`:303-304`).
- If the log says nothing for that round, the square is not dashed: *"Empty is unknown, never a guess"* (`:77-78`).
- The top square is dashed exactly when `view.stale !== null`.

**8. The stream never rejects.** *"The promise must never reject: a rejection goes to the error boundary and replaces the page"* (`deferred.tsx:25-26`). Catch into `{ problem: string }`. Each case's squares slot then says *rounds could not be read: …* as muted text, and the view above it is unchanged. This mirrors how `acceptanceOf` turns a throw into a sentence (`task.ts:2791-2795`).

**9. Speed.** The `measure(... '/task tab')` around `loadUseCasesTab` (`use-cases/page.tsx:22`) must still time only the page. The squares' promise is created inside the loader but runs outside that await. Give it its own `measure` label so its time can be told apart.

## Edges the ticket does not list

- **A round that is still running.** `readAcceptance`'s `running` applies to the top round only, and that square follows the view. Lower rounds are finished.
- **Two runs at once, a restart, a retry:** none apply. This is a read-only render that writes nothing.
- **A stale or disconnected page:** the squares are as of the render, like the rest of the view. Nothing updates them live.
- **Cost to later tickets:** tests assert each case's square order, colour, hollow/dashed state and title text from the pure function, plus the slot's fallback count. They never assert layout.

No change under `e2e/seeds`.
