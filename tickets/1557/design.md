# #1557 — the shape

## One drawing, three places to cut it

**1. The groups are decided in `packages/setup`, on the row.** Today `SetupRow.group` is `'machine' | 'project' | 'attempt'` (`packages/setup/src/setup-list.ts:44`). The card picks its two project groups by filtering on that field (`apps/cli/src/setup-card.ts:197`, `:201`). The list ignores the field and draws `label  text` (`packages/setup/src/project-preview.ts:43`).

- Widen the union to `'machine' | 'project' | 'attempt' | 'tickets' | 'limits'`.
- Beside the union in `setup-list.ts`, export one ordered table of `{ group, title }`: `this machine`, `this project`, `each attempt`, `tickets`, `limits`. Both drawings read it, so a later input (the board) gets the order too.
- Assign the groups in `project-list.ts`:
  - **project**: `code`, `mode`, `takes`, `works on`, `sandbox`. These stay as they are.
  - **attempt**: `writes`, `findings`, `reviews`, `install`, `checks`, `trial`.
  - **tickets**: `tickets` (now `'project'`, `project-list.ts:1372`) and `approve` (now `'attempt'`, `:1467`).
  - **limits**: `limitPresentation` (`:573`, which covers refusal fixes, conflict resolutions and wall) and `budget` (`:1648`).

  This placement is my decision. 0125 §9 gives the order *"the ticket source and kinds, the landing, the limits"* (`doc/decisions/0125-setup-is-one-module-two-inputs.md:115–116`), so the landing (`approve`) goes with tickets. `findings` stays in *each attempt* because it is about the writer.

**2. The renderer lives in `apps/cli`, and `runProjectList` is handed it.** Both callers of `runProjectList` are in `apps/cli`: `add-github.ts:639` and `first-project.ts:743`. The padding needs `width` (`apps/cli/src/output.ts:45`) and `paint.muted`. `@lingtai/setup` has neither, and drawing is the input's job under 0125, not the module's.

- Move `setup-card.ts:227` and `:234–237` into one exported function. It takes `{ title, rows: [label, value][] }[]` and returns lines. Each group is a title followed by its padded rows, and groups are separated by a `''` line.
- The column is the widest label of the groups it is given, plus 2, as `:227` computes it today.
- Next to it, add `previewLines(rows: readonly SetupRow[])`. It groups the rows by the table from step 1 and draws them through the same function, with no leading blank line. `liveAsk` already draws `''` as a bare bar (`apps/cli/src/prompt.ts:96`).
- Give `runProjectList` a fourth parameter, `draw: (rows: readonly SetupRow[]) => readonly string[]`. Line `:43` becomes `draw(rows)`. The failure line at `:44` stays as it is and is never passed to `draw`. Both callers pass `previewLines`.
- `renderSetupCard` builds its groups the same way from `facts.rows`:
  - It puts `home` and `agents` in front of the machine group.
  - `left behind` is still spliced in after *this project*, as `:225` does today.
  - `next` stays last in *each attempt*; it is #1560's.
  - `labels` moves from `groups[1]` (`:218`) into *tickets*, because they are the labels the queue reads.
- Keep `paint.muted` inside the shared function. Then the list's row lines equal the card's whether or not colour is on. Choosing the hue is still #1558's work.

**Column equality is not automatic.** The card measures its column over the machine labels too; the list never sees them. They come out equal because `conflict resolutions` (20 wide) is always a project row and is wider than every machine and card-only label (`home`, `agents`, `log`, `github`, `spend`, `claude token`, `labels`, `left`, `run`, `next`). Do not pass a fixed column to make them equal. Write the equality test with the real labels, so that a wider machine label added later turns it red.

**3. The trial is a row with a `presentation`, not something the card adds.** Today the trial entry has no `presentation` (`project-list.ts:1310–1362`), and the card appends its own row (`setup-card.ts:202`, `trialRow` at `:157–172`).

- Give the trial entry a presentation:
  - group `'attempt'`;
  - order from `PROJECT_QUESTION_IDS`, which puts it right after `checks` (`project-list.ts:101–103`, `:589`);
  - value `ctx.answers.trial ?? { trial: 'not-run', because: 'no checks' }`. This is the fallback that `add-github.ts:708` and `first-project.ts:769` each carry today; it now lives in one place.
  - **`before: () => undefined`, written out rather than built by the `presentation()` helper.** The helper reads `before` from `ctx.start` on a later run (`:535`). A trial row marked `changed` would break the card's `unchanged` heading (`setup-card.ts:228`), and a trial never has an `old → new`.
- The text is today's `trialRow` with one new case. That moves `formatTrialTime` and the ✓/✗ glyphs into `@lingtai/setup`:
  - Add `"@lingtai/env": "workspace:*"` to `packages/setup/package.json`. Twelve other packages already depend on it. Use `paint.pass('✓')` / `paint.fail('✗')`, which is exactly what `symbol` is (`output.ts:62–65`).
  - `pnpm install` will change the setup importer in `pnpm-lock.yaml`; that is the only lockfile change expected.
  - Re-export `formatTrialTime` from `setup-card.ts`, because `setup-card.test.ts:10` imports it from there.
- Remove `trialRow` and `facts.trial` from the card. The card draws its project groups when `facts.rows !== undefined`. Stop passing `trial` from `add.ts:307`, `add.ts:551` and `init.ts:865`, and let `tsc` show what else still reads those result fields.
- **The list needs the trial row without walking the trial.** The walk stays as it is (`project-preview.ts:28`). The rows at `:40` are `setupRows(previewList + the fork list's trial descriptor, fork)`. Even if the trial were walked in the fork, it would not apply there: its `applies` reads the fork's `ports.trial`, which is `undefined` (`:12`, `project-list.ts:1313`).

## The `declined` question is the runner's to answer, not the descriptor's

`write` cannot tell a typed `no` from a default `no`. Its signature is `(answer, inForce, ctx)` (`setup-list.ts:132`). The trial's default is `'no'` under the defaults and with no terminal (`project-list.ts:1317`, *"never a default, whether the defaults came from the flag or from a typed yes (#436), and never without a terminal"*). Any `no` becomes `declined` (`:1321–1322`).

Testing `ctx.answers.defaults === 'yes'` would get the no-terminal run wrong. With no terminal the switch is never written (`setup-list.ts:339–352`), so that run would still read `declined`.

**Decision:** the runner passes a fourth argument to `write`, `how: { asked: boolean; flag: boolean }`. It already knows both: `asked` is set at `:384`, and `flag` is `:233`. Pass it at both call sites, `:308` and `:389`. Existing `write`s take fewer parameters and need no change.

Add `'defaults'` to `TrialOutcome` (`project-list.ts:162`). In the trial's `write`:

- `answer === 'no' && (how.asked || how.flag)` → `declined`;
- any other `no` → `defaults`, drawn as `not run — the defaults never run it; --check-build yes runs it`.

`--check-build no` comes in as a flag, so it stays `declined`, and so does a person typing `no`.

The trial loop's own `declined` in `apps/cli/src/setup-build.ts:301` is the answer to a question it asks a person. Leave it.

**The preview fork:**

- `project-preview.ts:33` sets `declined` by hand, and the comment at `:32` says why it must not say *no checkout*. With checks, it becomes `ctx.ports.trial === undefined ? 'no checkout' : 'defaults'`. Read the live `ctx.ports`, not the fork's, which has `trial` removed at `:12`.
- With no checks, the checks entry's own `write` has already set `no checks` (`project-list.ts:1296`).
- On the *yes* path, `:57–58` and the `defaults: true` walk at `:61–65` then come out as `no checkout` or `defaults` on their own.

## Row texts (all in `project-list.ts`)

- **`agentText`** (`:571–572`): an agent of `none` or `null` stays `none`. Otherwise it is `${agent}, ${model ?? 'its default model'}`. The price hint line in the golden (*"A role with no model is priced by …"*) is unrelated and stays.
- **`works on`** (`:717–728`): drop `main` from the value it reads, not only from the text. If a value carries a field the text never shows, a change to `branch.main` alone makes the row `changed` and it would draw `x → x`. The team text is `${name} — main moves only through a PR you submit (lingtai pr)`.
- **`budget`** (`:1653`): `no dollar ceiling per agent run`, or `up to $${v.toFixed(2)} per agent run`. On a later run it uses the default `format(before) → format(value)`. It is long, and it is not truncated.

## Tests and the claims that stand in

Everything here is unit-level. Nothing reads the log or crosses a process, so no event settles this ticket and `pnpm test:integration` is not needed.

- `apps/cli`: one test takes a `SetupRow[]` with every group and a changed row. It draws `previewLines(rows)` and `renderSetupCard({ …, rows })`, and asserts the card's lines from *this project* onward equal the list's lines exactly (`toEqual` on arrays).
- `apps/cli`: one test with a long label asserts that every value starts at the same column, using `width` on the stripped lines.
- `apps/cli`: drive the defaults path through `runProjectList`, using the harness in `local-project-list.test.ts` with *use this setup? yes*. Read the card's `trial` line. Also check `--check-build no`, and a typed `no` after the switch is declined, which should both read `not run — declined`.
- `packages/setup/unit/project-preview.test.ts`: pass a `draw` that records its argument. Assert the exact `SetupRow[]` it receives (ids, groups, trial row present, `defaults` reason) with `toEqual`, not the drawn text; the text is pinned in `apps/cli`.
- Rewrite `init-golden.fixture.json:6`, `setup-card.test.ts`, `add.test.ts` and `local-project-list.test.ts` to the new text, keeping the strictness they have now. The golden's card becomes:
  - *this project*: `code`, `mode`, `takes`, `works on`, `sandbox`;
  - *each attempt*: `writes  claude-code, its default model`, `findings`, `reviews …`, `install`, `checks`, `trial  not run — no checks`;
  - *tickets*: `tickets`, `approve`;
  - *limits*: the three counts and `budget  no dollar ceiling per agent run`.

## ADR this changes

0121 §1 says the card has three groups: *"The card is three groups — this machine, this project, each attempt"* (`doc/decisions/0121-the-cli-output-and-input-contract.md:60–62`). This ticket makes it five.

Under this pass's rule, the answer is a superseding ADR, not an edit to 0121. The ticket puts doc edits in a documentation ticket, so do not write that ADR in this diff. Name 0121 §1 in the PR as out of date.

A search of `doc/` and `apps/site` found none of the other old strings: `not run — declined`, `budget  no ceiling`, `is brought in when you submit`.
