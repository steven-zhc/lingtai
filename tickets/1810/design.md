## Shape: #1810, a rail of nine segments with the routing line under the step the attempt left

### The decision the ticket leaves open: drop `proposed` where the rail is drawn, not in `progressOf`

The Fix says "build the rail from the nine". The obvious way is to change `STEPS.map` at `apps/board/src/lib/progress.ts:410`. Don't. `AttemptProgress.steps` has readers besides the rail, and those readers are out of scope:

- `apps/board/src/app/evidence.tsx:182`, `:185` and `:226` build the evidence rows from `progress.steps`. A check that refused at `proposed` would lose its row.
- `apps/board/src/app/attempt-tab.tsx:372` lists what the recipe declared at each step from `run.progress.steps`. That includes `proposed`'s judges and its `human:` sign-off.
- `apps/board/src/lib/task.ts:2773` looks up a step by name.

So `progressOf` keeps returning all ten. It gains one field, the routing line (below). The nine are chosen in `rail.tsx`, in three places:

1. **`Segs`** (`rail.tsx:178`) skips `p.step === 'proposed'`. Every rail goes through it: `page.tsx:599` (the landed row), `attempt-tab.tsx:253`, and `Rail` at `rail.tsx:333`.
2. **`plannedSegments`** (`rail.tsx:388`) skips it too, for a ticket that has never run.
3. **`columnsOf`** (`rail.tsx:398-402`) is the easy one to miss. Its doc says *"then any plan step the rail lacks. Nothing is dropped"*, so if you filter only `Segs`, `columnsOf` puts `proposed` back as a column through the plan and `--steps` becomes 10. Exclude it there as well.

The CSS also hard-codes ten columns:
- `globals.css:755`: `repeat(var(--steps, 10), …)`
- `globals.css:1712`: `repeat(10, minmax(3.5rem, 1fr))`
- `globals.css:3711`: `.sk-cells`

All three become 9.

`refusedAt` (`rail.tsx:208`) keeps reading all ten, so a check refused at `proposed` still prints `proposed:<action> refused`. That sentence is in the step-list wording, which is out of scope.

### The derivation: one pure function in `progress.ts`

Name it something like `routedOf(state): Routed | null`, return it as `AttemptProgress.routed`, and unit-test it directly. It returns three things:
- `under`: one of the nine steps;
- `text`;
- `tone`: `'teal'` or `'amber'`.

**Where it goes (`under`).** Use `fromOf(state.route.offer.proposal)` (`packages/domain/src/proposal.ts:415`, exported from the package root through `index.ts:11`). It takes the `StoredProposal` that `StoredRoute` holds, so you don't need to re-read the evidence. `fromOf` can return `proposed`: `CheckRefused.from` is `Step.extract(['proposed', 'merge'])` (`proposal.ts:181`) and `AnswerUnreadable.from` includes `proposed` (`proposal.ts:207`). In that case draw the line under `review`. 0103 §1 as rewritten says *"`review` arrives at it every time"*, so `review` is the step the attempt left to get there.

**What it says (`text`).** Compute the move with `routeMove(route.offer, route.reply, route.decision)` (`packages/domain/src/routing.ts:218`). The attempt reducer uses the same function (`attempt.ts:695`), so there is one selection rule and nothing to re-implement. Map its `_tag` as follows (the shapes are in `attempt-next.ts`):

| Move | Line | Tone | Why |
|---|---|---|---|
| `FixRefusal{to}` | `↩ ${to}` | teal | |
| `MergeBaseBranch` | `↩ build` | teal | `attempt-next.ts:94`: *"the walk resumed at `build`"* |
| `LandAgain` | `↩ merge` | teal | |
| `RerunStep{step}` | `↩ ${step}` | teal | |
| `RerunStep{step: 'proposed'}` | no line | | The router asking its judge again (`attempt-next.ts:133-134`, `ask-again`) moves nothing on the line. Put it in the segment's title only. |
| `CheckDone` | `→ go on` | teal | Implement → review on evidence. This is the only onward move a route records. |
| `Requeued` | `↺ new attempt` | amber | |
| `WaitOnPerson` | `● waiting on you` | amber | Only while the attempt is still waiting (see below). |

`routeMove` throws `ImpossibleRouteError` (`routing.ts:221`, `:227`). Don't catch it: the reducer already throws on the same triple (`attempt.ts:688-689`: *"nothing here hides that"*), so a state that reduced cannot hold one.

**A green pass writes no route.** The `Proposal` union has no green variant, and `ProposalRouted` is appended only through `appendRoute` (`conduct.ts:6680`). So "straight through, no lines" falls out of `route === null`, and so does "an old attempt draws nothing".

**When the person has answered, `WaitOnPerson` goes stale.** `state.route` is the last route, and nothing evidenced here shows a person's answer writing a newer one. Draw `● waiting on you` only while `state.lifecycle.status` is `awaiting-approval` or `awaiting-input` (`attempt.ts:103-105`). Otherwise a `WaitOnPerson` route draws no line, because the person sent the attempt on, not the router, and the step list says so. If you find that an answer does append a `ProposalRouted`, the log settles it: check whether a run's last `ProposalRouted` is followed by an approval event and then a `StepStarted` at `implement`. Then make this rule unnecessary rather than keeping both.

**A sign-off declared at `proposed:` has no route of its own.** A `signoff` reduces to `asked` (`rail.tsx:83-85`). The rule:
- If the route's move is not a current `WaitOnPerson`,
- and some `state.steps['proposed:*'].verdict` is `'asked'`,
- and the lifecycle is `awaiting-approval`,

then return `{ under: 'review', text: '● waiting on you', tone: 'amber' }`.

A `WaitOnPerson` route that is still current wins over this, so an implement agent's question stays under `implement`. If both appear at once, the log settles which wait is live: the `step` field on the `awaiting-approval` lifecycle (`attempt.ts:105`) and whether a `StepEnded` at `proposed` carries the `asked` verdict.

### The live mark

`Rail` computes `at = stepOf(now.label)` (`rail.tsx:322`) and uses it for two different jobs. Split them:

- **Marking** (`labelTone`'s `p.step === at`, `rail.tsx:75`, and the `times` guard at `:184`): when `at === 'proposed'`, mark `routed?.under ?? 'review'`. Put this remap in `progress.ts` beside `routedOf` so the use-case tests cover it.
- **Slicing the sentence** (`now.label.slice(at.length + 1)`, `rail.tsx:353`): this must keep the original `at`. With the remapped value, `proposed:build` would be cut at the wrong length.

### The line and the hover text

Render the routing line in `Segs`, inside the `<li>` for `routed.under`, under `.slab`, in mono, with a teal or amber class. Use the existing palette (`globals.css:1-7`: *"Teal is structure and amber is 'you are being waited on'"*). Draw it only when `labels` is true. On the landed row (`labels: false`, `rail.tsx:170-172`) the text goes into that segment's `title` instead.

A hold at `proposed` used to put its question in `proposed`'s `segTitle` (`rail.tsx:104-107`). Now it goes on the routing line's `title`. Merge's hold is unchanged. Remove `'proposed'` from `HELD_FOR_A_PERSON` (`rail.tsx:86`) only if nothing else reads it once the segment is gone.

Rewrite the rail's doc comment (`rail.tsx:126-133`). It cites archived 0061 §5 (*"the board draws all ten"*); it should cite 0103 §1 instead.

### ADRs

- The 0103 §1 sentence the ticket quotes is in `93f9a0fef`. That commit is on `main` and is **not** an ancestor of this worktree's HEAD, so read it with `git show 93f9a0fef`. It will not be in `doc/decisions/` here.
- `doc/decisions/0104-the-recipe-is-the-pipeline.md:60-63` still says *"the board, `lingtai doctor` and `lingtai add` draw all ten. An empty step is shown as skipped, never left out."* This change contradicts that for the board. The answer is a superseding file, not an edit, and it is not this diff's to write. Name it in the PR for the operator.

### Tests and checks

- **`apps/board/unit/progress.test.ts`**: test `routedOf` and the mark remap on fixed `AttemptState`s, one per Done-when case:
  - straight through (`route: null`);
  - red build: `BuildRed` → `FixRefusal{to: 'implement'}` gives `build` / `↩ implement`;
  - `InputNeeded{from: 'implement'}` escalated `NotAsked`, while `awaiting-*` gives `implement` / `● waiting on you`;
  - `proposed:<human>` asked and `awaiting-approval` gives `review` / `● waiting on you`;
  - `merge` held gives no line, and merge stays marked;
  - `Requeued` gives `↺ new attempt`.

  Also cover the stale `WaitOnPerson` and the `fromOf → 'proposed'` case.
- **`apps/board/unit/rail.test.tsx`**: its "ten" assertions (`:469-509`, *"draws the bar, the ten names and one sentence"*) become nine. Add one assertion that no `proposed` label is rendered.
- Every check is unit-level: `pnpm typecheck` and `HOME=/nonexistent pnpm test`. The Next build (`apps/release/integration/build.test.ts`) can't run inside the pass. It isn't at risk, because `routeMove` and `fromOf` come from `@lingtai/domain`, which `progress.ts` already imports (`progress.ts:12`).
- The comparison with the mock is the operator's screenshot on the PR.
