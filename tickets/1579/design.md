# #1579 — design note

## Where the work goes

The ticket already places the four sentences and the banner correctly. Three things in the code today are not in the ticket, and they decide the shape:

1. **Today three of the four drains cannot tell "nothing in flight" from "the read failed".** The ticket's edge says an unread list is not an empty one (`daemon.ts:325`: *"`null` is a read that failed: an attempt may be in flight and which one is unknown, never *nothing*"*). Only the Ctrl+C drain keeps that difference, through `inFlightReadEffect` (`daemon.ts:673-677`). The other three get `inFlightEffect`, and that maps an unread list to `[]`: `inFlightEffect = … inFlightReadEffect(url).pipe(Effect.map((items) => items ?? []))` (`packages/daemon/src/control.ts:427-428`).
   - `lingtai shutdown`: `const held = yield* inFlightEffect()` (`daemon.ts:1078`).
   - `restart`: `liveFacts().inFlight` is `inFlightEffect()` (`restart.ts:753`), and the drain recovers to `[]` on top of that (`restart.ts:1063`).
   - `service`: `drain.holding` is `inFlightEffect().pipe(Effect.map(describeInFlight))` (`daemon.ts:105`). The comment above it says *"Not caught here: a read that failed is not 'nothing is in flight'"*, but `inFlightEffect` has already caught it. So that comment is false today.

   If the rule "empty means no clause" is added on top of these reads, a failed read will drop the limits clause, which is the case the ticket says must keep it. So each drain has to read `string[] | null`:
   - **shutdown**: call `inFlightReadEffect()` directly.
   - **restart**: have `liveFacts().inFlight` fail when the read returns `null`, written the way `daemon.ts:673-677` does it, and recover to `null` at `restart.ts:1063` instead of `[]`. The other user of `facts.inFlight`, the wait loop's `heldFacts` (`restart.ts:1091`, `1433-1437`), already catches any cause and answers `[]`, so it behaves the same as before.
   - **service**: change `ServiceDrain.holding` (`service.ts:614`) to return the list (`Effect<string[], unknown>`, failing when unread, as `daemon.ts:673-677` does). `service.ts:1456` then builds its words with `describeInFlight`, and keeps today's `answeringUnread` text for the failure, now as `null`. This also makes the comment at `daemon.ts:103-104` true. The `unused` fake in `apps/cli/unit/service-defect.test.ts:24` still type-checks.

2. **The shutdown sentence has no builder yet.** It is a template inline in `controlCommand` (`daemon.ts:1080-1088`). The Done-when needs a unit test "through the shutdown sentence's builder", so pull out a pure function, for example `shutdownWaitSentence(held: readonly string[] | null, limits: string)`, beside `describeInFlight` or in `daemon.ts`, and call it from there. Make restart's and service's lines the same kind of pure function of `(held | null, limits)`. Then all three rules — empty, unread and some — are unit tests and need no store. The Ctrl+C line is already testable through `daemonStopping`'s fake ports (`apps/cli/unit/daemon-stopping.test.ts:188`, *"the wait sentence carries the limits it was given"*).

3. **`describeFilter` is called by only one source file, and its test pins the long row.** The only caller is `describeFilters` (`filter.ts:611-613`), which only `daemon.ts:593` calls. But `packages/conductor/unit/filter.test.ts:423` asserts `lines[3]` contains `'an attempt   up to 53 implement runs'`. Add an option to `describeFilter` and `describeFilters`, for example `{ attempt: 'whole' | 'run' }`, with **`'whole'` as the default**. Then that test and anything else stay unchanged, and only `daemon.ts:593` passes `verbose ? 'whole' : 'run'`. `verbose` is already in scope there: `daemonCommand`'s parameter (`daemon.ts:473-478`), which is true for `lingtai daemon` and `restart`. `describeFilter` gets the pairs from `filterFacts` (`filter.ts:550`) and replaces only the value of the `an attempt` pair, so `filterFacts` stays unchanged byte for byte.

## The short form

Add `runBound(limits: CeilingLimits): string` in `ceiling.ts`, beside `attemptCeiling`. It is built only from `wall`, `turns` and `usd`, with `formatTurns`. `formatTurns` prints `'no turn limit'` for unbounded (`packages/recipe/src/duration.ts:63-64`), not "turns unbounded" as the ticket's example says. Use its words unchanged and put them where they read correctly:

- `up to 2h and 300 turns a run`
- `up to 2h, 300 turns and $5 a run` (the same comma-and-`and` shape `ceilingReading` uses at `ceiling.ts:69-71`)
- `up to 2h a run, no turn limit` (unbounded turns; with usd: `up to 2h and $5 a run, no turn limit`)

`steps` and `triage` are ignored on purpose. The ticket's `limits.steps` edge already says so.

`wallLimit` (`wall-limit.ts:31-38`) keeps its structure: no filters, one project unnamed, several named and joined with `; `, and an unresolved recipe given as *"its recipe could not be read, so by default …"*. Only `attemptCeiling` → `runBound` changes, in `clause` and in `defaultCeiling`. Rename `defaultCeiling` to `defaultBound` or similar, and keep it computed from `LIMIT_DEFAULTS.run`, so the defaults still cannot drift from the schema. `LIMIT_DEFAULTS.run` carries no `usd`, so the default line never names dollars. Update `wallLimit`'s doc: it says *"as `attemptCeiling(filter.limits)` — the same call the startup block and `lingtai doctor` make"*, which stops being true. `ports.limits` (`daemon.ts:680`) is `wallLimit(filters)` computed at start, so the Ctrl+C line becomes short without any other change.

## Each drain, by the three cases of `held`

| `held` | limits clause |
|---|---|
| `[]` (a read that succeeded and found nothing) | none |
| `null` (unread) | the short clause, after the existing "could not be read" words |
| some | the short clause, per project |

- **Ctrl+C** (`daemon.ts:375`): decide by `attempts`, not by `held.attempts`. `held.attempts` is true for `null` too (`daemon.ts:334-335`), which is the right answer here. When `attempts` is `[]`, drop *"an attempt is the agents, the steps and the merge lane. What one may spend is …"*. If a walk is held or unread, keep *"It is waiting, not hung."* alone, because the walk named in the first line is still being waited on. If nothing is held, print no muted wait line at all. The second-press line before it (`daemon.ts:356`) is unchanged.
- **shutdown, `--timeout` and `--force` branches**: no limits clause today (`daemon.ts:1087`, `1073`), and none after.
- **restart / service** with nothing in flight: the "draining — nothing is in flight." line stays. Only the next line, *"an attempt is … What one may spend is …"*, goes.

## Tests

- `filter.test.ts` (or a `ceiling` test beside it): `runBound` with usd set, usd absent, and `turns: 'unbounded'` / `UNBOUNDED`. Assert the parts — the wall, `formatTurns`'s phrase, `$N` and `a run` — and `not.toContain('implement runs')`. Also call `describeFilter` once with each option: the `'run'` row contains `a run` and not `implement runs a ticket`, and the default row still contains `up to 53 implement runs`. Leave `filterFacts`'s existing assertions untouched; they are what shows it did not change.
- `apps/cli/unit/wall-limit.test.ts`: the four cases it has today stay, plus `not.toContain('implement runs a ticket')` on each. The fixture's `turns: 'none'` (`wall-limit.test.ts:15`) is not a `TurnLimit` the function recognises. Check that the "no 300 turns" case still means what it says once the output is this short.
- The shutdown builder: `[]` → no `take as long as`, no `a run`; `['x#1']` and two projects' limits → both clauses; `null` → keeps the clause.
- `daemon-stopping.test.ts`: there is already a world with `limits: 'THE-RECIPES-CEILING'` (line 188). Add a case with `inFlight` answering `[]` and no walks: the sentinel is absent. The unread case (line 197 onward): the sentinel is present.
- `restart-order.test.ts:56` fakes `limits`. Add the empty and unread cases there or in a pure test of the extracted line.

No integration test quotes any of these sentences: a search of every `*/integration` directory for `What one may spend`, `can take as long as` and `implement runs a ticket` finds nothing. The unit tests above are the whole check, and `pnpm test` reaches them.

## Out of the diff, named

**ADR 0102 §8 contradicts the new behaviour.** `doc/decisions/0102-one-conductor-holds-the-lock.md:101-102` says *"A drain can last as long as the attempt ceiling … and the command prints that limit up front"*, and lines 116-117 say *"The limit printed is each project's own `attemptCeiling`"*. After this change neither is true: the drain prints a run's bound, and nothing when idle. The ticket puts documentation out of scope, so this diff leaves 0102 alone.

Two rules disagree on how 0102 should change:
- This pass's instructions say the decisions are append-only, so the answer is a superseding file rather than an edit.
- The repository's `CLAUDE.md` says *"A decision that changes is an edit to its topic's ADR"* for `doc/decisions/` (0100 onward).

Whichever rule the follow-up uses, it has to replace both bullets. It is not this ticket's commit.

`doc/operating.md` is the same: a separate documentation ticket.
