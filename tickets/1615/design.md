## Design note: #1615. When `discuss.agent` is absent, each question picks the first usable runtime

### 1. Dropping the default changes the `configHash` of a recipe that never wrote `discuss.agent`, once

If `.default('claude-code')` (`packages/recipe/src/recipe.ts`) is removed, `agent` disappears from the parsed body of every recipe that never wrote it, and `forHash` (`packages/recipe/src/resolve.ts`) hashes the whole recipe.

The earlier plan wrote `agent: 'claude-code'` back into the hashed copy, as `runtime.tier` is. **That is refused**: the body recorded on `StepsResolved` would name an agent the recipe never declared, and a recipe with no agent and one that writes `claude-code` would hash alike, so `recipeOfAttempt` would call an edited recipe the attempt's original and report no difference. `tier` could be written back because it had one possible value; `discuss.agent` has a meaning (*first usable*) that is not `claude-code`.

**Decision:** `forHash` does not touch `discuss.agent`. Absent stays absent in the body and in the hash. The cost is one rehash of every recipe that never wrote `discuss.agent`, so attempts already on the log read as *the recipe at base hashes to X, and this attempt was given Y* once. `resolve.test.ts` pins the new digest and a test holds that absent and explicit `claude-code` differ.

### 2. Readers of `discuss.agent`

The parsed type becomes `DiscussionAgent | undefined`, and `tsc` will flag each reader. There are more than the ticket lists:

- `apps/board/src/lib/recipe.ts:995`: the board's recipe page.
- `packages/recipe/src/runtimes-of.ts:45`: its `discuss: string` is printed by `packages/setup/src/project-list.ts:700` (`discuss: ${f.discuss}`).
- `packages/project/src/local.ts:223`: `recipeValues['discuss.agent']`. `packages/project/unit/local.test.ts:98` expects `'claude-code ← default'` and changes once.
- `apps/cli/src/discuss.ts:452-564`.
- doctor (§5).

Put the sentence in one place: export `FIRST_USABLE_DISCUSS = 'first usable of claude-code, codex, copilot'` from `@lingtai/recipe`, built from `DiscussionAgent.options`, beside `DiscussionAgent` (`recipe.ts:2889`). Every printing reader uses `agent ?? FIRST_USABLE_DISCUSS`. None of these readers probes anything.

`packages/recipe/unit/discuss.test.ts:33` changes to `{ limits: … }` with no `agent` key.

### 3. `firstUsableDiscussAgent`: an Effect over ports that never fails

Put it in `apps/cli/src/discuss.ts`, exported. `doctor.ts` imports it from there; both files are in `apps/cli`.

**Input:**
- `sandboxed: boolean`
- `probe(id): Effect<AuthStatus>`
- `claudeToken(): ClaudeTokenState`
- `copilotToken(): CopilotTokenState`

**Output:**
- `{ agent: DiscussionAgent }`, or
- `{ none: 'none-usable' | 'unreadable', reasons: string[] }`, with one reason per runtime.

The error channel is `never`: a defect from a port becomes that runtime's *unreadable* reason.

**Walk the runtimes in `DiscussionAgent.options` order and stop at the first usable one.** Check the credential before the probe, so a runtime with no credential costs no spawn.

| Runtime | Sandboxed (`sandboxed: true`) | Host cannot sandbox |
|---|---|---|
| `claude-code` | `claudeToken()` is `usable`, then `probe('claude-code')` says `signed-in` | the probe alone, because an unwrapped Claude run uses the login (`discussionDecision`, `discuss.ts:111-124`) |
| `codex` | `probe('codex')` says `signed-in` (its own login, 0127 §6) | not usable; the reason is the refusal (#1614) |
| `copilot` | `copilotToken()` is `usable && !classic`; then the probe runs with `COPILOT_GITHUB_TOKEN` set to that token, as doctor's `viaToken` path already does (`doctor.ts:3381-3395`) | not usable; the reason is the refusal (#1614) |

Notes on the table:
- `usable` alone also admits a classic `ghp_` token (`packages/env/src/index.ts:324-328`), which `copilot-sandbox.ts:21` refuses. Hence `!classic`.
- Running the Copilot probe with the token means *signed in* answers for the credential the run will actually hold.

**What counts as unreadable.** All of these mean the runtime is not usable *and* its read failed:
- a probe state of `did-not-start`, which `runtimeStateSentence` (`packages/setup/src/runtimes.ts:58-62`) already treats as *cannot be read, never signed out*;
- a token state of `{ unreadable }`;
- a defect from a port.

`not-installed` and `signed-out` are real "no" answers.

The result is `none: 'unreadable'` when nothing is usable and at least one read failed. There is no branch that returns `claude-code` without a usable answer.

**Production probe:** `AUTH_PROBES[id](runnableEnv({}))` (`packages/agent/src/auth.ts:358`), called for the one id being asked. Do not use `askEveryRuntimeEffect` (`auth.ts:366`), which spawns every `RuntimeId`. Token states come from reading `~/.lingtai/config.yml` inside `Effect.try`, the way `stateOf` does (`apps/cli/src/claude-token.ts:192-198`, `copilot-token.ts:37-44`); a throw is `{ unreadable }`.

Do not add an `async` function: `effect-ratchet.baseline.json` must not rise.

### 4. In `answerDiscussion`

Sequence in `answerDiscussion`:

1. `decidePassSandbox(DISCUSSION_SANDBOX, …)` stays first (`discuss.ts:452`).
2. `sandboxed` is `pass.decision.kind === 'sandboxed'`. `DISCUSSION_SANDBOX` is always enabled, so anything else means the host cannot sandbox.
3. If `discuss.agent` is undefined, call `firstUsableDiscussAgent`. If it is declared, call nothing, so a declared agent behaves exactly as today.
4. Then `discussionDecision(pass, agent)`. From there, `createRuntime`, `discussionVersion` and `runtime:` all take the resolved `agent`, once per question, so every round of a question uses the same runtime.

Write one trace line through `say` (`discuss.ts:525-528`): `discussion <chat>: codex (first usable)`.

**None usable.** Add an optional `unrunnable?: string` to `DiscussionTurnOptions` (`packages/conductor/src/discuss.ts:475-494`), with `runtime` required only when it is absent. When it is set, `holdDiscussionEffect` appends `DiscussionAsked` as it does now (`:529`), then `DiscussionAnswered` with `failure` set to that string, and returns `answered: false`. It must not call `version`, `recordPrompt` or `ask`.

The rejected alternative is a port that throws, which is how an unconfigured route was handled before (`discuss.ts:446-448`). That would record a `PromptRecorded` for a prompt nobody was sent, and a `crash:` failure for something that did not crash.

The failure strings:
- `unavailable: no discussion runtime is usable on this machine — <reasons>; run lingtai token claude, codex login, or lingtai token copilot`
- `unavailable: could not read which runtime is signed in — <reasons>`

**What settles the behaviour on the log**, all on `chat-<id>`:
- The runtime a question took is `RunSpent.runtime`.
- *Started no run* means the `DiscussionAsked` is followed directly by a `DiscussionAnswered` with that `failure`, with no `PromptRecorded` and no `RunSpent` between them.

The unit test asserts exactly those events over `createMemoryEventStore()`.

The rule for an unregistered project is unchanged (`discuss.ts:433-437`). `DISCUSS_DEFAULTS` now has no agent, so that project goes through the same resolution.

### 5. Doctor

In the `role === 'discuss'` branch of `declaredEnvironment` (`doctor.ts:3837-3849`), the condition becomes `resolved.recipe.discuss.agent === undefined`, not whether the file has a `discuss:` key. A recipe that writes `discuss: { limits: … }` without an agent also resolves to *first usable*.

Delete these, since nothing else calls them (grep shows only `doctor.ts:3841-3846`):
- `defaultDiscussRow` (`:3510-3517`), which holds the old title;
- `declaresDiscuss` (`:3539-3546`);
- the `invalidCodexText` follow-up (`:3845-3848`). Codex discussions run the CLI on its login since #1614, so `codex_text` is no longer a discussion route.

`tickets/1476/design.md:27` still quotes the old title. It is history; leave it to #1617. The *appears nowhere* test scans `apps/` and `packages/` sources.

**Declared agent:** the row stays as now (`dispatchedAuthRow`), and `fail` stays `fail`.

**Absent agent:** call `firstUsableDiscussAgent`. Pass `probe` through the same `asked` cache (`:3684`), using the injected `runtimes`' `checkAuth` (`:3678`). That keeps one spawn per runtime across all projects, and the unit tests inject fakes as they already do. Take `sandboxed` from `verdictOf(reach.sandboxHost).can`. `sandboxHost` is optional on `LookupReach` (`:1512`); when it is undefined or `'skip'`, treat the host as sandboxed, since the `sandbox: host` row already reports a host that cannot.

The row keeps its name `${label}: ${project} signed in`, so the `discuss` section (`:4641`) still groups it.
- **Usable:** `ok`, detail `codex (first usable) — <probe detail>`.
- **Not usable:** `warn`, naming the three commands and the reasons. Use the *could not read* wording for `none: 'unreadable'`.

**Sandboxed anyway.** For both declared and absent agents, when `recipe.sandbox === undefined || !recipe.sandbox.enabled`, append this line to the detail: *discussions are sandboxed anyway, with the built-in defaults and none of this project's additions*.

### 6. Checks

Everything is unit-level. Nothing here needs `pnpm test:integration`.

**Resolution:** a table over the ports covering the claude/codex/copilot × usable/no/unreadable combinations, plus `sandboxed: false` and a classic Copilot token.

**`answerDiscussion`, one case per condition:**
- only Codex usable dispatches `codex`;
- none usable records the failure with no `RunSpent`;
- a declared agent never calls the probe.

**Tests that change once:**
- the doctor files the ticket lists;
- `discuss.test.ts:33`;
- `local.test.ts:98`;
- `apps/cli/unit/discuss-sandbox-wiring.test.ts:17,71`, which spreads `DISCUSS_DEFAULTS` with an agent and is unaffected unless it relied on the default.

`packages/setup/unit/project-list.test.ts:890` is about `init` writing the agent, which is #1616; leave it.
