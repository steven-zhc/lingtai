# #1647: design note for `implement` treating edits to the acceptance script as `AgentFailed`

## Where it goes

There are three pieces, and only the git read and the event-store read of the attempt's stream touch IO.

1. **Pure: the correction itself.** Add it in `packages/domain/src/implement-outcome.ts`, beside `decideImplementOutcome` (`:190-232`). Make it a separate function that takes the outcome already decided plus what the script check found: *untouched*, *touched (path)* or *unreadable*. Do not add another field to `DecideInput`. 0108 §21 lists this correction as applying to **any** outcome: *"any outcome whose commits change the ticket's acceptance script … is `AgentFailed`"* (`doc/decisions/0108-a-refusal-buys-a-round.md:527-530`).
   - So `Unclear`, `Disputed` and an `AlreadyDone` that was promoted to `Implemented` all become `AgentFailed`.
   - An outcome that is already `AgentFailed` keeps that tag, but its `why` becomes the script's `why`. That sentence is the one the redo's agent has to act on, because the agent must revert the file.
   - In the same commit, remove the words *"(not yet built)"* from `0108:530`.
2. **Pure: the path.** Expansion is `thePathForThisTicket` in `@lingtai/recipe`, next to `THE_PLACEHOLDER = '{{issue}}'` (`packages/recipe/src/path-rules.ts`); the helper calls it, and `build`'s `verify:` plugin should reuse it rather than add another expander. Use the GitHub issue number, which is how `e2e/tickets/1547.md` is named.
   - Matching is exact string equality against each line of `git diff --name-only`, after un-quoting Git's `"..."` octal-escaped form (`unquoteGitPath`), so `验收/7.md` matches under the default `core.quotePath`.
   - Normalise the expanded path with `path.posix.normalize` first, so `./e2e/…` matches.
3. **IO: in `conduct.ts`.** One helper that both call sites use. It returns *untouched*, *touched* or *unreadable*.

## Which recipe: read it from the attempt's stream, not from `recipe`

`recipe` in `conduct.ts` is resolved again on every pass (`conduct.ts:1031-1047`). A continuation uses that fresh copy too: for example, `buildRunsOf(recipe)` at `:1463`. A continuation does keep the attempt's stream, though: `runId = continuation === null ? attemptStream(randomUUID()) : (continuation.released?.runId ?? options.continuing!.runId)` (`:1880-1883`).

Every first dispatch appends `StepsResolved` with the canonical recipe (`:5200-5202`, `steps-resolved.ts:11-22`). `forHash` keeps `verify` in that recipe (`packages/recipe/src/resolve.ts:199`: `return { ...recipe, runtime: …, steps }`).

So take the path from **the earliest `StepsResolved` on `runId`'s stream** (`store.read(runId)`, the read already used at `:1636`). That copy is *"the one the attempt's own recipe named, so a recipe edited mid-attempt does not move it"* (0132 §7, `doc/decisions/0132-…md:85-87`). Read it once per pass and memoise it.

- **No `recipe` field on that event** (written before 0128 §4: `events.ts:1270-1277`, *"Absent, not empty"*): use this pass's `recipe`. No attempt that old is still live.
- **A `verify` value that does not parse as `VerifyBlock`:** treat it as *unreadable*. That gives `AgentFailed`.

## "No block" means `recipe.verify === undefined`, not `verifyOf`

`verifyOf` always returns a path. With no block it returns `DEFAULT_SCRIPTS` (`packages/recipe/src/settings.ts:200-210`), and `verify-block.test.ts:63-66` pins that. The rule is:

- No block on the attempt's recipe: skip the check and run no git command.
- A block without `scripts`: use `verifyOf(...).scripts`, which is the default.

This narrows 0132 §1 (*"defaults to `e2e/tickets/{{issue}}.md`"*, `0132:25-28`). The ticket's Edges and Done-when settle it. If a reviewer holds it to contradict 0132, record that in a superseding ADR rather than editing 0132.

This repository has `e2e/tickets/1547.md`. It is only protected if the conducting recipe declares the block. A run's `StepsResolved.recipe.verify` settles which case applies; the code doesn't.

A side benefit: the shared fake answers `diff --name-only` for every test (`packages/conductor/test/one-attempt.ts:903-906`), and the existing test recipes have no block. Because a missing block means no git call, every existing test keeps its current answer.

## The git read fails closed, so it must not go through `gitOrDieEffect`

`gitOrDieEffect` turns a failure into a defect (`conduct.ts:2465`), and `watch.changedFiles` reads the same list through it (`:4754`). Copying that reader would make an unreadable list kill the pass instead of answering `AgentFailed`.

Instead:

- Call `gitHere(changedFilesArgs(start))` (`:2463`) and catch its failure as *unreadable*, with `why` *could not list the changed files*.
- Use `changedFilesArgs` unchanged (`:424-429`). `--no-renames` reports a rename as a delete of the old path plus an add of the new one, so a rename of the script appears as the script's own path with no extra rule.

## The two call sites

- **First run (`conduct.ts:5442-5458`).**
  - Apply the correction to `decided` *before* `moved`, `stoppedBy` and the `RunProposedCompletion` append (`:5459-5472`). A corrected outcome then flows into `stoppedBy = 'agent-failed'`, `keepUncommittedWork` and the redo with no further change.
  - Measure from `startedAt`, the step's first start (`:5118`, and the comment at `:5436`).
  - When `head === startedAt` the diff is empty, so skip the read.
- **Fix round (`conduct.ts:5788-5803`).**
  - Correct `decidedFix` only when it is not `null`. A `null` means a crash the walk reruns (`:5774`), so there is no outcome to correct yet.
  - Measure from `roundStart` (`:5780`), which is `redo?.startedAt ?? onSha`. A redo therefore measures from the round's first start, and a revert clears it, as the ticket's Edges require.
  - When `committed` is false, skip the read.

The WIP edge needs no code of its own. The WIP commit is made after the decision (`:5475-5479`), so the *redo's* check counts it, because that check measures from the same first start.

## Not covered

`resolveConflict` shares the five outcomes (0108 §21, `:541-544`), but the ticket names only the first run and the fix round. A conflict round that runs through the shared fix-round path is checked by the corrected `fixRound`, so a script edit there is rejected like any other.

## Tests

- **Domain unit:** the correction over each tag × {untouched, touched, unreadable}, and the path expander.
- **Conductor unit, first run and fix round:** drive the shared fake. Extend the `diff --name-only` branch at `one-attempt.ts:903` so a test can answer with the script's path, or fail the call for the unreadable case. Give the recipe a `verify:` block. Assert on the `why` in the `implement` step's recorded outcome; per the comment at `conduct.ts:5757-5761`, `StepEnded` carries it. Run `HOME=/nonexistent pnpm test` to confirm.

Add no `async` function. `gitHere` is already an Effect, and `store.read` goes through `Effect.promise` as it does at `:1636` (CLAUDE.md, *the ratchet only goes down*).
