# Design note for #2026: the result block at the end of a paid run

## Line numbers have moved since the ticket was checked

The ticket was checked at `c0d11b190`. This worktree is at `f173a5b6c`, and the lines it cites have shifted. Use these instead:

| Ticket cites | Now |
|---|---|
| comparison `run.ts:1174` | `apps/cli/src/evals/run.ts:1315` (`const compared = compare(draft, was)`) |
| advice `run.ts:1176-1198` | `run.ts:1317-1339` (`adviceOf`, then `sealed(…, scrub)`) |
| full-run screen `run.ts:1210-1219` | `run.ts:1350-1361` |
| the report line `run.ts:1214` | `run.ts:1353` (`if (result.ended === 'interrupted' && lines[2] !== undefined) deps.out(lines[2])`) |
| whole-report fallbacks `:1221-1228`, `:1236-1244` | `run.ts:1362-1369`, `:1378-1387` |
| part screen `run.ts:1232-1235` | `run.ts:1375-1377` |
| initial Git read of the live record `run.ts:1018-1021` | `run.ts:1114-1115` |
| `evals-run.test.ts:421` and `:683` | `apps/cli/unit/evals-run.test.ts:435` (`s.out.slice(-2)`) and `:701` |
| `evals-run.test.ts:852-860` | `evals-run.test.ts:853-876`, including `:876`, which expects `名字在 \`evals/layout/results/2026-12-29-0905.json\` 里` on the screen |

`report.ts:253-257` is the `advice !== null && r.ended === 'finished'` block, now at `apps/cli/src/evals/report.ts:262-267`. It is not the rule to copy for offering the command.

## The shape

There is one new export in `apps/cli/src/evals/terminal.ts`, next to `before` and `finishedLine`:

```ts
export function after(r: RunResult, i: {
  compared: Compared                       // the value run.ts:1315 already has
  json: { at: Place; shown: string } | null // full run only; `shown` = scrub(shown(saved.json.path)), as run.ts:1347 makes it
  scrub: (text: string) => string           // the scrubber from run.ts:1292
}): string[]
```

It returns only the lines of the block. `run.ts` does the rest:
- **Full branch:** print the heading, then `after(...)`, then the report path, then the note about home. `after(...)` replaces the `lines[2]` print at `run.ts:1353`.
- **Part branch:** at `run.ts:1375-1377`, print the heading, then `after(result, { compared, json: null, scrub })`, then the path.

The branches that print the whole report (`run.ts:1362-1369` and `:1378-1387`) do not change. Exit codes do not change.

The module comment at `terminal.ts:1-5` says it "cannot print a case or a path". That is no longer true once the function takes a `RunResult`. Rewrite it to say what does protect the output: the function prints only counts, the code's own words, values that pass `RUN_NAME`, and advice that passed the cleaner.

## Decisions the ticket leaves open

**1. Read condition 3 from the result, not from a new flag.**

`run.ts:1313` saves `live: live.tag === 'none' ? null : live.tag === 'live' ? live.live : { unreadable: live.hash }`. When the Git read fails, `run.ts:1115` builds `{ tag: 'unreadable', hash: null }`. When the file was read but its content is invalid, `readLive` returns a hash (`evals/adopt.ts:339`, `return { tag: 'unreadable', hash: hashOf(text) }`). So:

- `r.live` with `unreadable === null` means the Git read failed: do not offer the command.
- `r.live` with `unreadable` set to a string means the file was read and is invalid: this does not take the command away.

This is the same distinction `ranBeside` draws at `evals/adopt.ts:367-368`.

Do not use `was.tag === 'unreadable'` or `live.tag === 'unreadable'`. Both states produce those values.

**2. The rule for offering the command**, in full:

```
r.kind === 'full'
&& r.ended === 'finished'
&& i.json?.at === 'repo'
&& !(r.live !== null && 'unreadable' in r.live && r.live.unreadable === null)
```

- If all of that holds and `r.model === r.productionModel`, print `要采用：pnpm evals ${r.eval} --adopt ${r.run}`.
- If all of that holds and the models differ, print the sentence that production has to use that model, committed, first.
- Otherwise print nothing about adopting.

`r.advice.recommend` plays no part.

**3. Counts come from `r.cases` and `r.notRun`, as `report.ts:295-301` counts them.**
- Cases: right of `r.cases.length`, with `r.notRun.length` 道没考完 where it is above zero.
- Runs: right of `r.cases.flatMap(c => c.runs)`.
- The held-out line: how many `heldOut` cases are in `r.cases`, and how many of them have `!c.right`.

Nothing else from a held-out case is read.

**4. Comparison.**
- `i.compared.tag === 'compared'`: print `OVERALL[overall]`, `shared.length`, and `against`, but only if it passes `RUN_NAME` (`store.ts:93`). If it does not pass, leave the id out.
- `'cannot'`: print one fixed sentence, such as `没法和在用的比`. Never print `reason`.
- `'none'`: print no line.

`OVERALL` (`report.ts:103`), `STOPPED_BY` and `STOPPED_KIND` (`report.ts:50-60`) are module-private today. Export them from `report.ts` rather than copying them, so the screen and the report cannot drift apart.

**5. Cost and time.**
- Cost: `costText(r)` (`report.ts:33`), as it is. It already prints `已知的` where a price is missing. Nothing is added.
- Time: `secs(r.seconds)` and `secs(r.cost.waitedSeconds)` (`report.ts:13`). `waitedSeconds` is documented at `store.ts:85` as "every call's time added up, those of a case that did not finish too".

**6. A stop.**
- `STOPPED_BY[r.stoppedBy]`.
- The case that stopped the run is `r.notRun.find(n => n.stopped !== null)`. Print `STOPPED_KIND[broke.stopped]` and nothing of its `why`.
- If that case is `heldOut`, add `名字在 \`${i.json.shown}\` 里` when `i.json` is not null, or the report's "not saved" wording when it is. This keeps `evals-run.test.ts:876` passing without `lines[2]`.
- For a non-held-out case, do not print its name either. The category is enough, and the ticket's own-line rule only allows the category.

**7. The advice cleaner is a separate exported function**, so its tests do not build a whole `RunResult`:

```ts
cleanReason(reason: string, r: RunResult, scrub: (text: string) => string): string
```

- **Why it has to run the scrubber again:** `sealed` (`store.ts:137-138`) scrubs `JSON.stringify(r)`. A control character inside a home path is JSON-escaped at that point (`\u001b`), so the scrubber never saw the joined path. After the control characters are removed, running `scrub` again is what catches it.
- **Order:**
  1. Strip CSI and OSC escape sequences.
  2. Remove every `\p{Cc}`/`\p{Cf}` character that is not whitespace; whitespace becomes a space.
  3. Collapse runs of spaces.
  4. Run `scrub`.
  5. Trim.
- **The tests that send it to `总结见报告。`:**
  - Held-out names: every `heldOut` name in `r.cases` and `r.notRun`, in full and as its basename after the last `/`. Normalize each the same way and compare in lower case. Normalize with both the scrubber and the control removal (`flat(scrub(flat(x)))`), the advice too. Use an identifier boundary of letters (not Han), digits, `_`, `-`, a `/`, and a `.` that is followed or preceded by such a character, built on a regex-escaped name: Chinese prose and a closing full stop do not count as identifier.
  - Failed-item reasons: only items whose `result === 'fail'`, after the same normalization, ignoring empty ones. The fixed success and not-judged texts (`evals/layout/grader.ts:88`, `:97`, `:106`) are on `pass` and `not judged` items, so filtering on `result` leaves them out without naming the grader's strings.
  - Absolute paths: anything left that has a `/` followed by a non-space, not preceded by a letter, digit, `_`, `.`, `~`, closing bracket, `-` or `/`, or matches `[A-Za-z]:\\`.
- **`SUMMARY_FAILED`** (`run.ts:1391`) passes through the cleaner like any other reason.

**8. Which values each line reads.**
- The block prints `r.eval`, `r.run` and `ADVICE_WORD` from code.
- `r.model` and `r.productionModel` appear only in the other-model sentence, and only where they pass `MODEL_NAME` (`store.ts:96`). Otherwise the sentence says "the model this run used", without naming it.
- Nothing from `r.grader.kind` is printed.

## Tests

- **Function tests** go in `apps/cli/unit/evals-terminal.test.ts`. It already exists next to `before` and `finishedLine`.
- **Command tests** extend `apps/cli/unit/evals-run.test.ts`. Its fake `real` already has `liveAtHead` (`:185`, `:1364`):
  - The Git-read-failed case: a `liveAtHead` that fails.
  - The invalid-content case: a `liveAtHead` that returns text `readLive` refuses.
  - The other-model case: `--model` other than `claude-prod-1` (`:49`).
- **Cost check:** the screen's cost line, without the `- ` bullet, is a line of `s.files.get(\`${REPO}.md\`)`.

Everything here is pure or runs against the in-memory fakes in `unit/`. It all runs under `pnpm test`, and nothing depends on `pnpm test:integration`.

No ADR changes. ADR 0133 §7 ("the person's decision") is what rule 2 follows.
