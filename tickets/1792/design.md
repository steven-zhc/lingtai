# #1792 — the shape of the change

## The decision: the conductor returns a `Thing`'s fields, and the CLI draws them with `things`

`describeFilter`/`describeFilters` (`packages/conductor/src/filter.ts:545`, `:631`) stop returning lines. Each project becomes a plain record, `{ name, failed, facts }`. Its shape matches `Thing` in `apps/cli/src/output.ts:92`, but it is declared in the conductor. That keeps the import running one way, as the ticket's *Watch out* requires: TypeScript's structural typing lets the CLI pass the record straight to `things()` with no import from `apps/cli`.

**#1771's renderer is already here.** `thing`/`things` exist at `output.ts:110` and `:121`, and `status`, `report`, `doctor` and `backlog` already call them. Its doc comment fits this case: *"Drawn with `✗` before the name; the reason is then the first fact."* (`output.ts:97`), and *"a list goes in a `section`, which adds the second level"* (`output.ts:107`). Don't write another renderer. Draw this at `daemon.ts:586` as `section('Projects', things(describeFilters(filters, …)))`. When nothing is registered, the existing `no project registered — run lingtai add <owner>/<repo>` line (`daemon.ts:584`) becomes that section's only body line rather than a bare line, so the heading is always printed. `Projects` follows `status`'s headings (`section('Project', …)` at `status.ts:868`, `section('Locks', …)` at `:865`).

`NAME_WIDTH`, `FACT_KEY_WIDTH` and both `padEnd` calls (`filter.ts:528`, `:546-556`, `:577`) are deleted. Alignment comes from `keyValues` (`output.ts:86`), which measures with `width` and paints keys `muted`. Delete or rewrite the doc comment at `filter.ts:530-544`, since it draws the old padded block.

## `filterFacts` does not change

`filterFacts` (`filter.ts:585`) has a second reader, `lingtai status`. That command puts its pairs into the `facts` field of its JSON (`status.ts:496`, `:503`) and draws them under `Project` (`status.ts:875`). The ticket says *"a human line may change, a JSON field may not"*, and every other command is out of scope. So the invalid-recipe pairs `['recipe', 'INVALID — …']` and `['', 'nothing will be taken from this project']` stay exactly as they are.

`describeFilter` builds its own facts for a bad recipe:

- `failed: true`
- facts `[['recipe', `invalid — ${filter.problem}`], ['takes', 'nothing from this project']]`

The reason is the first fact, as `Thing` asks, and no fact has an empty key. The words stay those of `filterFacts`: the problem text is the same `oneLine(err.message)` (`filter.ts:491`). That still satisfies #76's *"the same words, so the two cannot disagree"* (`filter.ts:582`).

For a resolved recipe, the facts are `filterFacts(filter)` with the `an attempt` override (`filter.ts:553-554`, #1579) still applied inside the conductor. `runBoundOf` lives there, and the CLI should not learn that rule. Today the recipe hash and ref are printed on the name line (`filter.ts:555`). They now become the first fact, `recipe`, which is already the first pair of `filterFacts`. The value stays unpainted. 0121 §2 allows `muted` on a hash, but painting it would mean the CLI picking one value out of a string, and the ticket does not ask for that.

## The other three lines and `✓ started`

- **`daemon.ts:362`, `:371`, `:941`:** drop `paint.muted` and print the sentences plain. `:361`'s `paint.held` stays, because its comment ties it to the board's `chip held`.
- **`cli.ts:1302`:** always pass `() => console.log(`${symbol.pass()} started`)`. `restart` calls `daemonCommand` with its own `restarted` callback (`daemon.ts:1183-1188`), so it is unaffected. `announce` fires once the lock is won (`daemon.ts:512`). That is before the filters at `:586`, so `✓ started` stays above the `Projects` heading.

## The daemon's log

A supervised daemon's stdout is a file, so it is not a TTY. `coloured()` then returns false unless `FORCE_COLOR` is set (`packages/env/src/colour.ts:57-65`), and the log gets the plain layout: the same lines with no escape codes, which is what the plain-mode rule asks for. I could not read a live log to confirm what one looks like. To settle it, read a `ConductorStarted` event (the start that `noteStart` records, `daemon.ts:560`) and compare its time with the matching block in `~/.lingtai/` service log.

## Tests

- **`packages/conductor/unit/filter.test.ts:400-460`** pins the padded strings, for example `/^lingtai\s+recipe [0-9a-f]{12} from main$/` and `'picks up     bug > …'`. Rewrite those cases to assert the returned records: the facts' keys and values, `failed`, and the reason as the first fact. Keep the #1579 `an attempt` cases, run against the record. Keep the assertion at `:446` that `filterFacts` still carries the whole count; it is the claim that `status` did not move.
- **A new CLI unit test** draws a fixed `describeFilters` result through the function `daemon.ts:586` now calls, with `paintOn({ isTTY: false })`. Lift that function out so it can be tested; one or two lines are enough. Assert:
  - no ESC byte in the output;
  - `Projects` is the first line;
  - a failed project's name line starts with `✗ `;
  - its first fact line contains `recipe` and the problem.

  This is the *Done when* plain-mode check. It runs in the unit half, so nothing here depends on `pnpm test:integration`.
