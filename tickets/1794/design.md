# #1794 design: restart draws refusals and doctor failures as ✗ things

## Where the rule lives

The rules on lists of things, two indent levels and bold come from 0121 as amended in `f4d6fa947`. That commit is on `main` but **not in this worktree's `HEAD`** (`git merge-base --is-ancestor f4d6fa947 HEAD` fails). `doc/decisions/0121-the-cli-output-and-input-contract.md` here stops at the 2026-11-30 amendment. Read the rule with `git show main:doc/decisions/0121-the-cli-output-and-input-contract.md`:

> A thing that was refused or failed is the same block with `✗` before its name and the reason as its first fact. … Indentation has two levels and no third. … no command writes its own leading spaces or paints its own colour.

The renderer for #1771 is already here: `Thing`, `thing()`, `things()`, `under()`, `symbol` (`apps/cli/src/output.ts:62-127`). `thing()` draws `✗` from `failed: true`, puts the name at column 0 and the facts two columns in (`:110-118`). Under `under()` (`:76-78`) that puts the name at 2 and the facts at 4, which is exactly the two levels. Do not touch `output.ts`. Nothing in this design contradicts an accepted ADR.

## The decision the ticket leaves open: a refusal has no name

`Refusal` is `{ line, waiver }` (`restart.ts:251-254`). The ticket wants "`✗` and name, then reason and waiver as facts", so every refusal needs a name.

- **Add `name: string` to `Refusal`.** It is a short lower-case noun phrase with no flag and no ADR citation, for example `commit not pushed`, `worktree dirty`, `doctor failing`, `checkout moved`, `shutdown standing`.
- **Set it at each construction site:**
  - `planRestart` (`:302`, `:312`, `:322`, `:329`, `:340`)
  - `startRefusals` (`:411`, `:421`, `:428`, `:436`, `:445`)
  - the inline refusals (`:842`, `:863`, `:948`, `:1004`, `:1035`, `:1129`, `:1213`, `:1262`, `:1323`)
- **Identity refusals:** map `r.what` (`'unestablished' | 'unpushed' | 'dirty'`, `packages/daemon/src/currency.ts:277,284,295`) to a name inside `restart.ts:293`. Leave `currency.ts` alone: it belongs to `packages/daemon` and is out of scope.
- **Keep `line` verbatim as the `reason` fact.** Do not shorten or reword it. That fact is the first fact on each thing.

**Why keep `line` verbatim:** the `RESTART_GUARDS` scenes in `apps/cli/integration/restart.test.ts:778-869` assert `out.said` `toContain(…)` substrings of each `line`, for example `'582a0f8 is not reachable from origin/main'` (`:781`) and `'lingtai doctor reports 2 failed check(s)'` (`:790`). `:981` asserts `'--dirty: '`. That file is the integration half (803 s), so nothing in this pass can run it. It stays green only if every `line` lands **unbroken on one rendered line**, which 0121 §4 already requires ("A line is never wrapped by the command"). `keyValues` does not wrap. The unit claim that stands in for it is listed under *Tests*.

## `sayRefusal` → `refusalLines`

- Add a pure function `refusalLines(heading: string, because: readonly Refusal[]): string[]` that returns `[heading(title), ...under(things(because.map(toThing)))]`.
- `toThing` is `{ name: r.name, failed: true, facts: [['reason', r.line], …(r.waiver ? [['override', `${r.waiver} starts in spite of this one, when you have read it and mean it.`]] : [])] }`.
  - A null waiver gets **no** fact, as the comment at `:1364-1365` says: "A refusal with no flag says so by having none."
- `sayRefusal` (`:1360`) stays as the call sites' entry point: `for (const l of refusalLines(…)) log(l)`.
  - It stays synchronous, at the same call sites, before the same `return { ok: false … }`.
  - So the order and the "before anything drains" guarantee do not move: each array comes from `planRestart`/`startRefusals` and is drawn in array order.
- Headings lose the colon and the red: `'not restarting:'` becomes `not restarting`, drawn by `heading()` (accent). The `✗` on each thing carries the failure (0121 §3: the glyph and the words carry the meaning).
- `openDaemon`'s block (`:548-550`) uses the same `refusalLines('not starting', refused)`.
  - The closing sentence at `:550` (`Nothing started, and no daemon is running: …`) stays flush left after the block, in plain text.

## `formatFailures`

- Keep the signature `(results, failed) => string`. Then `world.ts:306` (`console.log(formatFailures(report.results, failed))`) needs no edit, and `upgrade`'s output changes with restart, as the ticket expects.
- Inside it, build `Thing[]` and join `[verdict, ...under(things(ts))]`.
- **Verdict line:**
  - `${symbol.pass()} doctor: nothing failed`, or `… nothing failed that this restart does not answer`.
  - `${symbol.fail()} doctor: N check(s) FAILED`.
  - The glyph is in its own `paint` and the words are plain. `FAILED` stays upper case to match doctor's own summary (`doctor.ts:4855`).
- **Gating failure:** `{ name: r.name, failed: true, facts: [['reason', r.detail]] }`.
- **Failure a restart answers** (now `paint.held` at `:1555`): it did fail, so it is `failed: true` with facts `[['reason', r.detail], ['refuses', 'no — a restart is its remedy']]`. Draw these after the gating ones, as today.

## Repaints

- **The rule:** `held` stays only on a line about a shutdown a person asked for (0121 §2: "held by a person"). Amber stays only where a person is being waited on. Everything else is plain, or `✗` where the step failed.
- **Overrides and lock lines:**
  - `:896` overrides: plain. Keep the text `${waiver}: ${line}`, because `:981` pins `'--dirty: '`.
  - `:1062` `--timeout is not applied`: plain.
  - `:1440` `could not ask who holds the lock`: plain. Its text is pinned in the unit test `wait-for-the-lock-count.test.ts:37`, so the words must not change.
- **Failed steps get `${symbol.fail()} ` and plain words:**
  - `:467` `lostTheLock`. It exits 1. Keep `the lock was taken first`, pinned at `restart.test.ts:869`.
  - `:1239` `nothing was started: the drain above did not finish`.
- **Plain:**
  - `:1288` (the conductor started and the board did not; the verdict on that comes at `:1343`).
- **Not in the ticket's list, but plain under the same rule:**
  - `:1119` (no request is standing, so no person holds anything).
  - `:1227` (the supervisor keeps the daemon).
  - `:1247` (the board's job did not stop).
- **Keep `held`:** `:993`, `:1023`, `:1055`, `:1072`, `:1115` and `:1200`. Each of these names a drain a person asked for.

## What does not move

- The words of every `line`.
- Exit codes and the stdout/stderr split: `log` stays `console.log` (`:968`). Default `Ink` is `paint`.
- Every event and every refusal condition.
- `restart` has no `--json` (no `json` anywhere in `restart.ts`), so no document can change.

## Tests (unit, runnable)

- **New `apps/cli/unit/restart-render.test.ts`, on fixed `Refusal[]` and fixed doctor results:**
  - **One line per refusal:** each `line` appears whole on exactly one line of the stripped output, in input order.
  - **Override fact:** the `override` fact appears only when `waiver` is non-null.
  - **Indentation:** no line is indented more than 4 columns.
  - **Plain mode:** under `NO_COLOR=1` (`service-status.test.ts:7-13`) the output contains no `\x1b[`.
  - **Colour mode:** with `FORCE_COLOR=1, TERM=xterm` (`service-status.test.ts:209-212`) the output is the same text after `stripColour`.
  - **`formatFailures`** gets the same checks, in all three branches.
- **Existing tests to update, not delete:**
  - `restart-order.test.ts:96,106` (`'not restarting:'`).
  - `open-daemon.test.ts:38` (`'not starting:'`).
- **Typecheck:** `plan.because` in `integration/restart.test.ts` is read only through `.line`/`.waiver`, and the `toEqual([])` at `:417-424` is unaffected. `pnpm typecheck` covers that file once `name` is required.
