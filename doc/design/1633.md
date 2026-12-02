# #1633: the shape

## Where the re-run is remembered, and what must not clear it

The reducer needs a record of which heads were re-run. Key it by head, and make sure neither `PrInProgress` nor `PrCiFollowing` resets it. The obvious alternative, a single `rerun: {…} | null` that `PrCiFollowing` clears the way it clears `checked` and `checks`, breaks the ticket's *Check again* edge:

- `PrInProgress` sets `following: null` (`packages/domain/src/pr.ts:311`).
- `ciFollowingTransition` appends only when `state.following !== headSha` (`pr.ts:998`). After *Check again* that check passes on the **same** head, so `PrCiFollowing` is appended again.
- The `PrCiFollowing` case resets `checked: null, checks: null` and the `ci` step (`pr.ts:322-327`).

If the re-run lived next to `checked`, *Check again* would wipe it and the same head would be re-run a second time. Add `ciReruns: Readonly<Record<string, { at: Date; checks: readonly string[]; refused: string | null }>>` to `PrState`, keyed by `headSha`. It starts as `{}`. `PrCiRerun` is the only case that writes it, and no case clears it, which is the same treatment `covers` gets (`pr.ts:307`).

Put the guard in a transition beside `checkedTransition` (`pr.ts:1016`). Call it `ciRerunTransition(state, payload)`, and have it return `null` in three cases: not `walking(state)`, `payload.headSha !== state.following`, or `state.ciReruns[payload.headSha]` already exists. Wrap it as `recordPrCiRerun` in `packages/project/src/pr.ts` (it has the same shape as `recordPrChecked`, `:646`). The step checks `ciReruns[target]` up front, and that read is what decides whether to call `rerun`. The transition is the backstop that keeps the event to one per head.

## The step: pass `CiCheck`s, not `CiFailing`s

`verdict.failing` is `{ name, state, url }` (`packages/domain/src/pr-checks.ts:95`). It has no `id`. GitHub's `rerun` reads only `c.id` and fails with `'nothing here can be re-run'` when none has one (`packages/conductor/src/ci-github-actions.ts:120-121`). Passing `verdict.failing` would therefore make every re-run fail. Use the observed `checks` (`pr.ts:610`) instead: take the ones whose name is in `verdict.failing` **and that have an `id`**. Commit statuses never get an `id` (`ci-github-actions.ts:112`).

- If that list is empty (only statuses failed), skip the re-run entirely: no `PrCiRerun`, and the red waits exactly as it does today. This is the ticket's "only commit statuses failing" edge. Don't let `rerun` fail on it, because that would write a `refused` that nobody asked for.
- `PrCiRerun.checks` records the **names** of the checks sent to `rerun`. The page uses those names for *flaky, re-run*.

The order inside `case 'red'` (`packages/conductor/src/pr.ts:637`) runs after the head re-read (`:623-626`), which stays where it is:

1. Re-run applies when `provider.capabilities.canRerun && provider.rerun !== undefined && state.ciReruns[target] === undefined && rerunnable.length > 0`. Read `state` once: `readPr` is already called at `:617` for `pushedAt`, so bind it there and use it in both places.
2. Run `provider.rerun(rerunnable)` and turn its result into an `Either`, with `Effect.result` or `Effect.either`, whichever this Effect version exports. A failure must **not** reach the `read`'s catch at `:654`, because that catch answers `again` with nothing appended, and the next sweep would re-run again.
3. Accepted: `recordPrCiRerun({ headSha, checks: names })`, then answer `{ kind: 'again' }`. Append no `PrChecked`.
4. Refused: `recordPrCiRerun({ headSha, checks: names, refused: err.message })`, then fall through to the existing red path. That path does `recordPrChecked` red and returns the `ci-red` wait, with `— not re-run: <reason>` appended to its `detail`.
5. When the head already has a re-run, today's red path runs unchanged. If that re-run was refused, the detail still gets the suffix: read `refused` from `ciReruns[target]`, so a later sweep says the same thing.

Pass `rerun.checks` the provider's own `CiCheck` objects. `PrChecked.checks` (`events.ts:2723`) has no `id`, so it can't be used.

## The timeout

At `pr.ts:617`, `pushedAt` becomes `state.ciReruns[target]?.at ?? state.pushedAt ?? new Date(now)`. Use the re-run's `at` only when it is not `refused`. A refused re-run started nothing, so it is not a reason to restart the clock. The unit test in the ticket checks the value passed to `ciVerdict`. With `filter=latest`, a re-run's checks show up as `queued`/`running`, so `none-started` cannot fire on them.

## Flaky is derived, not stored

Add nothing to `PrChecked`. A head was flaky when `checks.verdict === 'green'` and `ciReruns[checks.headSha]` exists with `refused === null`. Export that rule from `packages/domain/src/pr.ts` as one function, e.g. `flakyOn(state): readonly string[] | null`, so the page and `lingtai pr` can't disagree. A green after a **refused** re-run is not flaky: Lingtai re-ran nothing, and the green came from a person's re-run on GitHub.

On the page, add `flaky: readonly string[] | null` to the `checks` view built at `apps/board/src/lib/pr-page.ts:1004`. When it is set, `pr-detail.tsx:379-391` adds a line under the heading: *flaky, re-run: a, b*. The render test goes in `apps/board/unit/pr-page.test.tsx`.

## The event

- Schema `PrCiRerun = z.object({ headSha: z.string().min(1), checks: z.array(z.string()), refused: z.string().optional() })` goes beside `PrChecked` (`packages/domain/src/events.ts:2723`), with an `@summary`.
- Register it in the union near `:3320` and in the row table as `PrCiRerun: ['outside']` near `:3464`.
- The `ci` step's own test is `packages/conductor/unit/pr-ci.test.ts`. Extend its fake provider with `rerun` and `canRerun` rather than starting a new file.

All of it can be checked in the unit half, using the memory store, the fake provider and the reducer. Nothing here needs `pnpm test:integration`.
