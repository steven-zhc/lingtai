Both rows go in `apps/cli/src/doctor.ts`, and the main change is at the call site. Two choices here are not obvious from the ticket.

**1. One lookup, keyed by runtime, used by both rows.** The Copilot call site has the lookup inline (`doctor.ts:4385-4405`). Lift it into one function in `doctor.ts` that returns `Effect<boolean>`, for example `sandboxedProjectNames(runtime)`. It closes over `reach`, `loadE` and `recipeFor`, and keeps three things exactly as they are:
- `recipeLookup({ ...reach, sandboxHost: 'skip' })`.
- The two `recovering(…, () => false)` layers. One covers a project's recipe that fails to resolve; the other covers the project list failing to load.
- The test `resolved.recipe.sandbox?.enabled === true && runtimesOf(resolved.recipe).includes(runtime)`.

Type the parameter as whatever `runtimesOf` returns an array of (see `packages/recipe/src/runtimes-of.ts`), not `string`. Then a misspelt `'claude_code'` fails `tsc` instead of quietly matching nothing.

The Copilot step becomes `copilotTokenRow(…, () => lookup('copilot'))`, and the Claude step (`doctor.ts:4379-4382`) passes `() => lookup('claude-code')`. Each row then resolves every registered recipe on its own, so doctor resolves them twice. That is acceptable: the lookup runs only when the token is unset, and `sandboxHost: 'skip'` keeps it off the host probe. Don't cache it across the two steps; that is more machinery than one extra read of local files is worth.

**2. The fail detail names `lingtai token claude`; don't reuse `NO_TOKEN_SENTENCE`.** Copilot's fail detail reuses the agent's own refusal: `` `not set — ${NO_COPILOT_TOKEN_SENTENCE}` `` (`doctor.ts:3518`). The obvious Claude version would be `NO_TOKEN_SENTENCE` from `packages/agent/src/claude-sandbox.ts:75-76`, but it doesn't meet the ticket:
- It says *"run \`claude setup-token\` and set \`claude.oauth_token\` in ~/.lingtai/config.yml"*. It never names `lingtai token claude`, which `## Done when` requires.
- `packages/agent/src/index.ts:33` doesn't export it (it exports only the two Copilot sentences).

Instead, put the existing remedy text from `doctor.ts:3470` (*"not set — \`lingtai token claude\` (or \`claude setup-token\`, then \`claude.oauth_token\` in ~/.lingtai/config.yml)"*) in a local constant. Use it as the detail for both the `ok` and the `fail` branch; only `status` changes. Don't edit the agent's sentence. That message belongs to the run's refusal, and changing it is outside this ticket.

**The row's shape.** Make `claudeTokenRow` look like `copilotTokenRow` (`doctor.ts:3500-3530`):
- Add a second parameter, `sandboxedNamed: () => Effect.Effect<boolean> = () => Effect.succeed(false)`.
- Change `Effect.map` to `Effect.flatMap`, and call `sandboxedNamed()` only when `set` is false.
- Keep the `Effect.catch` for a config file that can't be read as it is (`doctor.ts:3475-3477`).

Defaulting the new parameter to `false` keeps the existing callers compiling and their assertions true: `apps/cli/unit/doctor-claude-token.test.ts:16-19` expects `ok` plus the remedy for an unset token, and `apps/cli/unit/claude-token.test.ts:226` passes only `read`.

Replace the row's doc comment (`doctor.ts:3453-3457`). It currently says *"`ok` either way: nothing needs it until a recipe requires a sandbox…"*. The new one should say the row fails only where a sandboxed project names `claude-code` among its runtimes. It should also say why `discuss.agent` and `triage.agent` don't count: `runtimesOf` leaves them out (0126 §6), and the Watch out row requires that. Keep the sentence saying the value is never read.

**Tests.** Add the three cases from `## Done when` to `apps/cli/unit/doctor-claude-token.test.ts`, using an injected `read` and `sandboxedNamed`:
- Not set, `sandboxedNamed` true: `fail`, and the detail contains `lingtai token claude`.
- Not set, `sandboxedNamed` false: `ok`, with the same detail.
- Set: `ok`, `set`, and `sandboxedNamed` is never called. Inject one that throws, or count its calls.

Nothing tests the lookup itself today: `doctor-copilot-token.test.ts` injects a boolean too. Covering it at unit level would mean driving `doctor()` with stubbed `loadE` and recipe resolution. Skip that unless `reach` already makes it cheap. The `Done when` item that the lookup exists once is checked by reading the code, and `tsc` checks the runtime key.

**The setup card.** Before committing, run `HOME=/nonexistent pnpm test` and look at the `init` and setup-card fixtures that skip the token. If one of them registers a sandboxed `claude-code` project and asserts *ready*, it was asserting the bug. Change that fixture to expect *not ready*, and leave the rule alone.

No ADR conflicts with this: 0127 §8 is the decision both rows already cite.
