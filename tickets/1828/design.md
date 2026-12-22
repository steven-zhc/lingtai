# Design: #1828 — seeds named in the design are the implementer's to change

## The non-obvious decision: no new event. The list is read from the design's `StepEnded`

The attempt's stream already holds the note exactly as `design` committed it. When the `file:` action keeps the note, it returns the whole document beside the locator. This is `packages/actions/src/file-action.ts:283-285`: *"**Both, off one result** … the document is returned beside the path rather than left to the entry that drafted it"*. `designResultOf` copies it onto the step's outcome as `Drafted.design.document` (`packages/conductor/src/step-outcome.ts:257-263`). `run-attempt.ts:2703-2706` then appends that outcome as `StepEnded { runId, outcome }`. I found no clipping on that path.

So "record the list on the attempt's stream" needs no new event and no new field. It is a pure reader over events, written the way `declinedReasonIn` already is (`packages/domain/src/events.ts:1609`; it is called from `conduct.ts:5218` on `store.read(runId)`):

- **`designedSeedsIn(events)`** takes the **last** `StepEnded` whose `outcome.step === 'design'` and has a `Drafted` design (use `designOf`, `packages/domain/src/action.ts:530`). It returns the `seeds:` list from that document's frontmatter, or `[]`.
- **"The latest one wins" holds without extra work.** A `design` continued by a person's answer appends a new `StepEnded`. A `design` visit that only asked has no `Drafted` result, so the earlier list stands until a later visit drafts again.
- **Worktree edits change nothing.** Editing `design.md` in the worktree appends no `StepEnded`, so the list cannot move. This is the ticket's `Watch out`.
- **Old attempts read empty with no upcast.** An attempt begun before this change has a design document with no frontmatter, so its list is `[]`.
- **Where it lives:** put it in `packages/conductor/src/`, not in `domain`. `domain` depends on `zod` only (`packages/domain/package.json:21`), while `conductor` already has `yaml` (`packages/conductor/package.json:79`).
- **Fence convention:** reuse `packages/verify/src/seeds.ts:50`'s `FRONTMATTER` regex: `---` on the first line, and a second `---` closes it.
- **Bad input reads as no list.** Unparseable YAML, a missing `seeds` key, or a value that is not an array reads `[]`. Non-string entries are dropped.
- **Unit test:** pin the claim that the document on `StepEnded` survives intact with a test that builds a `StepEnded` from a `file:` result and reads the list back. Nothing else checks it before the merge.

ADR 0108 §21 / 0132 §7 say only *"recorded on the attempt's stream"*. Reading it from the `StepEnded` that already carries the committed note satisfies that, so no superseding ADR is needed.

## Where each piece goes

**1. The check: `packages/domain/src/implement-outcome.ts:333`**
- Add a fourth parameter, `named: readonly string[]`, to `casesCheckOf`.
- Keep the two `Touched` checks (cases file, then `cases.steps.json`) first and leave them untouched. The list never reaches them.
- In the seed `find`, skip a path `p` when, for some valid name `n`, `p === dir + '/' + n` or `p.startsWith(dir + '/' + n + '/')`. When `dir === ''` (seeds root `.`), the prefix is just `n`.
  - Comparing whole segments gives the `-old` sibling and the shared `lib/` edges for free (#1701).
- **A name must be exactly one plain segment.**
  - Not empty, not `.` or `..`, and no `/` or `\`.
  - Without this, `seeds: [.]` normalises to `<dir>/` and would pass every seed, which breaks the ticket's *"a wrong name passes nothing real"*.
  - An invalid name is still recorded as written. It just matches nothing.
- Add `named` to the `SeedTouched` variant (`:259`) so `withCasesCheck` (`:360`) can name the list.
  - With a list: *"…the seeds this ticket's design names are `pr-history`, `ticket`; any other is not the implementer's to edit…"*.
  - With no list: keep today's sentence.
- The only other caller is `packages/domain/unit/implement-outcome-cases.test.ts`. Its existing cases pass `[]`. Add these cases there:
  - a listed path
  - an unlisted path
  - `<name>-old/x`
  - a file directly under the seeds root
  - the cases file and `cases.steps.json`, both while a list is given
  - `.` / `..` / `a/b` as names
  - seeds root `.` with a list

**2. The caller: `conduct.ts:2628` `acceptanceCasesCheck`**
- It already reads `store.read(runId)` at `:2638`. Run `designedSeedsIn` over that same `read.success` and pass the result to `casesCheckOf` at `:2648`.
- **Do not memoise the list** the way `attemptVerifyOf` caches into `attemptVerify` (`:2608-2617`). A `design` continued later in the same pass must be read fresh, and the stream is already being read at that point anyway.

**3. The design prompt: `packages/actions/src/agent-action.ts:1561` `designText`**
- Pass `verify.seeds` in, either as a new optional argument or on the deps the conductor builds near `conduct.ts:5232`. Its source is `attemptVerifyOf`'s `seeds` (`conduct.ts:2616`, default `DEFAULT_SEEDS`).
- With no verify block (`attemptVerifyOf` → `null`), add nothing to the prompt.
- **This prompt has a conflict to resolve.** It says *"If this is one of those, reply with nothing at all"*, and an empty document is not kept (`file-action.ts:251-262`). So a seed ticket whose shape is obvious would record no list.
- The added paragraph must therefore say three things:
  - When the ticket changes or adds a directory under `<seeds>`, the note opens with a frontmatter block `---\nseeds: [<dir>, …]\n---`, using bare directory names.
  - That such a note is never empty: the frontmatter alone is a complete answer.
  - That otherwise there is no such block.
- A frontmatter-only document is non-empty, so `file:` commits it and the implementer is handed it as its design. That is harmless.

**4. The review prompt: `agent-action.ts:797-807`**
- That block already explains the excluded cases. Add a sentence beside it:
  - With a non-empty list: *"The design named these seeds as this ticket's to change: … A change under `<seeds>` the ticket does not call for is a blocking finding."*
  - With an empty list: say that any seed change in the diff is one the design did not name.
- Deliver the list through the reviewer's deps, built at `conduct.ts:5232-5240`, the same way `reviewExclusion` reaches `diff`.
  - A small `designedSeeds: () => Effect<{ dir: string; named: readonly string[] } | null>` on the agent deps serves both the design prompt (`dir`) and review (`named`).
  - Write it as an Effect over the store read, per 0101 §6. Do not add an `async` function: `effect-ratchet.baseline.json` must not move.
- `reviewExclusion` (`conduct.ts:2665`) stays as it is. Seed paths are already in the diff.

## Edges the ticket leaves to the design

- **The store read fails at `acceptanceCasesCheck`:** this is already `Unreadable` at `:2639`, which closes before the list matters.
- **Redo, fix round, `start-new-attempt`:**
  - A redo or a fix round reads the same stream, so it gets the same list.
  - A new attempt has its own stream: no list until its own `design` drafts.
  - `recordedOr` replays a recorded design or review prompt on redo, which is fine because the list it saw is still the latest.
- **Two attempts at once:** each one reads `store.read(runId)` for its own `runId`.
- **The `acceptance:` action yields `design` at `implement`:** keying on `outcome.step === 'design'`, together with `designOf` skipping `acceptance` (`action.ts:532`), keeps the cases agent's `Drafted` out of the list.

## Verification

Everything here is unit-level: the pure reader, `casesCheckOf`/`withCasesCheck`, and both prompt texts in `packages/actions/unit`. `pnpm typecheck` and `pnpm test` cover it. Nothing in this shape depends on `pnpm test:integration`.

Whether it works on a real attempt is settled by #1823's rerun. On that stream, check two things:
- The design `StepEnded`'s `outcome.actions[*].result.design.document` opens with the `seeds:` line.
- The implement `StepEnded` is not `AgentFailed` with a `the commits change the seed` reason.
