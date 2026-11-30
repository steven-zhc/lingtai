## Design note: #1551

### Where the words live

1. **Move `STEP_LABELS` to `apps/board/src/lib/pr-board.ts`, export it, and add `outside: 'Merge what others pushed'`.** Today it is a private const in `apps/board/src/lib/pr-page.ts:424-433`. `pr-page.ts` already imports from `pr-board.ts` (`WAIT_WORDS`, `pr-page.ts:37`), and so does `pr-branches.ts` (`pr-branches.ts:16`). Putting the table next to `WAIT_WORDS` lets all three files read one copy without an import cycle. After the move, `pr-page.ts:578` (the row label) and `pr-page.ts:838` (`stopped at …`) import it. The step list the label table has to cover is `pr.ts:719`: *"`sync`, `build` (#1312), `outside` (#1353), `summary` (#1318), `push`, `open`, `ci` (#1339), `topup`"* plus `ready`. Only `outside` is missing.

2. **Add one function next to `WAIT_WORDS`: `waitWord(reason, step)`.**
   - For `'sync-unknown'` it returns `` `${STEP_LABELS[step] ?? step}: could not tell` ``.
   - For every other reason it returns `WAIT_WORDS[reason]` unchanged.
   - Change `WAIT_WORDS['sync-unknown']` (`pr-board.ts:159`) to `'could not tell'`, so that a reader with no step never prints *sync*.
   - Keep the key. The count test (`apps/board/unit/pr-board.test.tsx:445`, `toHaveLength(14)`) stays at 14, because the enum (`packages/domain/src/events.ts:2627-2642`) does not change.

   `sync` waiting on `sync-unknown` will now read *Bring main in: could not tell*. That follows directly from "under its step's label". No test pins the old string: `rg 'could not tell'` over `apps/board/unit` finds only the pr-fix lines.

3. **Only plain waits carry a step, and `sync-unknown` is only ever a plain wait.** `prWaitOf` sends exactly four reasons to the conflict view (`packages/domain/src/pr-wait.ts:93-98`: `sync-conflict | sync-locked | outside-conflict | outside-red`). Everything else gets the plain view with `step: wait.step` (`pr-wait.ts:125`). So the conflict branch keeps `WAIT_WORDS[wait.reason]` (`pr-page.ts:809`), and the ticket's edge for conflict waits is met without any code. `PrConflictWait` has no `step` field (`pr-wait.ts:33-49`), and none should be added.

### Every reader of `WAIT_WORDS` for a title goes through `waitWord`

`rg WAIT_WORDS` finds five readers, and all five move:

- **The card header**, `pr-board.ts:545`. This is the only reader whose `view` may be a conflict view. Use `view.kind === 'plain' ? waitWord(view.reason, view.step) : WAIT_WORDS[view.reason]`, or let `waitWord` take the view itself. Pick whichever is shorter.
- **The failing row's text**, `pr-page.ts:618`, same guard as the header. The row's label column already says *Merge what others pushed* once `outside` is in the table, so the row reads that label next to *Merge what others pushed: could not tell — …*. This repeat is accepted on purpose: the ticket's Want names the row, and one word on every surface is worth more than trimming one cell.
- **The Do panel's word for plain waits**, `pr-page.ts:836`. Use `waitWord(wait.reason, wait.step)`.
- **The pr-fix draft's title and problem**, `pr-page.ts:150` (`const words = WAIT_WORDS[wait.reason]`). The ticket says "wherever `WAIT_WORDS` is read for a title", and this is a title: *pr-fix for PR 1: sync could not tell* is the same mistake. Look at what type `wait` is there before writing the guard. The resulting title has two colons (*pr-fix for PR 1: Merge what others pushed: could not tell*). That is accepted.
- **The branches graph's waiting-node label**, `pr-branches.ts:281`. It already sits under `if (wait !== null && wait.step === r.step)`, so it has the step to hand. Use `waitWord(wait.reason, wait.step)`, or the node drawn at `outside` keeps saying *sync*. Its terse `STEP_WORD` table (`pr-branches.ts:93-100`, which also has no `outside`) is a separate vocabulary for node captions. Leave it alone.

**A wait with no step.** `PrWaiting.step` is `z.string().min(1)` (`events.ts:2672`), so every recorded wait has a step. The conductor's own default, `state.wait?.step ?? 'sync'` (`pr.ts:965`), is what an old stream carries. The only gap is a step id the table does not know, and `?? step` covers it, the same way `pr-page.ts:838` already does.

### `GitHubFailed.message`

In `packages/github/src/app.ts:99-101`, when `status === 0`, leave out `` `${status} on ` `` and also leave out `` `${path}: ` `` **when `detail` already starts with `path`**. Otherwise the message is `` `${path}: ${detail}` ``. A non-zero status keeps `` `${status} on ${path}: ${detail}` ``.

The second rule is needed to meet both halves of the ticket. Done-when pins `new GitHubFailed(0, 'gh auth token', 'nope').message === 'gh auth token: nope'`. The Want says the card's reason *starts with* *gh auth token exited 1: …*. `ghTokenEffect` builds that detail as `` `gh auth token exited ${result.code}: …` `` (`packages/github/src/gh.ts:98-103`) with `TOKEN_PATH`. Without the prefix rule it would read *gh auth token: gh auth token exited 1: …*. Its other two details (*gh is not installed …*, `gh.ts:95`; *gh answered no token …*, `gh.ts:106`) do not start with the path, so they keep it.

The pinned tests change in the same commit and none is deleted:
- `packages/github/unit/tagged-errors.test.ts:26` becomes `'gh auth token: nope'`, and a `404 on /x: y` case is added beside it.
- `tagged-errors.test.ts:66` changes from `` `0 on gh auth token: ${detail}` `` to an expected value per row of the `it.each`: the detail itself for the `exited 1` row, and `gh auth token: ${detail}` for the other two.
- `packages/github/unit/make-github.test.ts:97` becomes `'/repos/o/r/issues/1: fetch failed'`.

Apart from those three, `rg '0 on '` finds only unrelated text: lock-holder names, "exits 0 on", "0 on the first lap".

### Edges the ticket left implicit

- **Text already in the log.** The wait's reason is stored text: `detail: message` (`packages/conductor/src/pr-outside.ts:176-181`) becomes `PrWaiting.detail`. A PR that is already waiting with *0 on gh auth token: …* in its `PrWaiting.detail` keeps showing that text until it records a new `PrWaiting`, which a retry does. The fix is in the words and never rewrites events (the ticket's Watch out), so this is expected. Say so in the commit. The PR waiting today in the screenshot is the one where this shows.
- **The visual check** has to use a PR whose `PrWaiting` was recorded after the change, or a fixture. A live PR recorded before it will still show `0 on` in its detail, and that is not a regression.
- **The CLI** does not read `WAIT_WORDS`. It gets the `0 on` fix through `.message` and nothing else, as the ticket scopes it.
- Retry, restart, two passes, pause, stale page: words only, no write. These do not apply.

### Tests that stand in for the visual check

Both are unit tests, in `apps/board/unit/pr-board.test.tsx` and `apps/board/unit/pr-page.test.tsx`. Fixture: a PR state with `status: 'waiting'` and `wait: { step: 'outside', reason: 'sync-unknown', detail: 'gh auth token exited 1: gh did not answer in 15s' }`.

- **`prBoard`:** the header is `PR 1 · Merge what others pushed: could not tell` and contains no `sync`.
- **`prPage`:**
  - the failing row's label is *Merge what others pushed* and its text starts with the same word;
  - `waitView.word` is the same word;
  - `lines` contains `stopped at Merge what others pushed`.

No ADR is touched: this changes words, not decisions.
