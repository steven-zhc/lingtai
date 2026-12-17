# #1826: how to build it

## The shape in one paragraph

This change has four parts, each with one job:

1. **The judge's answer carries the evidence.** It lives in `judge-agent.ts` and `answer-schemas.ts`.
2. **The conductor files the line.** After the answer is read and before routing, `conduct.ts` opens a ticket or comments on an open one, then records one new event per line on the work item's stream.
3. **The router routes.** `proposed-route.ts` stays pure. It is told the result of the filing.
4. **The `verify:` action passes when every red line is blocked.** It reads the recorded blocked lines, and the PR and the task page get them through the record they already use.

The decision the ticket does not make is in part 4. It is explained under *The decision* below.

## The decision: "as if `build` passed" is a real `build` that passes, not a skip to `review`

When every red line is `tooling`, don't advance to `review`. Route `RerunStep('build')` with no round spent. That run of `verify:` filters out the blocked lines and passes. Two facts about today's code force this:

- **Skipping `build` would silently skip whatever is declared after `verify:`.** In `packages/recipe/src/recipe.ts:2805`: *"The first refusal wins and the actions after it do not run."* That `verify:` comes last is only advice, and nothing enforces it (`recipe.ts:1563`: *"After the `run:` checks: the pipeline stops at the first action that does not pass, so write it last."*).
- **The PR reads only the last `build` `StepEnded`.** See `apps/cli/src/pr-ports.ts:141-143` (*"its last `build` `StepEnded`, off the pass's own stream, read by `acceptanceNotPassedOf`"*) and `:177`. If `review` follows a refused `build`, the PR shows no blocked lines at all.

There is already a pattern for a red that passes. A `brief` ticket with no rounds left passes with an `acceptance` record (`packages/actions/src/verify-action.ts:230-239`: *"what would be a red is a pass that says so (#1658)"*). Blocked lines reuse that same pipe:

- **Domain:** in `AcceptanceNotPassed` (`packages/domain/src/action.ts:36-52`), add `'blocked'` to `why`. Add an optional `blocked: [{ useCase, line, sentence, part, ticket: string | null, lingtai: boolean, evidence }]`. It is additive, so old rows still parse.
- **PR body:** `acceptanceSection` in `packages/domain/src/pr-description.ts:75-97` lists each blocked line beside its ticket. When the issue is Lingtai's own, it says so instead, with the evidence.
- **Task page:** `apps/board/src/app/attempt-tab.tsx:261` already shows `detail.acceptance`, so it needs no change.

The same filter also covers the ticket's mixed case: *"blocked ones stay blocked in the next `build`"*. The fix round's own `build` reads the blocked set, so no second mechanism is needed.

What this costs: one extra cases run in the all-`tooling` case only. A mixed answer already reruns `build` inside the fix round.

## Part by part

**1. Evidence in the answer (`judge-agent.ts`, `answer-schemas.ts`).**
- A `tooling` line answers three more fields: `part` (`seed` | `translation` | `runner`), `quote`, and `read`/`expected`.
- `readLines` (`judge-agent.ts:553-582`) rejects a `tooling` line when:
  - a field is missing or empty, or
  - `quote` does not appear, with whitespace collapsed, in that line's own material: `message`, `seedLog` and `translation`, as built at `conduct.ts:4310-4330`.
- The quote check is what makes *"never accepted on the judge's say-so"* something code can verify rather than a reading of prose.
- `linesIn` therefore needs to be passed the `AcceptanceMaterial`, not just `linesOf(...)` (callers at `conduct.ts:4091` and `:4198`).
- A rejection is the existing `unreadable` result: the judge is asked once more, and after that a person decides (`judge-agent.ts:319`).
- The structured schema (`answer-schemas.ts:88-108`) is `additionalProperties: false` with `required: ['line','cause','why']`. Add the new fields as required and nullable (`null` for every cause except `tooling`), so strict structured output stays valid.

**2. Filing (new file, e.g. `packages/conductor/src/tooling-line.ts`, called from `conduct.ts` right after `linesIn` succeeds at `:4204`).**

*Key.* `tooling:<part>:<hash of the whitespace-collapsed quote>`. That makes *same part and same quoted failure* one string, written into the body with `keyMarker` (`ticket-store.ts:149`).

*Search.* It is new, so add a verb to `TicketStore`, e.g. `openCarrying(key, label)`. Today's `Tickets.listOpenIssues()` is typed as `TicketListing[]`, which has no `body` (`ticket-store.ts:79`, `discover.ts:48-61`). The GitHub `Issue` behind it does carry `body` (`packages/github/src/client.ts:236-239`).

*Comment on a match.* If an open `bug` issue carries the key, comment with this line's evidence and the attempt's ticket number. Open nothing.

*Open when there is no match.* Use `TicketStore.propose` (`ticket-store.ts:191-220`), the same path as `base-fix.ts:91-106`, with:
- `kind: 'bug'` and `labels: ['lingtai:hold']`;
- `since` set to now. `propose`'s own lookup is `listIssuesSince(since − 1h)` and includes closed issues (`ticket-store.ts:170-177`), so an old closed ticket must not be found.

*Assignee.* Neither `ProposedTicket` nor `Tickets.createIssue`'s input has an assignee (`ticket-store.ts:83`, `:99-114`), though `GitHubClient.createIssue` does (`client.ts:545-551`). Add it, and fill it from `assigneeTakenFor(recipe)` as `pr.ts:813` and `:848` do. `null` means no assignee. The `db` adapter ignores it.

*Body.* The four-row table (line, translation, evidence, the attempt's ticket number). Then the `part`, `quote`, `read` and `expected` under the rule.

*Where.* If the project is not Lingtai and `part` is `translation` or `runner`, call nothing and record `ticket: null, lingtai: true`.
- Nothing in the conductor knows Lingtai's own repository today. The only constants are in `apps/site` (`apps/site/src/lib/analytics.ts:20`).
- Add one conductor constant for `steven-zhc/lingtai` and compare it with the project's `owner/repo`.
- A project on `db` tickets is never Lingtai.

*Record.* Then append one event per line, e.g. `ToolingLineBlocked { runId, useCase, sentence, line, part, ticket | null, lingtai, evidence }`, on the work item's stream, using `appendNow` (`conduct.ts:1092`). Don't add it to the route's end-of-walk batch: `run-attempt.ts:2355` notes *"The route itself goes in the end-of-walk batch"*, and the record has to survive a crash before that batch is written.

*Failures.*
- **Search or create fails.** The port's own retry is the only one (0108 §24), and this code adds none. If it still fails, append nothing and tell the router the filing failed.
- **A crash between create and append.** The next judge round finds the same issue by its key, so there is no second ticket.
- **A crash between comment and append.** The comment may be posted twice. Accept that and don't add a lock (the ticket already accepts duplicates when two attempts file at once).
- **Two attempts at once.** `propose`'s look-again (`ticket-store.ts:206-215`) usually leaves one ticket open anyway. That is a side effect, not a lock.

**3. Routing (`linesReply`, `proposed-route.ts:281-311`).**
- Replace the *"a `tooling` line anywhere goes to a person"* branch (`:292-294`), and update its doc comment at `:270`.
- A filing that failed → `hand-to-person`, with the evidence.
- `code` or `cases` lines → `fix-lines`, as today. The blocked lines ride along and do not reach either agent's brief: `visitsOfLines` at `run-attempt.ts:2430-2431` must skip `tooling` the way it skips `flaky`.
- Only `tooling` (and `flaky`) lines → a build rerun.
  - **Cost:** It spends no `refusalFixes`. It also does not spend the attempt's one `acceptance-flaky` rerun (`run-attempt.ts:2359`), unless a `flaky` line is also present. Give it its own `cause` (e.g. `acceptance-blocked`) in the `RerunStep` arm at `:2353-2384`.
  - **Bound:** each such rerun blocks at least one new line, so the number of lines in the cases bounds it.
- The `Selected` reply's `lines` (`packages/domain/src/routing.ts:105-107`) gains the optional `ticket`/`lingtai` fields, so the route's `why` names the ticket.

**4. `verify:` reads the blocked set (`verify-action.ts`, deps wired at `conduct.ts:5395`).**
- Add a dep `blocked: () => Effect<readonly BlockedLine[]>`. It is a fold of this attempt's `ToolingLineBlocked` events.
- **Match a blocked line on `(use case name, sentence)`, never on the line number.** A `cases` round in between moves line numbers. Compare the sentence exactly, for the reason `translationFor` gives (`judge-agent.ts:487-493`).
- Filter blocked steps out *before* deciding red, and before the §17 second run (`verify-action.ts:14-17`). A red made only of blocked lines must not buy a second environment.
- If nothing is left red → `passed` with `acceptance: notPassed(env, 'blocked', …)` (`:425`) carrying the lines.
- The blocked set belongs to the attempt. A new attempt (`restart`) judges again, and the search finds the same open ticket.

## Decided here, so not questions

- **Re-running a blocked line** after its ticket is fixed is out of scope. The event keeps `ticket` and the sentence, which is enough to do it later.
- **Both ticket labels land the same way:** a `spec` and a `brief` ticket whose lines are all blocked. The verify pass does not depend on `brief`.

## Tests (all unit; nothing here needs `pnpm test:integration`)

- `linesIn`:
  - a `tooling` line with no `part`, an empty `quote`, or a quote missing from the line's material is `unreadable`;
  - a quote with only its whitespace changed is read.
- The filing function, against a fake `TicketStore` and a memory event store:
  - a match by key is commented on and nothing is created;
  - no match → `propose` with `bug`, `lingtai:hold`, the assignee and the four-row body;
  - a project that is not Lingtai, with `part: runner` → no call, and `lingtai: true` recorded;
  - a failing create → nothing appended.
- `linesReply`:
  - all `tooling` → the build rerun;
  - mixed → `fix-lines`, with no `tooling` line in either visit;
  - a failed filing → `hand-to-person`.
- `makeVerifyAction` with a fake machine:
  - only blocked lines red → `passed` with `why: 'blocked'`;
  - one unblocked red → `failed`;
  - a blocked sentence whose line number moved is still blocked.
- `prDescription`: a blocked line is listed beside `#N`; a Lingtai-own line says *Lingtai issue* with its evidence.
