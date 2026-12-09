## Design: making `agent/445` whole (#445, rescoped)

### 0. Where to start, and what this replaces

This worktree is detached at `d543eb05`, which is `main`. Attempt 2's two commits sit on `agent/445` on top of `8a669849`. The only commit `main` has that `agent/445` lacks is `d543eb05`, and it touches nothing but `doc/decisions/0118-a-hold-explains-itself.md`. So `git cherry-pick bc224ce8 fe425824` onto this HEAD applies cleanly. Do that first.

`bc224ce8` carries `tickets/445/design.md`, which was written before the rescope. **Where that file and this note disagree, this note wins:**
- **§4 is replaced** by §2 below. It classifies by *who sent it*, and that is #452's job now.
- **§6 is dropped.** The guard, `rowsOfType`, the `decodeRow` change, the daemon seam and the doctor row all belong to #451.
- **§5's reader list stays**, and two of its readers are still unfixed (§4 below).

Rewrite `tickets/445/design.md` to match, or delete those two sections. Do not leave them standing for the next reader.

### 1. Today's classification already has a written map

`doc/design/the-waiting-lane.md`, the table from #404, maps each branch of `whatIsWaitingOnYou` (`conduct.ts:3195-3309`) to a variant *as the code records it today*. That table is the spec for the pass's mapping. Its `Judgement` table says `Routed` is produced only where `stoppedAt === null`, and that `when` is then always `findings`: *"as the code stands, `Routed` can only ever carry `findings`"*. Its open question 1 is the red-with-rounds-spent route. 0118 as amended (`8a669849`) answers that question, but the ticket moves building the answer to #452. So here:
- a `build` refusal with the rounds spent stays **`CheckRed`**;
- a `verify-failed` refusal stays **`MergeRefused`**.

**`hold.ts`'s `Judgement` docblock on `agent/445` is now false.** It says *"Question 1 is settled by #445's producer (`holdOf` …)"*. Rewrite it: question 1 is decided by 0118 and built by #452, and until then the pass records today's classification. Make the same correction for question 4. `d543eb05` makes a declined fixer `Judgement, Declined`, but adding that variant is a classification change, so it stays out of this ticket. A declined fix round stays `DidNotFinish`, and `hold.ts` gains no `Declined` here.

The gap between 0118's text and this commit is a matter of sequencing, not a contradiction that needs a superseding ADR. Say in the commit body that #452 closes it.

### 2. The pass: a pure `holdOfPass` in `packages/conductor/src/hold-of.ts`

Pull the classification out of the closure so it can be unit-tested on literals.

**Inputs:**
- `stopped` (`PassResult['stoppedAt']`)
- `lastRoute`
- `ceilingHit`
- `findings`
- `runId`
- `branch`, `base`
- `unpushed` (`{branch, said: said(notPushed, 120)} | undefined`; the truncation is `conduct.ts:3139`'s)
- `repairOf?.after`
- the matching integration refusal, or `null` (§3)

**Branches, in `whatIsWaitingOnYou`'s own order:**

| today's branch | variant | fields |
|---|---|---|
| `stopped.step === 'merge' && ending === 'refused'` and `RefusalReason.safeParse(because)` succeeds (`:3203`) | `MergeRefused` | `reason = because`, `why = diagnoseRefusal({…}).what`, `raw = detailOf(stopped)`, plus `paths`/`baseSha`/`headSha` from §3 |
| same, but `because` is not a `RefusalReason` (a declared `run:` before the lane refused with `action-refused`; `because` is a free string, `pass.ts:273`) | `CheckRed{step:'merge'}` | as `CheckRed` below |
| `ceilingHit !== null` (`:3215`) | `Ceiling` | `kind`, `detail = said(ceilingHit.detail)`, and `turns`/`costUsd` from what `:2765` already holds, else `null` |
| `stopped === null` (`:3196-3200`) | `Routed{when:'findings'}` | `why` = the whole line today's `question` holds (`` `${branch} into ${base} is waiting on you. …` ``; branch and base are not on a `Hold`, so this one variant keeps the composed line), `raw = lastRoute?.why ?? …`, `findings`, the three merge fields `null` |
| `ending === 'asked'` | `Asked` | `step`, `question = detailOf(stopped)` (the bare question) |
| `ending === 'held'` | `Human` | `source = step === 'merge' ? 'injected' : 'declared'`. #270 refuses a declared `human:` at `merge`, so `merge` means `alsoHeldAtMerge` (`:2330-2349`). `question = detailOf(stopped)` |
| `ending === 'refused'`, `step === 'prepared'` | `SetupRefused{lifts:'person'}` | `why = said(detail, 400)`, `raw = detail` |
| `ending === 'refused'`, any other step | `CheckRed` | same |
| `ending === 'did-not-finish'` (also `admit`'s failed clone, and a declined or ceilinged fix round) | `DidNotFinish` | same |

- **`lifts:'person'`** is the only value today's behaviour supports: the item blocks for a person with `needs: 'acknowledgement'`. The waiting-lane's open question 6 says `by-itself` has no producer, so nothing here writes it.
- **`never-ran` cannot reach this.** That ending takes the failed path (`:3593`). Give `holdOfPass` an exhaustive switch whose `never-ran` and `passed` arms throw. Do not invent a variant for them.

**Where it is called:** at `:3470`, `const said_ = blocked()` becomes:
1. `const hold = holdOfPass(…)`
2. `const said_ = legacyColumns(hold)`
3. Everything after that keeps reading `said_.question` as it does now: `tellGitHubAbout` (`:3573`), the `log` line, and the `ApprovalRequested` question. The card, the GitHub comment and the board then come from one reading.

**Remove:**
- `blocked()` and `whatIsWaitingOnYou` (`:3184-3309`);
- `roundsSpent`'s use in the diagnosis (it is still used by `PassRestarted`);
- the `limitsFor` sentence.

The append at `:3552` becomes `parsePayload('WorkItemBlocked', { hold })`.

### 3. Paths and shas for `MergeRefused`

`integrate()` returns only `{reason, detail}`. The `IntegrationRefused` it appended carries `paths`, `baseSha` and `headSha` (`events.ts:1150-1161`). `domain/src/integration.ts:30-35`'s `Refusal` interface drops them from the type, even though the reducer stores the whole payload.

1. Widen `Refusal` to `PayloadOf<'IntegrationRefused'>`.
2. Add one helper that both `conduct.ts` and `approve.ts` call: read the integration stream, `reduceIntegration`, then `refusals.findLast(r => r.workItemId === … && r.branch === branch)`.
3. Map a missing field to `null`.

Do not thread the paths through `merge-action` or the step ending.

### 4. Readers the ticket's list misses, which `tsc` will not catch

There are two untyped readers of the old fields that would go blank silently:
- **`apps/board/src/lib/history.ts:151-155`** reads `d['needs']`, `need(d,'question')` and `d['diagnosis']`. This breaks *"apps/board is unchanged"*.
  - Fix: `Hold.safeParse(d['hold'])`, then `legacyColumns` (both exported from `@lingtai/domain`; `history-row.tsx` is not a client component).
  - On a failed parse, fall back to the existing `need()` placeholder: `unit/history.test.ts` feeds it `{}`, `null` and wrong shapes.
- **`packages/extension/src/index.ts:90-91`** sends `String(d['question'] ?? '')` as the notification body.
  - This file **may not import `@lingtai/domain`**: `unit/imports.test.ts` holds it to that (see the file's own header, `:15-16`).
  - So give it a small untyped reading of `d['hold']`: `question`, else `why`, else `` `${kind}: ${detail}` `` for a ceiling.
  - Add a case to `unit/describe.test.ts`.

The typed readers are the ticket's own list:
- `task-view.ts:321`: every column comes from `legacyColumns(d.hold)`, and `asked` comes from it too, not from `runId === null`.
- `attempts.ts:154-160`: the run id is `'run' in d.hold ? d.hold.run.runId : null`, and the text is `legacyColumns(d.hold).question`. That keeps `blocked, asking: …` byte-identical for `prompt.test.ts`.
- `conduct.ts:175`'s import, which should now be from `@lingtai/domain`.

### 5. Three corrections to `legacyColumns` as attempt 2 left it

1. **The unpushed parenthetical is on the wrong field.** Today `blocked()` appends it to `diagnosis.what` and leaves `question` alone (`conduct.ts:3184-3193`). `legacy-columns.ts` appends it to `question`, and so to the card, the GitHub comment and the notification. Move it onto `what` in every arm.
2. **Compose the step prefix from `step`, and do not store it in the log.** The ticket wants *"a person's words in the variant that owns them"*, so each variant carries the bare words. `legacyColumns` rebuilds today's card line:
   - for `Asked`, `Human`, `CheckRed`, `DidNotFinish` and `SetupRefused`: `` `the \`${step}\` step ${word}: ${text}` ``, where `word` is `asked`, `held`, `refused` or `did-not-finish`, and `text` is `question` for `Asked`/`Human` and `why` for the others;
   - `raw` is the bare text, or `hold.raw`, which is what `diagnosis.raw` holds today.
   
   `Asked.question` and `Human.question` are stored unsaid, so the line differs from today only past 400 characters or where the text has runs of whitespace. Make the Done-when examples short, and say this in a comment.
3. **`MergeRefused`'s `question`** is `` `${reason}: ${raw}`.slice(0,400) `` today, against `said(why,400)`. Store `raw` unsaid and accept the same two-character edge, or apply the same collapse in `legacyColumns`. Do not move `said` into domain for this.

The losses already documented in `legacy-columns.ts`'s header stay accepted: the `<branch> is at <sha> and` prefix, `N of M rounds`, and the ceiling's limit number. Also accepted: `CheckRed{step:'merge'}` loses the `${because}:` card prefix it had through the merge branch.

### 6. The other two appenders

- **`ask.ts:68-81`:** `{ hold: { _tag: 'Question', question: options.question, by: options.by } }`.
- **`approve.ts:390-406`:** `MergeRefused` with:
  - `run: { runId }`, and no `unpushed`, because the run is bound to an `onSha` already on origin;
  - `reason: merged.reason`, `raw: merged.detail`, `why: diagnoseRefusal(…).what`;
  - the paths from §3's helper.

### 7. Tests, all unit

- **`hold-of.test.ts`:** one case per row of §2's table, and one per `Judgement` route in the waiting-lane table:
  - `Asked` at `admit`, at `design` and at `implement`;
  - `Human` declared at `proposed`, from `human:` and from `watch:`, which are the same ending;
  - `Human` injected at `merge`;
  - `Routed{findings}` from all three arrivals: findings carried, a refusal with no criterion, and an unreadable answer (the last two with `findings: []`).
- **`legacy-columns.test.ts`:** one example of each of the nine variants, asserting the exact columns the old fold wrote (`note`, `asked`, `needs`, `diagnosis` with its `raw` and `recommendation`), plus one with `unpushed` showing it lands on `what` and not `note`.
- **`WorkItemBlocked`:** asserting that `{hold, question}`, `{hold, needs}` and `{hold, diagnosis}` each fail `parsePayload`. That is the strictness the Done-when is about.
- **Fixtures:** update the 19 test files that build the old payload (`git grep -ln WorkItemBlocked -- '*/unit/*' '*/test/*'`, including `projector/test/contract.ts`). Grep the integration files for payloads they build and fix those too, but do not run that half.

**What nothing in a pass can verify:** the `task_view` fold itself runs against Postgres or SQLite only in `pnpm test:integration`. The unit claim that stands in for it is `legacy-columns.test.ts`, since the fold becomes a straight copy of `legacyColumns(d.hold)`.

### Commit body

Say:
- that the pass records **today's** classification, and that #452 changes it to *who sent it*;
- which variants have no producer yet: `Routed` for every `when` except `findings`, and `SetupRefused{by-itself}`;
- what `diagnosis.what` lost;
- that **a person resets the conducting machine's log before the daemon restarts onto this commit**. The guard is #451, which now refuses an old `WorkItemBlocked` by name — at daemon start, `lingtai doctor` and `lingtai projection rebuild` — rather than letting it throw a bare parse error at decode.
