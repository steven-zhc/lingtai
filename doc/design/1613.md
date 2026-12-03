# #1613: the shape

## Where the step runs: just before the card, not where the hook is now

All three cards that show a project are drawn by `printSetupEndEffect` (`apps/cli/src/setup-end.ts:52`). That function runs doctor and takes `fix = done.next ?? DOCTOR_VERBOSE` (`setup-end.ts:83`). The card's `next` is therefore read after anything that runs before this call. The three cards are:

| card | site | reached by |
|---|---|---|
| local `add` | `apps/cli/src/add.ts:305` | `addFlowEffect` |
| GitHub | `apps/cli/src/add.ts:560`, inside `drawGithubCard` | `lingtai add <owner>/<repo>` and `lingtai init --github …` (`init.ts:808` calls `githubProjectEffect`, `add.ts:353`), plus the *nothing changed* rerun at `add.ts:440` |
| local `init` | `apps/cli/src/init.ts:869` | `init`'s local path |

`init.ts:696` is `machineCard`, which is *"this machine alone … no recipe"*. It gets no step.

Run `credentialsStep(recipe, flags)` immediately before each of those three calls. Do not run it inside `runLocal` or `githubProjectAnswersEffect`. By the time a card is drawn, three things are true that the hook's current places do not give you:

- **The recipe is written and the project is registered.** On the local path, `applySetup` and `world.register` run inside `exclusiveAdd` (`first-project.ts:848-869`). On the GitHub path, `addWithSetup` writes through `applySetup` inside `exclusiveAdd` (`add.ts:640-654`), which happens long after `githubProjectAnswersEffect` returns. So a Ctrl+C in a flow cannot undo either one.
- **The machine's add lock has been released.** `exclusiveAdd` is *"the lock the board's Add takes"* (`add.ts:627`). A browser sign-in taken under the lock would keep the board's Add waiting for minutes. If you put the step inside `runLocal` after `exclusiveAdd`, that problem goes away, but the interrupt then lands in `recoverWithLocal` (`first-project.ts:908-919`). That code turns errors into a `refused` that says *"Nothing was written"*, which would be false at that point.
- **Doctor's rows now count this project.** `claudeTokenRow` fails only for the projects `sandboxedNamed()` returns (`doctor.ts:3547-3553`), and `copilotTokenRow` likewise (`:3596-3606`). Both read the registered projects, so the card's `next` is correct only after registration.

For the card's recipe, use the one each site already holds as written: `drawGithubCard` reads it back (`add.ts:525-531`), and `init.ts:860-866` reads `recipeText`. The local `add` site has `result.card`. Have it read the recipe back the same way `init.ts` does, and do not re-derive it from the answers. If the read fails, there is no card and no step. Each site already handles that case.

Delete the old hooks completely:

- `claudeToken` on `FirstProjectWorld` (`first-project.ts:171-176`) and its call at `:831`
- `claudeToken` on the GitHub deps (`add-github.ts:211-212`), its live value (`:243-255`) and the preview at `:717-725`
- the `askTokenFor` wiring at `init.ts:757` and `:819`, and `askTokenFor` itself (`machine-askers.ts:277-288`)
- `addClaudeTokenAsk` (`claude-token.ts:282-321`) and the live wiring at `first-project.ts:1278-1289`

The step replaces all of them, so none of them should stay behind for compatibility.

## The flows are split from the commands; the step never calls a `…Command`

Every `lingtai token <runtime>` command first checks whether the credential is already set. If it is, it offers to keep it:

- `claudeTokenCommand`: *replace it, or keep it?* with default `keep` (`claude-token.ts:250-257`)
- `copilotTokenCommand`: the same question (`copilot-token.ts:58-66`)
- `codexTokenCommand`: *sign in again? (no / yes)* (`codex-token.ts:47-53`)

The Copilot case breaks if the step calls the command. A classic `ghp_` token is "set" to `copilotTokenState`, so `copilotTokenCommand` would answer the person's *yes, set it up* with *keep it?* defaulting to keep. That is the one case this ticket must offer as a replacement.

So split each command into its guard and a flow, and have the step call only the flows:

- **`claudeTokenFlow`**: `obtainClaudeToken(world, false)` then `save` (`claude-token.ts:148-177`, `:189-201`). This is already the body that `addClaudeTokenAsk` runs at `:313-320`.
- **`copilotTokenFlow`**: `copilot-token.ts` from `printCredentialSteps` at `:67` to the end.
- **`codexLoginFlow`**: `codex-token.ts` from `printCredentialSteps` at `:55` to the end.

Each command becomes its guard followed by its flow, and the commands behave as before. The step decides success by the same check on every runtime: **re-read the state after the flow**. It does not use the flow's return value. `copilotTokenCommand` returns `0` for an empty paste (*"skipped — nothing was changed"*, `:82-85`), and a Copilot environment variable still wins over the file that was just written (`copilotEnvironmentWinsSentence`, `:89`). Only the re-read answers both cases correctly. If the credential is still missing after the re-read, the step says nothing more about it, because the flow has already said why and doctor's row puts the command on the card.

Ask *set it up now?* once per runtime, with default `yes`. Use the `questionEffect` shape from `claude-token.ts:302-311`. Before the question, print one line saying which runtime needs it and why:

- **Claude**: the line from `claude-token.ts:300-301`.
- **Copilot, classic token**: *the Copilot token is a classic `ghp_` token, which Copilot ignores*.

Then the flow's own steps follow (`printCredentialSteps`, #1612). Wrap `ask` the way `claude-token.ts:291-298` does:

- `command` is `lingtai init` or `lingtai add`, so a Ctrl+C at a Lingtai prompt is an interrupt that names the command.
- `kept` says the project is added and its recipe is written, and names `lingtai token <runtime>` as the rerun. Do not use `KEPT`'s *"Nothing was written"*. That would be false at this point, and it is the sentence the current `addClaudeTokenAsk` would print if it were moved here.

A Ctrl+C inside a child flow, meaning `claude setup-token` or `codex login` with the terminal inherited, is an interrupt like one at a Lingtai prompt. The child ends by a signal (or code 130), the runners report it as `signal`, and the flow fails with the same *stopped at the question — the project is added and its recipe is written; run `lingtai token <runtime>`* sentence, which stops the step: the later runtimes are not offered. Any other failed flow, including a failed Effect, is said once and the step goes on to the next runtime and the card.

## `missingCredentials` in `@lingtai/setup`

Put `missingCredentials` beside `needsClaudeToken` in `packages/setup/src/claude-token.ts`. Make it pure: it takes the recipe and a state per runtime, and returns the runtimes to offer, in `runtimesOf` order with no duplicates. `needsClaudeToken` (`:72-80`) stays as it is, and its tests (`unit/claude-token.test.ts:73-90`) stay too.

Give each runtime's state the same shape: `set | missing | classic | { unknown: string }`. Here `unknown` carries the one-line sentence, which is the reader's own *"… could not be read, so … is unknown"* (`claude-token.ts:183`, `copilot-token.ts:36`). The CLI builds each state from its existing reader:

- **Claude**: `stateOf` (`claude-token.ts:180-186`); `usable` means `set`.
- **Copilot**: `copilotTokenState` (`packages/env/src/index.ts:313-321`). It cannot see `classic`, because only doctor's `readCopilotToken` can (`doctor.ts:3565-3575`). Add `classic: boolean` to `CopilotTokenState`, computed from the token that wins (environment first), using the same `startsWith('ghp_')` test. Do not import from `doctor.ts` into the step, and do not change `readCopilotToken`, which is #1638's.
- **Codex**: `CodexTokenWorld.status()` (`codex-token.ts:23-28`, live `codexAuthEffect` at `:96-99`). Only `signed-out` means `missing`. `signed-in` means `set`. `did-not-start` and `not-installed` mean `unknown`, and the step prints nothing for them because doctor's runtime row covers them. The step reads this once, and only when `runtimesOf` names `codex`.

Print each `unknown` sentence once, then continue to the next runtime.

Before each flow, re-read that runtime's state and skip the flow if it is now `set`, which covers the *two runs at once* case. For Codex the flow's own `status()` call is that re-read. Check it before `printCredentialSteps`.

## Gates, in order, before anything is read

The current `addClaudeTokenAsk` checks `!interactive || flags['defaults'] !== undefined` before anything else (`claude-token.ts:286-287`), and its comment says why: `liveAsk` answers null with no terminal, *"and that would be a refusal"*. Keep that first check. With no terminal, with `--json`, or with `--defaults`, the step returns without reading anything. The card's `next` then comes from doctor alone.

`--json` already has no TTY because of how `interactive` is computed. Confirm that at the `init` site, where `interactive` is the local value at `init.ts:743`.

## `--claude-token`, refused on both commands

`cli.ts:1799-1805` refuses the flag only for `add`. Widen the check to `args[0] === 'init' || args[0] === 'add'`. Change the sentence to name `lingtai token claude` only, and keep exit 2 and the `printJsonError(…, 'usage', …)` branch.

Then remove the flag everywhere else:

- `wizard-options.ts:74` and the help text at `commands.ts:580-581`, which means `pnpm docs:cli` must be rerun to regenerate `doc/cli.md`/`doc/cli.json`
- the machine list's entry (`machine-list.ts:132`, `:360-442`, `:513-540`)
- `claudeTokenAsker` (`claude-token.ts:203-230`) and its wiring at `machine-askers.ts:255`
- `listed.deferred` if nothing else uses it

The refusal in `cli.ts` happens before `parseFlags`, so the flag never reaches the wizard.

## The card when two credentials are missing

`next:` is doctor's **first** fix (`nextOf`, `setup-end.ts:43`). Every failing row's fix also appears in `blocks` (`fixLines`, `doctor.ts:4736`). So with Copilot and Codex both skipped, the card shows both commands in its blocks, and `next:` names the first one.

The `--defaults` test should therefore assert that each command appears somewhere on the card, and that `next:` is the first. This ticket changes no doctor row and does not change how `nextOf` orders them.

## Tests: unit only, with fake worlds

Testing the step needs only fake data:

- state readers that return fixed states
- `ask` that returns fixed answers
- flows that record that they ran, then change what the next state read returns
- a fake `register` and recipe writer in `addFlowEffect`/`initEffect` that record their order next to the step's first `ask`

The integration half (803 s) is not needed. The claim *recipe written before the offer* is shown in unit tests by that recorded order. For the Ctrl+C case, a flow that interrupts must leave `register` called and the step's later runtimes not offered.

`init-golden.fixture.json` should not change. `acceptingDefaults` has no TTY, so the step returns at its first gate. If the fixture does change, the step's gate is in the wrong place.

## ADR

ADR 0125 §9, as amended on 2026-12-01, already decides this, and the shape above follows it. This is a topic ADR in `doc/decisions/`, so nothing new is needed there. The code comments that quote §9's former *exception* (`first-project.ts:171-175`, `add-github.ts:211`, `claude-token.ts:273-281`, `machine-askers.ts:274-276`) are removed along with the code they describe.
