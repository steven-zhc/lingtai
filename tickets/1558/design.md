# #1558: design note for the wizard's colours, gutter and answer lines

## Where it goes

Nearly all of the change goes in `apps/cli/src/prompt.ts`. It gets one new idea: **the frame**. The frame is the stretch of output between the first question clack draws and the card, or the refusal that ends the wizard. The wizard's live worlds route their `log` and their final refusal through it. Everything else stays in `question.ts` (the prompt string and the answer-line hook), plus one-line call-site changes in the askers and worlds.

### 1. The frame is an object in `prompt.ts`

Make the frame a small object, `wizardFrame(out)` with `open`, `log`, `refuse` and `end`. Keep one default instance in the module for the live worlds. `liveAsk` also accepts a frame through `io` (`io.frame`), so a test owns its own frame and no state leaks between tests.

- **Opening.** `liveAsk` opens the frame the first time it actually draws. That is after the `refusal('', how)` and `shape === undefined` returns (`prompt.ts:92-93`). As a result, `--json`, `--defaults` and a pipe never open it.
- **`log(line)` while the frame is open.** Split the line on `\n` and write each piece as `${gray S_BAR}  ${piece}`. Use the same gray bar that `prompt.ts:95` builds today. While the frame is closed, `log` is `console.log`, exactly as now.
- **`refuse(line)` while the frame is open.** Write `${gray S_BAR_END}  ${paint.fail(line)}\n` to the frame's stream (stdout) and close the frame. This is the shape of clack's own `cancel` (`index.mjs:770-773`: `` `${styleText("gray", S_BAR_END)}  ` `` then the text), but in our fail colour rather than clack's `red`. While the frame is closed, the refusal goes where it goes today:
  - `init`: `${symbol.fail()} ${paint.fail(line)}` through `log` (`init.ts:330-333`).
  - `add`: `console.error` (`add.ts:673`).
- **`end()`.** Closes the frame and draws nothing. The card's leading blank line already separates it from the frame.

**Decision: a refusal drawn in the frame goes to stdout, not stderr.** Today `add`'s refusals go to stderr. The frame only exists when both streams are terminals (`refusal()`, `prompt.ts:22-26`), so no script ever sees the change of stream. 0121 §5 says *"stderr is for people and is never parsed"*. That rule is about where `--json` sends its asides, and under `--json` no frame opens. So this does not contradict 0121.

### 2. Where the worlds are wired

The live worlds stop using bare `console.log` and use the frame instead:

- `log`: `init.ts:1259`, `add.ts:671`, `add-github.ts:239` and `:248`.
- `error`: `add.ts:673`.
- `init`'s `refuse` (`init.ts:330`) also needs to reach the frame. Give `InitWorld` an optional `refuse?: (line) => void`. `refuse()` calls it when it is present and falls back to today's line when it is not. Test worlds then stay unchanged.

**Closing at the card.** The card is printed through the same `log` (`setup-end.ts:70`, `world.log(renderSetupCard(facts))`). So `printSetupEndEffect` calls an optional `world.endFrame?.()` just before line 70. The live worlds bind it to `frame.end`.

**Paths that end with no card** (the `!cardDrawn` branches, `init.ts:926-970`) leave the frame open to the end of the run. Their lines are therefore drawn in the gutter. That is harmless, and it matches the ticket's rule.

**Refusals that are not the end.** A re-ask refusal (`question.ts:188`, `world.log(paint.fail(why))`) is a `log`, so it is drawn in the gutter and does not close the frame. Only the world's `refuse`/`error` closes it, because every caller of those returns an exit code.

**Ctrl+C.** The cancel path in `liveAsk` (`prompt.ts:107-115`) keeps its `console.log`, which is outside the gutter as the ticket allows. It marks the frame closed before `process.exit(130)`.

### 3. Drawing the question in `liveAsk`

- **The message.** Wrap the plain text first, then paint. Wrap at `(out.columns ?? 80) - 3`; 3 is the width of `◆  `. Paint each wrapped line with `paint.accent` separately, then join the lines with `\n${gray bar}  `.
  - This works for all three prompts. `text`, `password` and `select` each draw `` `${symbol(this.state)}  ${message}` `` (`index.mjs:1379-1381`, `:881-883`, `:1176-1177`), so a `\n` plus our gutter inside the message gives the gutter on every line.
  - It also makes clack's redraw count real lines rather than lines the terminal wrapped.
  - The wrap is a small word-wrapper on plain text, and it hard-breaks a word longer than the width. Do not import `@clack/core`'s `wrapTextWithPrefix` just for this.
- **The `why` lines** become `paint.muted(line)` behind the bar (`prompt.ts:96`). They are **not** wrapped: `TEAM_GRAPH` (`team.ts:25-32`) is a drawing, and wrapping would break it.
- **Logged lines.** `frame.log` wraps a line only when it carries no escape (check with `stripVTControlCharacters(line) === line`). A painted line gets the bar on each `\n`-separated piece but is not re-wrapped. Re-wrapping it would split an open SGR across the bar. The 60-column visual check in Done when is what finds a long painted line, if one exists.
- **Pass `io.output` and `io.input` to `text` and `password` too.** Today only `select` receives them (`prompt.ts:98-106` against `:149-150`). Without this, no fake-stream test can see a text or secret question at all. This is the first thing the tests will hit.

### 4. The secret answer line (the decision that is not obvious)

`clack.password` cannot show words on its answer line.

- Its submitted frame is `${o}${s}${n}`, where `n` is the mask (`index.mjs:893-895`).
- The mask is `userInput.replaceAll(/./g, this._mask)` (`@clack/core` `dist/index.mjs:887-888`). It is one mask character per typed character, so it can never be `SQLite`, and for an empty answer it is empty.
- After the submit render, `close()` writes a `\n` (`core:297-299`). That produces exactly the blank `│` line the operator saw.

**Decision: draw the secret question with `@clack/core`'s `PasswordPrompt` and our own `render()`.**

- Copy the four states of `index.mjs:875-905`.
- The `submit` state shows `styleText('dim', shape.answered(this.value ?? ''))` instead of the mask. That keeps clack's grey on a chosen answer.
- While typing, the mask still shows as today.
- Leave the `error` state as clack's. It is unused, because we validate outside clack.

**Dependency.** `@clack/core` 1.4.3 is already installed as `@clack/prompts`' own dependency, but `apps/cli/package.json:13` names only `@clack/prompts`. Add `"@clack/core": "1.4.3"`, pinned to exactly the version prompts resolves, so the lockfile gains an importer entry and no new package. This keeps clack, as the operator decided. It is clack's own layer, not a wrapper library.

**Why not the alternatives.**
- Rewriting the line after `password` returns (cursor up, erase, redraw) depends on clack ending its frame with exactly one `\n`, and that breaks silently on a clack bump.
- `mask: ''` shows nothing at all while typing.

**Write the helper as a plain function returning the prompt's promise**, not an `async` function. Otherwise `effect-ratchet.test.ts` counts a new `async` in `apps/cli`, and the baseline is never raised.

**What `answered` is, and who builds it.**
- `AskShape` (`question.ts:21-37`) gains `answered?: (typed: string) => string`.
- `Question` gains `answerLine?: (answer: string) => string`.
- `questionEffect` builds `answered` as `typed => q.answerLine(typed.trim() === '' ? defaultValue : typed.trim())`. This is the same resolution as `question.ts:189`, so pressing Enter on a re-run with Postgres in force shows `Postgres · <host>`, not `SQLite`.
- The store asker (`machine-askers.ts:207-228`) passes `answerLine: a => d.question.row(normalize(a), d.inForce)`. Here `normalize` is `machine-list.ts:189`, which turns `sqlite` into `''`, and `row` is `:224-231`. `row` prints `new URL(...).hostname` and nothing else, and that is the host-only formatter the ticket requires.
- A secret question **without** `answered` (the pasted Claude token, `claude-token.ts:167-173`, which calls `world.ask` directly and not through `questionEffect`) gets the default in `liveAsk`: `typed.trim() === '' ? 'skipped' : 'set'`.

**"Answers plain" against "clack still greys".** These are not in conflict. Clack's grey is `styleText('dim')`, which closes with `\x1b[22m`. `paint.muted` is `ink(2)`, which closes with `\x1b[0m` (`colour.ts:68-71`). The Done-when test that says *an answer carries neither* should assert that the value we pass is not wrapped by `paint.accent` or `paint.muted`. It should not assert that `\x1b[2m` is absent from the answer line.

### 5. `questionEffect`'s prompt string

`question.ts:165` becomes `${paint.accent(q.prompt)}${bracket}: `. The question is accent; the bracket is a value, so it stays plain.

**Decision: "no yellow at all" covers every source `init` and `add` reach, not only `question.ts`.** The ticket says *"no yellow at all"*, and the grep test makes that a list. Today these still use `paint.signal`:

| Line | Text | New colour |
|---|---|---|
| `github-auth.ts:86` | `github       gh cannot be used yet — …` | plain (a row's value) |
| `github-app.ts:92` | the come-back line | plain |
| `github-app.ts:121` | `no browser could be opened here` | plain |
| `github-app.ts:123` | `waiting for the App — press Create …` | plain |

`github-app.ts:123` really is a wait on a person, so it is the one line where `signal` would be correct under `colour.ts:96-100`. It goes plain because the ticket says *at all*. If the operator would rather keep it, that line and the grep's file list are the only things to change.

The grep test reads an **explicit list**: `question.ts`, `prompt.ts`, `init.ts`, `add.ts`, `add-github.ts`, `machine-askers.ts`, `project-askers.ts`, `claude-token.ts`, `copilot-token.ts`, `github-auth.ts`, `github-app.ts`, `team.ts`, `first-project.ts`, `setup-end.ts`, `setup-card.ts`. It does not glob `src/`: `restart.ts`, `install.ts`, `run.ts`, `status.ts` and `output.ts:65` use `signal` correctly and are not this ticket's to touch. The palette itself (`colour.ts`) is not edited.

## What the tests rest on

Everything here is unit: a `PassThrough` input and a `Writable` output, the shape `prompt.test.ts:30-42` already builds.

- **Colour has to be forced in the test.** `paint` decides colour from `coloured()` on **`process.stdout`** (`colour.ts:57-66`, `ink` at `:68-71`), not from the stream it writes to. Under vitest that is off. Tests that assert the accent, muted or fail escapes must `vi.stubEnv('FORCE_COLOR', '1')` and clear `NO_COLOR`.
- **What is checkable before the merge.** No claim here needs `pnpm test:integration`. The width test passes `columns: 40` on the fake output. The password test types `postgres://u:secret@h/db` and asserts `secret` is absent from the whole of `text()`, the message line included (`redactUrl` already covers the bracket, `question.ts:174`).
- **The empty-`│` claim.** Assert the store question's exact frame: one clack separator `│`, the `◆` line or lines, `│  SQLite`, and then the next question's separator.
- **The docs screenshot.** Name it in the PR rather than regenerating it.
