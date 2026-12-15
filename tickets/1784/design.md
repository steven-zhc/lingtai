# #1784: redo-step's verdict, shape

**Where it goes.** All changes go in `apps/cli/src/redo-step.ts`, plus one new unit test file, `apps/cli/unit/redo-step-verdict.test.ts`. The blocker #1772 has landed (`17821b73d`, merged at `44bd72473`). `renderVerdict` (`apps/cli/src/verdict.ts:35`) already does the layout: it puts the `subject` after the verb (`:37`, `:42`), indents the detail through `under` (`:53`), and closes on `renderNextColon` (`:45`). That leaves this ticket three values to fill in on the `Verdict` it returns: `subject`, `detail` and `next`. Do not touch `verdict.ts`, `output.ts` or `packages/conductor/src/resolve-wait.ts`. `resolve-wait.ts` is shared with `fix-refusal`, `start-new-attempt` and the board.

## Use the same rewrite close and ask already use

Two sibling tickets from the same audit have already landed this exact rewrite:

- `asIssue` in `apps/cli/src/close.ts:47`: *"The conductor's sentences name the stream id; the person knows the ticket as `#n`."*
- `toldAsIssue` in `apps/cli/src/ask.ts:41`.

Both set `subject: '#n'` and run `detail.replaceAll(verdict.ticketId, '#n')`. They leave `ticketId` alone, so `--json` still carries the stream id (`verdict.ts:60`).

Write a small exported pure function in `redo-step.ts` and apply it once to the result of `append`, before `withConductorNote`. That is the order `ask.ts:106` uses. Its signature:

```ts
asRedoIssue(options: { project; issue; ifHead? }, answered: Answered): Answered
```

It calls close's `asIssue` and then makes the two `next:` changes below. Do not write a third copy of the `replaceAll`. `answer-questions.ts:15` already imports helpers from `ask.ts`, so importing from `close.ts` follows existing practice.

This one call covers every path that names the stream:

- the two `not-waiting` refusals (`redo-step.ts:46`, `:49`, the cited evidence);
- resolve-wait's `busy` refusal (`resolve-wait.ts:196`, `` `${ticketId} is being decided by someone else…` ``);
- the accepted verdict (`:74`), which becomes `✓ step queued to run again #n` with its detail under it.

The `not-waiting` sentences can stay written with `${ticketId}`, because the rewrite replaces it. Keep `{ ticketId }` on them so the JSON field stays.

## Where a command sits in prose today: the decision that isn't in the ticket

The audit cited only `:46` and `:49`. But the ticket's Want is *every command the outcome names*, and two other sentences on this command's paths name one.

1. **`unscheduled`** (`redo-step.ts:68`): *"…; run it again to schedule it"*.
   - Cut that clause from the detail.
   - Set `next` to `lingtai redo-step <project> --issue <n>`, plus ` --if-head <sha>` when `options.ifHead` was given.
   - Running it again is valid: `:41` says *"An approved redo is retried: its continuation may never have been scheduled"*, and `:42–44` accept `approved` + `RedoStep`.
   - The `extra.unscheduled` field stays as it is (`:69`).

2. **`no-rerun-head`** (`resolve-wait.ts:414`, `:425`: *"… Requeue for a fresh attempt."*) and the ref-mismatch **`stale`** (`resolve-wait.ts:454`: *"… Restore that ref to the saved head or requeue for a fresh attempt."*).
   - `requeue` is a retired verb: `apps/cli/unit/retired-verbs.test.ts:13` maps `['requeue', 'start-new-attempt']`.
   - So cut the requeue clause in the CLI, the way `toldAsIssue` cuts at `USE_MARK` (`ask.ts:47–52`). Set `next` to `lingtai start-new-attempt <project> --issue <n>`, the base form `wait-command.ts:54` prints.
   - Remove ` Requeue for a fresh attempt.` and ` or requeue for a fresh attempt.`, then end the remaining sentence with a full stop.
   - Match on `reason` plus the literal suffix. Where the suffix is not found, leave the detail and `next` untouched, as `ask.ts:49` does. A changed conductor sentence then degrades to today's text and does not cut mid-word.
   - The SHA `stale` (`resolve-wait.ts:437`, *"Reload this wait before rerunning."*) names no command and stays as it is.

Leave `no-project` and `no-github-app` (`redo-step.ts:25`, `:33`) without a `next:`. `verdict.ts:3` says *"`next:` only where that sentence already named a command"*, and neither sentence names one. Close and approve add `lingtai add` because their old sentence said *"run lingtai add … first"* (see the `cbe5e8135` diff), and redo-step's sentence never did.

## --json

`ticketId`, `reason`, `outcome` and `extra.unscheduled` keep their names, types and values. `detail` is still a string; its words change, as they did in the siblings. `next` shows up as a new optional key (`verdict.ts:63`). That adds a field and removes none.

## Tests

No existing test pins redo-step's strings. A grep finds only `migrated.test.ts:31`, `:77`, `help.test.ts:28` and `retired-verbs.test.ts:12`, and none of them is about output. So there is nothing to update, only `redo-step-verdict.test.ts` to add, modelled on `apps/cli/unit/close-outcome.test.ts`:

- Set `NO_COLOR=1` in `beforeEach` and restore it after.
- Also pin `TERM`, which is what `9bc8dbe53` had to add for ask.
- Assert whole `renderVerdict(VERBS['redo-step'].refused | .accepted, …)` arrays built with `under([...])`, never hand-written spaces.
- Assert `text === stripColour(text)`.

Run `asRedoIssue` on fixed `Answered` values built with `refusal(...)` and `fromOutcome(...)`, using a `ticket-p-5` id:

- `not-waiting` → `✗ step not queued (not-waiting) #5`, detail `#5 is not waiting on a step to redo`, JSON `ticketId` still `ticket-p-5`;
- `busy`, from conductor text copied from `resolve-wait.ts:196`;
- `unscheduled`, with and without `ifHead`;
- `no-rerun-head` and ref-`stale`, from text copied from `resolve-wait.ts:414` and `:454`;
- one sentence with an unknown suffix, left as it is;
- accepted → `✓ step queued to run again #5`.

`redoStepVerdict` reads the project store before anything else (`:23`), so these tests don't call it. The pure function stands in for it, and that is a unit-level claim. Nothing here needs `pnpm test:integration`.

Behaviour, exit codes (`code` passes through unchanged) and the refusal conditions at `:45–50` stay as they are. That includes the duplicated check: it is logic, and this ticket is layout only.
