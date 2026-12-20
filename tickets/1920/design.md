The flaky rule lives in a pure reader, `packages/domain/src/failure/tests.ts`, and in `flakyVerdict`. Neither knows where the check ran, and the ticket wants `test at` paths made relative to that directory. The other decisions below come from what `node --test` actually prints. I checked that on node v26.5.0 with an in-process run of the spec reporter.

## What node prints, and where the reader looks

- **Two places name failures, and only one of them counts.** The tree printed while tests run marks every failing node with `✖`. That includes a parent that failed only because a child did. The summary lines (`ℹ tests`, `ℹ suites`, `ℹ pass`, `ℹ fail N`, `ℹ cancelled`, …, `ℹ duration_ms`) come after the tree, and then `✖ failing tests:` and the blocks. A check may run `node --test` more than once, so the reader takes every `ℹ fail N` line (one per invocation) and reads, for each, only the blocks after the `✖ failing tests:` header that follows it and before the next invocation's `ℹ tests` line. Entries are the union; each invocation is held to its own count. A `✖` line above the summary is never an entry.
- **A block is a `test at <loc>` line with a `✖ <name>` line right after it.** Strip a trailing ` (<n>ms)` from the name. A cancelled test prints no duration (`✖ a`, then `'test did not finish before its parent and was cancelled'`).
- **The entry is `<file> > <name>`, with no line or column.** Node prints no ancestor chain in this section. The backlog key must not move when unrelated lines move (`flaky.ts:8-9`: *"the same flake on a later attempt must land on the same row"*). Drop duplicate entries, as the vitest reader does (`tests.ts:32`).

## The completeness rule: contiguity first, then the count

- **The real guarantee is that nothing is elided after the summary.** `tail` (`command.ts:181-200`) keeps a head of whole lines and an unbroken end, with one `…N characters elided here; the start and the end are kept…` line between them (`:200`). If the `ℹ fail N` line is in the evidence and no elision line comes after it, every block after it is present.
  - So answer `null` when there is no `ℹ fail` line, when there is no header after it, or when the elision line comes after it.
  - The last case can happen. A short run with one huge failure puts the summary in the head and the section's end in the tail.
  - The ticket's evidence is `null` because its summary is missing.
- **Then the count, as "fewer blocks than N is null". Not "the same number".** The ticket's Edges say "the same number" and Done-when says "fewer". Build "fewer", because node's counts do not match its blocks one to one. In the run I checked, `ℹ fail 4` came with 5 blocks:
  - A cancelled test gets a block but is counted under `ℹ cancelled`.
  - A suite whose own `before` hook threw gets a block but is counted under `ℹ suites`.
  - A `test()` that failed only through a `t.test` subtest is counted in `fail` but has no block.

  So "equal to N" would turn the ticket's own case (parent and child both failing) red. "At least N" is safe, because a test without a block always has a failing child in the same file whose block is there. The cost is that a run that is only subtests can come out with fewer blocks than `fail`. That is `null`, which is red, and it is allowed to be. Put a comment in the code that cites the accounting above, so nobody "fixes" it to equality later.
- **Known cost, not fixed here.** `EVIDENCE_LINES = 60` (`command.ts:50`), and each node block carries about 10 stack lines. So a `node --test` run with more than about four failures loses its summary and stays red. Raising that limit is another ticket. The evidence bytes are also counted in the fix prompt's budget (`command.ts:155-157`).

## Paths need the check's working directory, so the ask carries it

- **Why this matters.** `inDiff` (`flaky.ts:54-55`) compares `p === file || p.endsWith('/' + file)`. An absolute `/…/worktree/test/a.mjs` would never match the diff's `test/a.mjs`. The test would then look "not in the diff", and the change would be let through. Making paths relative is what keeps null red here, not a nicety.
- **Where the directory comes from.** `FlakyAsk` (`process-action.ts:34-40`) has `step`, `action`, `command`, `first` and `second`, but no directory. Add `cwd`, taken from `context.cwd`, which the spawn already uses (`process-action.ts:101`; `command.ts`: *"The worktree. Commands run where the agent worked"*).
- **How it reaches the reader.** `flakyPortOf` (`flaky-port.ts:25-36`) passes it into `FlakyInput`. Then `failingTestsOf(output, cwd?)`. The port calls the reader twice, once at `flaky-port.ts:27` and once through `flakyVerdict` at `flaky.ts:63`. Both calls must get the same `cwd`, or they can disagree about whether the tests are named.
- **Keep `cwd` optional** on `failingTestsOf` and on `FlakyInput`. Every existing test in `packages/domain/unit/failing-tests-of.test.ts` and `flaky-verdict.test.ts` then passes unchanged. The vitest path never reads it.
- **What counts as a path.**
  - Turn `file://` into a path with `new URL(...).pathname`, decoded. That is a global, so the domain gains no `node:` import.
  - Strip `cwd + '/'` from an absolute path.
  - Normalize a relative path (`./`, `a/../b`, `//`). Node prints those relative to the process's own cwd, and a `cd sub && node --test` is already covered by `inDiff`'s `endsWith`. One that still starts with `..` after that leaves the directory it is relative to, which the reader cannot place against the diff, so the whole answer is `null`.
  - An absolute path outside `cwd`, an absolute path with no `cwd` given, or a location that is not a file at all (`[eval]`, `node:…`) makes the whole answer `null`, not just that entry dropped.

## The finding body

`flakyVerdict` builds each finding's own text by scanning for `FAIL` lines (`flaky.ts:72-86`). That scan finds nothing in node output, so every finding would fall back to the bare entry (`:91`).

- Export one parser from `tests.ts` that returns `{ entry, block }[] | null`, where a block runs from its `test at` line to the next one or to the end.
- `failingTestsOf` maps that parser's result to entries.
- When the vitest summary is absent, `flakyVerdict` uses the blocks for `failureScenario`.
- Leave the vitest branch byte-for-byte alone.

## What proves it

All of it is unit level, and no seed is touched. Fixtures are literal output pasted into the tests:

- The ticket's evidence, as it is, gives `null`.
- A complete section with `ℹ fail 2` and two blocks in one file is named.
- `ℹ fail 3` with two blocks gives `null`.
- The 4-fail / 5-block shape is named.
- The summary in the head with the elision line after it gives `null`.
- A `file://` path under `cwd` is named, and an absolute path outside it gives `null`.
- In `flaky-verdict.test.ts`, red-then-green passes when the file is not in `diffPaths` and is red when it is.
- In `packages/conductor/unit/flaky-port.test.ts` and `packages/actions/unit/flaky-rerun.test.ts`, the new `cwd` field is passed through.

`pnpm test` and `pnpm typecheck` are the checks. Nothing here needs `pnpm test:integration`.

This agrees with 0108 §17 as written (*"the failing test cannot be named from the command's output, it is red"*), so no ADR changes. The running daemon keeps the old reader until it is restarted.
