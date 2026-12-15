# #1785: shape of the change

**This is the same change `lingtai close` already got in #1782. Copy it, and reuse its two helpers rather than writing a fourth copy.** `apps/cli/src/close.ts` and `apps/cli/unit/close-outcome.test.ts` are the template.

## The renderer is already in place. Do not touch it

#1772 has landed (`44bd72473 Merge branch 'agent/1772'`). `renderVerdict` in `apps/cli/src/verdict.ts:35` already does what this ticket needs:

- **The ticket name on the verdict line.** It draws `subject ?? ticketId` there (`verdict.ts:37`: `const subject = v.subject ?? v.ticketId`).
- **The details under the verdict line.** It indents them with `under()` (`verdict.ts:53`).
- **The closing `next:`.** It draws one only when `next` is set (`verdict.ts:45`, `renderNextColon`, which is `output.ts:180`).
- **`--json`.** `verdictJson` emits `ticketId` and never `subject` (`verdict.ts:60`).

So this command fixes itself entirely through the `Verdict` it builds. Two things are wrong today:

1. **The stream id shows on every outcome, not only at line 88.** `fromOutcome` sets `ticketId: outcome.ticketId` (`verdict.ts:105`). With no `subject` set, the verdict line falls back to `ticket-<project>-<n>`, on accepts as well as refusals. The conductor's own sentences also embed it:
   - `` `${ticketId} is ${item.lifecycle.status}, not blocked` `` (`packages/conductor/src/approve.ts:411`)
   - `` `${ticketId} is being decided by someone else right now …` `` (`approve.ts:381`)
   - `` `the answer is in the body; ${ticketId} is ${now.lifecycle.status} now — …` `` (`packages/conductor/src/edit-body.ts:139`)

   Leave those conductor files alone. The ticket says to change only what this command passes, and the conductor's sentences belong to the board too.
2. **The no-project refusal puts its command in the prose** (`start-new-attempt.ts:73`).

## Where it goes: `apps/cli/src/start-new-attempt.ts` only

- **Line 73: the no-project refusal.** Replace it with `noProject(options.project)` from `./close.ts`. Its detail is `no project named "x"` with `next: 'lingtai add <owner>/<repo>'` (`close.ts:42-44`). Identical copies exist at `approve.ts:184` and `ask.ts:73` (`noProjectRefusal`). Import one of them; do not add another. It stays outside the `#n` wrapping below: there is no ticket to name when the project does not exist, and `close.ts:73` returns it the same way before `asIssue` is reached.
- **Line 121: every outcome that names the ticket.** Apply `asIssue(…, options.issue)` (`close.ts:47`) to the result of `append`, so it is `const answered = asIssue(yield* append, options.issue)`. The helper is documented as *"The conductor's sentences name the stream id; the person knows the ticket as `#n`"*. It sets `subject: '#n'` and runs `detail.replaceAll(ticketId, '#n')`. Applying it once, here, covers all three paths:
  - the CLI's own `not-blocked` refusal (line 85);
  - `editBodyAndRequeue`'s outcome (line 102);
  - `requeue`'s outcome (line 119).

  It also runs before `withConductorNote`, which adds a `note` and never a ticket id.
- **Line 88: the CLI's `not-blocked` refusal.** Keep the sentence built from `ticketId`, and keep `{ ticketId }` in `rest` so `--json` still carries it. `asIssue` turns the text into `#n is claimed, not blocked — nothing was written`. Hard-coding `#${options.issue}` there instead would work too, but it gives two ways to say one thing in one function.

One more refusal exists and needs no `next:`. `requeue` has `asking-question` (*"answer it first"*, `approve.ts:431`). It does name a step without spelling out a command, but it is gated on `options.onQuestion === 'refuse'`, and this command never passes `onQuestion` (`start-new-attempt.ts:111-118`; `unit/verbs-accept-refuse.test.ts:105`, *"{ by, note }, no onQuestion"*). It cannot reach this command's output, so don't invent a `next:` for it. No other outcome of this command names a command.

## `--json`

Every field and type stays the same:

- `ticketId` is still `ticket-<project>-<n>`, because `asIssue` spreads the verdict and `subject` is not emitted.
- `detail` changes its *value* (the stream id becomes `#n`), still as a string. `ask` already does this, and `ask.ts:36-39` states the rule: *"`--json` keeps `ticketId`, which `verdictJson` emits and `subject` is not part of."* That is the human line changing, not a field.
- The no-project document gains `next` and loses the `— run lingtai add …` tail from `detail`. `approve` (`a4ae55998`) and `close` did the same.

## Indentation and colour

The file already writes no leading spaces or colour of its own; everything goes through `renderVerdict` → `under`/`symbol`/`paint`. Check this box by reading the diff, not by adding code.

## Tests

- **New unit file:** `apps/cli/unit/start-new-attempt-outcome.test.ts`, modelled on `close-outcome.test.ts`. Set `NO_COLOR=1` in `beforeEach` and restore it after. Drive `startNewAttemptVerdict` with the `deps` it already takes (`readProject`, `store`, `requeue`, `editBodyAndRequeue`, `conductorNote`), all in memory. Then assert `renderVerdict(VERBS['start-new-attempt'][…], verdict)` line for line, and `text === stripColour(text)`. Cover:
  1. **No project.** `readProject: () => Effect.succeed(null)` gives `✗ new attempt not queued (no-project)`, then `under(['no project named "x"'])`, then `next: lingtai add <owner>/<repo>`.
  2. **`--into-body` on a ticket that is not blocked.** Use a memory store holding a claimed ticket. The verdict line ends in `#n`, the detail reads `#n is claimed, not blocked — nothing was written`, and no line contains `ticket-`. `verdictJson(...).ticketId` is still the stream id.
  3. **A conductor refusal.** Stub `requeue` to return `{ ok: false, ticketId: 'ticket-p-5', reason: 'not-blocked', detail: 'ticket-p-5 is running, not blocked' }`. Check that it is rendered with `#5`.
  4. **An accept.** The verdict line is `✓ new attempt queued #n`. The stub in `conductor-note.test.ts:58` is the pattern.
- **Existing tests.** `conductor-note.test.ts` and `start-new-attempt-into-body.test.ts` assert with `toContain` on the detail and the note. They should stay green; if one doesn't, update it, don't delete it.
- **`apps/cli/integration/start-new-attempt.test.ts:162`** asserts `toContain(wi(RUNNING))`, the stream id (`wi = (n) => ticketStream(PROJECT, n)`, line 37). That pins exactly what this ticket removes. Change it to `` toContain(`#${RUNNING}`) `` and keep `toContain('claimed')`. Line 195's `'no project named'` still holds. This file is in the integration half, which takes 803 seconds and cannot run inside the pass. Unit cases 2–3 above make the same claim (*refused, names the state, says `#n` and not the stream id*), and the integration file is checked after the merge.

## Done-when check

`pnpm typecheck` and `HOME=/nonexistent pnpm test`. Every case above runs in memory with no `$HOME`, lock file or GitHub.
