# #1538 design note: `lingtai add` stops asking for the Claude Code token

## Where the change goes

There are three places to change and one trap.

### 1. Delete the two live implementations, but keep the call sites and the ports

- **Delete** `liveGithubDeps.claudeToken` (`apps/cli/src/add-github.ts:245–254`).
- **Delete** `liveFirstProjectWorld`'s `claudeToken` (`apps/cli/src/first-project.ts:1255–1264`).

The ticket's Fix row says to remove the calls at `add-github.ts:689–697` and `first-project.ts:799`. **Do not delete those call sites.** `init` goes through both of them:

- **Local:** `init` hands `firstProjectWorld` a `claudeToken` (`init.ts:741`: *"The list's own entry, run again once the recipe is final"*). That reaches the call at `first-project.ts:816`.
- **GitHub:** `init` calls the same `githubProjectEffect` that `add` runs (`init.ts:792`: *"the same function `lingtai add` runs"*). It spreads `liveGithubDeps` and then overrides the token itself: `githubDeps: { ...(world.githubProject?.deps ?? liveGithubDeps), claudeToken: … }` (`init.ts:800–803`). That reaches `add-github.ts:690`, `if (deps.claudeToken !== undefined)`.

So the guarded calls must stay. With the live implementations gone, `add` reaches the guards with `undefined` and asks nothing. `init` still passes its own `claudeToken`, so its tests stay unchanged. The optional ports also stay: `FirstProjectWorld.claudeToken` (`first-project.ts:172`) and `AskBeforeGithubAddDeps.claudeToken` (`add-github.ts:209`). Update their doc comments to say only `init` passes them.

The hard-coded `command: 'lingtai init'` in the asker (`claude-token.ts:218`) is now correct, because `init` is the only caller. Leave it alone; the Ctrl+C wording belongs to #1556.

### 2. The card row: in `machineSnapshotRows`, not in the shared descriptor

**What not to change.** The entry's card descriptor is shared with `init`'s card through `machineRows` (`init.ts:529`, `:689`). It has `absent: 'skip'` and `row: … ? 'set' : 'skipped'` (`machine-list.ts:365`, `:439`). Changing it would change `init`'s card, where `skipped` is the truthful answer to a question the person was asked. `init` keeps its own rows on the GitHub path too: `entry.machine ?? world.machine` (`add.ts:538`).

**Where the change goes.** Only `add` uses `machineSnapshotRows` (`add.ts:659`; the only other users are tests). Its comment says *"Observes the machine list without answering or writing any question (the `add` card)"* (`machine-list.ts:484`). That is where the token row changes:

- **Unreadable config:** read `ports.tokenState()` first. If it is `unreadable`, the row is `could not read — <unreadable>`. That is the wording `machineRows` uses for a fault (`machine-list.ts:460`).
  - Show this row whether or not a recipe needs the token. Doing otherwise would mean copying `needed`'s recipe test, because `needed` returns `false` as soon as the config is unreadable (`machine-list.ts:381–386`).
  - Check `tokenState` before calling `needed`. `needed` prints `${state.unreadable}. ${CLAUDE_TOKEN_SKIPPED}` when given a draft (`machine-list.ts:383–384`). On `add` nothing was skipped, so that line must never appear.
- **Readable config:** call the entry's own `needed({ draft })` and `inForce({})`.
  - Not needed → leave the row out, **even when a token is set**. The ticket's Edges section gives the reason: *"a fact that does not apply is noise"*. The Done-when item about the row being absent where no recipe needs one supports the same reading.
  - Needed and `inForce` is `null` → the text is `not set — lingtai token claude`.
  - Needed and set → keep `machineRows`' own output: `set`, plus ` — from LINGTAI_CLAUDE_OAUTH_TOKEN` when the token comes from the environment (`machine-list.ts:478`).

**How `needed` sees the new recipe.** Pass the added project's `Recipe` as `draft` rather than relying on `ports.recipes()` having seen the registration already. `recipes()` goes through `registeredRecipes` → `loadAllProjectsEffect` (`machine-askers.ts:96`), and whether that has picked up the new project by card time is a property of the live store that no unit test sees. So:

- Change `AddWorld.machine` (`add.ts:70`) to take the added recipe.
- GitHub path: the recipe is already in scope as `read.ok.recipe` (`add.ts:511`).
- Local path: the result carries only `card: cardRecipe(recipe, toplevel)` (`first-project.ts:779`). Carry the `Recipe` out next to it.
- A recipe counted twice does no harm, because `needed` uses `some`.

**Existing test that changes.** `packages/setup/unit/machine-list.test.ts:209` expects a `set` row from a snapshot whose ports name no recipe that needs the token. Give it one. Add cases for: not set + needed, not needed (set and unset), and unreadable.

### 3. Refuse `add --claude-token` before parsing

Removing `'claude-token'` from `addOptions` (`wizard-options.ts:84`) alone is not enough:

- `@effect/cli`'s own unknown-option error would not point at `lingtai token claude`.
- `valuelessFlag` builds its names from `initOptions` and `addOptions` together (`wizard-options.ts:132`). So a bare `add --claude-token` would still answer `--claude-token takes a value` (`cli.ts:1774–1777`).

Add a check for `args[0] === 'add'` **just before** the `valuelessFlag` check in `cli.ts:1773`:

- It matches `--claude-token`, `--claude-token <v>` and `--claude-token=<v>`.
- It exits 2, the usage code `valuelessFlag` uses.
- Under `--json` it goes through `printJsonError(args[0], 'usage', …)`, as the integer refusal does (`cli.ts:1742–1746`).
- The sentence names the flag and both ways forward, for example: `lingtai add: --claude-token is not a flag of add — the token is the machine's: lingtai token claude, or lingtai init --claude-token`.
- Unit-test it through `runCli`, as `apps/cli/unit/valueless-flag-cli.test.ts` does.

## Stale comments that would become false

- `withoutProjectFlags` (`wizard-options.ts:55–59`) and `apps/cli/unit/project-flags.test.ts:14` both justify keeping `defaults` with *"`askTokenFor` reads it"*. **Keep `defaults`**: `githubEntryFor` still reads `flags['defaults']` (`machine-askers.ts:302`) and `add` still asks GitHub auth, which is out of scope. Rewrite the reason so it names `githubEntryFor`.
- `askTokenFor`'s doc comment (`machine-askers.ts:271–274`) names `add` as a caller. It becomes `init`'s deferred entries only.

## Generated docs

`doc/cli.json:77` lists `--claude-token` under `add`. Regenerate `doc/cli.json` and `doc/cli.md` with `pnpm docs:cli` (`package.json:24`); otherwise `apps/cli/unit/cli-doc.test.ts:25` fails. `init`'s `--claude-token` help line (`commands.ts:577`) stays.

Searching `doc/` turned up no hand-written page that says `add` asks for the token. `doc/requirements.md:114–121` describes only the token itself. The PR should say that the regenerated `cli.md` is the only page that changed.

## How it is checked

Everything can be checked in `pnpm test`; nothing here needs `pnpm test:integration`. The unit-level claims:

1. `liveGithubDeps.claudeToken` and `liveAddWorld().project.claudeToken` are `undefined`.
2. An `add` with a fake world whose `claudeToken` would fail if called finishes on both paths.
3. Every `init` token test is unchanged and green, which proves the call sites are still wired.
4. The four snapshot cases above.
5. The refusal through `runCli`.

The ticket's visual check stays a check for a person.

This follows 0125 §9 as written (*"`lingtai add` asks the project list"*, `doc/decisions/0125-setup-is-one-module-two-inputs.md:117–118`), so no ADR needs replacing.
