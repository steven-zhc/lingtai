## The shape of #1553

### Where it goes

Put a pure formatter next to `Finding` in `packages/daemon/src/reconcile.ts`, for example `reportedLines(findings: readonly Finding[]): string[]`, and export it from `packages/daemon/src/index.ts:101-106` beside `reconcileEffect`. In `apps/cli/src/daemon.ts:631`, replace the count line with `for (const line of reportedLines(found)) console.log(line)`. That is the whole change in `daemon.ts`. Do not add a `log` call inside the four checks, `releaseOne` or `removeOne`.

The formatter takes `action === 'reported'` and nothing else, and makes one line from each in the order `found` has them:

    reconciled: <stream> — reported: <actual> (expected <expected>)

Stream first and action second, which is what the `Done when` check asserts. `expected` is included because for a lagging projection it is the head seq (`reconcile.ts:477`, ``expected: `at the head — ${l.headSeq}` ``), and without it `<lastSeq>, <lag> behind` says nothing about how far behind the head that is. Print `actual` as it is (Edges).

### The decision that is not in the ticket: read `action` after reconcile returns, not when the finding is made

A finding's `action` changes while reconcile runs, so the formatter has to run on what `reconcileEffect` returns (`reconcile.ts:891`, `return findings`). Do not tag findings as `reported` up front.

- **A release can turn into `reported`.** One that lost the race sets `f.action = 'reported'` and appends to `actual` (`reconcile.ts:700-703`). So does one that failed outright (`reconcile.ts:710-713`, `(could not release: …)`).
- **A removal can turn into `reported`.** One that failed does the same (`reconcile.ts:730-731`, `(could not remove: …)`).
- **Sorting at the start would print the wrong thing.** These findings start out as `released` or `removed`, so a filter applied when they are made would leave them out.
- **The returned list already has the final values.** `Reconciled` is built from these same objects after the mutations (`reconcile.ts:874-889`).

Filtering the returned list on `reported` covers the second half of the ticket's *Watch out* on its own. A `released`, `removed` or `converged` finding that ended that way already printed its own line (`reconcile.ts:697`, `:706`, `:723`; `converge.ts:578`), and the filter never reaches it.

### A correction to the ticket, and what to do about it

The ticket says a `reported` finding is "the only one that prints nothing". That is true of most of them but not all. Two kinds already print a line when the failure happens:

- a failed removal: ``log(`reconcile could not remove ${f.path}: ${message}`)`` (`reconcile.ts:732`);
- a GitHub divergence whose write failed: `` paint.fail(`reconcile could not converge …: ${message}`) `` (`converge.ts:592-596`).

**Decision: those two still get a `reconciled: … — reported:` line, and the earlier lines stay as they are.** The reasons:

- **They are two different facts.** The earlier line is the error as it happened. The new one is the account of a finding that is still open, and it reads the same way as every other `reported` line.
- **Removing the earlier lines would change reconcile.** That is out of scope ("Changing what reconcile finds, repairs or appends").
- **The ticket's "not twice" rule is about the three repaired kinds.** It names released, removed and converged findings, not `reported` ones.
- **The other reading leaves a gap.** Skipping these two would mean a test cannot show that every `reported` finding gets a line, and that line is what the ticket asks for.

The lost-race release is similar. `beforeAppend` may already have printed `reconciled: <stream> worker <pid> — <fate>` (`reconcile.ts:697`) before the claim was lost. The `reported` line still prints, because its `actual` carries `(claimed again before it could be released)`. The worker line only says what happened to the process.

### Colour

Use `paint.fail`, not `paint.pass`. The whole ticket is that a green line next to a `reported` finding reads as *fixed*. The daemon's own precedent for report-don't-repair is `paint.fail` (`daemon.ts:607-611`, `reconcile skipped …`), and converge uses it for a divergence it could not fix (`converge.ts:593`). `colour.ts:96` documents `fail` as "A verdict failed … The loudest thing here."

Do not use `paint.signal`. `colour.ts:99-101` says it means "a human is the thing being waited on … **Nothing else may use this**", and that is the board's Waiting lane, not a startup finding.

Painting inside the formatter is fine for the test, because `ink` is plain text off a TTY (`colour.ts:57`, `coloured()`). The test can still assert with `toContain` on the stream name and on `reported`.

### Edges the ticket's list does not reach

- **A null or unknown `updatedAt`:** the finding already says `never` (`reconcile.ts:478`), so the formatter has nothing to handle.
- **`dryRun` findings:** with `dryRun` every finding comes out `reported` (`reconcile.ts:380`, `:442`, `:551`, `:792`). That reaches only `lingtai doctor`, which does not call this formatter, so nothing changes there.
- **`once` findings that were reported on an earlier start:** `withoutReported` drops them before the repairs run (`reconcile.ts:860`), so they are not in `found`.

### Tests

Add one file, `packages/daemon/unit/reconcile-lines.test.ts`. It is unit-level because the formatter is pure: no store, no filesystem, no git (0060 §1). Give it hand-built `Finding`s:

- **A lagging projection** gives one line containing the projection's name and `reported`.
- **A finding mutated the way `releaseOne` does it** (`action` changed from `released` to `reported`, `actual` with the suffix) gives one line.
- **`released`, `removed` and `converged` findings** give no line.
- **An empty list** gives no line.

The *no `reconciled N divergence(s)`* check is met by the line being gone from `daemon.ts`. The start-up block itself (`daemon.ts:520-640`) has no test and needs none, because the formatter carries the claim. Nothing here needs `pnpm test:integration`. This adds no `async` and no `Effect.run*`, so `effect-ratchet.baseline.json` does not move.
