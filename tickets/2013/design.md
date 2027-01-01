# #2013 — design note

## Where it goes

- **`evals/adopt.ts`** (new, pure, no IO) holds the rule and nothing else for now: `RULES.runsPerCase = 3` and `confirmRuns = 3`, plus `needsConfirming(runs)` (exactly one of the first three is wrong) and `caseRight(runs)`. The trial's `evals/adopt.ts` at `f7e1b0c2b` has exactly these two functions; the comparison half below them is for #2015 and does not come over. `score.ts`'s `caseRight` (`apps/cli/src/evals/score.ts:32`, *"a case is right when all its runs are"*) is the rule this replaces, and it goes with the file.
- **`apps/cli/src/evals/ask.ts`** (new) is the recording model, the ledger and the failure rules (details below). Start from the trial's `recorded` (`git show f7e1b0c2b:apps/cli/src/evals/ask.ts`). Its `asking` counter is the right idea. Drop its `SUMMARY_USD` set-aside and change `RESERVE_USD` from 0.3 to 0.5: the ticket keeps back $0.50 for each call that is out, which is `limits.usd` (`apps/cli/src/verify.ts:141`).
- **`apps/cli/src/evals/store.ts`** (new) builds `result.json` and writes the run folder. **`report.ts`** (new) is a pure `reportOf(result) => string`, made from the saved form and nothing else, so its tests read a literal result and start no browser.
- **`run.ts`** keeps argument parsing, the free check and the browser. `realRun` (`run.ts:534-632`) is rewritten around the pieces above. `summaryOf`, `verdictOf` and the `results/<run>.md` write (`run.ts:622`) go, and `verdict === 'passes' ? 0 : 1` (`run.ts:630`) becomes *0 when finished*.
- **The ratchet.** `apps/cli/src/evals/run.ts` is the only `HOST_EDGES` row for evals (`packages/domain/unit/effect-ratchet.test.ts:109`). So `ask.ts`, `store.ts` and `report.ts` get no `async` and no `Effect.run*`. Everything in them is an `Effect`, and `nodeFs` (`run.ts:650`) is the only place a promise is wrapped.

## What selects what

Delete the rule that only the bare name `layout` may be a paid run (`run.ts:372`). The parsed `<eval>[/<scenario>[/<case>]]` already filters (`run.ts:422-432`). Without `--dry`, the eval must still be `layout`: #2014 widens that.

Delete the `--held-out` row from `FLAGS` (`run.ts:151`). In a paid run, a case name that resolves to a held-out case is refused with exit 2, by name. A scenario name simply filters held-out cases out, as today's `asked.filter((c) => !c.heldOut)` does.

`--dry` with no names keeps checking everything, held-out cases included (`run.ts:428-429`), and keeps its "different questions" line.

## The free check before a paid run

This is the same loop as `--dry` over the same selected cases (`run.ts:475-495`), but in paid mode `deps.out(lineOf(...))` (`run.ts:488`) is called only for a fault or a wrong case. On any problem it returns 1 before `realRun`, so nothing has been spent and the run folder does not exist yet. Keep today's order: make the folder (`mkdirNew`, `run.ts:547`) only after the check passes. A second run in the same minute is still refused by that `mkdir`.

## Concurrency: the unit is a case

Run the cases with `Effect.forEach(cases, runCaseToEnd, { concurrency: 4 })`. Inside one case, runs are sequential: three runs, then `needsConfirming` decides whether three more follow. Every run keeps its own stamp, `evals-layout-<run>-<scenario>-<case>-<n>`, as today (`run.ts:591`), with `n` going up to 6. Stamps already separate concurrent cases, and a stamp becomes a session id through `runStamp` (`evals/layout/entry.ts:105`).

**The cap check and the `asking += 1` must sit together, with no `yield*` between them** (the trial's `ask.ts` does this). Effect fibers only switch at a yield. So the check "total + (asking+1) × 0.50 > 5" is atomic across the four fibers only if nothing yields before the counter is raised. A test of four calls out at once — the ticket's *the cap with four calls out* — pins this. Give it a fake inner model that blocks on `Deferred`s.

A stop of any kind (the cap, a service stop, Ctrl+C) sets `ledger.halt`, and from then on every `ask` returns `{ answer: null, costUsd: 0, failure: 'stopped' }` and aborts its own case. That is today's `runCase` path at `run.ts:273-277`, which already turns such a reply into the case's fault. No `ask` is answered after a stop, including production's second ask.

A stopped run of a case is **not** graded and not saved as a run. The case goes to `notRun`, and its `stopped` field is set only for the case whose own fault or service failure caused the stop; every other unfinished case gets `null`. `stoppedBy` is `'case'` for a Fault or a service stop, `'cap'` or `'ctrl-c'` otherwise. A Fault's `kind` (`evals/define.ts:15`, `'page' | 'measurement' | 'case'`) maps to `stopped` by name. `'service'` comes only from `ask.ts`.

**Calls still out are waited for, not interrupted.** The halt aborts the case's *own* controller only. That ends the case's page work, but the ledger keeps counting the in-flight `inner.ask` until it returns. If the abort reaches the runtime through `q.signal` and the call comes back cut short, it counts $0.10 as unpriced (the trial counts it in `Effect.onInterrupt`, `ask.ts`). `forEach` returning is what guarantees every call is counted before `store.ts` writes.

## The recording model: one logical ask, at most two calls

`ask.ts` wraps production's port. For each ask, it makes the call and classifies the reply:

- **`failure === null`, or `misfit === true`** (`apps/cli/src/verify.ts:164`) — hand it to production unchanged.
- **`out-of-usd: …`** (`packages/agent/src/claude-code.ts:396`) **or a cancel** — stop the whole run at once, with no second call.
  - **Cancel:** there is no separate cancel kind. `acp.ts:708` appends *"the turn was cancelled"* to another kind's detail, so a cancel is a reply that comes back while `q.signal.aborted` is true.
  - **A cancel caused by our own stop** — `ledger.halt` was already set when it came back — is not a second stop and does not change `stoppedBy`.
- **Any other non-null failure** is a service failure. Its kind is the text before the first `:`, so `timeout` or anything else. Make one second call, with `callId: \`${q.callId}:2\`` and its own `call-<k>.json`.
  - If that second call succeeds or misfits, return it. Production never sees the first.
  - Two `timeout`s: return the second reply to production, which sees a failed call.
  - Any other pair (timeout then error, error then error, error then timeout): stop the run, with `stopped: 'service'` on this case.

Call records are numbered per run of a case (`<scenario>/<case>/<n>/call-<k>.json`, with `k` counting *calls*, not asks). So a retried first ask writes `call-1.json` and `call-2.json`, and production's second ask is `call-3.json`.

**A run is wrong when its first ask's final reply was a failure, whatever the grade.** Layout's grader can pass a `null` answer where `null` is the expected result (see the comment at `run.ts:303-305` on *"a right null"*). So a timed-out first ask would otherwise be graded right. `ask.ts` marks the run's first ask as `failed`, and `runCase` sets `right = false` when that mark is set. It still records the grader's items, so the report can show why.

`secondCall` is `{ recovered }` when production asked a second time, whatever our retries did, and `null` otherwise. That is today's `recovered` (`run.ts:314`).

The `withModel` override (`score.ts:116`) moves into `ask.ts`, as the trial's `{ ...q, model: o.model }` does.

## `--model`

Refuse before the browser starts, with exit 2, any name that fails `/^claude-[a-z0-9][a-z0-9.-]*$/`. A name the service does not know needs no special code: it fails twice as a service error and the run is interrupted. Test both paths with the fake model.

## Ctrl+C: the process's own wiring changes

Today SIGINT aborts `controller` **and** the same signal is handed to `Effect.runPromiseExit(main, { signal })` (`run.ts:705`, `:716`). That interrupts the whole fiber and exits 130 with nothing saved.

The new wiring:
- The first SIGINT aborts `deps.signal` only, and `run.ts` does not pass that signal to `runPromiseExit`.
- `realRun` listens to `deps.signal`: it sets `ledger.halt = 'ctrl-c'`, lets the run wind down as described above, saves, and exits 1.
- A second SIGINT calls `process.exit(130)`: use `process.on`, not `once`, and count the signals.

`deps.signal`'s link to each case's own controller (`run.ts:458-460`) stays. In the free check, Ctrl+C still just ends the check, and nothing is saved because there is nothing to save.

## Hashes and what never enters the result

`promptHash = sha256(JSON.stringify([samples.map(s => s.text), answerForm])).slice(0, 12)`, using `ev.prompt.samples` and `answerForm` (`evals/define.ts:84-85`). A case's hash is computed the same way over `[input, expected, files]`, where `files` is the case folder's other files, sorted by name, with their contents.

**Scrub every string that reaches `result.json` from a call or a Fault.** That means `notRun[].why`, `recordsLost` and any failure text. One function, `scrub(text)`:
- replaces `LINGTAI_HOME` and `os.homedir()` with `$LINGTAI_HOME` and `~`, longest first;
- replaces any UUID with `<session>`, since the runtime's failure details can name the session.

Under `o.structured`, `runs[].output` is production's parsed answer and carries neither. The Done-when test serialises a result built from a fake model whose failure text contains `/Users/x/...` and a UUID, and asserts neither survives.

## Writing

Build the whole result in memory, then write `result.json` first and `report.md` second, each with its own `Effect.result`.

- **Both written:** print the report's heading and path.
- **One failed:** print the report and say which file is missing.
- **Both failed:** print the report and *没有保存*. Exit 1.

Record writes that fail (`call-k.json`, `grade.json`) go into `recordsLost`, with the path made relative to the run folder, and are said on screen as today (`run.ts:562-570`). They do not stop the run.

## Tests

- `apps/cli/unit/evals-run.test.ts`: selection, the free check, the 0/1/2/3-wrong cases (with `needsConfirming` driving runs 4–6), the cap with four calls out, Ctrl+C, and `--model`.
- `apps/cli/unit/evals-ask.test.ts`: each failure on production's first and second ask.
- `apps/cli/unit/evals-report.test.ts`: the report from literal results.
- `evals/unit/adopt.test.ts`: the rule table.

The trial's `evals-run.test.ts` and `evals-report.test.ts` are usable scaffolding, but every assertion about the $0.30 reserve, the summary set-aside, retrying the whole attempt, or a comparison is wrong here.

In `evals-layout.test.ts`:
- `:431`, `:443` and `:452` are `main(['layout', '--dry'], …)` fault cases. They still pass through the dry loop, but the "prints only a problem" change must not apply to `--dry`; those lines still assert that the fault is printed.
- `:246`, `:278`, `:568`, `:598` and `:605` assert `--held-out` and `prompt.snapshot.md`, and go with them.

None of this has a check beyond `pnpm test` and `pnpm typecheck`. Nothing in the integration half reaches `pnpm evals`, and no test may start `claude`.
