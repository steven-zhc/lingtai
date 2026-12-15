# #1786: how to build it

## First: the ADR text you are building to is not in this worktree

The ticket cites ADR 0121 "as amended in `f4d6fa947`, `8047fba82`, `c274a4e4b`". None of those three commits is an ancestor of `HEAD` here (`git merge-base --is-ancestor` fails for each); they are on `main`. So `doc/decisions/0121-the-cli-output-and-input-contract.md` in this worktree has no two-levels rule and no list of things. Read the amended text with:

    git show c274a4e4b:doc/decisions/0121-the-cli-output-and-input-contract.md

These are the rules this ticket turns on, quoted from that file:

- *"Indentation has two levels and no third. A section's lines are indented two columns under its heading; a thing's facts in a list are indented two more, four in all. A deeper structure is flattened into more facts or more things, never indented again."*
- *"a long text the thing carries (a file's body) comes last, under a heading of its own, and is printed as it is."*

Do not edit the ADR from this branch. It changes on `main` only.

The two blockers have landed here, so `output.ts` already has everything this needs:

- `heading`, `section`, `under`, `keyValues`, `table`, `thing`/`things` (`apps/cli/src/output.ts:74-150`)
- `symbol.pass/fail/signal` (`:61-65`)
- `renderNextColon` (`:170`)

Do not add a renderer to `output.ts`.

## Where the change goes

1. **`apps/cli/src/pr.ts:147-321`.** Replace `stepLines`, `waitLines`, `ciLines` and the hand-built `lines` in `prReport`. The `json:` object (`:283` onward) is built from the same values as today and is not touched. The ticket says *"a JSON field may not"* change, and `waitView` / `steps` in that object come straight from `waitViewOf` / `prStepRows`, so leaving that block alone is how it stays true.

2. **`apps/cli/src/cli.ts:489`.** `prReport` gets a third argument, `{ columns?: number }`. `cli.ts` passes `process.stdout.columns`, as `renderStatus` does (`cli.ts:57`).
   - Without this, `table()` never falls back to key/value blocks. Its own comment says *"`undefined` is a redirected stream, which is never truncated"* (`output.ts:122-124`), so today's call (`cli.ts:489`) would draw every table at full width on a narrow terminal.
   - Default `columns` to `undefined`, so the existing test calls (`prReport(project, world)`) still compile.

3. **`apps/cli/src/verdict.ts`, for `pr summary` only.** See "The `pr summary` block" below.

## The layout

Every line comes from `output.ts`; `pr.ts` writes no leading spaces and calls no `paint` key except through `symbol`, `muted` and `accent`.

1. **Heading:** `heading(project)`. This is the thing and its name, per 0121 §1. Do not make it bold; that is listed under *Not built yet*.

2. **`Next PR` section.**
   - The title carries the count and the branch, the way the ADR's own example writes `Queue  3 eligible, from GitHub`.
   - Body: `table(['ID', 'TITLE', 'COMMIT'], …)`. `#n` and the merge commit's sha7 are `muted`. `mergeCommit` is already on `PrDraftTicket`, because the JSON uses it at `:296`.
   - An empty draft is the section with today's one sentence as its only line (`:216`).

3. **Earlier PRs**, only when there are any: the ended PR (`:219-224`) and every older merged PR whose catch-up is owed or waiting (`:226-229`).
   - One section, one table: `PR | STATUS | CATCH-UP | AT`.
   - The `AT` timestamp is `muted`.
   - A catch-up row that `catchUpWaits` is true for gets `symbol.signal()`: a person is asked to give rounds or retry with `--pr` (`pr.ts:143`, `:164`).
   - Keep `catchUpLine`'s words (`pr.ts:99-113`) as the cell. `pr-request-merged.test.ts` and the refusal at `:228` use the same function.

4. **Open-PR section.** The title is `prName(open, codeHost)`.
   - The body is a `keyValues` block with these keys:
     - `status`
     - `branch`
     - `url` (from `open.host.url`, `:258`)
     - `ci`
     - for a wait: `since` (muted), `reason`, `detail`
     - for a conflict wait: `main moved` or `others pushed`, `conflicts`, `rounds`, `last refusal`
   - Then a blank line, then the steps as `table(['STEP', 'STATE', 'HEAD'], …)`.
   - Glyphs, per 0121 §2:
     - `done` → `symbol.pass()`.
     - `waiting` → `symbol.signal()` only when `countsAsWaiting(pr, fixing)` holds. A stored `waiting` is not a wait on a person: a red CI with a pr-fix in flight (`movesToProgress`) is in progress, and draws the plain word.
     - `pending` → no glyph and the plain word. `·` is not in the ADR's table.
     - The head sha7 is `muted`.
   - The `status` value gets `symbol.signal()` when `countsAsWaiting` holds, including the *fixing #n waits on you* case, and not when the PR moves to In progress.
   - `ci`:
     - `symbol.pass()` + `green · k/n checks passing`.
     - `symbol.fail()` + the failing names + `k of n green`. This replaces `CI ✕` at `:75`.
     - Or `none: <why>`.
     - The verdict logic in `ciLines` (`:57-71`) is kept word for word. Its comment says *"The recorded verdict decides, never today's recipe"*, and `ci-lines.test.ts` pins that behaviour, not the layout. Move the logic into a function that returns `{ value, rows }` and keep it exported for that test.

5. **Repeated facts are each their own top-level section, not a third level:**
   - **`Checks`:** `table(['CHECK', 'STATE', 'LINK'], …)`. Rows are the failing checks, the skipped ones and the artifacts, from `:76-79`.
   - **`Fixing`:** `table(['ID', 'TITLE', 'STATE'], …)`. A row with `waitsOnYou` gets `symbol.signal()`. `unknownLine(fixing.unknown)` is a plain line in the same section.
   - **`Conflict`** (the ticket's *"flatten `ours`/`theirs` into rows"*): one table, `SIDE | COMMIT | WHAT`.
     - An `ours` row is `ours`, mergeCommit sha7 (muted), `#issue title` with `#issue` muted.
     - A `theirs` row is `theirs`, sha7 (muted), `author: subject`.
     - When `view.ours` or `view.theirs` is `null`, which `prWaitOf` returns when `c.unread?.ours` / `c.unread?.theirs` is set (`pr-wait.ts:133-137`), draw no rows for it. Add a key/value line `ours  unknown` instead, keeping `orUnknown`'s word.

6. **The commands to run** (`to go on:` `:177`; `or resolve it by hand:` `:200`; the local merge commands `:266`): a section of their own, one command per line, drawn in `accent`. Draw the sequence whole and never split it between the section and `next:`.

7. **The PR description to paste by hand** (`:270-277`, a hostless remote with no checkout): the ADR's *long text*. Use `heading(described.title)`, then `described.body` printed as it is. That means flush left and not through `under`, because a person pastes it. This is the one place lines may start with the body's own spaces.

8. **The closing `next:`** is `renderNextColon(command)`, flush left, chosen from the PR's own wait (`waitViewOf`):
   - A conflict wait that offers rounds (the condition at `:194-196`): `lingtai pr rounds <project>`.
   - Otherwise, the wait's `commands[0]`. For a plain wait that is `lingtai pr retry <project>` when the reason is retryable (`pr-wait.ts:148`). For `sync-locked` it is the first `git` command of the sequence.
   - An in-review local PR: `mergeCommands(open, checkout)[0]`.
   - Anything else draws no `next:`. That includes a fixing wait, whose command is the ticket's (approve or answer) and not a command this file can name.
   - When `next:` repeats the first line of the commands section, that is intended: the section is the sequence, and `next:` is where to start it.

Exit codes and the `solo` refusal (`:207-210`) do not change. `solo` is one plain line.

## The `pr summary` block

Today the summary's text comes back as `detail` (`pr.ts:601`), and `renderVerdict`'s sentence form puts it after ` — ` on the verdict line (`verdict.ts:46-50`). The ticket also says `--json` is unchanged, and `verdictJson` emits `detail: v.detail` (`verdict.ts:57-65`). So `detail` must keep the full text for the document; only the drawn line may change.

Add one optional, text-only field to `Verdict`, in the same spirit as `note`: *"drawn after the detail, never in the `--json` document"* (`verdict.ts:25`). Shape:

    block?: { said: string; heading: string; text: string }

- When `block` is present, the sentence form draws ` — ${block.said}` in place of ` — ${detail}`.
- After the note, and before `next:`, it draws `heading(block.heading)` and then `block.text` as it is (flush left).
- `verdictJson` does not read `block`.

`prSummaryVerdict` sets it in two places:

- `:601`, when there is a summary: `said` is `the open PR's summary`, `heading` is `Summary`, and `text` is the summary.
- `:615`: `said` is `summary replaced; the description is below`, `heading` is `described.title`, and `text` is `described.body`.

`no summary has been written yet` stays a plain sentence with no block. `submit`, `retry`, `rounds` and `back` set no block, so their layout is byte-for-byte what #1772 left. That is the ticket's *"Watch out"*.

## Tests

All of these are unit tests with fixed input and no live log.

- **Update the strings each test pins; do not delete the tests:**
  - `apps/cli/unit/pr-local.test.ts:69-87`, which asserts four-space `    git -C …`.
  - `pr-fix-lines.test.ts:104-168`, which asserts `'  fixing: …'`.
  - `pr-names.test.ts:91-130`, which asserts `Next PR: …` as `lines[0]` and `PR #5: in-review — …`.
  - `ci-lines.test.ts`, which asserts `✕`.
  - These run under default env. Assert on `stripColour(line)` or set `NO_COLOR` the way `verdict.test.ts:7-14` does.
- **Plain-mode test (the `Done when` box):** render one fixture with every section present (draft, ended plus a catch-up row, waiting conflict PR with ours/theirs, red CI, fixing, commands) twice:
  - once with `FORCE_COLOR=1`;
  - once with `NO_COLOR=1`.

  Assert that the plain output contains no `\x1b`, and that it equals `stripColour` of the coloured output line for line. That is 0121 §3's *"the same text with no escape codes — not a different layout"*. Save and restore the env as `output.test.ts:22-31` does.
- **Indentation in the same fixture:** apart from the description body's lines, no line's leading run of spaces is longer than four. This stands in for the cross-command test, which is out of scope.
- **Narrow width:** the same fixture with `columns: 20` draws the tables as key/value blocks, and with `columns: undefined` it does not.
- **`--json`:** assert `report.json` for that fixture equals what today's code produces. Capture it once before changing the renderer and pin it.
- **`verdict.test.ts`:** a verdict with `block` draws the line, then the heading, then the text flush left, and `verdictJson` of it has the full text in `detail` and no `block` key.

`pnpm typecheck` and `HOME=/nonexistent pnpm test` cover all of this. Nothing here needs `pnpm test:integration`: the change is pure rendering over a `PrState` and `PrWorld` the tests already fake.
