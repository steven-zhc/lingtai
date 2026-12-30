---
(no seeds)
---

Strike that: this ticket touches no seed, so there is no frontmatter block. The note follows.

# #1995: design note

## Where it goes

| File | What it holds |
|---|---|
| `apps/cli/src/evals/layout.ts` | Everything that can be tested without IO. It reads `case.json`, checks the labels against a snapshot, holds the dry `Model`, wraps the `Model` to record its calls, and grades a run. It does no IO except a `readCases(dir)` Effect. |
| `apps/cli/src/evals/run.ts` | The host. It reads the arguments, starts the server and the browser, runs `runCases` once for each case, prints the grades and sets the exit code. It contains the single `Effect.run*`, under `if (import.meta.main)` as in `apps/cli/src/cli-diff.ts:119`. Export the main Effect (`evalsMain(args, deps)`) so the unit tests can run it with a fake `Browser` and a fake server. |
| `package.json` | `"evals": "node apps/cli/src/evals/run.ts"`, written the same way as the `lingtai` script (`package.json:19`). |
| `evals/layout/cases/<name>/{page.html,case.json}` | The four cases. |
| `packages/domain/unit/effect-ratchet.test.ts:106` | One new row in `HOST_EDGES`: `{ path: 'apps/cli/src/evals/run.ts', async: 0, run: 1, reason: … }`. Change nothing in `effect-ratchet.baseline.json`. |

`run.ts` contains no `async` function. The server is `node:http` inside `Effect.acquireRelease`, and so is the browser. The program runs once, as `Effect.runPromiseExit(main, { signal })`, and a SIGINT handler aborts that `signal`. Interrupting the fiber runs both releases, which covers the Ctrl+C edge without a handler of its own.

## The decision the ticket leaves to code: what the grade reads

**Read the snapshot from the prompt, and resolve refs the same way production does.** The wrapped `Model` sees only `{ prompt, … }` (`packages/verify/src/ports.ts:54`). `placePrompt` puts the snapshot last, after `\nSnapshot:\n` (`packages/verify/src/run.ts:126`). The wrapper therefore takes everything after the last `\nSnapshot:\n` as the snapshot for that call.

To match a label against a line, use production's own normalisation. Today it is private:

- `snapshotLine` trims the line and strips the leading `- ` (`run.ts:362`).
- `hasRef` reads `[ref=…]` only from the line's metadata, not from quoted page text (`run.ts:355-357`).

Export both from `packages/verify/src/run.ts` and from `index.ts`, next to `placePrompt`. Do not copy them. A label resolves as follows:

- It matches the lines whose normalised text starts with the label (the ` #N` suffix removed first).
- It resolves to the N-th such line, counted down the page.
- Its ref is that line's `[ref=…]`.

In the unit tests, build every fake prompt by calling `placePrompt` itself. A change to its wording then moves the tests with it, which is the ticket's "a prompt changes later" edge. They go red only if the snapshot stops being the tail of the prompt.

**Grade from the recorded answers, never from the step's message.** For each case the wrapper records every call as `{ snapshot, answer: ModelAnswer }`.

- *Other elements* is decided only by comparing `asPlace`-shaped `{a, b}` from the first call with the label refs resolved on **that call's** snapshot.
- The comparison is ordered: `a` against label `a`, `b` against label `b`. A swapped pair counts as other elements.
- For `in the window`, compare `a` only.
- A null answer against a null label counts as the labelled element.

So in the absent-element case, a first answer of `a: null` grades *right* (`fail` was expected, the step is red, and nothing else was measured). The same answer on a page that has the element grades *not found*.

The step's status comes from `RunSummary.results[0].steps`:

- The open step is first and the layout step second.
- The run is graded only when `summary.end === 'finished'`, the open step `passed`, the layout step is `passed` or `failed`, and the use case is not `broken`. Anything else is a harness stop.

`runSteps` loops at most twice (`run.ts:808`), and it also asks again after a measurable answer whose `seen` failed (`run.ts:845`). The grade reads call 1 whatever happened. Call 2, if there is one, is reported as *recovered*: yes when it named the labelled elements, no otherwise.

## Label checks happen inside the wrapper, before the inner model

The snapshot exists only once the browser has the page open, so the labels are checked when the wrapper receives the case's first call, before it hands the call to the inner `Model`. A check that fails does three things:

1. It records the refusal: the case, the label, and *matches no line*, *matches 2 lines, give #N*, or *`absent` matches a line*.
2. It aborts the case's own `AbortController`, never the host's: the host makes one per case and a Ctrl+C on `deps.signal` is forwarded into it. Aborting `deps.signal` would interrupt the host fiber during the browser's asynchronous cleanup, before it printed STOP, and exit 130 without naming the case.
3. It returns `{ answer: null, failure: 'stopped', costUsd: 0 }`.

`runCases` then ends `interrupted`. The host, still running, sees the recorded refusal first and prints that instead of *interrupted*. No inner call was ever made, and the unit test checks that by counting the inner fake's calls: zero.

The check covers one case at a time, at that case's first call. #1996 should start a real run with a full `--dry` pass, so that every label is proven before any money is spent. Leave a comment saying so. Do not build it here.

## One `runCases` for each case, one browser and one server for the run

- The server serves `evals/layout/cases/` on `127.0.0.1:0`. It returns 404 for every path that leaves that directory once normalised (no `..`).
- Each case is the text `## <name>\n- do: open /<name>/page.html\n- <step>`, passed through `parseCases` (`packages/verify/src/cases.ts:280`). A parse refusal, or a step that is not `align` or `space`, is a form error named by case.
- `b` must be absent exactly when the step is `in the window`.
- `absent` is required when a label is `null`, and refused when no label is.
- Every other `RunDeps` member (`run.ts:138`) is a stand-in:
  - `spent` does nothing.
  - `stash` fails, since no case has a `look:`.
  - `write` collects outcomes in memory, because the command writes no file.
  - `between` is absent.
  - `base` is the server's origin.

Running each case through its own `runCases` gives the wrapper fresh state per case and makes `results[0]` that case's outcome.

A missing Chromium is `launchBrowser`'s own failure (`packages/verify/src/playwright.ts:649`), printed as it is, with a non-zero exit. Without `--dry`, the command prints that the real run is not built yet and exits 1, before it starts anything.

## The four cases

| Case | Labels | Expected |
|---|---|---|
| left-aligned | heading and logo, left edges equal | `pass` |
| `same space left and right of … in the window` | `a` only, 4 px more on one side | `fail` |
| padding hides crooked text | — | `fail` |
| missing element | `a: null`, with `absent` | `fail` |

The padded-heading case copies the `crooked` page in `packages/verify/integration/align.test.ts:39-44`: the boxes share an edge and the text does not.

## Tests

- **`apps/cli/unit/evals-layout.test.ts`** covers every item in the ticket's *Done when*. It uses a fake `Browser` whose `snapshot()` returns fixture text with `[ref=…]` lines, and whose `seen` and `window` return the rectangles you give it. The 404 case is the fake's `open` failing as `run.ts:552` reports it.
- **`apps/cli/unit/evals-not-in-cli.test.ts`** follows relative and workspace imports transitively from `apps/cli/src/entry.ts`. It uses `modulesOf` from `packages/domain/test/ts-modules.ts` (the ratchet imports it at `effect-ratchet.test.ts:26`) and asserts that no module under `apps/cli/src/evals/` is reached.
- **`apps/cli/integration/evals-layout.test.ts`** runs `evalsMain(['layout', '--dry'])` against the real cases. It is wrapped in `describe.skipIf(!chromiumInstalled)` as at `align.test.ts:20`. Write it and do not run it. Nothing before the merge checks it; the unit tests above stand in for it.

`pnpm fmt:check` covers `apps/**/*.ts` (`package.json:13`) but not `evals/**/*.json`, so the case files are not formatted by it.
