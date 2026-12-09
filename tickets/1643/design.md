I have what I need: the 1641 runner, the ports, the Allure writer, the runtime table, the deny-all settings and ADR 0132 (which is on `main` at `48c75d7c9` but not in this worktree). The design note follows.

---

# #1643: design

## Where it goes

- **`packages/verify`**: the `look` branch of the runner, a constant for the look model, a port that writes the screenshot to disk early, and the Allure attachments. The package stays free of `@lingtai/agent` (`ports.ts:2-3`: *"this package never imports `@lingtai/agent`"*). It stays at ratchet 0/0, so it gets no `async` and no `Effect.run*`.
- **`packages/agent/src/runtimes.ts` and `claude-code.ts`**: a third value for `RuntimeOptions.tools`.
- **`apps/cli/src/discuss.ts`**: a pure function that builds the reader's settings, placed next to `DENIED`.
- **`apps/cli/src/verify.ts`**: a second runtime and settings file, the routing inside the model port, and the receipt print.
- **ADR 0132** is at `doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md` on `main` (`48c75d7c9`), not in this worktree. The ticket's "always passes" is §10: *"A `look:` is a step that always passes, its verdict and reason attached."* Nothing here contradicts the ADR.

## The decision that is not obvious: a third `tools` value, not a flag smuggled through `extraArgs`

`RuntimeOptions.tools` becomes `'full' | 'none' | { read: string }`. The string is one absolute, `realpath`'d directory.

- **Trap 1: every row tests `options.tools === 'none'` and treats anything else as `full`.**
  - claude-code: `permissionMode: options.tools === 'none' ? 'default' : 'bypassPermissions'` (`runtimes.ts:113`).
  - codex: falls through to `sandbox: 'workspace-write'` (`runtimes.ts:166-169`).
  - So an object handed to today's table gets **bypassPermissions**. Each row must branch on `{ read }` explicitly, ahead of its `'none'` test:
    - copilot, antigravity and codex throw `ToolsCannotBeDenied`. Codex's text route has no Read, and its CLI route reads the whole host (`runtimes.ts:121-138`: *"a Codex agent in an empty directory under `-s read-only` was asked to `ls /Users/steven` and printed it"*).
    - claude-code gets `permissionMode: 'default'`, the same `--setting-sources project,local --strict-mcp-config` as `none`, and one `--add-dir <dir>`.
- **Do not pass `--add-dir` through `extraArgs`.** That field's contract is *"Extra arguments, for a project that needs one. Never used to add tools."* (`claude-code.ts:316`). Add `readDir?: string` to `ClaudeCodeOptions` and have `argsFor` (`claude-code.ts:227-293`) emit `['--add-dir', readDir]` only when it is set. The comment stays true, and the one place that widens reads is named.
- **Do not copy 022's `--allowedTools Read`.** An unscoped `Read` allows reads anywhere, which is the opposite of the ticket's watch-out. The boundary has three parts:
  1. `--permission-mode default` under `-p`, where nothing can be granted at a prompt;
  2. the working directories: the empty chat `cwd` plus the one `--add-dir`;
  3. a settings file whose `deny` is `DENIED` minus `'Read'`, and whose `allow` is the single `Read(/<dir>/**)` rule (Claude Code's `//` absolute-path form).
- **Why `Read` must come out of `deny`:** `DENIED` lists Read on purpose (`discuss.ts:92-94`: *"Read is denied with the rest — the assistant does not read the filesystem it is standing in"*), and a deny beats an allow. `Glob` and `Grep` stay denied: in default mode they are read-only tools within the working directories, and the model has no need to list the results directory.
- **Build the settings as a pure, exported `readerSettings(dir)` in `discuss.ts`**, filtering the one `DENIED` list so the two never drift apart. `verify.ts` writes it, because `prepare` (`discuss.ts:124-143`) is deny-all by contract.

### What can and cannot be checked before the merge

- **Unit, in `packages/agent/unit/runtimes.test.ts` beside the #1628 block (`:180-205`):**
  - `argsOf({ tools: { read: '/r' } })` has `--permission-mode default` and exactly one `--add-dir`, followed by `/r`.
  - `argsOf({ tools: 'none' })` equals today's array **literally**. Write the expected array out; do not compare against a recomputed one. That is the "`tools: 'none'` callers are unchanged" check.
  - The other three ids throw `ToolsCannotBeDenied` for `{ read }`.
- **Unit, for `readerSettings`:** `allow` has length 1 and names the directory, and `deny` equals `DENIED` minus `Read` and nothing else.
- **What no unit test can show:** that Claude Code refuses a Read outside the directory. Somebody has to measure it once by hand. Point the look runtime at a results directory, ask it to Read `/etc/hosts`, and read the result receipt's `permission_denials` (the receipt field named at `claude-code.ts:797`). It must name that Read. State in the PR whether this was done.
- **Resolve symlinks first.** On macOS `mkdtemp(tmpdir())` is under `/var/folders/…`, which is a symlink to `/private/var/…`. `realpath` the results directory once, and use that one string for `--add-dir`, the allow rule and the path in the prompt.

## The runner (`packages/verify/src/run.ts`)

- **`look` takes its own screenshot, before the call, and that is the step's only screenshot.** Today `look` returns `skipped` (`run.ts:234-235`), and every other step's screenshot is taken *after* `doStep` (`run.ts:350-363`). Skip that post-step screenshot for `look`. A second picture could differ from the one the model judged.
- **The file must be on disk before the call.** Today attachments are written only when the use case ends (`allure.ts:93-99`). Add a port to `RunDeps`: `stash(bytes, ext) → Effect<{ source, path }, WriteFailed>`, implemented in `allure.ts` against the same results directory as `fsResultWriter`. It writes `<uuid>-attachment.png` under its final name. The look step's outcome carries `{ verdict, reason, model, screenshotPath, screenshotSource }`, and `toAllure` *references* `screenshotSource` (it does not write the PNG again). It also adds two `text/plain` attachments, `verdict` and `reason`, as files beside the PNG. Keep `screenshotPath` on the outcome: #1649's `AcceptanceLooked` carries *"the screenshot's path"* (0132 §9), and this is where it gets it.
- **The model call:**
  - Prompt: 022's `JUDGE_SYSTEM` (`git show 2ef32c588:doc/experiments/022/runner.mjs`, lines 121-122) at the head of the prompt, because this adapter has no system prompt (`tickets/1641/design.md`). Then the question, then the absolute path.
  - Schema: 022's `JUDGE_SCHEMA`.
  - The ask carries `read: screenshotPath` and `model: LOOK_MODEL`.
  - `LOOK_MODEL = 'sonnet'` sits in `ports.ts` beside `STEP_MODEL` (`ports.ts:8`), because 022's judge was Sonnet.
- **`ask` takes the model as a parameter** instead of hardcoding `STEP_MODEL` (`run.ts:189`). It hands that model to `spent`, so `Spent`'s receipt (`ports.ts:39`) gains `model: string`, and every receipt says which model it was, not only the look receipts.
- **The callId** is `verify:<stamp>:<uc>:<line>:look`. It is unique across runs for the same reason as #1641's ids: the session id is a hash of the run id (`claude-code.ts:91-97`).
- **Validate the answer in code (an `asLook`).** A `verdict` outside `YES|NO|INVALID`, a missing `reason`, or `answer: null` all record **INVALID**, with `the model did not answer: <failure>` or `answer outside the schema: <clipped JSON>`. **No retry.** One Sonnet call per look, and a missing answer is itself an observation for §9.
- **Decided here, from 0132 §10's "always passes":**
  - A screenshot that cannot be taken, or a `stash` that fails, records INVALID (`no screenshot: …`) and makes **no model call**.
  - The step is still `passed`. This is the one exception to the existing rule *"The screenshot is evidence the step owes: without it the step is broken"* (`run.ts:356`). Say so in a comment there.
  - A `look:` never sets `halted` (`run.ts:365`).
- **The one non-passed case is Ctrl+C.** If `deps.signal.aborted` is true when the call returns, write the step `broken` / `interrupted`, like the check before each step (`run.ts:325-336`). Being stopped is not a verdict, and otherwise a `look:` that is the last step would let an interrupted use case read `passed`.
- **Leftover PNGs:** a PNG stashed by a use case that is then interrupted or killed is an unreferenced file in `allure-results/`. Allure ignores unreferenced attachments, so nothing cleans it up.

## The CLI (`apps/cli/src/verify.ts`)

- Next to the tool-free runtime (`verify.ts:161`) and its `prepare` (`:165`), create a second runtime with `createRuntime('claude-code', { tools: { read: realResults } })` and a second chat directory, `verify-<stamp>-look`. Write `readerSettings(realResults)` into it, and remove it in the same finalizer as the first (`:166-170`).
- **`runtimeModel` routes on `q.read`:**
  - Absent: the tool-free runtime, exactly as today.
  - Present: first check that `path.relative(realResults, q.read)` neither starts with `..` nor is absolute. If that fails, answer `failure: 'refused: <path> is outside this run's results'` without spawning. Otherwise use the reader runtime and settings.
  - `limits: { wallMs: 120_000, usd: 0.5 }` as today, `turns` unset. A Read followed by the forced schema answer is at least two turns.
- **Two runs at once:** each run's results directory is claimed with an exclusive `mkdir` (`allure.ts:74-89`), and each reader runtime names only its own directory, so neither run can read the other's screenshot.
- **The spend line** (`verify.ts:196-199`) is printed per model, e.g. `3 haiku calls $0.0040, 1 sonnet call $0.0310`, from the receipt's `model`.

## Tests (unit, `HOME=/nonexistent`)

- **`packages/verify/unit/run.test.ts`, with a fake model:**
  - **NO leaves the use case `passed`.** This is the Done-when test. Use a script of only `open` and `look:`, so nothing else decides the status.
  - INVALID from the model, `answer: null`, a malformed verdict, and a failed screenshot are each recorded INVALID with the step passed. The screenshot case also asserts the fake model was never called.
  - The ask carries `read` equal to the stashed path and `model === LOOK_MODEL`.
  - The receipt passed to `spent` carries `model`.
  - Abort during the call gives a `broken` / `interrupted` step.
- **`packages/verify/unit/allure.test.ts`:**
  - A look step has three attachments: `image/png` by `source` and two `text/plain`.
  - Its status is `passed`.
  - The PNG is not among the files written at the end of the use case.
- **`packages/agent/unit/runtimes.test.ts`** and the `readerSettings` test, as listed above.
- Nothing here needs `pnpm test:integration`. `static-page.test.ts` uses a fake model, and a `look:` there would only exercise the fake.
