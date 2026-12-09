# #1715 — the shape

Every rename the ticket lists is mechanical. Two things are not. The scripted pass cannot be a find-and-replace of the word. And two schemas that are already in the log contain a renamed *value*, as well as renamed fields. The ticket's rule for old events only covers fields.

## 1. The scripted commit is a list of names, not a substitution

A word-level `script`→`cases` breaks working code. `git grep -c -iw script` over `packages/` and `apps/` hits these, which must stay:

- **Seed and sandbox:** `packages/sandbox/src/seed-shell-child.ts:2,33,50` (*"`lingtai __seed-shell <settings.json> <script>`"*, `runSeedShell(settingsPath, script)`).
- **`package.json` scripts:**
  - `packages/setup/src/detect-setup.ts:218` (`s.script`)
  - `apps/cli/src/setup-build.ts:169`
  - `apps/board/src/app/setup/repository/read/view.ts:32-39`
  - `apps/cli/src/doctor.ts:690-695` (*"`db:bootstrap` is a script in a checkout"*)
- **A program that reads `--json`:** `apps/cli/src/cli.ts:104,1227`, `apps/cli/src/doctor.ts:2770-2773,4930-4932`. The done-when's list of allowed hits doesn't name these. They don't mean the acceptance file, so they stay, and the commit message should say so.
- **Substrings:** a non-word match also hits `description` (`acceptance-action.ts:222,441,443` would be hit). The same goes for `transcript`, `TypeScript` and `scripts/`.

So the scripted commit is one `sed`/`perl` run per **exact identifier**. Use the ticket's mapping plus what grep finds, and include the file renames in the same commit (`git mv`):

- `parseScript`, `runScript` (`packages/verify/src/run.ts`, named in `verify-machine.ts:5`), `readScriptIn`, `VerifyScriptRead`, `ScriptCheck`, `scriptCheckOf`, `withScriptCheck`, `acceptanceScriptCheck`, `scriptPath`, `scriptTextOf`, `inScriptOrder`
- `RETIRED_DEFAULT_SCRIPTS` → `RETIRED_DEFAULT_CASES_PATH`
- `VerifyOptions.script` (`apps/cli/src/verify.ts:35`; the CLI argument is already `Argument.String('cases')` at `apps/cli/src/cli.ts:1595`, so only the internal field and the `<script>` in `verify.ts:2` move)
- the payload keys `AcceptanceLooked.script` and `AcceptanceNotPassed.scriptPath`, and the literal `'no-script'`
- the files `script.ts`, `verify-script.ts`, and the unit test files `implement-outcome-script.test.ts`, `a-script-at-build-is-a-verdict.test.ts`, `conduct-the-acceptance-script-is-not-the-implementers.test.ts`

Inside `implement-outcome.ts`, `SeedTouched` and `seedsDir` (`:253`, `:298-305`) are the seed's and keep their names.

**`doc/events.json` is regenerated in the same commit** (`pnpm events:generate`, `package.json:38`). `packages/domain/unit/events-json.test.ts:2` *"holds it to the code (#629)"*, so renaming `AcceptanceLooked.script` without regenerating turns `pnpm test` red, and the scripted commit then can't go in `.git-blame-ignore-revs`. The file is generated output, so it counts as part of the scripted rename. `doc/reference.md` and the other `doc/` prose belong to #1707 and are left alone.

Prose (comments, prompts, messages, `verify-evidence.ts`, `agent-action.ts:152,800`, the 21 uses in `acceptance-action.ts`, `recipe.ts:1544-1583,1820-1825,2219,2253,3653,3679`) goes in the hand commit, with the plural grammar. Some of it is already done: `implement-outcome.ts:320,330` say *"acceptance cases"*, and `verify-evidence.ts:45` says *"The cases (…) are the ticket's"*. Test fixtures that use `'e2e/tickets/7.md'` as a sample path (`packages/actions/unit/agent-action.test.ts:125,144`, `packages/domain/unit/prompt-ref.test.ts:121-132`, `packages/conductor/unit/prompt-refs.test.ts:122-130`) are opaque values. Move them to `e2e/cases/` in the hand commit, or leave them; nothing reads them as the default. `agent-action.test.ts:126` asserts the prompt sentence and changes with it.

## 2. The decision: old rows that would stop decoding

`decodeRow` validates every row it reads and throws on a mismatch (`packages/event-store/src/event-store.ts:242-263`: *"Validated on the way out as well as in … a projection reading a malformed payload would be wrong silently"*). Two of the renamed shapes are in the log already.

- **`AcceptanceLooked`** (`events.ts:2225-2246`, appended at `packages/actions/src/action.ts:1279`). Rename `script`→`cases` and make **`cases` optional** in the schema, as the ticket says. Writers always set it. The board's one reader, `need(d, 'script')` at `apps/board/src/lib/history.ts:542`, becomes `need(d, 'cases')`. On an old row it throws, and `history.ts:229-233` already turns that into the raw payload: *"a type whose shape moved on — must not print `undefined · undefined`, and the raw payload is a better answer"*. That is an existing fallback, so it isn't a translation.
- **`AcceptanceNotPassed`** (`packages/domain/src/action.ts:36-51`) is inside `Assessment.acceptance` (`:58`), which is inside `StepEnded.outcome` (`events.ts:1534-1537`). It has been written since `df08ba9d1` (2026-12-02, #1658).
  - Make `casesPath` optional. Its only writer is `verify-action.ts:405`, and no reader uses it (`pr-description.ts:65-85` reads `why`, `reason` and `useCases`).
  - **`why` changes a value, not a field.** Old rows carry `why: 'no-script'`, so making `why` optional doesn't help: a `z.enum(['red', 'no-cases'])` still rejects the row. Every reduce over that ticket's stream then throws. Keep `'no-script'` as a **retired member the reader accepts and no writer produces**: `z.enum(['red', 'no-cases', 'no-script'])`, with a comment that puts it in the same category as `keep-port.ts:71,87`'s retired subject.
  - `pr-description.ts:75` then checks `a.why !== 'red'` (or names both literals) instead of `=== 'no-cases'`. Otherwise a draft PR that holds a ticket declined before the rename starts saying *"acceptance not passed"* where it said *"no acceptance cases: <reason>"*. That would be a behaviour change, which the ticket counts as a finding. This is a reader reading a retired word, the way `RETIRED_DEFAULT_CASES_PATH` and the old subject are read. It isn't a mapping of the event, and nothing is rewritten. The literal is one more allowed hit for the done-when grep: `'no-script'` doesn't match `-w script`, but its comment will.

No `SCHEMA_VER` bump and no upcaster (`packages/domain/src/upcast.ts:352`). A field becoming optional decodes both old and new rows.

**What settles whether this matters on the conducting machine:**

- `StepEnded` rows with `outcome.step = 'build'` whose verdict action has `result.assessment.acceptance.why = 'no-script'`.
- Any `AcceptanceLooked` row, all of which carry `script`.

I can't read the log. The schema change is right whether such rows exist or not.

## 3. The unit check that stands in for a rebuild

`lingtai projection rebuild` against a real log is integration and out of reach. What stands in for it is a unit test in `packages/domain/unit/`:

- Pass a payload of the old shape through `parseStoredPayload` (`upcast.ts:352`): a `StepEnded` whose assessment has `{ why: 'no-script', scriptPath: 'e2e/tickets/1.md', … }`, and an `AcceptanceLooked` with `script` and no `cases`. Assert that both parse.
- Assert that the PR description renders the old row's *"no acceptance cases: …"* line.

Since it reads old data, this test is part of the hand commit.

## 4. Commit order

1. **Scripted:** identifiers, files, payload keys, `'no-script'`→`'no-cases'` at the writer (`verify-action.ts:262`), and the regenerated `events.json`. `pnpm typecheck` and `HOME=/nonexistent pnpm test` must be green on this commit by itself, and its full sha goes into `.git-blame-ignore-revs` with a `# #1715: … (scripted)` line like `#1024`'s. That line can only be written after the commit exists, so it goes in the hand commit.
2. **Hand:** prose, prompts, messages, the reader compatibility from §2 and its test, and the blame-ignore line.
3. **`git mv e2e/tickets/*.md e2e/cases/`**, contents byte-identical, including #1703's `given:` file. `tickets/1547/cases.md` is already there, so there's no collision.

The ADR on this branch is `doc/decisions/0132-a-ticket-is-accepted-by-a-script-written-from-it.md`, which the ticket excludes. Nothing here contradicts `main`'s 0132 §1, so no superseding file is needed.
