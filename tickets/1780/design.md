# #1780: how to build it

## Read 0121 from `main`

This worktree's HEAD does not contain `c274a4e4b` (`git merge-base --is-ancestor` fails), so read the ADR with `git show main:doc/decisions/0121-the-cli-output-and-input-contract.md`. The rule this ticket follows is on lines 186–190: *"a command the outcome names to run is the closing `next:`, flush left, never inside the detail's prose. A person is shown the ticket as `#n`, never its stream id."* This change follows the ADR, so the ADR needs no edit.

The renderer from #1772 has landed. `renderVerdict` (`apps/cli/src/verdict.ts:35-54`) already does three things this ticket needs:
- It draws `next` as the closing flush line (`:45`).
- It draws `subject` in place of `ticketId` on the verdict line (`:37`, `const subject = v.subject ?? v.ticketId`).
- `verdictJson` (`:57-66`) never emits `subject`.

So every fix here is in what `answer` hands the renderer. Leave `verdict.ts` and `output.ts` as they are.

## Decision 1: `#n` comes from `subject` plus a rewrite of the detail, at the CLI edge

`approve` already does this, at `apps/cli/src/approve.ts:261-271`:

> `// The conductor's sentence names the stream id; the person knows it as #n.`

It sets `subject: '#n'` and calls `detail.replaceAll(verdict.ticketId, subject)`. Do the same for `answer`.

Don't edit the sentences in the conductor. Many of `answer`'s refusals start with `${ticketId}`:
- `packages/conductor/src/ask.ts:142`, `:161`, `:170`, `:179`, `:187`
- `resolve-wait.ts:196`, `:263`, `:628`, `:653`

But `answerEffect` is also called by the board (`apps/board/src/app/actions.ts`), and `resolveWait` is called by every other wait verb. Changing those strings at the source would change other surfaces, and the ticket's Out of scope rules that out.

Keep `ticketId` in the verdict as the stream id. The `--json` document's `ticketId` field must keep its value.

## Decision 2: one pure pass, applied to `answer` only

Add one exported pure function in `apps/cli/src/ask.ts` — call it `forPerson(answered, { project, issue, picks })`. It does three things:

1. **Names the ticket `#n`.** Where `verdict.ticketId` is set, set `subject: '#${issue}'` and replace the stream id in `detail` with it. A verdict with no `ticketId` (`no-project`, `blank`, `bad-pick`) gets no subject, as in `approve`.
2. **Moves the conductor's command out of the prose for reason `not-a-question`.** The detail at `conductor/src/ask.ts:179` ends `— use lingtai start-new-attempt <project> --issue <n> --into-body <text> to answer its question`.
   - Cut the detail at the literal `' — use '`.
   - Set `next` to `` `lingtai start-new-attempt ${project} --issue ${issue} --into-body "<text>"` ``, filled in with the real values the person typed. 0121's own example does this: `next: lingtai answer lingtai --issue 609 "<choice>"`, line 326 on `main`.
   - If the marker is missing, leave the verdict unchanged and set no `next`.
3. **Leaves everything else unchanged.** Codes, reasons and `extra` stay as they are.

Call it in two places:
- At the end of `answerVerdict` (`ask.ts:74-76`), **not** inside `decide`. `decide` is shared with `ask`, and `ask` is out of scope even though it shares the file.
- On the non-null result of `answerQuestionsVerdict`, as an `Effect.map` around the generator at `answer-questions.ts:45`. Keep the `null` passing through, because `cli.ts:361` relies on it to fall back to the single-choice path.

The `answer` handler in `cli.ts:343-369` then needs no change.

## Decision 3: the refusals the CLI writes itself

- **No project (both paths).** Export one constructor from `ask.ts`, e.g. `noProject(project)`. It returns `refusal(1, 'no-project', \`no project named "${project}"\`, { next: 'lingtai add <owner>/<repo>' })`. Use it in two places:
  - `answer-questions.ts:49`
  - the `answer` branch of `ask.ts:53`

  Both paths then say the same thing because they run the same code, not because two strings happen to match. The `ask` branch of `:53` keeps its text today; `ask`'s own ticket changes it. That means a `verb === 'answer'` branch at `:53`, the same as the one at `:45-47`.
- **Blank answer** (`ask.ts:47`). The detail becomes `the answer is what every attempt is told`. `next` becomes `` `lingtai answer ${project} --issue ${issue} "<choice>"` `` with the real values. The `ask` side of the ternary stays as it is.
- **`not-offered`** (`answer-questions.ts:62`). Decision 1 handles it: the verdict already carries `ticketId`, so `forPerson` turns the sentence into `#n asked no questions to answer — nothing was resolved`. It names no command, so it gets no `next`.
- **`unscheduled`** (`answer-questions.ts:86-91`). `; run it again to schedule it` names a command in its prose. Drop that tail from the detail and set `next` to the same invocation: `lingtai answer ${project} --issue ${issue}` followed by one `--pick ${p}` for each pick given. `approve` uses the same pattern (`approve.ts:252`). The `extra.unscheduled` field stays.
- **`bad-pick`** (`:30`) is usage text, not a command to run next. Leave it alone.

Exit codes stay as they are: both `no-project` refusals already exit with 1, and blank still exits with 2.

## `--json`

The document keeps every field it has today and their types:
- `ticketId` is still the stream id.
- `detail`'s value changes, because it is the human sentence.
- `next` appears as a new key on the refusals above. `verdictJson` emits it at `verdict.ts:63`.

Adding a key is allowed under the ticket's rule (*"a JSON field may not"* change). Say this in the PR body so a reviewer doesn't read it as a changed field.

## Leading spaces and colour

`answer` writes no spaces and paints nothing itself. `_progress` is unused in both files (`ask.ts:35`, `answer-questions.ts:43`), and every line goes through `renderVerdict`. So that Done-when item is met as soon as the strings above stop carrying commands. Don't add `paint` calls for `#n`: the renderer already mutes the subject (`verdict.ts:42`), and `muted` is 0121 §2's colour for ids.

## Tests: all unit

No test pins the strings changing here. Searching `apps/cli/unit` and `apps/cli/integration` for `no project named`, `asked no questions`, `run lingtai add` and `<choice>` finds no `answer` assertion. `integration/ask.test.ts:107-110` asserts only exit codes, and those don't change. There is nothing to update, so add these as new tests in a unit file such as `apps/cli/unit/answer-verdict.test.ts`. Turn colour off the way `unit/verdict.test.ts:7-13` does, with `NO_COLOR=1` saved and restored.

- **Plain mode.** `renderVerdict(VERBS.answer.refused, noProject('p').verdict)` equals exactly `['✗ not answered (no-project)', '  no project named "p"', 'next: lingtai add <owner>/<repo>']`.
- **Blank answer.** Same check, with the filled-in `next: lingtai answer p --issue 5 "<choice>"`.
- **`#n`.** `forPerson` on `{ outcome: 'refused', reason: 'not-offered', ticketId: 'ticket-p-5', detail: 'ticket-p-5 asked no questions…' }`:
  - the rendered lines contain `#5` and no `ticket-p-5`;
  - `verdictJson` still has `ticketId: 'ticket-p-5'`.
- **`not-a-question`, against the real sentence.**
  1. Produce the refusal with `answerHoldingEffect` on `createMemoryEventStore()`, as `unit/verbs-accept-refuse.test.ts:73-74` does. Use a ticket held by a run.
  2. Pass the result through `fromOutcome` and then `forPerson`.
  3. Assert there is no `lingtai` in the detail, and that `next` is `lingtai start-new-attempt p --issue <n> --into-body "<text>"`.

  This test pins the `' — use '` coupling. If the conductor's sentence changes, it fails instead of quietly leaving the command in the prose.
- **`unscheduled`.** Build the verdict through the same code path. `next` repeats the picks, and the detail has no `run it again`.

The claim *"both paths refuse a missing project the same way"* is covered by the shared `noProject` constructor and the plain-mode test above. Running `answerQuestionsVerdict` end to end would mean reading `~/.lingtai` through `readProjectEffect`, which is the filesystem and therefore integration (0060 §1), so don't add that test here.

Finish with `pnpm typecheck` and `HOME=/nonexistent pnpm test`.
