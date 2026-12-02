## Design note for #1634: `PrCiFailureRead`

Most of this change is already laid out in the ticket. Four parts of it are not, and this note settles them: what clears the "already read" mark, where the time bound goes, how a failing check is matched to its id, and what a provider that cannot read logs records.

### Where it goes

**`packages/domain/src/events.ts`**
- `PrCiFailureRead` is defined next to `PrCiRerun` (`:2724`).
- Each row is a union of two shapes:
  - `{ name, url, failure: { job, step: string|null, command: string|null, annotations: [{ path, line, message }], excerpt: string.min(1) } }`
  - `{ name, url, unread: string.min(1) }`

  Because of `.min(1)` on both `excerpt` and `unread`, the schema itself refuses an empty failure and an empty reason. The ticket's "never an empty `failure`" is then enforced by the schema and not only by convention.
- It is added to the union at `:3333` and gets a row in the actor table: `PrCiFailureRead: ['outside']`, next to `PrCiRerun: ['outside']` (around `:3478`).

**`packages/domain/src/pr.ts`**
- Add `ciFailureReadTransition`, built like `ciRerunTransition` (`:1033-1041`): `walking(state)`, `headSha === state.following`, and `state.failureRead?.headSha !== headSha`, otherwise `null`.
- Add `PrState.failureRead: PayloadOf<'PrCiFailureRead'> | null` (initial `null`, near `:212`) and a reducer case.

**`packages/project/src/pr.ts`**
- Add `recordPrCiFailureRead`, a `transitionPr` call that copies `recordPrCiRerun` (`:657`).

**`packages/conductor/src/pr.ts`**
- The read goes in the `ci` step's `case 'red'`, after the re-run block and before `recordPrChecked` (`:637-655`).

**Event catalogue**
- `packages/domain/scripts/events.ts` needs an entry with `anchor: "type: 'PrCiFailureRead',"` (as at `:360`) and a `PrCiFailureRead: ['pr-']` row (as at `:666`).
- Regenerate `doc/events.json` and `doc/reference.md`, as `ea1436760` did for `PrCiRerun`.
- Add no formatter to `apps/board/src/lib/history.ts`. That map is `Partial<Record<EventType, Formatter>>` (`:314`) on purpose, and the board's display belongs to #1610.

**A doc comment that becomes false**
- `packages/domain/src/pr-checks.ts:37` says of `CiFailure`: *"…and an excerpt of the log. Never persisted."*
- After this change it is persisted. Rewrite that sentence to say it is recorded in `PrCiFailureRead`, once per head.
- That line is a code comment, not an ADR, so editing it is correct.

**The ADR is not in this worktree.** 0131 §6 item 2 was rewritten in `72029d113`, which is on `main` and is not an ancestor of `HEAD`. Here the ADR still lacks it (`grep PrCiFailureRead doc/` finds nothing). Read it with `git show main:doc/decisions/0131-a-pr-goes-from-draft-to-merged.md` (line 211). Do not bring the ADR edit into this change; it reaches this branch with the next merge from `main`.

### Decision 1 — what clears `failureRead`

The ticket asks for two things: the state is "null after a new head", and "a restart / *Check again* on the same head does not read again". Clearing it on every `PrCiFollowing` breaks the second requirement:

- `PrInProgress` sets `following: null` (`domain/src/pr.ts:320`).
- `ciFollowingTransition` appends only when `state.following !== headSha` (`:1015`).
- So after any return through In progress, the next walk appends `PrCiFollowing` for the **same** head A.
- The `PrCiFollowing` case clears `checked` and `checks` unconditionally (`:334-336`). If `failureRead` were cleared the same way, A would be read again.

The rule is therefore:
- **`PrInProgress` keeps `failureRead`.**
- **`PrCiFollowing` sets it to `null` only when `d.headSha !== state.failureRead?.headSha`.**
- Nothing else touches it.

The reducer test should cover:
- A → read → `PrInProgress` → `PrCiFollowing(A)`: the read is still held.
- `PrCiFollowing(B)`: `null`.

Accepted limit: a head that goes A → B → A (a force-push back) is read again on A, because the state holds only the latest read. That is a second read on a revisited head, not a repeat on the same visit. If that is not acceptable, the alternative is a map keyed by head like `ciReruns` (`:85`). The ticket asked for "the event for the current head", so this note keeps the single value.

### Decision 2 — the guard comes before the read, from the state already read

Use the `current` that the step already has from `readPr` (`conductor/src/pr.ts:613`):

```
if (current?.failureRead?.headSha !== target) { read…; record… }
```

The transition's own refusal is only the backstop against a race. The guard must stop `failureOf` from being called, not only stop the append. "A later sweep / a restart does not call `failureOf`" is the Done-when item that checks this, with a counting fake.

Order of appends: `PrCiFailureRead`, then `PrChecked` red as today.
- Dying between the two: the guard skips the read next time, and `checkedTransition` still appends the red.
- Dying before the first: the read happens again, which is harmless.

This applies on every path that reaches the `PrChecked` red:
- after a re-run (`rerun` defined and accepted);
- after a refused re-run (`notRerun` set);
- when no re-run was possible.

When the re-run was accepted, the step returns `again` at `:645`. Nothing is read on that path.

### Decision 3 — the time bound is the step's own, on the Effect clock

`bounded` (`conductor/src/pr.ts:1209-1275`) covers `detect`/`observe` and a fixed list of `GitHub` methods. It does not cover the `job`, `annotations` and `jobLog` calls that `failureOf` makes (`ci-github-actions.ts:143-162`). Today nothing bounds a log read, so the drain guarantee depends entirely on this step.

Build it as follows:
- `deadline = now + 180_000`, from `Clock.currentTimeMillis`.
- For each check: if `remaining <= 0`, record the time reason without calling `failureOf`. Otherwise run `failureOf(check)` under `Effect.timeoutOrElse({ duration: min(60_000, remaining) })`.
- **Both cases record `unread: 'not read: the time for reading ran out'`.** There is one sentence for running out of time. A reader of the event needs to know the read was cut off; which of the two bounds cut it does not matter to them.
- Wrap each call in `Effect.result`. A failure becomes `unread: err.message`. Do not catch defects, matching how the re-run is handled at `:642-647`.

Making the bounds constants in `pr.ts` and using `Clock`/`timeoutOrElse` makes them testable without a wall clock. `pr-ci.test.ts` already uses `TestClock` (`:15`, `:267`). Test it with a fake `failureOf` that never answers, then `TestClock.adjust`. Do not add a `readMs`-style parameter for this.

### Decision 4 — which checks, in what order, with which id

`verdict.failing` is `CiFailing` (`pr-checks.ts:46`): name, state and url, with no `id`. The rows are the entries of `checks` whose `checkKey` matches one in `verdict.failing`, in `checks` order. This is the same match `checkRows` uses for its `failing` flag (`conductor/src/pr.ts:541-550`): *"matched by name, state and link together: two checks may share a name and only one of them failed."*

Factor that predicate out and use it in both places, so the read's rows and `PrChecked`'s `failing: true` rows cannot disagree. After the first 20 rows, every remaining row gets `unread: 'not read: more than 20 failing checks'`, and `failureOf` is not called for them.

### Decision 5 — a provider that cannot read logs still records the event

Sometimes `ci.failureOf` is undefined (`ci.ts:35-39`: *"Defined when `capabilities.canReadLogs` is true"*). In that case:
- Append the event anyway, with every row `unread: 'this CI cannot read its logs'`.
- If nothing were appended, #1635 could not tell "not read" from "not yet read", and the next sweep would try again.
- `failureOf` answering `null` stays `'no log for this check'`, as the ticket says. That case is a single check with no id; this one is a provider that cannot read logs at all.

### What verifies it

Everything here is unit-level:
- `packages/conductor/unit/pr-ci.test.ts`, next to the `PrCiRerun` cases, using the fake provider and the memory store.
- The domain reducer test for `failureRead`.

Nothing depends on `pnpm test:integration`.

The real `failureOf` under the real `GitHub` is covered by #1609's tests. That includes `PermissionDenied`'s message naming `actions`, which the Done-when's "unread naming `actions`" relies on. Here, simulate it with the fake by failing with a `PermissionDenied` whose message says so.

`effect-ratchet`: the read is an `Effect.gen` inside the step, so it adds no `async` and no `Effect.run*`.
