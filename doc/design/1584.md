# #1584: how the change is laid out

The ticket's line numbers are older than #1583, which has since merged into this worktree. The current lines are `catchUpOwed` at `packages/domain/src/pr.ts:1111-1118` and `mergeBackOwed` at `packages/conductor/src/pr-sync.ts:320-328`. The board lines it cites are still right.

## The decision: which state the predicate is asked about

`prBranches` draws **one node per failure event**: `PrMergeBackFailed` at `apps/board/src/lib/pr-branches.ts:473-492` and `PrCatchUpFailed` at `:508-525`. The two domain predicates take a `PrState`. The obvious approach, calling `catchUpOwed(pr)` on the final `pr` the function already receives (`:165`), gets the K22 case wrong once it has finished:

- After `PrCaughtUp`, `catchUpOwed` returns `false` at `pr.ts:1115`: `if (was.outcome === 'caught-up') return false`.
- So the earlier `locked` node would be drawn red, *waiting on you*, permanently in the page's history. That is the bug this ticket is fixing.
- `mergeBackOwed` has the same problem once the PR has merged: `state.status !== 'in-review'` returns `false` (`pr-sync.ts:322`).

**Decide each node from the state just after its own event.** Inside the event loop, fold a running `PrState` with the domain's exported `reducePrEvent` (`pr.ts:295`, starting from `emptyPr` at `pr.ts:215`). When the loop reaches a `PrCatchUpFailed` or `PrMergeBackFailed`, call `catchUpOwed(s)` or `mergeBackOwed(s)` on that running state.

This is the reducer itself, not a copy of it. The PR page already builds `pr` exactly this way: `const pr = reducePr(events)` at `apps/board/src/lib/prs.ts:613`, and `reducePr` is `events.reduce(reducePrEvent, emptyPr)` at `pr.ts:758-760`. So the running state after the last event is the same `pr`.

This decision settles three edges:

- **Several failures with different `why`s.** Each node is decided by the state its own event produced, and the newest node is decided by the reducer's current state, as the ticket asks.
- **A `why` the board does not know.** `catchUpOwed` falls through to `return was.released` (`pr.ts:1117`), and `released` is `false` right after a failure (`pr.ts:575`). The node is therefore drawn as waiting, which is the safe side, without the board listing any `why` itself.
- **Merge back.** `mergeBackFailedTransition` records a failure only `in-review` (`pr.ts:1073`), and the conductor only tries a merge back that is owed (`pr-sync.ts:389`). So the state just after a failure has the status and `fixOwed` it had when the attempt started, and the predicate answers about that failure's `why`.

Unit tests should cover both orders:

- `PrCatchUpFailed{locked}` then `PrCaughtUp`: the `locked` node stays ordinary.
- `{locked}` then `{conflict}`: the first node is ordinary and the second is red.

## The node's words and tone

**When the domain says owed:**
- Leave `tone` unset. The ordinary node style is the absent tone (`BranchNode.tone?` at `pr-branches.ts:40`), so no new colour is added.
- The catch-up edge uses `state: 'todo'` instead of `'red'` (`:522`), and the same goes for the `back` edge (`:489`).
- The label is `catch-up owed, retried automatically, because ${d.detail}`, or `merge back owed, …` for a merge back.
- For `locked`, `detail` is the lock's own sentence. The conductor writes `detail: stopped.success`, the resolver's answer (`pr-sync.ts:369-373`). That is the *could not check the daily ceiling: …* sentence from K22, so no fixed sentence is needed.
- Keep `title: d.detail` too: a long sentence in a label wraps, and the tooltip keeps all of it.
- Keep the node as `nowNode` (`:524`), because it is where the PR currently stands.

**When the domain says not owed:** keep today's red `waiting` node with `WAIT_WORDS_BACK[d.why]`. Delete the `locked` entry (`:743`) or leave it unused. Nothing should draw *agent locked out* again. The ticket's *Done when* asks for one test per `why`, for both catch-up and merge back.

A released failure is a special case. `catchUpOwed` is `true` for it (`pr.ts:1117`), and `catchUpFailedTransition` records the next attempt again (`pr.ts:1097-1102`), so the "released" state lives on the reducer's state, not on an event. The running fold reaches it naturally:

- The failed node is drawn from the state at its own event, so it stays red and waiting. That was true when it happened.
- A grant or retry (`releaseCatchUp`, `pr.ts:691-694`) releases it, and the *next* failure event draws its own node.

Nothing more is needed.

## Moving `mergeBackOwed`

Move the function word for word into `packages/domain/src/pr.ts` beside `catchUpOwed`, together with its comment (`pr-sync.ts:319-328`). `packages/domain/src/index.ts:26` is `export * from './pr.ts'`, so it is exported without further changes.

Repoint the three importers to `@lingtai/domain`:
- `packages/conductor/src/pr-sync.ts:389`, which uses it locally (no import, but it now needs one)
- `packages/conductor/src/pr.ts:81`
- `packages/conductor/unit/pr-sync.test.ts:41`

Do not leave a re-export in the conductor. Its tests at `pr-sync.test.ts:1158-1239` stay where they are and import from the domain.

Also make the PR page's *Merge back* fact (`pr-page.ts:866-870`) call `mergeBackOwed(pr)` instead of checking `mb.why === 'unknown'`. Today it is a third copy of the rule, and it leaves `locked` out.

## `/pr/next`'s previous-PR line

`previousOf` (`pr-page.ts:304-339`) already holds the named PR's full `PrState`, `pr`, taken from `reads`. Being owed is a fact about that state, so **no new read is needed**:

- Add `catchUpOwed: boolean` to `PreviousPr` (`:287-295`), set to `catchUpOwed(pr)`.
- `draftPage` (`:981-989`) changes its `lead` when that field is true. It should not say *Nothing is waiting*. Instead it should say the previous PR's catch-up is still owed and is retried automatically, followed by `because <pr.catchUp.detail>` when there is a detail. A `null` `catchUp` means no attempt has been made yet (`pr.ts:1114`), so it has no *because*.

Also cover `catchUpWaits(pr)` (`pr.ts:1558-1566`). It is the same false *Nothing is waiting*, and the CLI already prints both cases together (`apps/cli/src/pr.ts:234`: `if (catchUpOwed(older) || catchUpWaits(older))`). Have the line say it waits on a person. This is one more boolean from the same state.

Only the **named** PR is checked: the newest non-draft PR (`:318-324`). The CLI walks older PRs too, but the page's line is about *the PR before*.

The ticket's edge about a failed read is already covered by existing code:
- A PR that cannot be read already fails `previousOf` (`:315`), and this change adds no read that could fail.
- The `readEvents` call for `frozenSha` (`:336`) is unchanged.
- What the page shows when the read fails belongs to K24's error page, which is out of scope.

## What to leave alone

- `apps/cli/src/pr.ts:418-432` (`catchUpLine`) has its own copy of the `why` list and leaves out `environment`. It is the same kind of drift, but it is the CLI, not this ticket. Name it in the PR as a backlog item.
- `emptyDraft`'s drawing (`pr-branches.ts:124-150`) still marks the newest caught-up point. An owed catch-up has no commit to mark, so the drawing does not change.

## Checks

- Everything above is pure: the predicates, `reducePrEvent`, `prBranches` and `draftPage`. So `apps/board/unit/pr-branches.test.tsx` and `apps/board/unit/pr-page.test.tsx` are where the claims are tested, inside `pnpm test`.
- List the existing assertions on `catch-up: …` and `merge back: …` labels and red tones that change in the PR.
- The Next build (`apps/release/integration/build.test.ts`) is the only check that would see a server-only import reaching the client graph. This change adds none: `@lingtai/domain` is already imported at `pr-branches.ts:14`.
