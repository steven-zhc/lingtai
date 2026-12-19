---

# #1873 — design note

## Where it goes

There are two places, and the event schema is not one of them.

1. **`apps/cli/src/discuss.ts` `gatherEvidence`**: this already has the ids in hand as `const runIds = [...item.runs]` (`:283`). It already numbers them for the head commit with `index = request.attempt - 1` (`:291`). Return them on the evidence, as they are: `runs: runIds`. Do not build a second list. `index` and the new lines then come from one array and cannot disagree. Do not filter them by whether their stream was read. `streams[i]` can be `[]`, and the line is still written from the id (the ticket's Edges).
2. **`packages/conductor/src/discuss.ts`**:
   - Add `runs: readonly string[]` to `DiscussionEvidence` (`:143`), documented as "run ids in claim order; index + 1 is the attempt number the task page shows".
   - In `buildBrief` (`:262`), render one line per run under the `## The work item` header line (`:346`), as `attempt ${i + 1} = ${runId}`.
   - With no runs, render no line.
   - Leave the existing `· the question is about attempt N` sentence unchanged, including when `attempt` is null.

## Is `runs` the page's numbering?

Yes, by construction. Say this in a comment beside the new field; do not re-derive it.

- The page numbers attempts from `ticketState.claims` (`apps/board/src/lib/task.ts:2240`, and `:2916`: `new Map(state.claims.map((c, i) => [c.runId, i + 1]))`).
- The brief numbers from `item.runs`.
- Both are appended in the same `TicketClaimed` branch of `reduceTicket` (`packages/domain/src/ticket.ts:580` and `:591`). That branch adds a run to `claims` only when `claimShapeOf` says `'claim'`, which means a run id not seen before (`packages/domain/src/claims.ts:22-27`).
- A continuation of an unknown run returns early and appends to neither list (`ticket.ts:574-576`: *"A continuation of a run nobody claimed continues nothing and records nothing"*).

So a run that never started an attempt does not shift the number. That holds because the reducer never gives such a run a place, not because the brief filters anything out.

## Decision: in the brief only, not in `reading`, not on `DiscussionAsked`

`reading` is tempting because it already sits in the brief. But it is recorded on `DiscussionAsked` (`packages/conductor/src/discuss.ts:536-541`) and folded into the chat (`packages/domain/src/chat.ts:44`), where the page draws it as Lingtai's statement about what is readable (the doc comment at `discuss.ts:155-159`).

The attempt lines are prompt material, not a reading, so they belong in the evidence's new field and in `buildBrief`'s output. Nothing is appended for them, and the `DiscussionAsked` schema (`packages/domain/src/events.ts:2513`) is unchanged. That gives the ticket's replay edge for free: old discussions carry nothing new, and no upcast is needed.

Make the field **required**, not optional. `DiscussionEvidence` is built in memory and never decoded from the log, so a required field costs only the test fixtures that build one by hand. `tsc` lists each of them, and each gets `runs: []`, or the ids its case needs.

## Decision: one clause about the branch name

The #1852 answer read `agent/1852-attempt-1` as the attempt's number. Under the attempt lines, add one sentence stating that the run ids above are the attempt numbers and that a branch name's `attempt-N` is not.

This is one line, independent of the number of attempts. It cannot affect `LOG_LINES` or which log lines are kept, because the log is rendered separately at `:354`.

## The test

The test goes in `packages/conductor/unit/discuss.test.ts`, against `buildBrief`:

- **Two runs:** evidence with `runs: ['pass-a…', 'pass-b…']` and `attempt: 2`.
  - The brief contains `attempt 1 = pass-a…` before `attempt 2 = pass-b…`.
  - Both lines are inside `## The work item`, before `## The ticket`.
  - The header line still says `the question is about attempt 2`.
- **Null attempt:** a second case with `attempt: null` still lists the lines.
- **Assert exact lines, not a snapshot of the brief.** Any later edit to the brief's prose would turn a snapshot red.

`gatherEvidence` reads `eventStore`, so testing it directly belongs to the integration half (`packages/conductor/integration/discuss.test.ts`). That half takes 803 seconds and cannot run inside a pass. The unit-level claim that stands in for it is the reducer equality above, which `packages/domain/unit/ticket-transitions.test.ts` already covers for `claims` and `runs`. With that, `gatherEvidence` only has to pass `runIds` through unchanged, which a reviewer can check by reading it. Do not add an integration case to reach this.
