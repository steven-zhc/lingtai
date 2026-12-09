## Design note: #1712. Keep the attempt's acceptance script out of the reviewed diff

### The decision the ticket does not make: the diff is also a stored reference, and the exclusion has to go with it

The review prompt is recorded with a reference in place of the diff text. Where both shas are known and the diff was not clipped, the diff part becomes `{ _tag: 'Diff', from, to }` (`packages/actions/src/agent-action.ts:748-750`). The re-review delta does the same when `exact` (`agent-action.ts:526-528`). Reading a recorded prompt runs the diff again and checks it against the stored size and hash:

- `fetchDiff` runs `git diff ...DIFF_FLAGS from...to` in the mirror with no pathspec (`packages/conductor/src/prompt-refs.ts:58-66`).
- `resolveOne` refuses a value whose size or sha256 differs: *"git produced N bytes, the record says M"* (`prompt-refs.ts:103-113`).
- The schema says it outright: *"Full shas. The text is `git diff <DIFF_FLAGS> from...to`."* (`packages/domain/src/prompt-ref.ts:31-35`).

If the review's diff leaves the script out but the reference still says plain `from...to`, every review prompt recorded on an attempt with a script stops expanding. Nothing goes red at the time; the failure only appears when somebody later reads the `RunPrompted`. So:

1. **`PromptRef`'s `Diff` gains an optional `exclude?: string`** (`prompt-ref.ts:31-35`). It is optional, so every `RunPrompted` already in the log still parses and still resolves as before.
2. **One shared spelling of the git arguments.** Put a pure helper in `prompt-ref.ts`, next to `DIFF_FLAGS` (whose doc says it is *"The one spelling of a diff, for the reviewer, the fixer and the resolver"*, `prompt-ref.ts:72-76`). It returns the pathspec tail for an optional excluded path: `[]` for none, `['--', ':(exclude,literal)' + path]` for one. Both `conduct.ts`'s diff reads and `fetchDiff` use it, so the text and its later re-read cannot drift apart.
3. **`markerOf`** (`prompt-ref.ts:150-152`) adds the exclusion to the `Diff` marker when there is one, so a person reading the unexpanded record can see the diff was filtered.

If you would rather not change the schema, the other option is to drop `from`/`to` from a filtered `DiffRead` so the text is written out in full. Don't: that stores up to `runtime.budget.diff` bytes per review, which is exactly what #927 removed (`prompt-ref.ts:7-13`).

### Where the exclusion is applied: in the review's ports, not in `diffBetween`

`diffBetween` is shared: *"the one spelling the reviewer, the fixer and the prompt resolver share (#927)"* (`packages/conductor/src/conduct.ts:2594-2601`). The fixer's brief calls it too (`conduct.ts:5841-5843`, ref built at `packages/conductor/src/fix.ts:555`). The ticket scopes this change to the diffs handed to `makeAgentAction`, and the fixer is the one actor that is told the script exists and must not be touched (0108 §21). So the fixer keeps the whole diff:

- Give `diffBetween(from, exclude?)` and `diffSinceMerge(reviewed, base, exclude?)` (`conduct.ts:2603`, `conduct.ts:2625`) an optional excluded path. They add it to the git argv through the shared helper and return it on the read.
- Only the `agent:` deps pass it: `diff` and `diffSinceMerge` at `conduct.ts:4901-4905`. The fixer's call at `conduct.ts:5841` passes nothing.
- Resolve the path once per action run, the same way `acceptanceScriptCheck` does (`conduct.ts:2576-2579`):
  - `yield* attemptVerifyOf`
  - `null` or `'unreadable'` → no exclusion
  - otherwise `thePathForThisTicket(verify.cases, String(options.issue))`, where `'escapes' in` the result → no exclusion.

  Do not use `verifyOf(recipe).cases`. That is today's recipe, and `attemptVerifyOf` exists precisely so that *"the path this attempt began under, not the live recipe's (0132 §7)"* is used (`conduct.ts:4884-4888`). Note that `attemptCases` on the verify port falls back to the live recipe when there is no block (`conduct.ts:4886-4887`). That fallback is right for the verify port and wrong here: no block means no exclusion.
- Leave `changedFilesArgs`, `pathsBetween`/`diffPaths` (`conduct.ts:4840-4843`, `conduct.ts:4889-4893`) and `landed` alone. The implement check and the flaky/overlap readers must keep seeing the script.

### How the prompt learns about the script: from the read, not from a second port

`DiffRead` (`agent-action.ts:148-152`) gains `excluded?: string`, the path the read actually left out. The review then:

- passes `read.excluded` into the `Diff` ref it builds (`agent-action.ts:748-750`). The delta's ref at `agent-action.ts:526-528` takes it from its own read;
- adds the one sentence to `reviewPromptParts` exactly when `excluded` is set. Put it under `## The diff` (`agent-action.ts:777-779`). It names the path and says the script was written separately from the ticket, is not in the diff, and is not the reviewer's to review.

Deriving the sentence from the read means it appears exactly when, and only when, the exclusion happened. Every fail-open edge in the ticket (unreadable, escapes, no block, `no-script`) then leaves out the sentence for free, with no second lookup that could disagree with the first.

`buildReviewPrompt` (`agent-action.ts:713-723`) wraps the diff string as `{ text: diff }`. It needs an optional parameter (or a widened `diff` argument) to carry `excluded` for its tests. The shipped path runs through `reviewPromptParts`.

Things that need no change, already settled by the ticket:

- the empty-diff pass (`agent-action.ts:971-977`) and the size stop (`clippedAt` on the same `diff`, `agent-action.ts:986`) now measure the filtered text;
- a fix delta that touched only the script now reads empty and falls back to a full review (`agent-action.ts:1081-1083`, *"the fix delta was empty or unreadable; this is a full review"*). That is the correct reading.

### The pathspec

Use the exclude-only form `-- ':(exclude,literal)<path>'`, without the ticket's leading `.`. Since git 2.13, a pathspec list made only of excludes matches every other path. Unlike `.`, it does not depend on the directory git runs in, and `fetchDiff` runs in the mirror (`ports.mirrorPath`, `prompt-refs.ts:63`), not in the worktree root. `diffSinceMerge` already requires git ≥ 2.38 (`conduct.ts:2629-2630`). `DIFF_FLAGS` itself does not change.

### Tests (unit only; what they stand in for)

- **`packages/domain/unit/prompt-ref.test.ts`:**
  - the helper returns `[]` for no path and the literal-exclude tail for a path with glob characters such as `e2e/tickets/[1].md`;
  - a `Diff` ref without `exclude` still parses;
  - `markerOf` names the exclusion.
- **`packages/conductor/unit/prompt-refs.test.ts`:** a `Diff` ref with `exclude` makes the git port receive the tail; one without it receives the same argv as today.
- **`packages/actions/unit/agent-action.test.ts`:**
  - a fake `diff` returning `{ text, from, to, excluded }` produces a prompt with the sentence and a ref carrying `exclude`;
  - a read without `excluded` produces neither;
  - the same for the re-review delta and the `diffSinceMerge` delta.
- **The conductor level:** use the `test/one-attempt.ts` fakes, as `conduct-continuation-diffs-the-base.test.ts` does. Assert on the git argv the `agent.diff` and `diffSinceMerge` ports send:
  - with a `StepsResolved` that records a `verify` block, the argv ends with the exclude tail for `e2e/tickets/<issue>.md`;
  - with no block, or one `RecordedVerifyBlock` refuses, there is no tail;
  - the fixer's `diffBetween` call never carries one.

The Done-when item *"a diff without that file's hunks, with the script and one other changed file"* means real git running the literal pathspec, and that is integration (0060 §1: the `git` binary). That half cannot be checked inside a pass. The argv assertion above, together with the helper's unit test, is the unit-level claim that stands in for it.

### ADR

0132 §7 lists `design`, `implement` and `build` (`doc/decisions/0132-a-ticket-is-accepted-by-a-script-written-from-it.md:76-91`). Add a `review` bullet after `implement` with the ticket's sentence. This repository edits a topic's ADR rather than appending a new file (CLAUDE.md, *"A decision that changes is an edit to its topic's ADR"*). A new bullet adds to §7 and contradicts none of it, so no superseding file is needed.
