# Design note: #1706, `lingtai verify init`

## Where it goes

- **A new `apps/cli/src/verify-init.ts`.** Model it on `verify-seed.ts`. Everything outside the process goes through one `InitParts` seam, as `SeedParts` does at `apps/cli/src/verify-seed.ts:73-95`. The parts are:
  - read the recipe text and the registered project;
  - the drafting model;
  - `startEnvironment`;
  - the seed try (`verifySeed` itself);
  - `confirm`;
  - an exclusive file create;
  - `changeRecipe`.

  The unit tests swap every one of these for a fake. Since 0060 §1, a temporary directory is integration, so the Map-backed file fake is what lets "never replaced" be a unit test.
- **Register it as a third subcommand in `cli.ts`**, beside `verifyRunCommand` and `verifySeedCommand`. They are wired at `apps/cli/src/cli.ts:1689` (`Command.withSubcommands([verifyRunCommand, verifySeedCommand])`), with a lazy runner like `cli.ts:658-666`. Add the help lines to the `verify` entry at `apps/cli/src/commands.ts:774`. Flags:
  - `--project <p>`;
  - `--name <env>`, default `web`, the name `verifyPlugin`'s own example uses (`packages/recipe/src/recipe.ts:1547`: *"starts the environment `verify.environments.web` declares"*).
- **No change to `packages/project`, `packages/recipe` or `packages/verify`.** The pieces already exist:
  - `editedText` (`packages/recipe/src/write.ts:58`);
  - `changeRecipe`'s text arm (`packages/project/src/change.ts:131`, `:155-163`);
  - `startEnvironment`, whose `RunningEnvironment.reset` is already a runnable step (`packages/verify/src/environment.ts:96-97`: *"The spec's `reset` as a step, or null when it declares none"*);
  - `verifySeed` with injectable parts.

## The order of things

Each step happens only if the one before it allows it.

1. **Refuse a session that cannot be asked, before any money is spent.** `askConfirm` throws when stdin or stdout is not a TTY (`apps/cli/src/prompt.ts:51-58`, `assertAskable`). Check `refusal(...)` (`prompt.ts:25`) first. There is no `--yes`: the ticket's yes is a person's.
2. **Project and root.**
   - Resolve the project as `recipeOf` does (`apps/cli/src/verify.ts:163-171`). An unregistered project is refused with the sentence already at `:168` (*"run lingtai add <owner>/<repo>"*).
   - `root` is `git rev-parse --show-toplevel`, as at `:171`.
3. **The reading is the command's, not the agent's.** The agent gets `tools: { read: root }`. That is the claude-code row's *"`none` plus one absolute directory the agent may read … and nothing else"* (`packages/agent/src/runtimes.ts:53-62`), with `readerSettings(root)` (`apps/cli/src/discuss.ts:183-191`: `Read(//dir/**)`, everything else in `DENIED`).
   - **Why:** the runtime, not the brief, then guarantees that the agent installs, starts and changes nothing.
   - **Cost:** no Bash, Glob or Grep, so the agent cannot list a directory. The command therefore puts into the brief:
     - `git ls-files` (capped);
     - the text of whichever of `package.json`, compose files, `.env.example` and `README*` exist;
     - the names of migration directories.

     The agent can `Read` any other file it sees in the list.
   - The ticket says the agent *may* run read-only commands. This design gives up that permission in exchange for the guarantee. That is a decision, not something left open.
4. **The draft is a schema answer.** Ask through a `Model` built like `runtimeModel` (`verify.ts:72`), with a JSON schema for one environment.
   - Parse the answer with the recipe's own `VerifyBlock` (`packages/recipe/src/verify-block.ts:193`) by wrapping it as `{ environments: { [name]: draft } }`. The `Environment` schema itself is not exported (`:143`).
   - If the recipe would refuse the draft, that counts as a failed try (`step: 'recipe'`, with the zod issues as the tail) and uses up one of the three attempts. Nothing is started for it.
   - Each turn is bounded by `runtime.limits.run`, built the way `seed-branch-live.ts:164-168` builds `limits`.
5. **The try runs inside its own `Scope`.**
   - Run `startEnvironment(draft, { cwd: resolve(root, draft.workdir), root, log })`. When `ready` answers and `reset` was drafted, run `running.reset` once.
   - A failure from either is an `EnvironmentFailed` whose `step` and `tail` (`environment.ts:24-31`) go into the next brief.
   - The scope closes before the next attempt and before the prompt, so nothing is left running while the person decides.
   - Keep `running.ports`; the confirm prints them.
   - After the third failure, print the last draft and its failure and exit non-zero. Nothing is written and the person is never asked.
6. **The example seed is drafted and tried before anything is written.**
   - **One more agent turn writes it.** The turn is briefed with the skill text and the draft. The skill text is read as `seed-branch-live.ts:174` reads it: `resolve(repoRoot(), WRITE_SEED_SKILL)`, with the constant at `apps/cli/src/write-seed-skill.ts:6`. The answer is files as text, `{ name, files: { relPath: text } }`, because a read-only agent cannot write them.
   - **The try needs this, and it is the non-obvious part.** `verifySeed` reads the environment from the recipe through `parts.recipe` (`verify-seed.ts:74`) and the seed from `resolve(root, facts.seeds)` (`:272-273`). Neither exists yet. So:
     - Stage the files in a temporary directory **outside** the repository.
     - Call `verifySeed({ name, hold: false, root, … }, { ...realSeedParts, recipe: () => Effect.succeed({ …facts, environments: { [name]: draft }, seeds: <absolute stage dir> }) })`.
     - `resolve` passes an absolute `seeds` through unchanged.
     - `hold: false` returns *"0 took, 1 did not"* (`verify-seed.ts:60-61`).
   - **Consequence for the brief:** the seed runs from the staging directory, so it must not reach the project through a path relative to its own directory. It reaches the project through `env`, `{port:<name>}` and the application's API, the first rung of the skill's order (`tickets/1705/design.md:67`). Say this in the brief. A seed that breaks the rule does not take; it is then written with the note, which the ticket allows.
   - `verifySeed` starts its own fresh environment (`verify-seed.ts:75`). That is a second start, and it is accepted.
7. **Show, then ask.**
   - Read the recipe text once **at this moment**. That read is `expected`.
   - Print:
     - the draft as YAML;
     - each try's step and result;
     - the ports it got;
     - the seed try's verdict;
     - a sentence that writing `verify.environments` turns nothing on by itself. Acceptance starts only when a person adds `verify: <name>` at `build:`, the only step `verifyPlugin` serves (`recipe.ts:1559-1565`, `at: { build: … }`). Print that line for the person to paste.
   - Call `askConfirm(..., initialValue = false)`. A cancel is a `PromptRefused` and counts as no.
   - If `expected` already has `verify.environments.<name>`, ask a second `askConfirm` that names it.
8. **Write, in this order, stopping at the first refusal.**
   - **The backup.** Write `expected` to `recipe.yml.<new Date().toISOString()>.bak` with `flag: 'wx'`. `EEXIST` stops the command.
   - **The recipe.** Call `changeRecipe(project, { text: editedText(expected, [{ path: ['verify', 'environments', name], value: draft }], path), expected }, …)`.
     - Compute the text from `expected`, never from a fresh read. Otherwise the compare at `change.ts:158` guards nothing.
     - `stale` is printed with the draft. The backup already written stays on disk, and the message names it.
     - `invalid` is printed as is.
   - **The repository files, only after `ok: true`.** Write each seed file and the skill to `<root>/.claude/skills/write-seed/SKILL.md` with `flag: 'wx'`. Name each `EEXIST` and leave that file alone. When the seed did not take, the note goes into its `SEED.md` body before the create, never after.
   - List what was written and say that the person commits it.
9. **Spend.** Sum the agent outcomes' `costUsd` and `verifySeed`'s `tally` (`verify-seed.ts:94`) into a `Spend`, and print `spendLine` (`verify.ts:296`). No event.

## Edges the ticket leaves to the design

- **Two `init` runs at once.** Each gets its own ports and `{run:dir}` from `startEnvironment`. The second to write gets `stale`. Repository files are protected by `wx`. Nothing more; the ticket's Out of scope covers the rest.
- **Ctrl+C.** During a try, the scope's finalizer stops the group (`environment.ts:9-12`). During the prompt, it counts as no. After the yes, the ticket puts it out of scope.
- **A recipe that cannot be read** at the step-7 read: refuse and print the draft. Never treat it as empty, because `changeRecipe` would then answer `missing` (`change.ts:156-157`) anyway.
- **IO is Effects.** `askConfirm` is wrapped in `Effect.tryPromise`, and the file creates are `Effect.tryPromise` around `writeFile(..., { flag: 'wx' })`. No new `async` function and no new `Effect.run*`: `packages/domain/unit/effect-ratchet.test.ts` counts both, and the baseline never goes up.

## What checks it

Everything in `Done when` except the run on Lingtai's own repository is a unit test on `InitParts` fakes. The fakes are:
- a scripted model;
- a `startEnvironment` that fails with a given `EnvironmentFailed` or returns ports;
- a `verifySeed` returning 0 or 1;
- a Map of files whose create throws `EEXIST`;
- a `changeRecipe` that answers `stale` when the text it holds differs from `expected`.

The two real seams are covered elsewhere:
- `editedText` creating a missing `verify:` map. The unit test calls the real `editedText` on a recipe with no `verify:` block and checks that `verifyOf` (`packages/recipe/src/settings.ts:208`) reads the environment back.
- `startEnvironment` / `verifySeed` actually starting processes. That is integration, and nothing in a pass reaches it. What covers it is the person's run on this repository, which the PR describes.

## A citation the agent should not chase

In this worktree, ADR 0132 is `doc/decisions/0132-a-ticket-is-accepted-by-a-script-written-from-it.md`. Its numbered decisions end at §11, with no §12 or §13 and no `verify init`. §6 is at lines 67-74: *"The conductor starts and stops an environment, never an agent."*

`init` does not contradict that. The CLI starts the environment, and the agent only drafts text. So no superseding ADR is needed, and this ticket does not edit the ADR.
