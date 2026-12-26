The change starts in `blockOf` (`packages/domain/src/implement-outcome.ts:71`) and runs through to the redo paragraph (`packages/actions/src/action.ts:1951`). Below are four decisions the ticket does not make, and three traps it does not mention.

### 1. The parse says why it refused a block, and the redo brief is chosen from a field, not from the wording of `why`

- **Today.** `parseImplementOutcome` returns `{ declared, form } | null` (`implement-outcome.ts:133`). Each candidate keeps `declared: Declared | null` (`:120-124`).
- **The change.** Give a candidate a reason when it is refused, and make the return three-way: read, refused with a reason, or nothing found. Nothing found stays `null`, so a message with no block is untouched. Pick the reason like this:
  - **The last candidate was refused:** its own reason.
  - **An earlier candidate was refused and the last one parsed:** the earlier one's reason. The rule at `:176` still voids the message.
  - **Every candidate parsed but they differ:** "the outcome blocks disagree".
  - **An unclosed fence** (`:140-142`, `:157-158`): "the outcome block was not closed".
- **`DecideInput` (`:181`)** gains an optional `refused?: string`. `decideImplementOutcome` only reads it in the `d === null` branch (`:204`), where it returns `why: \`the outcome block did not parse: ${refused}\``. The `endedAbnormally` call at `conduct.ts:6245` passes nothing and is unchanged.
- **The stored `AgentFailed` (`:19-24`)** gains an optional `refused` beside `said`, so the redo can name the fault without parsing `why` back out of a sentence. That schema is a lenient `z.object`, under the comment *"nothing on the log may become unreadable"*. Old rows without the field still read, and nothing is migrated.
- **The tail.** Both call sites attach the quoted tail only when the read is `null`: `conduct.ts:6326` (`read === null`) and `:6705` (`readFix === null`). Change both conditions to "nothing was read *or* the block was refused". The brief must quote the tail in both cases.

### 2. Nothing the agent wrote goes into `why` verbatim

The ticket names this trap, but it is sharper than it reads:

- **Why it matters.** `why` becomes the `detail` of the wait (`attempt-next.ts:412`). `wallOf` (`conduct.ts:467-470`) runs `classify` over that detail, and an account-limit match locks the account rather than redoing (`respond.ts:610`).
- **What is agent-controlled.**
  - zod's `unrecognized_keys` issue lists the key names the agent wrote.
  - `JSON.parse`'s message quotes part of the input, e.g. `Unexpected token 'Y', "You've hit"... is not valid JSON`.
  - So an unknown key, or bad JSON, could carry `You've hit your usage limit`.
- **Existing test.** `packages/domain/unit/implement-outcome.test.ts:341` already pins this: *"an AgentFailed wait never carries the agent's prose in its detail"*.
- **Decision.** Build the sentence ourselves from zod's `issues`, using each issue's `code` and `path`:
  - `unknown key \`disputed\``
  - `\`findings\` is required`
  - `\`findings[0].index\` is not a number`
- **Key names.** Print a key name only if it looks like an identifier (`/^[A-Za-z_][\w-]{0,40}$/`). Otherwise write "an unknown key". Every account-limit pattern in `packages/domain/src/failure/classify.ts:162-185` needs spaces or an apostrophe, so an identifier cannot match one.
- **Invalid JSON.** Keep the parser's kind and its position, and drop its quoted excerpt.
- **Tests.**
  - Put them beside the `:341` case.
  - Feed a block whose unknown key is `"You've hit your usage limit"`, and one whose broken JSON starts with that sentence.
  - Assert that `classify({ platform: 'runtime', text: why })` is not `account-limit` for either.
  - Also assert this for the two blocks quoted in the ticket.

### 3. The redo paragraph has a second form, and `REDO_PARAGRAPH` must match both

- **New field.** `RedoNote` (`action.ts:565-580`) gains `refused?: string`.
- **The new form.** When `refused` is set, `redoParagraph` (`:1951-1967`) keeps the quoted tail. It replaces *"No outcome could be read from it…"* and the `Implemented` example with something like: *"An outcome block was found in it and refused: <refused>. End your next message with the block exactly as the brief below shows it, and nothing after it."*
- **No example block in the new form.** The fix brief already shows the `Disputed` shape (`fix.ts:633`). The implement brief and the conflict brief each show their own, so whichever brief comes next carries the right shape.
- **The trap.** `withRedoParagraph` (`:1958`) finds the old paragraph in a recorded prompt with the regex `REDO_PARAGRAPH` (`:1921`) and replaces it. That regex spells out the `No outcome could be read … {"outcome": "Implemented"}` tail literally.
  - If the new form does not match, a redo of a redo stacks two paragraphs.
  - Add the new form as another alternative, and keep the old one so briefs that are already stored are still stripped.
  - `packages/actions/unit/with-redo-paragraph.test.ts:52` covers this today, so add the refused form there too: one redo of a refused redo, which must contain exactly one paragraph.

### 4. Every place that sets `unread` on a redo also sets `refused`

- **Rule redo.** `run-attempt.ts:3284-3287` reads `outcome.said` and passes it on through `:3301` and then `:2079`. Read `outcome.refused` the same way.
- **Account rerun.** `run-attempt.ts:2942` (`accountRerun.unread`) gets the same treatment.
- **A stop during the wait.** The continuation is rebuilt from the log: `pendingRedoOf` (`packages/domain/src/attempt.ts:958`) gives `said`, and `conduct.ts:1809` and `:7133` pass it into the note.
  - There the `why` becomes *"the conductor stopped while it waited to be redone"* (`conduct.ts:1807`), so without the refusal reason the brief says nothing about the block.
  - Decision: add an optional `refused` to `StepRedone` (`packages/domain/src/events.ts:1943`), beside `unread` at `:1953`. Write it in `emitStepRedone` (`run-attempt.ts:2011`), return it from `pendingRedoOf`, and carry it through.
  - An old row has no field and gets today's paragraph.
- **The operator's `lingtai redo-step`** (the 15:52 run). I did not trace which note that path builds. Before writing, find every place that builds a `RedoNote` with `unread`: run `grep -n "unread" packages/conductor/src/{run-attempt,conduct}.ts`. Every one of them takes `refused` from the same source.

### What is not changed

- `Block` (`implement-outcome.ts:58-69`) stays as it is.
- `looksLikeOutcome` (`:99`) stays as it is; it is why both of #1961's blocks were found at all.
- The `index`-out-of-range refusals (`:215-222`) are untouched.

### Checking it

Everything above is unit-level:
- **`packages/domain/unit/implement-outcome.test.ts`:** the parse and decide cases, the `classify` assertions, and no block still giving *"the final message declared no outcome"*.
- **`packages/actions/unit/agent-action.test.ts`:** next to `:2844`, the `refused` paragraph has no `"outcome": "Implemented"` in it.
- **`packages/actions/unit/with-redo-paragraph.test.ts`:** the regex cases.

The call sites in `conduct.ts` are only reached by integration tests. The unit claim that stands in for them is that `decideImplementOutcome` returns `AgentFailed` with `refused` set and `said` absent. The tail is added by `withUnreadTail` at the call site, not by the decision.

### For the PR: why round 5 at 14:10:35 was not redone by rule

The answer is in run `pass-32da1c70-…`'s events:
1. **Redos already spent?** Count the `StepRedone` rows with `step: "implement"` and no `blocked`/`landing` before 14:10:35. `run-attempt.ts:1991` sets `stepRedosSpent = redo.retry`, and `redoAgentFailed` returns `null` once that reaches 3 (`respond.ts:581`, `:620`).
2. **If fewer than 3,** read the step's ending on the log for round 5: is its `reason._tag` `AgentCrashed` with `cause: "crash"`?
   - `run-attempt.ts:3276` redoes only `design`, `implement` and `review`.
   - It also requires `decided.yields === 'commit'` and a `Completed` result (`:3280-3283`).
   - A fix round's ending arriving under another step name or result tag would skip the redo.
3. **Write down whichever the events show.** Changing it is a separate ticket.
