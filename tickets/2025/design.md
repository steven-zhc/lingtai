---

# #2025: design note

## The ticket's line numbers have moved

The ticket was checked at `c0d11b190`. HEAD is now `904c0dc30`: #2023 and #2024 landed on top, and `dfdfd9f93` added the `before()` block. Use these anchors:

| Ticket says | Now | What it is |
|---|---|---|
| `run.ts:637-699` | `run.ts:638-720` | the outer `Effect.scoped`: launch at `:640`, serve at `:647`, free-check loop at `:671-700`, `realRun` at `:718` |
| `run.ts:683-692` | `run.ts:684-693` | *"A paid run's free check says a line only for a problem."* |
| `run.ts:1133` | `run.ts:1166` | `Effect.forEach(cases, toEnd, { concurrency: CASES_AT_ONCE })` |
| `run.ts:1119-1127` | `run.ts:1152-1161` | the completed `record`, `return { done: record }` |
| `run.ts:1096` | `run.ts:1129` | a fault's own line |
| `run.ts:1041-1047` | `run.ts:1074-1084` | `write`, *"could not write …"* |
| `run.ts:1275/1285/1290` | `run.ts:1308`, `:1318`, `:1323` | row 1, no summary model, already aborted |
| `run.ts:1289-1308` | `run.ts:1322-1342` | the summary's two-attempt loop |
| `run.ts:1590-1595` | `run.ts:1623-1628` | the SIGINT listener |
| `report.ts:54` `runsOf` | `report.ts:71` | not exported; `secs` at `:13` already is |
| `evals/adopt.ts:33` | same | `caseRight` (`@lingtai/evals/adopt`, as `store.ts:5` imports it) |

## One object owns the moving line

`evalsMain` builds one small holder from `deps.spinner` when it starts. Call it `progress`. It has `begin(plain, moving)`, `set(moving)` and `end()`:

- `begin` prints the plain line through `deps.out` and, if there is a factory, makes and starts a spinner.
- `end` is idempotent: it clears only an active spinner, then forgets it.
- `begin` asserts that nothing is active. If something is, treat it as a bug and throw (a defect), so the overlap tests fail loudly rather than drawing two spinners.

With no factory, `set` and `end` do nothing, and `begin` only prints. This is what gives "no two waits overlap" a single place to be true, instead of three call sites each keeping it.

## Each wait's lifetime is different, because each one's scope is different

**The free check: add a finalizer to the outer scope, and also clear explicitly before `realRun`. Do not open a nested scope.**

- Call `progress.begin` just before `deps.launch()` at `:640`, inside the existing `Effect.gen`, and only when `!parsed.dry`. `--dry` runs the same loop (`:686`) and must stay byte-identical.
- In the same step, register `Effect.addFinalizer(() => Effect.sync(progress.end))` on the outer scope. That finalizer covers every early return: `:641-643` (no browser), `:696` (fault), `:714-716` (wrong answer), and any defect.
- On the success path, call `progress.end()` explicitly right before `:718`. That way the spinner is gone before `realRun`'s file reads and before `before()` prints at `:1048-1071`.
- When the outer scope closes later, the finalizer finds nothing active and does nothing.
- Why not a nested scope: `realRun` is called inside the outer scope, and `one` closes over `browser.success` and `job.base` (`:651-665`). A nested `Effect.scoped` holding launch and serve would release the browser before the exam.
- Call `progress.set('免费检查：k / N')` after `total += 1` at `:694`. N is `jobs[0].cases.length`, because a paid run has one job (`:718` takes `served[0]`).

**The exam:** wrap only the `forEach` at `:1166` in `Effect.acquireUseRelease(begin, () => forEach, end)`. The existing `Effect.ensuring(removeEventListener…)` stays on the inner effect. Nothing else belongs in this wait.

**The summary: this is the trap the ticket does not name.**

- `adviceOf` returns `Effect<Advice, never, Scope.Scope>` (`:1305`), and that scope is the one opened at `:638`. It closes only after the report has been printed at `:1245-1260`.
- So an `acquireRelease` inside `adviceOf` would keep the spinner alive through the final output. Use `Effect.ensuring(Effect.sync(progress.end))` around the `for` loop at `:1322-1341` instead.
- Call `begin` lazily inside the loop, after the `if (i.signal.aborted) break` at `:1323`, guarded by a local `started` flag. That gives two attempts one start, and no start when the run is already aborted, at row 1 (`:1308`), or with no summary model (`:1318`).
- Pass `progress` in through `AdviceInput`.
- The plain line uses `SUMMARY_MODEL` (`@lingtai/evals/summary`, imported at `:35`).

## The finished-case line

- Print it in `toEnd`, in one `Effect.sync` just before `return { done: record }` at `:1161`, with no `yield*` between the counter increment and `deps.out`. Update the moving line from the same counter in the same sync block.
- Only that return gets a line. The `{ done: null }` returns at `:1101`, `:1126` and `:1139` do not.
- For an ordinary case:
  - right or wrong is `caseRight(runs.map((r) => r.right))`;
  - the runs are `runsOf`, exported;
  - the time is `secs(sum(runs.map((r) => r.seconds)))`.
- `record` is `Omit<CaseRecord, 'right'>`, so export `runsOf` with its parameter narrowed to `{ runs: readonly { right: boolean }[] }`. Its body only reads `c.runs` (`report.ts:71-75`), so the report's callers don't change.
- A held-out case's line is a constant with the number prepended, and is computed before `record` is consulted at all. Build it in a branch taken on `c.heldOut` alone, so that no field of a held-out record can reach the string.

Put the line builders (the three waits' plain and moving texts, and the finished line) as pure functions in `apps/cli/src/evals/terminal.ts`, beside `before()` (`terminal.ts:54`). There they can be tested without `evalsMain`.

## Who may have a moving line, and the second Ctrl+C

Both live at the entry (`run.ts:1618`) and in two exported functions beside it. `evalsMain` never sees `process`.

- `movingLineAllowed({ tty, coloured, ci }): boolean` returns `tty && coloured && !ci`.
  - The entry passes `process.stdout.isTTY === true`, `coloured(process.stdout)` and `process.env['CI'] !== undefined`.
  - `coloured` (`packages/env/src/colour.ts:57-65`) reads `NO_COLOR`, `TERM` and `FORCE_COLOR` itself, and nothing in `packages/env` reads `CI`, so the entry reads `CI` itself.
- `tracked(make: () => Spinner)` returns `{ factory, clearActive }`. It wraps each spinner so that `start` records it as the active one and `clear` clears it and unsets it.
  - `clearActive` does nothing when nothing is active. ora's `clear()` still writes `cursorTo(0)` on a TTY when there are no rows to clear (`node_modules/.pnpm/ora@9.4.1/node_modules/ora/index.js:353-377`), so "nothing happens" has to be our own flag, not ora's.
  - The entry sets `spinner: tracked(() => oraSpinner(process.stdout)).factory` only when `movingLineAllowed(...)` is true.
- `secondPress({ clear, exit })` calls `clear()` and then `exit(130)`. The existing listener at `:1623` replaces `process.exit(130)` with `secondPress({ clear: clearActive, exit: (c) => process.exit(c) })`. Add no second listener: `steps.ts:39-40` explains why the count of SIGINT listeners matters.
- The first press's `console.log` at `:1626` writes while a spinner may be moving. ora redraws around it, as it does for every `deps.out`.

Importing `oraSpinner` and `Spinner` from `../steps.ts` into `evals/run.ts` is the direction `evals-not-in-cli.test.ts` allows. Nothing in `steps.ts` imports from `evals/`.

## Tests that will move

- `evals-run.test.ts:297-311`: its comment says *"Before the paid run's own lines there is nothing"*, which stops being true. Replace it as the ticket says. The `broken` half (`:304-310`) keeps its one `错  ` line.
- `headingOf` must still find the report's heading past the new lines. Read it before relying on it.
- The fake spinner in tests is a plain `Spinner` that pushes `start`, `message` and `clear` into the same ordered event array as the fake model's asks and the `launch`/`serve` finalizers. Those finalizers are `Effect.acquireRelease` in the test's own `launch` and `serve` deps.

## What this does not change

- No ADR is contradicted. ADR 0133 §8 (a held-out case stays unseen) is what the constant held-out line satisfies.
- The ratchet cost is nothing new: every addition is `Effect.sync`, `Effect.addFinalizer`, `acquireUseRelease` or `ensuring`, with no `async` and no `Effect.run*`. The entry's existing `Effect.runPromiseExit` at `:1652` is the only run call.
- No claim here depends on the log. Everything is checkable with unit tests through `evalsMain` and the three exported functions. Nothing needs `pnpm test:integration` or a paid run.
