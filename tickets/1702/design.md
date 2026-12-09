# #1702: the shape of the change

## The decision the ticket leaves open: commits happen inside `run`

The ticket says "commits are made afterwards in declaration order". It reads as if a commit is a separate phase. In the code it is not. Both committing actions commit **inside their own `run`**:

- **`acceptance:`** commits at the end of its run. It re-reads the history: `packages/actions/src/acceptance-action.ts:512` says *"The agent took minutes: a person may have committed a script meanwhile"*. Then it calls `deps.keep(...)` at `:524`, which is `makeKeep` in `conduct.ts:4707-4712`.
- **`file:`** commits through `FileActionDeps.keep`. `file-action.ts:31-34` says *"The write and the commit are the caller's, handed over as `FileActionDeps.keep`"*.

Run `shape it → keep the note` and `cases` side by side, and the two `git commit`s race in one worktree. Whichever loses the race fails on the index lock, or lands in finishing order.

**Do not split actions into an "answer" phase and a "commit" phase.** That changes `ActionPort` (`action.ts:991-997`) for every kind, to fix something only two kinds have. Instead, the pipeline gives each batch member one new optional field on `ActionContext` (`action.ts` around `:759`, next to `signal`). Call it `inTurn: <A>(eff: Effect<A>) => Effect<A>`.

- **What it does:** it waits until every **earlier-declared** member of the batch has ended (passed, or been kept or waived), then runs `eff`.
- **Outside a batch:** the field is absent, or it runs `eff` straight away.

What each kind wraps in it:

- **`acceptance:`** wraps the history re-read *and* the keep, so lines `:512-524` sit in one `inTurn`. The re-read must happen after waiting, or it races a person's commit just as it does today.
- **`file:`** needs no change. It starts only after the members it depends on have ended (see the next section), so its turn has already come when it runs.

**The rule:** a member commits only after every member declared before it has ended. For our recipe that gives the note first, then the cases.

**No deadlock:** `inTurn` waits only on earlier members, and a `file:` waits only on earlier members. If an earlier member fails, the later ones are interrupted (see below), so nothing waits for ever.

## What a `file:` waits for

The ticket says `file:` "waits only for the action directly before it". The Watch out row says the context must be handed on "in declaration order, not in finishing order". These two disagree for a list like `[agent A, acceptance, file]`:

- Today `file` keeps A's document. The `acceptance:` result carries no document (`acceptance-action.ts:11`, *"It never returns a `document`"*), so `context.design` still holds A's (`action.ts:1417-1424`).
- If `file` waited only for the acceptance action, A might not have finished yet.

**Decision:** a `file:` waits for **every earlier member of the batch**. Its context is folded from their results in declaration order, by the same `result.document !== undefined` rule as `:1417`. In our recipe this is the same as "the one before it", because `shape it` is the only earlier member. Our recipe therefore behaves exactly as the ticket describes, and the odd lists keep today's answer.

## Where the code goes

Everything is in `runActionPipelineEffect` (`packages/actions/src/action.ts:1054`). `run-attempt.ts:3293` does not change. It already gets back `PipelineResult` with `results[i]` belonging to `pipelineActions[i]` (`run-attempt.ts:3274-3277`), and that indexing has to stay true.

1. **Extract the per-action body.** Lines `:1157-1405` become a local `runOne(action, index, handed)`. It covers everything from `started` and `spentFor` through the receipts, the `inSpanEffect`, the exit reading, the `RunSpent` emit and building the result entry, and returns the entry plus the `ActionResult`. The sequential loop calls it, and the verdict branches (`:1426-1560`) stay where they are. A single-action step, and every step except `design`, then runs exactly the code it runs today. That is the Done-when "existing pipeline tests pass unchanged".
2. **Decide which actions form a batch.** Only when `step === 'design'`. Members are a run of `kind === 'agent' | 'acceptance' | 'file'` with at least two non-`file` members.
   - **Gate on the step, not only the kind.** `kind: 'agent'` is also the work action that commits (`work-action.ts:152`). `from-recipe.ts:497-499` picks `makeDraftAction` only at `design`.
   - **Any other kind ends the batch** and runs sequentially after it, as the ticket says.
3. **Prepare in declaration order, before anything starts.** Do the `kept`/`waived` lookups (`:1089-1115`) and the `recorded`/`redo`/`rerun` context stripping (`:1243-1263`) once for each member, in order, exactly as the loop does today. That stripping is order-sensitive: `redo` goes to the first `agent` only, and `awaitsRecorded` depends on position. Doing it per fiber would hand `redo` to whichever fiber ran first. Kept and waived members resolve immediately and count as ended.
4. **Run.** Fork one fiber per member. A `file:` member first waits on the earlier members' completion `Deferred`s, then builds its `design` from them in declaration order. Each member sets its own `Deferred` when it ends.
5. **Stop on the first non-passing result.** This covers `failed`, `never-ran`, `did-not-finish` (including `NEEDS_INPUT`, so a question or a `missing-seed` from `acceptance-action.ts:441-450`) and `needs-approval`.
   - Interrupt the other fibers and **wait for the interruption to complete**. `claude-code.ts:450-452` says *"the interruption completes only once the process group is gone"*. Only then return.
   - **Which result decides:** the stopping result is the one that finished first. Feed it to the existing verdict branch, so `failedAt`, `didNotFinishAt` and `askedAt` are built by the code that builds them today.
   - **`results`:** the members that ended, in declaration order.
   - **`skipped`:** the interrupted members' names, then everything after the batch, in declaration order.
6. **Tell the two kinds of interruption apart. This is the trap.**
   - Today an interrupted action ends the whole pipeline with `Effect.failCause` (`:1297-1306`). `run-attempt.ts:3406-3408` reads that as a drain: *"A defect is a verdict and an interruption is not"*.
   - A sibling **we** interrupted must be caught inside the batch and become a `skipped` entry. If it escapes as an interrupt, a failed acceptance run turns into a drain, and the attempt reports no verdict.
   - An interruption of the **pipeline fiber itself** (drain, shutdown, Ctrl+C) still propagates unchanged. Forked children are interrupted with it, which is the ticket's "all interrupted together".
   - Use `Effect.forkChild`/scoped forks, so a drain cannot leave a fiber behind.
7. **Fold the context forward after the batch.** For the actions after the batch, fold `context.design` over the batch's results in declaration order, as `:1417` does.
8. **Handle a passed review whose restore failed.** The `restoreFailed` check (`:1428`) only fires for reviews, which never join a batch. Leave it on the sequential path.

`appendRefused`, `unwritten` and `lostLooks` (`:1176-1225`) are already per action inside the extracted body, so each fiber has its own. An append the pass refused (`Effect.die`) in one fiber is a defect of the pass. Let it propagate, and interrupt the siblings as for a drain. It is not a verdict.

## Edges where the ticket and the code differ

- **"What they spent is recorded."** This is true only for members that **ended**. Their `RunSpent` is emitted at `:1324-1329`, in finishing order, and each carries `for.name`, so the order does not matter.
  - An interrupted member emits none. The comment at `:1300-1302` says *"no `RunSpent` for this one"*.
  - An interrupted claude process returns no outcome to bill.
  - `acceptance:` bills only at the end of its run (`spent` on its returned result). If it is interrupted during its second, re-asked call (`:480-486`), its first answered call goes unbilled too.
  - A drain loses the same today. Do not widen this ticket to fix it. Say in the PR body that a sibling stopped by a failure is billed only for what had ended.
- **"Each agent keeps its own run log; nothing interleaves."** Both members are handed the same attempt trace, tagged per action: `taggedTrace(handed.log, tag)` at `:1296`, with `tag = design:<name>` at `:1153`. So their lines **will** interleave in the attempt's one `<runId>.log`, each prefixed with its tag. This is acceptable, because the tags keep them apart. Do not add a second file.
- **The proof of concurrency lives in that log, not in `events`.** Look for both `design:shape it · started` and `design:cases · started` lines (`:1170`) before either one's `passed` line. `StepEnded` carries no per-action timing.

## Tests

All in `packages/actions/unit/`, with fake ports and no process, so they are unit tests (0060 §1). Add a new `pipeline-batch.test.ts` next to `pipeline-waiver.test.ts`.

- **Concurrency:** two fake members, each of which completes a `Deferred` when it starts and then waits on the other's. Run sequentially this deadlocks. Run under `Effect.timeout` it fails fast rather than hanging the suite.
- **Context and commit order:**
  - `file` sees the agent's document even when `cases` finishes first. Force the order with `Deferred`s, not timers.
  - A fake `inTurn` keep records the order commits happen in, and it must be note then cases.
- **Failure:** an agent `failed` interrupts `cases`, and `cases` never reaches its keep. The result has `failedAt: 'shape it'` and `skipped` containing `cases` and `keep the note`.
- **Needs-input:** `cases` answers `NEEDS_INPUT` and `shape it` is interrupted. The result has `askedAt.action === 'cases'`.
- **Drain:** interrupting the pipeline fiber still ends in an interrupt cause, not a verdict.
- **Other steps:** the same list at `step: 'implement'` runs sequentially. `pnpm test` covers all of the above. Nothing here needs `pnpm test:integration`.

## Docs

The design step in `doc/the-pass.html`. That HTML is generated, and `scripts/the-pass.py` (named in `CLAUDE.md`) is not in this worktree, so find the generator before editing the HTML by hand.

No ADR changes. ADR 0132 §7 already decides that these agents run in parallel, and ADR 0108 §12 (redo the whole step) still holds.
