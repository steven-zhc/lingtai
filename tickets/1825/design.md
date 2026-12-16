# #1825: a judge answers `acceptance-red` line by line

## Where it goes

| Piece | File | What |
|---|---|---|
| Prompt | `packages/conductor/src/judge-agent.ts` | An `ACCEPTANCE_RED_ROW` in `WHEN_ROWS` (today `'acceptance-red': REFUSED_ROW`, `:169`, with the comment *"The generic row until 0108 §25's line-by-line one lands"*). `judgeText` gets a third branch beside `findings` (`:236`): `on.when === 'acceptance-red'` goes to a `linesText`. |
| Reader | same file | `linesIn(text, structured, lines, causes)`, built like `causeIn` (`:385`). |
| Dispatch | `packages/conductor/src/conduct.ts` | `askTheAgent` has two `on.when === 'findings'` forks: the output schema (`:3958`) and the reader (`:4009`, `:4095`). Each gets a third arm. The material the judge reads is gathered here. |
| Offer | `packages/domain/src/failure/respond.ts` | The `AcceptanceRed` cell (`:729-731`, now shared with `BuildRed`) gets one more candidate, `rerun-cases`. |
| Reply → candidate | `packages/conductor/src/proposed-route.ts` | A `linesReply` beside `causeReply` (`:219`). |
| Log | `packages/domain/src/routing.ts` | `Selected` gets an optional `lines` field, beside `cause` (`:101-104`). |
| The round | `packages/conductor/src/run-attempt.ts` | The action filters (`:3367-3392`), the two-visit state (`:2415-2417`, `:2619-2640`, `:2866-2875`) and `RerunStep` (`:2329`). |

## The decisions the ticket leaves to the design

### 1. What a "line" is

`AcceptanceRed` carries only `output: string` (`packages/domain/src/proposal.ts:113`). There is no structured list of failed lines on the proposal. The structured list is `readEvidenceOfRed` (`packages/domain/src/verify-evidence.ts`). It reads back what `evidenceOfRed` wrote, *"in one module so that a change to the wording fails the round-trip test"*.

- **A line is `RedLine.stepLine`**: its line number in the cases file. That number is what the judge names, and what "missing", "duplicate" and "unknown" are checked against.
- **Read the lines from the whole `proposal.output`**, not from the 8,000-character cut `judgePrompt` takes (`judge-agent.ts:85`). `Judging.evidence` is the uncut text, so this is free. Missing the last line of a long red is exactly the trap the ticket's *"a line the answer leaves out"* names.
- **Where `readEvidenceOfRed` returns nothing, no judge is asked.** The arrival is answered as `red` is today. A judge that has no lines to name cannot give a readable answer, and paying it to fail twice before a person sees the red is worse than today's round.

### 2. The material goes on `Judging` as one optional field, filled in `conduct.ts`

The fields are `acceptance?: { lines, body, diff }`. Each line carries its sentence, translation and evidence (message, screenshot path).

`attempt-steps.ts` never sets this field. That keeps the key-set assertion its doc describes intact (`attempt-steps.ts:384-391`: *"`Object.keys` of the brief is exactly `evidence`, `findings`, `offering`, `questions`, `when`"*). It also keeps IO out of the pure body. `judge` in `conduct.ts` (`:4160` area) fills it before `askTheAgent` for `acceptance-red` only.

- **Diff:** `diffBetween` (`conduct.ts:2679`), the one spelling the reviewer and fixer share.
- **Body:** the ticket body `conduct.ts` already holds.
- **Translation:** read `cases.steps.json` from the worktree with `@lingtai/verify`'s `readSteps` (`packages/verify/src/translation.ts:140`), as an Effect (0101 §6; the ratchet only goes down). Match a line to its translation by the sentence text. Do not read it from the log: `translatedCasesOf` (`packages/domain/src/action.ts:553`) only sees an `implement` visit of this run, and a continuation may have none. A translation that cannot be read, or has no matching sentence, is shown as such in the prompt. It never stops the judge.
- **Never passed:** the passing lines and the cases file.

### 3. The answer and its reader

The answer is `{"lines": [{"line": <n>, "cause": "code"|"cases"|"tooling"|"flaky", "why": "<one sentence>"}]}`. Add its JSON schema in `answer-schemas.ts`. The comment at `conduct.ts:3956` says *"A schema sent to a runtime is held by `ANSWER_SCHEMAS`… add new ones there"*. The schema cannot express "exactly these lines", so `linesIn` stays the last check, as `causeIn` is for `JUDGE_ANSWER_JSON_SCHEMA` (`wait.ts:1414-1416`).

`linesIn` treats each of the following as unreadable (`Unread`, `judge-agent.ts:523`), and the existing machinery then asks once more and then a person (`conduct.ts:4018-4036`):

- a line not in the set;
- a line named twice;
- a line left out;
- a cause outside the causes offered;
- an empty `why`.

Give `Unread` a new kind that names which line and which fault, so `reaskSection`'s second ask can say it. **There is no `refused` case.** The ticket says a cause outside the four is unreadable, never refused.

Per 0108 §25, *"`tooling` needs its evidence… An answer of `tooling` without that is refused as unreadable"*. So the prompt tells the judge that a `tooling` line's `why` must name the seed's refusal or the runner/translation step, and what it read. Only the non-empty check is mechanical.

### 4. The answer is on the log, on `Selected.lines`

`Selected.cause` holds the `findings` judge's cause today (`routing.ts:101-104`). `lines` sits beside it, optional, so old rows parse unchanged.

The log copy is what makes a restart mid-round work. `conduct.ts:1717-1720` already rebuilds `verifyRed` for a cut-off fixer from the log (`lastEndedBuiltByVerify`). The continuation rebuilds the line split from the `lineRound` the cut-off visit's own `StepStarted` recorded (the judge's whole answer and whose visit it was). That event is durable before the agent is dispatched, whatever became of the route's own append, so the route is not what it reads.

**Which half was cut off** is the `lineRound.role` on the cut-off visit's own `StepStarted` (`lineRoundOf`, `conduct.ts`): `cases` resumes the cases agent and then the implementer on its own lines, `code` resumes the implementer alone. A `StepEnded` is not what says it, because the cut-off visit's own ending is recorded before the release. A resumed round whose lines include a `flaky` one sets the one-run flag again, since the cut-off visit comes before the round's `build`.

### 5. From lines to a candidate (`linesReply`, `proposed-route.ts`)

In this order:

1. **Any `tooling` line goes to `hand-to-person`**, whatever the other lines say. The `why` lists every line with its cause and the judge's sentence. This is the interim the ticket sets until the next ticket lands. It does not contradict 0108 §25: the *Not built yet* list (`0108:782-788`) still names *"the held `bug` ticket"*. A fix round first would end red on the tooling line anyway, one `refusalFixes` poorer.
2. **Any `code` or `cases` line goes to `fix-lines`**, through the same availability and `counted` wording `causeReply` uses (`proposed-route.ts:229-245`). If `fix-lines` is not on offer, it goes to a person with the spent bound.
   - **`flaky` lines in a mixed answer go to neither agent.** They are dropped from the round's briefs. The round's own `build` is their rerun.
   - **Such a round does spend the attempt's one flaky run**: its own `build` is that run (§6), so it counts in `casesReruns` and a red after it is asked again without `flaky` on offer.
3. **All lines `flaky` goes to `rerun-cases`.**

The candidate carries `lines`. The decision itself stays `decideRoute`'s (`routing.ts:142`).

### 6. `flaky` is `rerun-cases`: a `RerunStep` of `build`

- **Offer (`respond.ts`, `AcceptanceRed` only):** offer `rerun-cases`, with `next: { _tag: 'RerunStep', step: 'build', retry: stepRedos + 1 }`, when two things hold: a `stepRedos` is left, and no `rerun-cases` was taken this attempt. Count the second with a new `Spent` field reduced from routes, as `stepRedos` is (`attempt-next.ts:165-174`).
- **What has to widen:**
  - `RerunStep.step`'s enum (`attempt-next.ts:140`) gains `'build'`.
  - `StepRedone.cause` (`events.ts:1890`) gains `'acceptance-flaky'`, and the board gets the wording that goes with it (#1480).
  - The `RerunStep` arm at `run-attempt.ts:2329-2352` gets a `build` branch for `said`/`why`/`cause`. Today it knows only `prepared` and *"answer could not be read"*.
- **The prompt follows the offer.** The prompt offers `flaky` only when `rerun-cases` is on the offer. After a flaky rerun that is red again, the judge is shown three causes, so a `flaky` answer is outside the offer and unreadable (§3). That is the ticket's *"without `flaky` on offer"* with no second rule.
- **The no-judge path is unchanged.** `same-worktree` picks `implement` wherever it is offered (`judge.ts:444`), so the extra candidate leaves the no-judge path as #1824 left it. Pin this with a test.
- **The whole `build` is redone.** `redoStep` runs every action (`run-attempt.ts:1864`: *"No action of the step is skipped, whatever its kind"*). So the `run:` checks run again, and `verify:` keeps its own §17 rule: red runs a second fresh environment (`verify-action.ts:13`). A red third run would therefore cost a fourth, and the ticket allows one extra run, so `ActionContext.acceptanceOnce` tells `verify:` that this build is that run: a red is the verdict and goes back to the judge, and a green passes. The flag is set on the redo a `rerun-cases` route makes and on the build after a split round that has a `flaky` line; both spend the attempt's one flaky run (`casesReruns`). Its header says only that a judge asked for the run and that it was red, because the action cannot know which two runs came before it.

### 7. The round: generalize #1812's two visits, don't copy them

Today the split is driven only by a person's answer. `implementersTurn` starts from `options.from?.answered` (`run-attempt.ts:2416`). The implementer's follow-on visit requires `options.from?.answered !== undefined` (`:2619`). The filters read `redo.answeredCases` / `redo.answeredAfterCases` (`:3373-3392`).

A judged split arrives in-pass, through `FixRefusal` (`:2354`). So the route has to set the same state:

- **Carrier.** Carry the split on the round's `again` (`SentBack`, built at `run-attempt.ts:3160-3205`, which already carries `verifyRed`). Read it from the routing visit's reply, the way `sentBackTo` already reads `route.why`. Use one shape, `{ code: RedLine[], cases: RedLine[] }`, not more booleans.
- **Only `code`:** the filter at `:3371` drops the `acceptance` action even though `verifyRed` is set. The fixer's brief lists only the code lines and says the judge read the cases as right.
- **Only `cases`:** drop every action but `acceptance`, as `answeredCases` does. The cases agent runs in its review mode (`acceptance-action.ts:913` reads `again.verifyRed`), shown the cases lines and the judge's reasons.
- **Both:** set `implementersTurn` from the route. The first visit is the cases agent alone. The `:2866` hand-off then starts the implementer's visit. Generalize `:2619` so its `redo` context does not depend on `options.from.answered`. Keep `implementersStart` (`:2621`): its reason, that the cases agent's commit must not count as the implementer's work, applies unchanged.
- **One `refusalFixes` for the round, both visits included.** `roundsSpent` moves once in the `FixRefusal` arm (`:2393`), as a mixed #1812 answer spends one.

A fixer's `Disputed` in such a round goes where it goes today (`fixer-disagrees`). `implementer-disagrees` / `cases-disagrees` is the separate ticket.

## Edges the ticket leaves to the design

- **Restart mid-judge, two passes at once, drain:** nothing new, as the ticket says. The route is appended only after the answer is read (0108 §6 (3)).
- **Restart mid-round:** §4. The split and the half are both read from the log, never from memory, and a `flaky` line in the resumed split keeps its `build` the one run.
- **A seed given more than once:** every use case that repeats a seed and its sentence writes the same `=== given:` header to `seeds.log`, so a part is named by its `seed invocation: <n>` line, which the not-taken message repeats under its `seeds.log:` line. A message without it has no part, and the judge is told so rather than given the last one.
- **A step name with line breaks or backslashes:** `evidenceOfRed` writes `\n`, `\r`, `\u2028`, `\u2029` as escapes (a backslash that could start one is doubled) and `readEvidenceOfRed` reads them back, so a translation is matched to the sentence the runner hashed and never to one with spaces where its breaks were.
- **Restart during the flaky wait:** `redoStep` appends `StepRedone` before it sleeps (`run-attempt.ts:1897`), so the once-per-attempt count is already durable.
- **A seed whose log shows the environment down:** already `EnvironmentFailed`, never `AcceptanceRed` (`verify-action.ts:18-21`: *"every failure that is not a judged red is an environment failure"*). The judge never sees it, and nothing here changes that.
- **Cost to later tickets:** the prompt tests should assert what the prompt contains (each failed line's number, sentence, translation and evidence, the body and the diff) and what it leaves out (a passing line). They must not snapshot the prose, or every wording edit turns them red.

## Tests (unit; none need `pnpm test:integration`)

- **`conductor/unit` for `judge-agent`:**
  - The prompt holds the failed lines with their sentence, translation and evidence, the body and the diff. It holds no passing line.
  - `flaky` is absent from the prompt when it is not offered.
  - `linesIn` handles: a readable answer; a missing line; a duplicate; an unknown line; `flaky` when it is not offered; an empty `why`; two different answers in one text.
- **`proposed-route` / `respond`:**
  - `tooling` anywhere goes to a person.
  - Code-only, cases-only and both go to `fix-lines`, with `lines` on `Selected`.
  - All-flaky goes to `rerun-cases`.
  - `rerun-cases` is offered once per attempt and never when `stepRedos` is spent.
  - With no judge declared, the route is unchanged from #1824.
- **`run-attempt`, with injected actions:**
  - Code-only runs the implementer and not `acceptance`.
  - Cases-only runs `acceptance` alone.
  - Both runs the cases agent's visit, then the implementer's, on one round.
  - Flaky runs `build` again with no agent and no round spent.
  - A second red offers no `flaky`.

`pnpm typecheck` and `HOME=/nonexistent pnpm test` cover every one of these.

**What only the log settles:** whether a real judge names every line. The ticket's evidence is #1821 attempt 2. Its equivalent after this lands is the `ProposalRouted` for the `acceptance-red` arrival, field `reply.lines`, with `reply.judged: true`.
