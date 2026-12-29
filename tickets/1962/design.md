---
seeds: [attempt]
---

## Shape

The change has three parts: a reader in `acceptance-read.ts`, a pure function in `acceptance-view.ts`, and a promise in `UseCasesDetail` that is started and not awaited. The page's own render stays exactly as #1961 left it.

### 1. The reader: `readRounds` in `apps/board/src/lib/acceptance-read.ts`

- **What it reads.** For each round other than the one `readAcceptance` already drew, it reads the newest `<r>-<k>`. The top round is chosen at `acceptance-read.ts:224-226` (`top = Math.max(...)`, `latest = mine[mine.length - 1]`). Pick the newest `k` the same way, so "the newest execution" means one thing for every round.
- **Don't call `readExecution` for this.** `readExecution` (`acceptance-read.ts:87`) lstats every file and reads every `.txt` attachment (`:99-107`). The squares need only each case's name, line and status. List `allure-results/` and read only `*-result.json`, parsed with `parseResult` (`acceptance-view.ts:144`) and given `() => null` for both lookups. That is one `readdir` plus one `readFile` per result per round.
- **Failures stay inside one round.** Each round's read is wrapped on its own:
  - an absent directory becomes `{ round, gone: 'kept 30 days; removed' }`, using `VERIFY_KEEP_MS` for the wording;
  - any other throw becomes `{ round, unreadable: err.message }`;
  - a result file that does not parse makes that round's entry `unreadable` and names the file.

  Only a failure to find or list `verify/` itself (`verifyDirOf`, `:51`; `dirNames`, `:47`) fails the whole read.
- **Which rounds exist.** Take every round `0..top` that has a directory (`VERIFY_ROUND`, `packages/domain/src/verify-files.ts:12`), plus every round whose log shows a reached `verify` action, i.e. `verifiedOnSha(events, r) !== null` (`packages/domain/src/acceptance-spend.ts:44`). A round known only from the log is `gone`. This is what keeps the count true after a directory expires. A round with neither a directory nor a reached `verify` gets no square. It never ran acceptance, and a square would claim a round that did not happen.
- **Stale, per round.** Don't use `onThisCommit` for earlier rounds. Every earlier round ran on an earlier head by construction (fix rounds commit), so judging them against the head would dash every square but the last.
  - An earlier round is stale when its `<r>-<k>/commit` is missing, or differs from `verifiedOnSha(events, r)` when that is known.
  - The top round's square is stale exactly when `view.stale !== null` (`acceptance-read.ts:296`), so the strip and the facts line cannot disagree.
- **Async is allowed here.** `apps/board` is not in the Effect ratchet's `PACKAGES` (`packages/domain/unit/effect-ratchet.test.ts:52-67`), so the reader can be `async` like its neighbours.

### 2. The pure part: `roundSquares` in `apps/board/src/lib/acceptance-view.ts`

It takes the view's cases (the top round, already read) and `readRounds`' result. It returns, for each use case of the view, its squares oldest first. Each square is `{ round, tone: 'red' | 'green' | 'hollow', stale, title }`. Colour by status:

- `passed` is green;
- `failed` is red;
- anything else is hollow, titled *could not run*. This is the same split as `useCaseOf`'s pill (`acceptance-view.ts:433`).

A use case missing from a readable round is hollow, titled *not written yet*. A `gone` or `unreadable` round is hollow and titled with its reason. The title always opens with `round <r>`, the raw number, as `useCasesFacts` says it (`:468-472`).

**Match a case across rounds by name and occurrence, never by `key`.** `keyed` builds `key` from the line wherever one was written (`acceptance-view.ts:240`), and the doc comment says it is "identity within one execution" (`:25-28`). A use case added above another shifts that one's line in every later round. The seed's "absent from the first round" case does exactly that, so matching by `key` would turn every case below it hollow in round 0. Key the cross-round lookup as `keyed` does for a line-less case: `${name}#${n}`.

The unit tests go beside the existing ones (`apps/board/unit/acceptance-block.test.tsx` already drives `readAcceptance` through an in-memory `VerifyIo`, `apps/board/src/lib/verify-files.ts:27`). They cover:

- order and colour;
- the line-shift case;
- gone, unreadable and stale rounds;
- one round giving one square.

A second test drives `readRounds` through the same fake `VerifyIo` and asserts it reads no `.txt` and does not read the top round's directory again.

### 3. Streaming

- **Where the promise lives.** `UseCasesDetail` (`apps/board/src/lib/task.ts:2800`) gains `rounds: Promise<RoundsRead>`.
- **When it starts.** `loadUseCasesTab` (`task.ts:2814`) starts it only after `acceptanceOf` has returned (`:2820`), and does not await it. Started any earlier, it would compete for the disk with the read the page is waiting on.
- **It never rejects.** It resolves to `{ ok: false, why }` on failure, because `Deferred`'s contract is "The promise must never reject: a rejection goes to the error boundary and replaces the page" (`apps/board/src/app/deferred.tsx:25-26`).
- **No promise without a top round.** When `acceptance` is null or `gone`, `rounds` resolves at once to no squares rather than reading anything.
- **The precedent.** `loadAttemptTab` already does this with prompt expansions: "Started, and not awaited: the tab is sent when the log has answered, and each prompt draws a placeholder until its own expansion arrives (#933)" (`task.ts:2853-2855`).

`UseCasesView` (`apps/board/src/app/use-cases-view.tsx`) wraps the strip in each `Case`'s `<summary>`, after the pill (`:27-31`), in `<Deferred value={detail.rounds} fallback={…}>`.

- **The skeleton.** Its shape is `roundOf(view.round) + 1` grey squares. That number is known without IO.
- **When the read fails.** Each strip says *rounds could not be read* in place.
- **Both render paths.** `UseCasesView` is reached from `use-cases/page.tsx:27` and from the ticket's default tab (`ticket/[n]/page.tsx:39`, through `loadDefaultTab`, `apps/board/src/app/tab-view.ts:33-35`). Both are server components, so a promise in `detail` reaches both unchanged.
- **The squares are plain elements.** They are `<i>` with a `title` and a class for each tone, as the mock's `.uc .hist i.r` / `i.g` (`doc/design/ticket-page-use-cases.html:49`). They are not links.
- **Dashed outline.** Stale is a dashed outline drawn with CSS on top of whichever tone the square has.

The unit-level claim that stands in for "the page is not slower": render `UseCasesView` under `react-dom/server` with a `rounds` promise that never resolves. The view and the skeleton must come out. `deferred.tsx:17-19` notes that a never-resolving promise renders the fallback in a unit test. Wall-clock timing is not checkable before the merge.

## The seed: `attempt` gains `rounds?: yes`

- **The flag.** `--rounds yes` is parsed beside `--results` in `e2e/seeds/attempt/results-arg.ts`. It is refused without `--results yes`.
- **What it writes.**
  - `writeResults` (`results.ts:59`) writes `verify/0-1/`, `1-1/` and `2-1/`, each with its own `commit` holding `HEAD`.
  - It writes them under the same partial directory and publishes them by one rename, as `:70-75` does, so a death part-way leaves no round for `taken-if` to mistake for whole.
  - Round 2 is today's fixture unchanged.
  - Rounds 0 and 1 come from two new fixture directories with only `*-result.json` files. No attachments are needed, because the reader never opens them.
- **What the rounds must show:**
  - one use case red in round 0 and green later;
  - one use case missing from round 0, written on a line above another so the line-shift case is exercised;
  - one `broken` use case in round 1.
- **Events stay as they are.** The log's one `verify` action is round 0's (`onSha` is the head), and round 0's `commit` holds the head, so it draws solid; changing or removing that `commit` makes it dashed. Round 1 has no `verify` action, so `verifiedOnSha` is null there and it draws solid.
- **Without `--rounds`.** `results: yes` alone writes exactly `0-1` as now (`RESULTS_DIR`, `results.ts:19`).
- **`taken-if`.** `resultsWritten` (`results.ts:93`) gains the rounds' check when `rounds` is set. It is wired through `taken.ts:21` and the `taken-if:` line.
- **SEED.md.** It names the param and what each round holds.

## Edges decided here

- **Concurrent writes.** A round directory still being written (`build` running) parses as unreadable for that round only, which the hollow square already says.
- **A stale page.** A page left open does not re-read. The squares are as of the render, like the rest of the view.
- **No new events.** Nothing is appended, and nothing here touches a projection.
- **No ADR conflict.** ADR 0118 §2's "only the chosen attempt is sent" holds: every read is of the one attempt `resultsAttemptOf` picked.
