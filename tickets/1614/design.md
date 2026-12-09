# #1614 design: discussions on claude-code, codex or copilot, always sandboxed

The ticket's evidence still holds, but some line numbers have moved since it was written: `DiscussAgent` is at `packages/recipe/src/recipe.ts:2879`, `Discuss.agent` at `:2931`, `Triage.agent` at `:3032`, and the two discussion `createRuntime` calls are at `apps/cli/src/discuss.ts:457` and `:470`. #1643 has also landed since: `RuntimeOptions.tools` is now `'full' | 'none' | { read: string }` (`packages/agent/src/runtimes.ts:57`). `'discussion'` is a fourth member of that union, not a replacement for any of them.

This contradicts no ADR. 0106 §6 already states this rule (`doc/decisions/0106-…md:100-118`: *"`copilot`: every `session/request_permission` is answered* reject*… `codex`: the Codex CLI on its own login, read-only… the run is always inside the sandbox (0127)"*), so no ADR is added or edited.

## 1. The enum: one new name, three old ones untouched

- Add `DiscussionAgent = z.enum(['claude-code', 'codex', 'copilot'])` beside `DiscussAgent` in `recipe.ts`. Change only `Discuss.agent` (`:2931`) to use it, keeping the `.default('claude-code')`.
- These stay `DiscussAgent`, untouched:
  - `Pr.agent` (`:2957`)
  - `Triage.agent` (`:3032`)
  - `callForPr` (`packages/recipe/src/settings.ts:317-324`)
  - the team `pr.agent` refusal (`packages/recipe/src/resolve.ts:541`)
  - `apps/cli/src/triage.ts:812`, `:821`
- Rewrite `DiscussAgent`'s doc comment (`recipe.ts:2860-2878`) so it describes what that enum still means: *the runtimes `tools: 'none'` does not throw on, for triage and the PR summary*. Give `DiscussionAgent` its own comment that points at 0106 §6 and at the test below.
- `holdDiscussion`'s `runtime` field is already `RuntimeId` (`packages/conductor/src/discuss.ts:491`), and `DiscussionAnswered` carries no runtime enum (`packages/domain/src/events.ts:2282-2293`). No event schema changes.
- `apps/cli/unit/discuss-agent.test.ts`:
  - Keep its existing `DiscussAgent` × `tools: 'none'` case unchanged.
  - Add a second case: build every `RuntimeId` with `tools: 'discussion'` and **no** `codexText`, and assert that the ones that do not throw `ToolsCannotBeDenied` are exactly `DiscussionAgent.options`. `antigravity` must still throw. That is what pins `UNSANDBOXABLE_RUNTIMES` (`packages/domain/src/events.ts:151`) out of discussion.

## 2. `RUNTIMES` rows (`packages/agent/src/runtimes.ts:96-178`)

- **`claude-code`**: treat `'discussion'` exactly like `'none'`. That covers `permissionMode: 'default'` and the #1628 `extraArgs` (`:111-119`). Write the condition as one predicate (`toolless(options.tools)`), not a third copy of `=== 'none' || isRead(...)`.
- **`codex`**: `'discussion'` returns `createCodexRuntime({ sandbox: 'read-only', ...binary })`.
  - It never reads `codexText` or `codexTextConfig()`.
  - The `codex_text` branch (`:144-173`) stays reachable from `tools: 'none'` alone.
  - Asking for `read-only` is safe even though an unwrapped discussion never happens: under srt, `codex.ts:1503-1506` replaces it with `danger-full-access` (*"`danger-full-access` reaches an argv only when the run's decision is* sandboxed*"*). If a refused decision ever got through, the run would be Codex's own read-only, not `workspace-write`.
  - Update the `#313` doc comment at `:122-141`. It argues that read-only is not `none`, and that argument still holds; it should now also say that `'discussion'` is the mode that accepts this, because the sandbox is the boundary.
- **`copilot`**: `'discussion'` returns `createAcpRuntime({ profile: COPILOT_PROFILE, discussion: true, ...binary })`. `'none'` and `{read}` still throw, and `antigravity` throws on all three.
- Update `createRuntime`'s doc (`:181-192`): it names `DiscussAgent` as *"the subset … this table's `tools: "none"` does not throw on"*.

## 3. ACP: what `discussion: true` changes, and why it is more than the socket check

Skipping the env check at `acp.ts:439-452` alone would still leave a Copilot discussion failing. `send(socketPath, hookRunId, …)` is called in two other places:

- `UserPromptSubmit` before `session/prompt` (`acp.ts:644-658`). An unreachable socket throws `HookRefused`, so no prompt is ever sent.
- `record(...)` for every tool call (`acp.ts:509-524`). Each failure is pushed onto `recordFailures`.

019 measured that Copilot *"runs a read-only shell and every read without asking"* (`doc/experiments/019-acp-agents-measured.md:68-77`), so those calls arrive with no permission request ever asked. With `discussion` set, both `send` sites are skipped:

- The prompt goes straight to `session/prompt`.
- `record` writes only its trace note, never the socket.

The run log keeps the tool calls Copilot reports. Nothing goes to a stream.

Add the field to `AcpOptions` (`:303-317`). In the run, read it once as a `const`, and branch at exactly four places:

1. **The env check** (`:442`). The code comment says what the ticket says: `canFailClosed` (`:6-10`) does not hold for this run, because nothing is recorded per tool call, every request is refused, and the sandbox is the boundary.
2. **The permission handler** (`:604-614`). Pick `params.options.find(o => o.kind === 'reject_once')`, or `{ outcome: 'cancelled' }` when none is offered. The note says `rejected`.
3. **`record`**.
4. **`UserPromptSubmit`**.

The default branch must stay byte-for-byte what it is today. The unit test covers both sides with one fake `spawn`/`hook` pair:

- The implement run still answers `allow_once`.
- It still crashes with *"refusing to run unrecorded"* when the env has no socket.
- With `hook` set to a spy, a discussion run calls it zero times.

A turn stopped by a rejected permission (*"Operation cancelled by user"*, 019 E2) arrives as an ordinary reply text. It goes through `parseReply` (`packages/conductor/src/discuss.ts:384-396`) like any other unreadable prose, so this ticket adds no special case for it.

## 4. The sandbox: one decision per question, one `RunSandbox` per round

The builder already exists for runs outside an attempt: `runSandboxOf` (`apps/cli/src/run-sandbox.ts:30`), used by triage (`apps/cli/src/triage.ts:717-726`) and by the PR resolver (`apps/cli/src/pr-ports.ts:200-209`). The discussion uses it too and does not copy `pr-ports.ts`.

**Where it goes:** in `answerDiscussion`, beside the `discuss` read (`apps/cli/src/discuss.ts:360-368`), and once per question:

```
pass = decidePassSandbox(DISCUSSION_SANDBOX, sandboxService)
```

- `DISCUSSION_SANDBOX` is a module constant: `SandboxBlock.parse({})`, which is `enabled: true, required: false` with empty `network.allow`, `write` and `deny` (`packages/recipe/src/sandbox-block.ts:34-44`). It is never `recipe.sandbox`, so none of the project's own `network.allow`, `write` or `deny` entries can reach the discussion's sandbox.
- `sandboxService` is a new parameter of `answerDiscussion`, defaulting to `processSandbox` (`apps/cli/src/sandbox.ts:139`). The unit test hands in a fake.

**The one decision the ticket leaves to the shape:** how *"the host cannot"* splits by runtime. `sandboxDecision` with `required: false` answers `unsandboxed / degraded` for a host that cannot (`packages/recipe/src/sandbox.ts:126-142`). `decidePassSandbox` answers `refused` for a missing service (`sandbox-decision.ts:47-49`). Neither of those is the per-runtime rule, so put one small pure function in `apps/cli/src/discuss.ts`:

```
discussionDecision(pass.decision, agent):
  sandboxed                    → sandboxed (unchanged)
  anything else, claude-code   → unsandboxed, carrying the reason
  anything else, codex|copilot → { kind: 'refused', why: <the reason> }
```

Then `runSandboxOf({ ...pass, decision: discussionDecision(...) }, at)` behaves as follows:

- **`claude-code`**: `undefined`, so the run is unwrapped. `answerDiscussion`'s `say` writes one line naming the reason, which lands in both the daemon log and the run log (`discuss.ts:433-437`), for example *"discussion runs unsandboxed: <why>; tools: none is its boundary"*.
- **`codex` and `copilot`**: a `RunSandbox` whose decision is `refused`. Each runtime already turns that into a `crash` before it spawns anything, with its own sentence: *"sandbox required and unavailable on this host: <why>"* (`packages/agent/src/codex-sandbox.ts:124-125`, `copilot-sandbox.ts:49-50`, `claude-sandbox.ts:160`). The ACP path reports it as `failure.kind: 'crash'` (`acp.ts:730-737`). `holdDiscussion` records that as `DiscussionAnswered.failure` (`packages/domain/src/events.ts:2292`).
- No new failure path and no new sentence are needed. The field that settles *"refused by name"* in the log is `DiscussionAnswered.failure`, and its value contains `sandbox required and unavailable`.

**Per round:** the `RunSandbox` needs the round's `runId` (`runDir: claudeConfigDirFor(home, runId)`, `run-sandbox.ts:44`). So `discussionAsk`'s `fixed` gains `sandbox: (runId) => RunSandbox | undefined`, and `discussionAsk` spreads it onto the `RunRequest` the way `pr-ports.ts:210` does. The `RunSandboxAt` fields are:

- `worktree: cwd`, the chat directory. That makes srt's write list the chat directory, as the ticket wants.
- `project`, from the request.
- `codexNamed: discuss.agent === 'codex'`. The discussion reads only `recipe.discuss` (`discuss.ts:360-366`) and may be running on `DISCUSS_DEFAULTS` for an unregistered project, so `runtimesOf(recipe)` is not available.
- `home: stateDir()`, `hostHome: homedir()`.

The settings file stays readable inside the sandbox: `claude-sandbox.ts:206` adds `run.settingsPath` to the read list. For Codex, `hookWiringAt(request.settingsPath)` (`codex.ts:1445`) is read by Lingtai's own process before the wrap, so `~/.lingtai/chats/<id>.settings.json` being outside the sandbox does not matter.

**Done-when test for the sandbox:**

- Call `answerDiscussion` (or `discussionAsk` with the closure above) with a fake service whose `hostCanSandbox` succeeds. Assert that `RunRequest.sandbox.decision.kind === 'sandboxed'` with empty `project_additions`, for each of the three runtimes, on a recipe with no `sandbox:` block and on one whose block has `network.allow: [x]`. The additions are still empty in both cases.
- Then a failing `hostCanSandbox`:
  - `claude-code`: the `RunRequest` has no `sandbox` key, and the trace has the line.
  - `codex`/`copilot`: the decision is `refused`.

The *"starts nothing"* half can be shown at unit level with a fake runtime that asserts it was handed `refused`; that part needs no process. That each runtime then spawns nothing on `refused` is already pinned by those runtimes' own tests.

## 5. Everything else

- **Discussion call sites.** Both calls (`discuss.ts:457`, `:470`) switch to `{ tools: 'discussion' }`. Update the comment at `:369-377` (*"`tools: "none"` is not a preference here, it is the containment"*): containment is now `tools: 'discussion'` plus the sandbox. `prepare` (`:131-153`) is unchanged; triage and the PR summary still use it with `'none'`.
- **The brief.** `buildBrief` (`packages/conductor/src/discuss.ts:262`) gets one fixed sentence in its own text, before any `discuss.prompt`, stating that the discussion uses no tools and that the files it may read are the ones Lingtai serves. Update the conductor's discuss snapshot once.
- **Doctor** (`apps/cli/src/doctor.ts:3799-3851`):
  - The `selected?.agent === 'codex'` branch (`:3835`) becomes `role === 'triage' && …`. A codex discussion then falls through to the `dispatchedAuthRow` branch at `:3839`, like every other runtime.
  - `codexRoleRow`/`codexRoleRowOf`'s `role` parameter narrows to `'triage'` (`:3460-3471`), and the `remedy` ternary (`:3491-3494`) loses its discuss arm.
  - Leave the `invalidCodexText` follow-on for an undeclared default `discuss` (`:3845-3849`) as it is. It is about #1476's `init` choice, which #1615 and #1616 replace.
- **Ratchet.** Everything new is either pure (the decision function, the `RunSandbox` closure) or an `Effect.gen`. `decidePassSandbox` already is an Effect. Nothing adds an `async` or an `Effect.run*`.

## What unit tests cannot show

Whether a real Copilot turn under srt answers at all, given every permission rejected, is only observable in a live run. The same goes for whether a real Codex CLI under srt finds its `~/.codex/auth.json`. Neither is reachable inside a pass: `pnpm test:integration` is 803 s, and no integration test runs these agents anyway.

The unit claims that stand in for them:

- The permission handler's answer.
- The `discussion` flag skipping all three hook touches.
- The `RunRequest` each runtime is handed: `sandbox` present, `kind: 'sandboxed'`, worktree equal to the chat directory.

On a live machine, a person settles the rest from:

- The run log's `permission … rejected` notes.
- The `sandbox` trace lines the wrap writes (`acp.ts:723`).
- `DiscussionAnswered.failure` being null, with non-empty `text`.
