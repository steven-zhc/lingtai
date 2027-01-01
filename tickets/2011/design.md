## Shape

The work goes in three places. The **contract** is `evals/define.ts`. **`layout`'s knowledge** goes in `evals/layout/{entry,grader}.ts`. The **runner** is `apps/cli/src/evals/run.ts`, plus a new `cases.ts` beside it. You can take the trial's `evals/define.ts`, `evals/layout/{entry,grader}.ts` and `apps/cli/src/evals/cases.ts` (`git show f7e1b0c2b:<path>`) as a starting point. Check each against the corrections below. Take nothing else from that branch: `report.ts`, `store.ts`, `adopt.ts`, `summary.ts`, `live.json`, `poc/` and the JSON result all belong to #2013 or later.

### `define.ts`: the trial plus the `kind`

In the trial, `Fault` is `Data.TaggedError('Fault')<{ message }>`. Add `kind: 'page' | 'measurement' | 'case'`. Assign it like this:

- **`page`**: a failed `seen`/`window`/`unstyled` (#2010), the page did not open, `summary.end !== 'finished'`, the model was never asked.
- **`measurement`**: the elements are named rightly, but the step's result is not `expected.result`.
- **`case`**: anything wrong in the case or in the eval's own code. That covers a label that matches no line, several lines without `#N`, `#N` past the count, an `absent` that a line starts with, both labels on one line, and a `dryAnswer` that returns a Fault. It also covers grader output that breaks the form: an item missing, an item listed twice or not in `items`' order, or an empty `reason`.

The runner checks the grader's output, not each grader for itself. ADR 0133 §6 says "a result without a reason does not count". Put the check beside the one place that calls `grade`, so every later grader gets it without writing it.

Drop the trial's `RunResult`, `CaseRun`, `Live`, `Recommend` and `promptHashOf`/`sha` from define.ts unless something in this ticket uses them. The JSON result is #2013's.

### `entry.ts`: the trial's, with three corrections

1. **`watched` must keep `unstyled`, and must wrap the page the way `layout.ts` does today.** The trial watches only `seen` and `window`, and builds the page with `{...page}`. Today's `watching` (`apps/cli/src/evals/layout.ts:150-172`) watches all three, and builds with `Object.create(page)` and `f.apply(page, a)`. `0b81c8e3a` ("a failed seen, window or unstyled stops the layout eval") landed after the trial. A spread also loses whatever a `Page` keeps on its prototype.
2. **`runtime.model` is `STEP_MODEL`** (`packages/verify/src/ports.ts:8`), imported by name. The trial uses `ask.model!`. `answerForm` stays `ABILITIES`' layout `asks[0].schema` (`packages/verify/src/abilities.ts:226`).
3. **The step's result belongs to the last call only, and every earlier call came to `fail`.** The trial's `i === calls.length - 1 && layout.status === 'passed'` is right, and the reason for it must go in a comment with the citation. `placeChecked` asks at most twice (`packages/verify/src/run.ts:925`, `for (let tries = 1; tries <= 2; …)`). It goes round again only after a *nothing*: no answer (`:935-938`), a null (`:939-942`), a ref not in the snapshot (`:945-949`), or one element named twice (`:950-954`). So a call followed by another always came to *not found*, and that is the Watch out's case. One consequence: in `--dry`, every case with a `null` label makes two calls, because the dry answer is a right null both times. That is expected, not a retry to suppress.

Keep `scenario` returning `s.kind` (`align` | `space`). The folders are `align/` and `space/`, so the scenario name is the step kind, with no mapping table. A step that does not parse never reaches `scenario`, because `parse` has already refused it.

### `grader.ts`: the trial's, with one decision added

The trial already returns `answer` fail with `element` *not judged* for an unreadable answer. It returns element fail with a reason that names what was wanted and what was given, and the `measurement` Fault when the elements are right and the result differs. Add `kind` to each Fault.

**Grading the second answer.** The runner grades `actual[0]`, and only that decides the case. When `actual[1]` exists, the runner also grades it, only to report *recovered*: recovered when every item passes. A Fault from grading the second answer does not stop the run. It is printed on the case's line as "第二次：" followed by the message, and counts as not recovered. The graded answer is the first (ADR 0133 §4). A fault there would turn the Watch out's case, a wrong second answer after a right null, back into a stop. That case in fact grades as `element` fail, not as a Fault, but the rule has to cover a real measurement fault on a second call too. This is the test "the second answer after a right `null`": first answer `{a: ref, b: null}`, second names a real element that measures aligned, so the step comes to `passed`. Expect the first's items all to pass, no fault, the case right, and not recovered.

### The runner

**Loading an eval.** `evalsDir` is already computed (`run.ts:369`). An eval is any `evals/<name>/` that has an `entry.ts`. Load it with `Effect.tryPromise(() => import(pathToFileURL(…).href))`, and its grader the same way from `grader.ts`, taking both `default` exports. Do not write an `async` function for it: `cases.ts` is counted by the ratchet. `run.ts` is a `HOST_EDGES` row (`packages/domain/unit/effect-ratchet.test.ts:108-114`, `run: 1`), so a second `Effect.run*` there is a raise. The ratchet walks only `apps` and `packages` (`:759`), so code under `evals/` is not counted. Do not add `evals` to that walk: a new package row is a new baseline, and this ticket is not where that is decided.

**The name.** Split it into `eval[/scenario[/case]]`.
- An unknown eval lists the folders that have an `entry.ts`, exit 2.
- An unknown scenario or case names what exists at that level, exit 2.
- With `--dry` and no name, every eval runs. Without `--dry`, no name is the usage text and exit 2, which is what `run.ts:115-118` does today.
- More than one name is refused with the usage text and exit 2. Today `parseArgs` silently keeps the first (`run.ts:98`).

**One table for the flags.** `FLAGS` (`run.ts:83`) and the if-chain in `parseArgs` become one array of rows. Each row has a flag, whether it takes a value, the flags it excludes, and its line in the usage text. The usage text and the check are both produced from that array. #2013 adds rows to it.

**Cases.** `cases.ts` is the trial's `readCases(ev, dir)`, walking two levels: `cases/<scenario>/<case>/`. A `Case` carries `scenario` and `case` as separate fields, plus `name = scenario/case`. A case in the wrong folder is a refusal, as in the trial (`parseCase`'s `scenario !== folder`). Refusals are collected before `installed()`/`launch()` run, as today (`run.ts:128-135`), so they happen "before a browser starts".

Keep the trial's top-level `KEYS` (`input`, `expected`, `why`, `heldOut`, `from`). Keep the rule that an empty `why` is refused. Drop `hash`: nothing in this ticket compares cases. Filter to the requested scenario or case *after* reading everything, so that a bad case elsewhere in the same eval is still refused. Today a form error anywhere stops the run, and the ticket does not say that narrows.

**`RunContext.page`** is `/<scenario>/<case>/page.html` on the one server that serves `evals/<eval>/cases`. The stamp and the real run's folder are built from scenario and case: `evals-layout-<run>-<scenario>-<case>-<n>`, and `<home>/evals/layout/<run>/<scenario>/<case>/<n>/`. That way two cases with the same name in different scenarios never share a session or a folder.

**Recording.** The runner wraps the model port: each `ask` pushes `{ prompt, answer, ms }` onto `context.calls`, then returns. In `--dry`, the inner model returns `ev.dryAnswer(expected, { input, prompt })`. A Fault there is raised from inside the recording wrapper. The run aborts through the case's own controller, exactly as `recording` does today (`layout.ts:188-192`: "a signal of the case's own: Ctrl+C's would interrupt the host before it printed the refusal"). The Fault is then surfaced once `runCases` returns. Keep that ordering. It is why the host fiber survives to print.

**Output.** Output is in simplified Chinese. For each case, print one line: the outcome, `scenario/case`, and then each failed item with its name (`items[k].short`) and its reason. A Fault prints its `kind` and message, and stops the run with exit 1, as `'stop' in r` does today (`run.ts:177-179`). After the cases, print one count line, right out of total. Exit 0 only when every case is right.

**The paid run** keeps `budgeted`, `RUNS`, the cap and the ledger (`score.ts:11-113`), and its `.md`. It still starts with the full `--dry` pass (`run.ts:180-184`). It is refused without `--dry` for any name other than exactly `layout`, with exit 2 from the flag/name check. Only the grades change:
- A run is right when `grade(actual[0])` has every item `pass`. A case is right when all three runs are.
- `Grade`, `caseGrade`, `WRONG_ORDER` and the false-alarm limit go. `verdictOf` becomes: *incomplete* if halted or a write failed, *fails* if any case is not right, else *passes*. ADR 0134 §7: "No wrong answer is allowed … Where code decides it, as in layout, the elements named rightly and a wrong result are a fault of the case or the code".
- `summaryOf`'s "Cases by grade" becomes counts per item failed. Its "Not right" lists each case with its failed items' reasons per run. The `false alarm limit` line goes. `ABILITIES`' `falseAlarms: 1` (`abilities.ts:225`) is left as it is; it is no longer read here.
- `grade.json` becomes the items array.

### Tests

**`apps/cli/unit/evals-layout.test.ts`** splits in two:
- The grade, label, form and #2010 sections go to `evals/layout/unit/` as `entry.test.ts` and `grader.test.ts`. Start from the trial's.
- `evalsMain`, the Chromium preflight and the real-run tests stay in `apps/cli/unit/`, against a fake browser and a fake server. Load the eval through the same loader pointed at the real `evals/` directory, with the fake browser. Then "all 20 under `--dry`" is a unit claim.

That also gives the unit half a witness that the entry loads and the 20 cases parse. Nothing in the unit half can show a label is true as Chromium draws it. The stand-in is `integration/evals-layout.test.ts`. Change it to the new call and the new count line, and do not run it. After the merge, the owner runs `pnpm evals --dry`, as the ticket says.

**The stubbed-`placePrompt` test.** Use `vi.mock('@lingtai/verify', async (orig) => ({ ...(await orig()), placePrompt: … }))`, then `await import('../entry.ts')`, and assert that a sample's `text` follows the stub. `samples` is computed at module load, so the mock has to be in place before the import. vitest's hoisting does that only for a `vi.mock` at the top level of the file.

**`evals-layout-cases.test.ts`.**
- It imports `readCases` from `../src/evals/cases.ts` with the loaded layout eval.
- `HIDDEN` and `MISSING` are keyed `align/hidden-element` and `align/missing-element`.
- `page()` takes the `scenario/case` name.
- "Unchanged" is held by a 20-row table in the test, with each row's name, step, `result`, `heldOut` and `why`. Copy the table from the pre-move `case.json`s in the same commit that moves them.
- Move each `page.html` with `git mv`, so that rename detection shows the pages unchanged.

**`evals-not-in-cli.test.ts`.**
- `workspace()` scans only `packages` and `apps` (`:18`). Make it also read the root `evals/package.json`. Otherwise an `@lingtai/evals/...` specifier resolves to `null` and the new assertion passes without checking anything.
- Assert that nothing under `ROOT/evals` is reachable from `ENTRY`.
- Assert that nothing under `apps/cli/src/evals` is reachable from any `evals/*/entry.ts`.

**How the runner imports `define.ts`.** Make `evals/package.json` `@lingtai/evals`, with `exports: { "./define": "./define.ts" }`, and add it to `apps/cli`'s dependencies as `workspace:*`. Do not use the trial's `../../../../evals/define.ts`: a relative path out of `apps/cli` is invisible to `apps/cli/tsconfig.json`'s `include`, and to the package graph. The lockfile changes for both packages, and the `pnpm install` in the Watch out covers both.

### Wiring

- Add `evals` to `pnpm-workspace.yaml`.
- Add `'evals/**/*.ts'` to both `fmt` scripts (`package.json:12-13`).
- Add `'evals/{unit,*/unit}/**/*.test.ts'` to vitest's unit `include` (`vitest.config.ts:79`).
- Use the trial's `evals/tsconfig.json`, without `*/poc`.
- `pnpm typecheck` picks the package up through `pnpm -r --if-present` (`package.json:11`).

`evals/layout/prompt.snapshot.md` and `results/` stay where they are. The paid run still writes there (`run.ts:243`, `:287`).

Nothing here contradicts ADR 0133 or 0134. ADR 0133 §3 already places `evals/` and fixes the runner in `run.ts`.
