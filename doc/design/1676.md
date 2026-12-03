## Design: #1676: a `brief` ticket's acceptance agent may decline, and the PR shows the reason and links screenshots

Nothing here contradicts an accepted ADR. 0132 §8 says *"`brief`: the acceptance agent may write no script and say why"*. 0132 §10 says *"the board serves only the files in that directory, by name"*. Every check below is a unit test. Nothing in this change needs `pnpm test:integration`.

### 1. How the agent declines: a fenced answer, read before the script parser

Today the action reads the answer at `packages/actions/src/acceptance-action.ts:287-290`. It runs `draftAnswer`, which calls `parseDraft`, then `scriptTextOf`, then `parseScript`. `parseDraft` treats anything that is not a question fence as a document (`agent-action.ts:1650`). So a decline needs a shape of its own. Check for it **before** `scriptTextOf`.

**The shape.** The whole answer is a single fence:

    ```no-script
    <the reason>
    ```

A fence is the format the prompt already uses for a question (`QUESTION_NOTE`, `:142-162`). It cannot be mistaken for the first line of a script. `scriptTextOf`'s regex `[A-Za-z]*` stops at the `-`, so today the fence would reach `parseScript` and be refused rather than kept as a script by accident.

**Who may decline.** Add `brief: boolean | null` to `AcceptancePortDeps` and `AcceptanceActionDeps`. Make it a getter in `acceptancePortDepsFrom`, as `verifyPortDepsFrom` does at `verify-action.ts:153-155`. Wire it in the `acceptance:` deps row at `packages/conductor/src/conduct.ts:4968-4974` with `get brief() { return ticketIsBrief }`. This is the same variable the `verify` row reads (`:4877-4879`), and admit sets it before `design` runs (`:6162`, `ticketIsBrief = briefAfterAdmit(told)`). It must be a getter: a plain value would be read when the deps object is built, which is before admit.

| The answer | `brief === true` | `false` or `null` |
|---|---|---|
| A `no-script` fence with a non-empty reason | `passed` with `declined: { reason }`. No document, no `head`, no `keep` call, and no second `whoWrote`, because nothing is written. Evidence: `no acceptance script: <reason>`. | Refused like a parse refusal (see below). |
| A `no-script` fence with an empty reason | Refused like a parse refusal. A decline exists to record why. | Refused. |

**What "refused" means.** The ticket says to fail "as any malformed answer does". That is the existing redo path at `:292-323`. The refusal text is one line and speaks of the ticket's own mode: on a `brief` ticket it says a decline needs a reason in its fence (give one, or write the script); on any other ticket it says a `no-script` answer is allowed only where the ticket is `brief`, so a script is required. The agent is asked once more. A second refusal is `failed` + `unreadable: true`, which becomes `AnswerUnreadable` (`step-outcome.ts:291`). Nothing is committed. On a `brief` ticket the second answer may decline too.

**Where the precedence lives.** The decline does not look for a file. If the path already holds this action's own earlier script (`whoWrote` answered `ours`) and the agent now declines, the old script stays committed and `verify` runs it. The rule *"a script at `verify.scripts` means a script exists"* is enforced in exactly one place: `verify` reads the reason only on `Absent`. A person's script never gets this far, because `a-person` returns before any agent runs (`:237`).

**The prompt.** In `acceptanceText` (`:91-140`), add one paragraph that appears **only when `brief === true`**. It says the ticket may get no script, gives the fence, and says the reason is shown on the PR. The `spec` prompt does not change.

### 2. The record: a field on `Drafted`, not a new result tag

A new `_tag` would need a new cell in every switch over a `design` result, and those switches have no `default` (`step-outcome.ts:252`). A field reaches the log through the same path #1658 used for `acceptance`:

1. Add `declined?: { reason: string }` to `ActionResult`, beside `document` (`packages/actions/src/action.ts:286`).
2. Add it to the outcome entry (`:863-878`).
3. Spread it where `unreadable` is spread (`:1331`).
4. `designResultOf`'s `passed` case (`packages/conductor/src/step-outcome.ts:257-269`) carries it onto `Drafted` as an absent key, never as `undefined`.
5. In `packages/domain/src/action.ts:234`, `Drafted` gains `declined: z.object({ reason: z.string().min(1) }).optional()`. Old rows parse unchanged. Run `pnpm events:generate`, because `events-json.test.ts` holds `doc/events.json` to the schema.

**One reader.** Add `declinedReasonOf(outcome: StepOutcome): string | null` beside `designOf` (`:461-468`). It returns the reason from the last `plugin === 'acceptance'` action in a `design` outcome whose result is `Drafted`. Every other case is `null`.

`designOf` already skips `acceptance` (`:464`). `designFrom` finds no `document` on this result, so the drafter's note still briefs `implement`.

### 3. `verify` reads the last `design` step, from the pass's own stream

Add `declinedReason?: () => Effect.Effect<string | null>` to `VerifyPortDeps`, plus the promise form in `VerifyActionDeps`. If it is absent, the answer is `null`.

Call it **only** in the `Absent` + `brief === true` branch (`verify-action.ts:250-259`). The usual path, where a script exists, reads nothing from the log. That branch passes the reason into `notPassed(..., reason, [])` and writes the evidence as `no acceptance script: ${reason ?? 'no reason is recorded'} (${path})`. Replace the comment at `:255` with this rule.

**Where the reason comes from.** Wire the read in conduct's `verify` row beside `brief` (`conduct.ts:4877`). The precedent is `attemptVerifyOf` (`:2519-2532`), which reads `store.read(runId)`, the attempt's own stream. That is also the ticket's edge for 0122: each attempt reads its own stream.

**Decision:** take the **last** `StepEnded` whose `outcome.step === 'design'` and apply `declinedReasonOf` to it alone.

- A redone `design` that wrote a script, after an earlier one that declined, gives `null`. Earlier outcomes are never merged in.
- If that last `StepEnded` fails `StepEnded.safeParse`, the answer is `null`. Falling back to an earlier `design` would be merging them.
- A failed read is `null` (`Effect.orElseSucceed`).
- Put the walk in a pure function over the events, `declinedReasonIn(events)`, so a unit test can run it on `createMemoryEventStore()`.

**What settles it in the log:** `StepEnded.outcome.actions[].result.declined` on the pass stream. If a continuation's stream holds no `design` `StepEnded`, the reason is `null`. That is the ticket's *"no design step result can be read"* edge, and the section says *no reason is recorded*.

The `red` landing (`notPassed(..., 'red', path, null, ...)` at `:243`) keeps `reason: null`.

### 4. Screenshot links: one guard for the board route and the link

The route is `apps/board/src/app/api/verify/[runId]/[round]/[name]/route.ts`. It serves `runs/<project>/<runId>/verify/<round>/allure-results/<name>`, and its guard is three regexes (`apps/board/src/lib/verify-files.ts:12-17`).

The screenshot a use case carries is `join(realResults, shot.source)` (`apps/cli/src/verify-machine.ts:267-270`), an absolute path with that shape.

`@lingtai/domain` depends on `zod` alone (`packages/domain/package.json:21`), so it cannot import the board. Copying the regexes would let the link and the route drift apart.

**Decision:** move `RUN_ID`, `ROUND` and `NAME` into a pure module in `packages/domain`. `verify-files.ts` imports them; the board already depends on `@lingtai/domain` (`apps/board/package.json:25`). The same module exports `verifyFileHref(path): string | null`:

- It matches the tail `/runs/<project>/<RUN_ID>/verify/<ROUND>/allure-results/<NAME>`, with the project as a single segment.
- It returns `/api/verify/<runId>/<round>/<name>`, which is #1650's route exactly. No second route.
- A path of any other shape is `null` and prints as a path. That covers the *outside the run's `verify/`* edge: the route would refuse it anyway.

**Changes in `pr-description.ts`:**

- `DescribedPr` gains `board?: { host: string; origin: string } | null`.
- A pure predicate decides whether a host is reachable from elsewhere. It returns `false` for `0.0.0.0`, `::`, `localhost`, any `127.*`, and `::1`.
  - Normalise IPv6 hosts with `new URL(\`http://[${h}]/\`).hostname`, so `0:0:0:0:0:0:0:1` counts as `::1`.
  - Also treat `::ffff:127.*` as loopback.
- `shotOf(screenshot, origin | null)` (`:47-50`) keeps its `http(s)` passthrough. It links `${origin}${href}` only when the predicate passes **and** `verifyFileHref` matches. Otherwise it prints the text it prints today. That is the ticket's *never a loopback link* rule.

**Where the board value comes from.** Add `PrPorts.board?: () => { host: string; origin: string } | null` (`packages/conductor/src/pr.ts:129`). `describeRead` (`:407-431`) passes it through. `apps/cli/src/pr-ports.ts` implements it as `{ host: boardHost(), origin: boardUrl() }` inside a try that answers `null`. `boardHost` **throws** on a `board.host` it cannot read (`packages/env/src/index.ts:999-1011`), and the safe fallback is a path. `boardHost()` answers `0.0.0.0` when unset (`:1017-1021`). `boardUrl()` is at `:1116`. `boardOrigin` already brackets IPv6 (`:1032-1034`).

**When a link reaches an open PR.** A link that appears because `board.host` changed must not wait for a push that is owed, because no event is added for a config edit. `pushDescription` therefore reads and renders the description again on an open PR with a host even when `descriptionOwed` is not set, **where `board` answers an address** (`boardKnown`), and the resume sweep serves such a PR for the same reason. A description whose hash equals `descriptionPushed` is neither pushed nor recorded. One that differs is pushed and `PrDescriptionPushed` is recorded. The reason is on the log before the PR is opened, so the first render already has it.

**A read that failed is never a render.** The refresh is only safe if a description rendered from an unread fact is not taken as the PR's text. The daemon's bounded `facts` answers `acceptance: 'unread'` for every ticket when the read times out (an absent `acceptance` means *nothing known* and would render with the warning and its reason removed), and `describeRead` reports `unread` for it. When `unread` is set, `pushDescription` pushes nothing and records nothing. If the description was owed, it stays owed, and the log says so.

### Tests (all unit)

- **`acceptance-action`** (fake runtime and fake `keep`):
  - `brief: true` with a decline: `passed`, `declined.reason` set, zero `keep` calls, no `head`.
  - `false` and `null` with a decline answered twice: two runtime runs, `failed` + `unreadable`, zero `keep` calls.
  - `brief: true` with an empty reason: refused.
- **`step-outcome`:** `declined` reaches `Drafted`.
- **domain:** `declinedReasonOf` and `declinedReasonIn`:
  - a decline is found;
  - when a later `design` wrote a script, the answer is `null`;
  - when the last `design` is unparsable, the answer is `null`.
- **`verify-action`:**
  - `Absent` + `brief` + a reason: the reason is filled in.
  - `declinedReason` absent, or answering `null`: `reason: null`, and the evidence says *no reason is recorded*.
  - A script present: `declinedReason` is never called.
- **`pr-description`** (`packages/domain/unit/pr-description-acceptance.test.ts`):
  - a reason is shown;
  - a `verify/` screenshot with host `10.1.2.3` links to `http://10.1.2.3:<port>/api/verify/<runId>/<round>/<name>`;
  - each of the following prints the path: `board` absent (unset), `0.0.0.0`, `::`, `localhost`, `127.0.0.1`;
  - a path outside `verify/` prints the path even with a non-loopback host.
- **board:** `verify-files.test.ts` still passes on the imported patterns.

### Docs

`doc/plugins/acceptance.md` gets these points:

- A `brief` ticket may get the `no-script` answer.
- On a `spec` ticket the answer is refused.
- The reason appears under the PR's *Acceptance not passed*.
- Screenshots there are links only when `board.host` names a non-loopback address.
