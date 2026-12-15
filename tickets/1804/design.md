# #1804: the shape of the change

**Read the amended ADR from `main`, not from this worktree.** `git merge-base --is-ancestor c274a4e4b HEAD` is false. The `doc/decisions/0121-…md` checked out here has none of the three amendments the ticket cites. Read them with `git show c274a4e4b:doc/decisions/0121-the-cli-output-and-input-contract.md`. The two rules this change turns on:

- *"Every command builds these through `apps/cli/src/output.ts` … and no command writes its own leading spaces or paints its own colour"* (from `f4d6fa947`).
- *"The text form is one verdict line …; a detail the verdict carries is the lines of a section under it, two columns in, drawn by `output.ts`; and a command the outcome names to run is the closing `next:`, flush left"* (from `8047fba82`).

Do not edit the ADR.

## The decision: the heading goes in the `…Command`, the verdicts go in the `…Flow`

Each file has two entry points:

- **The command:** `claudeTokenCommand` (`claude-token.ts:230`), `copilotTokenCommand` (`copilot-token.ts:46`), `codexTokenCommand` (`codex-token.ts:39`). Only `cli.ts:1362`, `:1386` and `:1409` call these.
- **The flow:** `claudeTokenFlow` (`claude-token.ts:219`), `copilotTokenFlow` (`copilot-token.ts:74`), `codexLoginFlow` (`codex-token.ts:63`). `init`/`add`'s credentials step runs these as well (`credentials-step.ts:191`, `:200`, `:213`).

Note the trap: the shared file the ticket warns about matters less than this one. `credential-steps.ts` only prints the steps. **`credentials-step.ts`** is the file that runs the flows inside `init`/`add`.

- **`heading('token claude' | 'token copilot' | 'token codex')` and a blank line go at the top of each `…Command`.** They come before every path, the two refusals included. Never put the heading in a flow: `init`/`add` asks its questions *"with nothing printed around them"* (0121 §1) and ends on its own card. Precedents for the shape are `install.ts:574` (`world.log(heading('upgrade'))`) and `doctor.ts:4786` (`[heading('doctor'), '']`).
- **The `✓`/`✗` and the key/value block go on the lines where they are logged today, inside the flows.** The ticket's evidence lines `claude-token.ts:204`, `:209`, `copilot-token.ts:99`, `:104` and `codex-token.ts:80`, `:83` are all flow lines. So `init`/`add` gains the same verdicts, and that is intended. It is not scope creep. `credentials-step.ts` already draws its own `${symbol.fail()} … could not be set up` around a flow (`credentials-step.ts:154`), and its comment says *"a failed flow has said why itself"*. Do not add a parameter to keep `init`/`add` byte-identical.
- **Leave `credential-steps.ts` unchanged.** Its lines come from `sandbox-facts.ts:39-64` and are already flush left.

## Which line gets what

Build every glyph from `symbol.pass()`/`symbol.fail()` (`output.ts:65-69`) and every indent from `under(keyValues(...))` (`output.ts:76`, `:86`). Do not use `renderVerdict` (`verdict.ts:38`): it belongs to 0121 §5's `--json` verdict document, `token` takes no `--json` (`cli.ts:1355`, only `{ noColor }`), and its `detail` is a sentence, not a key/value block. `thing`/`things` (#1771, `output.ts:110-124`) are for lists of things. A single credential is not a list, so they do not apply either.

**`✗`, exit 1, no change to the condition:**
- Unreadable file: `claude-token.ts:234`, `copilot-token.ts:50`.
- No terminal: `claude-token.ts:239`, `copilot-token.ts:55`, `codex-token.ts:43`. For codex the command it names becomes the closing `renderNextColon('codex login')` (`output.ts:173`): the line is `✗ this needs a terminal`, then `next: codex login`. The claude and copilot lines name a file edit, not a command, so they stay one sentence.
- Not installed: `codex-token.ts:49`, `:68`.
- Not signed in: `codex-token.ts:74-76`, `:83`.
- Save refused: `claude-token.ts:209`, `copilot-token.ts:104`. For claude, `CLAUDE_TOKEN_SKIPPED` (`packages/setup/src/claude-token.ts:63`) becomes a line `under()` the `✗`, not text appended to it. Do not reword it here: it lives in `@lingtai/setup`.

**`✓`, followed by the block saying where the credential is kept:**
- `claude-token.ts:204`: `✓ saved claude.oauth_token`, then `under(keyValues([['file', world.path]]))`. When `done.environmentWins` (`:205`), the existing `environmentWinsSentence` goes after the block, in the same `under()`. The board shares that sentence (`apps/board/src/app/setup/claude-token/save.ts:38`), so do not edit it.
- `copilot-token.ts:99-100`: the same, with `copilot.github_token` and `copilotEnvironmentWinsSentence`.
- `codex-token.ts:53`, `:80`: `✓ signed in`, then a block whose only fact is `firstLine(detail)`. Use a key such as `status`, with what `codex login status` said as the value. Codex keeps its own login (`codex-token.ts:3`: *"Lingtai stores nothing"*), so the block names no path. Do not invent one.

**The state before the replace-or-keep question is the other "where it lives" block.** `claude-token.ts:242-244` and `copilot-token.ts:58-60` print two sentences today. They become one `keyValues` block, holding only the rows that are true:
- `environment` → `LINGTAI_…_TOKEN, which a run reads first`
- `file` → `world.path`

Its values are an env-var name and a path. Nothing is read from either of them (`claudeTokenState`, `packages/env/src/index.ts:280-287`, returns only booleans).

**No glyph:** `kept — nothing was changed` and `skipped — nothing was changed` (`claude-token.ts:224`, `:250`, `copilot-token.ts:66`, `:94`) exit 0, but nothing passed or failed, and 0121 §2 gives each glyph one meaning. The same goes for the progress lines (`claude-token.ts:176`, `:180`, `copilot-token.ts:81`, `:83`). Lines echoed from `claude setup-token` (`echoLine`, `claude-token.ts:56`) are the child's own text. Leave them as they are, including any leading spaces they carry.

## The secret

No new value is printed. The `file` and `environment` rows carry a path and a variable name only. The codex `status` value is the same `firstLine(detail)` printed today at `codex-token.ts:53` and `:80`. Do not widen it past the first line: `classifyCodexLogin` keeps up to 300 characters of Codex's output (`packages/agent/src/auth.ts:87`). Whether Codex's first line can hold an API-key fragment under an API-key login cannot be settled without running `codex login status`, and this ticket does not change that content. In tests, keep the existing guard `expect(everything(x)).not.toContain(FAKE)` (`claude-token.test.ts:67` and others) on every new case. Every token in a fixture stays an obvious fake.

## Tests

All of this is unit-level: worlds with a fake `log`, `run`, `status` and `login`. Nothing here needs `pnpm test:integration`.

**Strings and indices that move**, to be updated rather than deleted:
- `claude-token.test.ts:220`: `none.logs[0]` becomes the heading, so the steps are at `[2]`.
- `codex-token.test.ts:85`: `transcript[0]`.
- `codex-token.test.ts:44`, `:86`: `transcript.at(-1)` is now the `status` row or the `next:` line, not the verdict.
- `credentials-step.test.ts:181`, `:241`: check these still hold now that the flows prefix glyphs.

**New cases:**
- The heading is the first line of each command's output, and no flow prints it.
- `✓`/`✗` on each verdict listed above.
- The block's lines start with exactly two spaces.
- Plain mode: with `NO_COLOR=1` the output contains no `\x1b`. With `FORCE_COLOR=1`, `stripColour` (`output.ts:14`) of the coloured run equals the plain run. Save and restore the env as `project-pause-render.test.ts:16`, `:34` and `:58` do.

Exit codes are unchanged, and every existing `toBe(0)`/`toBe(1)` stays as it is.
