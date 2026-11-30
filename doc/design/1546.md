# Design note for #1546: a judge at `proposed` that was never consulted

The ticket fixes most of the shape. This note settles four things it leaves open: what the reducer keeps, how a stored route is turned into a `when:`, what counts as *consulted*, and where the excusal happens. The rest is as the ticket says.

## 1. What the reducer keeps: `resolved.judges`

The `StepsResolved` case (`packages/domain/src/attempt.ts:728-731`) folds today to `resolved: { configHash, steps }`. Add a third field:

```ts
judges: { step: Step; name: string; when: string }[] | null
```

- **`null` means the event had no `recipe`.** That is the #930 to 0128 §4 window (`events.ts:1270-1276`, *"Absent, not empty — nothing recorded it here"*). Today's rule stands for those runs.
- **`[]` means a recipe was recorded and it declared no judge.**
- The schema is `run-codec.ts:124-129`. It is a `strictObject`, so the field has to be added there. Make it `.nullable()`.

**How to read it.** `StepsResolved.recipe` is `z.record(z.string(), z.unknown())` (`events.ts:1277`), written by `canonicalRecipe(resolved.recipe)` (`packages/conductor/src/steps-resolved.ts:15`). Parse it inside `domain` with a small, lenient zod shape: `steps` is a record of arrays, and an entry counts only when it is an object with a string `name`, a string `judge` and a string `when`. Use `safeParse` per entry and skip anything that does not match.

- Do not import `@lingtai/recipe` into `domain`. The header of `proposal.ts` says *"0101 §4 keeps `@lingtai/domain`'s only dependency `zod`"*.
- The `judge`-key test is the same one the router uses: `if (!('judge' in action) || action.when !== when) continue` (`packages/conductor/src/judge.ts:110`).
- Keep `when` as a plain string rather than `JudgeWhen`. A recorded recipe may name a reason this build has retired (`RETIRED_JUDGE_WHEN`, `proposal.ts:51`). An unknown string simply never matches, so that judge reads `skipped`.
- Reading `recipe` here decides nothing, which is the ticket's point. `recorded-recipe.test.ts:230-231` covers `conductor`, `recipe`, `actions` and `project`, not `domain`.

**Before trusting this, check one thing** in `forHash` (`packages/recipe/src/resolve.ts`): the canonical form must keep `judge` and `when` on `steps.proposed` entries. If it drops or digests either one, the parse finds nothing and every judge reads `never-ran` as it does today. The step 3 test below would pass without catching that, because it builds its own `recipe`. So add a unit test in `packages/conductor/unit` that sends `stepsResolved(...)` from a recipe with a judge through the reducer and gets the judge back.

**Version and fixture.** Raise `attemptReducer.version` to 15 (`run-codec.ts:211`). The comment line for it says *"15: `StepsResolved`'s recorded recipe folds into `resolved.judges` (#1546); a version-14 snapshot holds no judges."*

- Give the `StepsResolved` in `reducerFixtures.attempt.everyAttemptEvent` (`packages/domain/test/histories.ts`) a `recipe` with one judge at `proposed`, so the new hash shows the new field.
- Add the row `"15"` to `reducer-versions.json` using the hash the failing test prints (`reducers.test.ts:65-67`: *"add a row for the new version … never edit an existing row"*).

## 2. Turning a stored route into a `when:`

A stored route does not carry a `when:`. It carries `route.offer.proposal._tag` (`StoredRouteOffer`, `routing.ts:85`), and the only table from `_tag` to `when:` is `whenOf` in `packages/conductor/src/proposed-route.ts:51-91`.

- That table takes a `Proposal`, not a `StoredProposal`.
- It throws `ImpossibleRouteError` on `DiffTooLarge`.
- It lives in a module the board should not pull in just to colour a strip.

Do not write a second table in the board. Instead:

1. **Move the table into `packages/domain/src/proposal.ts`**, beside `JudgeWhen` (the type it maps to), as
   `export function judgeWhenOfTag(tag: StoredProposal['_tag']): JudgeWhen | null`.
   It returns `null` for `DiffTooLarge` and keeps the comments that are there now: the `NothingProduced` → `needs-input` note, and *"Not mapped to `findings`, so a `judge … when: findings` cannot seem to cover it."*
2. **Make `whenOf` a wrapper** that calls it and throws on `null`, with the same message as today.

The conductor's behaviour is unchanged: its tests for `whenOf` still pass, and nothing else in `conductor` changes.

## 3. What *consulted* means

A judge entry `{ step, name, when }` is drawn **`passed`** when all three of these hold:

- `state.route !== null`;
- `judgeWhenOfTag(state.route.offer.proposal._tag) === when`;
- `state.route.reply` is a declared judge's answer: `Unreadable`, or a `Selected` that carries `judged: true`, a recorded `cause`, or any `why` that is not a rule's own words (the `RULE_WHY` list in `progress.ts`).

Otherwise it is drawn **`skipped`**.

- **The reason match is what keeps out a built-in's route.** A route at `red` is answered by `BUILT_IN_FOR` unless a judge is declared at `red`. It never makes a `findings` judge `passed`.
- **`NotAsked` is not consulted, and neither is a rule's `Selected`.** `NotAsked` is the reply when the offer left the judge nothing to choose (`routing.ts:107`). Automatic rules (a fix after a refused already-done check, a landing retried, a conflict round, a rerun) also write `Selected`, so *any non-`NotAsked` reply* is **not** the predicate: it would draw a rule's pick as a consulted judge.
- **A reply recorded before `judged` existed has no marker whoever answered it**, so a missing `judged` is not negative evidence. Only a rule's own `why` (or the `base-red` candidate) rules a marker-less reply out.
- `Unreadable` counts as consulted. The judge was asked, and what it said is on the task page's history.
- **If two judges at one step share a `when`**, only the first is `passed`. That is the one `judgeDeclaredAt` takes (`judge.ts:105-110`, *"takes the one entry whose `when:` matches"*).

Put this in the board (`apps/board/src/lib/progress.ts`) as a small pure function next to `stateOf`, for example `judgeVerdicts(state, step): Map<name, 'passed' | 'skipped'>`. It reads `state.resolved?.judges` and `state.route`.

## 4. Where the excusal happens

In `progressOf` (`progress.ts:388`), when `state.resolved?.judges` is non-null:

1. **Before `stateOf` is called**, take the step's judge names out of the `planned` handed to it. Then `seen.length === 0` (`:341`) and `settled.length < planned.length` (`:348`) are only ever asked about actions. When that leaves `planned` empty, `stateOf`'s first line (`:294`) returns `skipped`.
2. **Then push one `[judgeName, verdict]` into `mine` per judge**, using the verdict from §3. This works the same way `claim`'s made-up `passed` is pushed (`:428-430`), which is the existing pattern for *"this point records no events of its own"*. A recorded key of the same name still wins, so guard it the way `claim` does (`!mine.some(([n]) => n === name)`).
3. **Push after `stateOf` has its argument.** If the judge verdicts are pushed into the `seen` passed to `stateOf`, a `passed` judge is counted in `settled` again.
4. **Derive the step's state from the excused `stateOf` result**, with one override: if `stateOf` returned `skipped` only because every planned name was a judge, and some judge is `passed`, the step is `passed`. That is the ticket's *"A judge that was consulted is drawn `passed`"* for a step holding nothing else.
5. **When a judge is `passed` and an action at the same step settled**, the action's state is the step's state, as `stateOf` returns today. A `passed` judge never raises a `failed` or `never-ran` action at the same step.

`plannedAt(...)` still gets the full `recorded.actions`, judges included. Each per-action cell is drawn from `byAction`, so the judge's cell shows its own verdict and the strip still lists what was declared.

**Precedence on a step that holds a `human:` and a judge** (the ticket's second edge):

| `human:` | judge | `proposed` reads |
|---|---|---|
| recorded nothing (landed) | any | `never-ran` |
| `passed` | unconsulted | `passed` |

This follows because the judge is gone from the `planned` that `stateOf` sees.

**When `judges` is `null`**, do none of the above. `stateOf` keeps its current argument, and a recipe-less landing stays `never-ran` (Done when, fifth box).

## 5. The rail

`labelTone` (`rail.tsx:74-80`) needs no change. A `skipped` step with actions falls through to `l-done`, which is *"its normal label"*; `l-off` is decided only by `p.actions.length === 0` (`:75`), and the actions list still holds the judge.

The ticket says *"in the skipped segment colour"*. Check how the segment's own colour class is chosen from `p.state` (it is not shown in `:70-100`) before assuming `skipped` already has one.

`segTitle` (`:83`) needs one branch, placed before the general `verdicts` line:

- The hover has to name the judge's `when`, so `StepProgress`'s action entries need a `judge?: { when: string }` that `progressOf` fills from `resolved.judges`.
- For each skipped judge, the branch writes `${name} — a judge for "${when}", not consulted: nothing came up for it`.
- When every action is a skipped judge, the step's whole title is that sentence.
- Otherwise each skipped judge's fragment replaces its entry inside the `verdicts` join, so a `human:` beside it keeps its own `approve passed` text.
- The sentence must not contain *Lingtai's bug*.

The rail test should match on `toContain` of the judge name and the `when`, and must not pin the whole string (the ticket's cost edge).

## 6. The comment that has to change

Add one paragraph to the block above the rule (`progress.ts:308-340`). It should say that a `judge:` entry is excused because it is a router entry rather than an `Action`, citing `recipe.ts:1466` (*"a `judge:` here never becomes an `Action`"*) and `attempt.ts:623-624` (*"a judge runs between step visits: it gets no `StepEnded` of its own"*). It should also say that what a judge leaves is the attempt's last route, so an earlier round's consultation is not visible here. No ADR changes, as the ticket says.

## Checks

Everything is unit-level:

- `apps/board/unit/progress.test.ts` and `rail.test.tsx` for the Done-when cases;
- `packages/domain/unit/reducers.test.ts` for the version row;
- a unit test for `judgeWhenOfTag`, including `DiffTooLarge → null`;
- the conductor round-trip test from §1.

None of this needs `pnpm test:integration`. The reducer change adds no `async` and no `Effect.run*`, so `effect-ratchet.baseline.json` does not move.
