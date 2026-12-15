# #1781: how to build it

## The renderer is already here. Read the ADR from `main`

- #1772 is in HEAD (`17821b73d`, *"a verdict draws its detail through output.ts and closes on a flush next:"*). `renderVerdict` (`apps/cli/src/verdict.ts:35-54`) already draws the detail with `under()` and closes on `renderNextColon(v.next)` (`:45`, `output.ts:173-175`). **Nothing in `verdict.ts` or `output.ts` changes.**
- The three amendments the ticket cites are **not** ancestors of HEAD. This worktree's `doc/decisions/0121-…md:162` still says only *"`next:` only where the refusal names a command"*. Read `git show main:doc/decisions/0121-the-cli-output-and-input-contract.md`. Lines 187-189 there say: *"a command the outcome names to run is the closing `next:`, flush left, never inside the detail's prose. A person is shown the ticket as `#n`, never its stream id"*.
- This change follows that ADR. No ADR is edited and no superseding file is needed.

## Everything happens in `apps/cli/src/ask.ts`, as a pure step after `decide`

Today `fromOutcome` (`verdict.ts:97-111`) copies the conductor's `ticketId` (`ticket-<project>-<n>`, from `ticketStream` at `packages/conductor/src/ask.ts:52`, `:132`). `renderVerdict` then shows it, because `const subject = v.subject ?? v.ticketId` (`verdict.ts:37`). The conductor's details also embed the stream id: `packages/conductor/src/ask.ts:73`, `:79`, `:142`, `:161`, `:170`, `:179`, `:187`.

Add one exported pure function in `ask.ts`. Call it something like `toldAsIssue(verb, options, answered): Answered`. Apply it to every `Answered` that `decide` returns, both the CLI's own refusals and the conductor's outcomes. It does what `approve.ts:260-270` already does for approve (*"The conductor's sentence names the stream id; the person knows it as `#n`"*):

- **Set `subject: '#' + options.issue`** and keep `ticketId` as it is. `verdictJson` (`verdict.ts:57-66`) never emits `subject`, so the `--json` document keeps `ticketId` with its stream-id value.
- **Rewrite the detail** with `detail.replaceAll(ticketId, '#n')` where `ticketId` is set. This does change the value of `--json`'s `detail`. That is allowed: 0121 defines `detail` as *"the sentence the text form prints"* (HEAD `0121…md:156-157`). The field and its type stay the same, and approve already ships the same rewrite.
- **Leave `packages/conductor/src/ask.ts` alone.** Its only callers are this file and the tests, but `apps/cli/unit/verbs-accept-refuse.test.ts:359`, `:380` pin its sentences. The ticket's "change only what this command passes" puts the change on the CLI side.

## Where each command moves

| Path | detail (after) | `next` |
|---|---|---|
| blank `ask` (`ask.ts:46`) | `the question is the whole of the hold` | `lingtai ask <project> --issue <n> "<question>"`, with the real project and issue filled in |
| blank `answer` (`ask.ts:47`) | `the answer is what every attempt is told` | `lingtai answer <project> --issue <n> "<choice>"`, filled in the same way |
| no project (`ask.ts:53`) | `no project named "<name>"` | `lingtai add <owner>/<repo>` |
| answer `not-a-question` (`conductor/src/ask.ts:179`) | the conductor's sentence cut before ` — use ` | `lingtai start-new-attempt <project> --issue <n> --into-body "<answer>"` |

**Filling in the real project and issue** follows `main`'s 0121 example at line 293: `next: lingtai answer lingtai --issue 609 "<choice>"`. The text stays a placeholder because this command never quotes a person's own words for a shell. The no-project refusal gets no `subject`: no ticket was reached.

**`not-a-question` is the trap.** The command sits in the conductor's prose, not in the CLI's. Match on `reason === 'not-a-question'` and cut the detail at `' — use '`. If the cut is not found, leave the detail whole and set no `next`. That way a later rewording of the conductor sentence degrades to today's output rather than producing a truncated sentence.

**Not touched:** the `NO_CONDUCTOR` note names `lingtai start, or lingtai run` (`conductor-note.ts:54-55`). It is a note and not the outcome. `main`'s 0121:189 puts a note after the verdict, and six commands share this one, so changing it belongs to another ticket.

## Tests: all unit, on fixed input

`decide` reads the project from `$HOME` (`readProjectEffect`, `ask.ts:51`) and takes the decide lock, so it is not unit-reachable. Test `toldAsIssue` plus `renderVerdict` directly in a new `apps/cli/unit/ask-verdict.test.ts`:

- **Colour off:** set `NO_COLOR=1` the way `verdict.test.ts:7-13` does. Assert the exact lines for each row of the table above. Assert the stream id never appears, that the last line is `next: …`, and that no line has leading spaces other than `under`'s two columns.
- **Colour on:** run the same input with colour on and check that `stripColour` (`output.ts:14`) of each line equals the plain line. That is the ticket's plain-mode Done-when.
- **Real conductor sentence:** feed `toldAsIssue` the actual `not-a-question` outcome from `answerHoldingEffect` on a memory store. Reuse the fixture from `verbs-accept-refuse.test.ts:368-380`. If the conductor rewords its sentence, this test goes red instead of the cut silently failing.
- **`--json` keeps its fields:** `verdictJson` of the result still has `ticketId: 'ticket-…'`, and has no `subject` or `note`.

Existing pins: `answer-cli.test.ts` mocks `ask.ts` wholesale (`:34-43`), so it pins nothing this changes. `apps/cli/integration/ask.test.ts` asserts only `toContain` of the question and of conductor phrases (`:92-93`, `:103`, `:130`), which the `#n` rewrite does not remove. It is integration (803 s) and can't be run inside this pass. The unit test on the real conductor sentence is the check that stands in for it.

`pnpm typecheck` and `HOME=/nonexistent pnpm test` settle it. No new `async` function and no `Effect.run*` are needed, so the ratchet does not move.
