The wrapper goes in `apps/cli/src/evals/layout.ts`, beside `recording`, and nowhere else. `packages/verify` does not change. Production's handling of a failed read is out of scope, and the runner already swallows the failure with `Effect.result` at `run.ts:974`, `:983`, `:1001` and `:1053`. So only a wrapper around the `Page` the eval hands it can see the failure when it happens.

## Where it goes

- **`Recording` gets one more field**, something like `broken: string | null`. It is the *first* measurement failure of this case's run. A later one never overwrites it, and a clean second try never clears it. That is the ticket's "keep the failure when it happens".
- **`runCase` wraps `deps.browser`** before it calls `runCases` (`layout.ts:250-260`). The wrapped `Browser.useCase` hands `body` a `Page` that is the real one except for three methods:
  - `seen(ref, box)`, `window()` and `unstyled()` get an `Effect.tapError` that records the call and the `PageError`'s own `message` into `rec.broken` when it is still null, then fails exactly as before. The runner must still see the failure and take its retry path. Change nothing the runner observes.
  - Every other method passes through, `picture` included. The edge "`Page.picture` fails: not a stop" then follows from leaving it alone. The real `picture` measures with its own `seenOf` (`playwright.ts:553`), not `page.seen`, so wrapping `seen` does not reach the picture either.
- **Build the wrapper in `runCase`, not in `evalsMain`.** `runCase` is the one place both the `--dry` loop (`run.ts:176`) and the paid loop (`run.ts:245`) go through, and it makes a fresh `Recording` on every call (`layout.ts:250`). That is what makes the Done-when case "a paid run whose free check was clean" work with no extra code. The free check's run and each of the three paid runs get their own `rec`, so a read that fails only from the case's second run is caught there. Nothing in `run.ts` needs to change. `line` already prints `STOP   <name>: <why>` (`run.ts:52`), and both loops already `return 1` on a `stop` (`:180`, `:261`).
- **Record on an Effect failure only, never on what came back or on a step's message.** The other edges in the ticket follow from that, with no special case:
  - A hidden element succeeds: `Seen` is `{ hidden }`, and `hiddenRed` at `run.ts:977` decides it.
  - A null answer never reaches `seen`: `run.ts:940-943`.
  - A ref not in the snapshot is refused before any read: `run.ts:946-950`.
  - One ref for both is refused before any read: `run.ts:951-955`.

  Don't add code for these. The tests prove them.
- **The `rec.broken` message names the call and gives the browser's words**, e.g. `the page broke: seen(e3) failed: <message>` or `the page broke: window() failed: <message>`. The ref is part of naming the call. Don't add the case name: `line` adds it.

## Where it goes in `stopOf` (the decision that isn't in the ticket)

Check `rec.broken` after `summary.end !== 'finished'` (`layout.ts:227`) and before the open-step and layout-step checks (`:229-232`).

- **Why after `end`:**
  - On Ctrl+C, `deps.signal` aborts the case's own controller (`run.ts:161-163`) and the browser is torn down. A read in flight then fails with a `PageError` that is the interruption's doing, not the page's. That run already stops as `the run ended interrupted` today, and the ticket says Ctrl+C stays unchanged.
  - The cost cap never reaches `stopOf`'s result at all. `realRun` breaks on `ledger.halt` before printing or returning (`run.ts:258-259`), and that stays first.
  - Ctrl+C does *not* set `ledger.halt`: only the cap and the one-call limit do (`score.ts:86-87`, `:107`). So ordering `end` ahead of `broken` is what keeps an interrupted paid run reading as an interruption.
- **Why before the step checks:** a failed `window` leaves the layout step `failed`, which the check at `:230` lets through today. An `unstyled` failure leaves the step however the measurement went (`run.ts:1053-1054`, "When the page cannot be asked, the step runs as it always did"). Either way the broken page has to be what the stop says, whatever status the step ended on.

## Existing tests that will move

`browserOf`'s fake `seen` fails with `no such element` for any ref not in `places` (`apps/cli/unit/evals-layout.test.ts:35-38`). Go through every test in `the grade of one run` (`:97-191`) and `evalsMain, the real run` (`:372-`). Look for any that reaches `seen` with a ref the fake doesn't place and still expects a grade. Under this change such a test is a stop, and it should be: it was grading a broken measurement. Give the fake the rect (or `{ hidden: true }` where the case means hidden) rather than weakening the new rule. Say in the commit which tests changed and why.

Add failure switches to the fake as options on `Opts`, not as a second fake:
- which call fails (`seen`, `window`, `unstyled`);
- whether it fails only on the first try;
- from which `useCase` invocation it starts failing. This needs a counter on the fake `Browser`, because the free check is the case's first invocation and the paid run's `n = 1` is its second.

For "writes nothing under `results/`", assert that no `fs.write` path starts with `join(evalsDir, 'layout', 'results')`. The early `return 1` at `run.ts:261` already skips the summary write at `:286-287`, so this pins the ordering rather than adding code.

## What isn't in question

- **ADR 0133 §8** (`doc/decisions/0133-a-prompt-is-measured-by-evals.md:223-224`) says: "A fault of the eval's own is never the model's: a page that broke or a measurement that failed makes the run *interrupted*." A stop with exit 1 and no score is that rule, minus the saved result, which the ticket leaves to #2013. There is no contradiction and no superseding ADR.
- **No new IO.** The wrapper is `Effect.tapError` over Effects that already exist, with no `async` and no `Effect.run*`, so the ratchet can't move.
- **Everything here is unit-level**, against the fake `Browser` in `evals-layout.test.ts`. No integration test is needed or wanted.
- **The ticket's line numbers are one off in places.** The reads are at `run.ts:974`, `:983`, `:1001` and `:1053` in this worktree. Cite what the code says when you commit.
