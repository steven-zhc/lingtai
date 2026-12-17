# Design: #1826 — a `tooling` line is filed and the attempt goes on

## Where it goes

| Part | Today | Change |
|---|---|---|
| Judge answer | `readLines` (`packages/conductor/src/judge-agent.ts:540-565`) checks only `line`, `cause`, `why`. `ACCEPTANCE_RED_ROW` (`:174`) and `LINE_CAUSE_MEANS.tooling` (`:251`) ask for evidence in prose. Nothing checks that the evidence is there. | A `tooling` entry carries a structured `tooling` object. `linesIn` checks it against the material the judge was shown. |
| Router | `linesReply` (`packages/conductor/src/proposed-route.ts:292`): *"a `tooling` line anywhere goes to a person … until the ticket that files them lands"* | `tooling` lines are filed first. Routing then looks only at the lines that are not blocked. |
| Filing | No search. `TicketStore.propose` (`ticket-store.ts:127-147`) is keyed, but its `carrying` reads `listIssuesSince(since − 1h)` and matches open and closed tickets alike (`:184-190`). | A new `tooling-filing.ts` beside `base-fix.ts`: search open tickets, then comment or `propose`. |
| Record | `StepStarted.lineRound` (`events.ts:1453-1460`) and `Selected.lines` (`routing.ts:104-106`) hold `{line, cause, why}` only. | A new event on the attempt's stream, one per blocked line. |
| `build` | `verify-action.ts:236-241`'s `landed` turns red into `passed` only for `brief` with no rounds left. | Verify reads the attempt's blocked lines. A red whose failing sentences are all blocked is `passed` with an `acceptance` record. |
| PR body | `acceptanceSection` (`packages/domain/src/pr-description.ts:75-97`) lists `AcceptanceNotPassed.useCases`. | A blocked use case is listed with its ticket or as *a Lingtai issue*. |

## Decisions the ticket leaves to the design

**1. "Evidence" is checked by machine.** A `tooling` entry is:

```
{ line, cause: 'tooling', why,
  tooling: { part: 'seed' | 'translation' | 'runner', quote, read, expected } }
```

`linesIn`/`readLines` gets the `AcceptanceMaterial` lines (`attempt-steps.ts:380-397`), not just their numbers. The entry is unreadable (`{ unreadable: { kind: 'lines', fault } }`, the existing second-ask path, #1674) when:
- any field is empty;
- `quote` does not appear, after collapsing whitespace, in that line's `message`, `seedLog` or `translation`;
- `part: 'seed'` is given and the line has no `seedLog`.

This is how the *Watch out* row ("never accepted on the judge's say-so") becomes a check and not a prompt instruction.

Also update:
- `linesJudgeJsonSchemaFor` (`packages/domain/src/answer-schemas.ts:88`);
- the `cause` enum on `routing.ts:106` and `events.ts:1458`. These are optional additive fields: old rows must still parse (0118 §1).

**2. "Same failure" is a key, held as a body marker.** The key is a hash of `part` plus the whitespace-collapsed `quote`. It goes in the body as `keyMarker(key)` (`ticket-store.ts:150`), the same marker `propose` already writes.

The search is a new `TicketStore` verb, `findOpen(kind, key)`, because `propose`'s own lookup would also return a closed ticket. It is a read, so the port retries it (0108 §24 *"Only what is safe to repeat is retried: a read"*).
- **GitHub:** list open issues carrying the kind label, then read bodies for the marker. `TicketListing` (`discover.ts:48-72`) has no body.
- **`db`:** its own query.

On no match, call `propose({ key, since: now, kind, labels: ['lingtai:hold'], … })`, as `proposeBaseFix` does (`base-fix.ts:93-108`), so `propose`'s duplicate-withdrawal handles a race. Accepted cost: a quote that carries a varying value (an id, a timestamp) produces a new ticket each time. The ticket already accepts duplicates.

**3. The new ticket's fields.**
- **Kind:** `bug` when `kindsOf(recipe)` includes it, else `kindsOf(recipe)[0]`, matching `base-fix.ts:106`.
- **Assignee:** `assigneeTakenFor(recipe)` (`packages/recipe/src/settings.ts:527`). Today neither `ProposedTicket` (`ticket-store.ts:97-111`) nor `Tickets.createIssue` (`:83`) can carry an assignee. Add an optional `assignees` to both. `proposeBaseFix` passes none and is unchanged.
- **Body:** the house four-row table, then:
  - the sentence;
  - its translation;
  - `part`, `quote`, `read` and `expected`;
  - the attempt's ticket number.

  Write it as `baseFixBody` does (`base-fix.ts:28-65`).
- **Comment on a match:** the same evidence and the attempt's ticket number.

**4. A blocked line is matched by its sentence, not its line number.** A cases round can move lines, so the next `build` matches a red use case's failing step by its exact sentence (`translationFor`'s rule, `judge-agent.ts:490-505`: *"the sentence itself that is compared, exactly"*).

If the cases agent rewrites a blocked sentence, it is a new sentence and runs as one: red again means judged again. The record keeps `line` too, for the PR and for the undecided rerun later.

**5. The record.** Add a new event, `AcceptanceLineBlocked`, on the attempt's stream. One per line:

| Field | Value |
|---|---|
| `sentence` | the failing step's sentence |
| `line` | its line number in the cases file |
| `useCase` | the use case it failed in |
| `environment` | the `verify.environments` name |
| `part`, `quote`, `read`, `expected` | the judge's evidence |
| `filed` | `{ ticket, url, opened: boolean }` or `{ lingtaiIssue: true }` |

Order of work: file (an external effect), then append, then route. If the process dies between the two, the redo searches again and finds the ticket by its marker. The cost is one repeated comment. That is accepted: 0108 §24 does not retry a comment, but this is a new call after a restart, not a retry.

A new attempt (`restart`) starts with an empty blocked set. Its own red files again, which ends as a comment on the open ticket.

**6. Is the project Lingtai?** No such notion exists in the code today; a search for one found nothing. Add one constant, Lingtai's repository full name, compared case-insensitively against the project's GitHub `owner/repo`. A project whose tickets are not GitHub issues is not Lingtai.

When the project is not Lingtai and `part` is `translation` or `runner`:
- call neither `findOpen` nor `propose`;
- record `filed: { lingtaiIssue: true }`;
- the line still counts as blocked.

A `seed` is always the project's.

**7. How the router routes `acceptance-red`.**
- File every `tooling` line first. If a filing still fails after the port's retries, that line is not recorded, and the arrival goes to `hand-to-person` with every line's evidence, as `linesReply` does today. Lines already filed stay recorded, because their tickets exist.
- If there are `code` or `cases` lines, call `fix-lines` and leave the `tooling` lines out of `visitsOfLines`' briefs (`run-attempt.ts:2431`, `:3287`). That round's `build` passes them as blocked.
- If every line is `tooling`, return a new candidate that advances to `review`. It must appear in `respond.ts:732`'s `AcceptanceRed` cell so the offer contains it. That cell is exhaustive, so `tsc` holds it.

   Advancing is only safe if every other `build` action ran. Whether a refusing `verify` stops the actions after it is settled by the `build` visit's `StepEnded`: does its `actions` list hold the `run:` checks written after `verify`?
   - If it does, advance.
   - If it does not, the candidate is `RerunStep build`. Verify then passes the blocked lines and the rest of `build` runs.

   Check this before choosing. Do not assume it.
- `flaky` lines in a mixed answer keep today's rule.

**8. The PR body and the task page read the same record.**
- Widen `AcceptanceNotPassed.why` (`packages/domain/src/action.ts:40`) with `blocked`, and give each `useCases[]` row an optional `blockedBy: { ticket } | { lingtaiIssue: true }`.
- Verify writes this record when it passes blocked lines, so `acceptanceNotPassedOf` (`action.ts:599`) and `acceptanceSection` work without a new walk.
- Wording:
  - *line N blocked by tooling — #T* for a filed line;
  - *a Lingtai issue: \<part\>, "\<quote\>"* when nothing was opened.
- When the router advances without a passing `build`, the PR reads `AcceptanceLineBlocked` instead. Whichever path step 7 chooses, `pr.ts:521` must see the blocked lines.
- The task page draws the same event beside the attempt's lines.

## Tests (unit; the integration half is out of reach)

| Claim | Test |
|---|---|
| A `tooling` answer is checked | `linesIn` with no `tooling`, an empty field, a quote not in the material, and `seed` with no `seedLog` → unreadable. With a real quote → read. |
| Search, then comment or open | Filing against an in-memory `Tickets`: open match → `comment`, no `createIssue`; closed match → open a new one; no match → one held `bug`, assigned, with the marker. |
| Lingtai's own tooling elsewhere | Not-Lingtai project + `runner` → no `Tickets` call, `lingtaiIssue` recorded. A `seed` → opened. |
| A failed filing records nothing | The port fails → `hand-to-person`, nothing recorded for that line. |
| Router | `linesReply` returns the advance (or rerun) candidate when all lines are `tooling`, and `fix-lines` with `tooling` dropped from the briefs when mixed. |
| `build` passes blocked lines | `makeVerifyAction` with every red sentence blocked → `passed` with `acceptance.why: 'blocked'`. One red not blocked → `failed`. |
| PR body | `prDescription` lists both blocked forms. |

`findOpen`'s GitHub adapter is real API IO, and its test belongs in the integration half. Before the merge, the in-memory `Tickets` stand in for it.

## ADR

All of this sits inside 0108 §25 as written. Its *Not built yet* entry (`0108-a-refusal-buys-a-round.md:791-806`, *"Not built: the held `bug` ticket and its search … blocked by tooling on the case and in the PR"*) is edited to say it is built. Per CLAUDE.md, *"a decision that changes is an edit to its topic's ADR"*.
