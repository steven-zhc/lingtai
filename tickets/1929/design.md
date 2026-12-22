The ticket gets two things wrong. It leaves out one place `lingtai add` takes a name, and its folder list is missing a folder the code already builds. Both are decided below.

### 1. The local-directory path never calls `alreadyAdded`

`lingtai add --local <dir>` takes its name at `apps/cli/src/first-project.ts:546` (`const name = basename(toplevel)`). It runs its own name check at `first-project.ts:553-554`, citing "Case-insensitive, like `pick-repository.ts`'s own `same()` … (#394 finding 4)". The three `alreadyAdded` call sites the ticket lists are all on the GitHub path or the board, so this path would get no check. The ticket's own example ("the directory's last segment") is this path.

**Add a fourth call here**, right after `found` is computed at `:554`. It must come before `draftRecipe` at `:571` and before anything is asked.

### 2. The folder list is missing `browsers`

`packages/verify/src/playwright.ts:307` builds `join(stateDir(env), 'browsers')`, documented as "else `<LINGTAI_HOME>/browsers`". The ticket's list leaves it out, which is exactly the drift its *Watch out* row describes.

**Add `browsers` to the list.** The drift test below fails without it.

### Where each call goes

- **The list.** Put it in `packages/env/src/index.ts` beside `stateDir` (`:1284`) and export it from `@lingtai/env`. Make it a record from folder name to a short phrase saying what the folder holds, for example `env: "every project's env file"`. The refusal names the folder *and why*, so the reason lives in the list, not at each call site.
  - `removed` goes on the list now, even though nothing builds it yet: `grep "'removed'"` finds no home folder, because #1933 is unbuilt.

- **`reservedNameRefusal(name)`** goes beside `alreadyAdded` (`packages/setup/src/apply-setup.ts:121`).
  - It returns `string | null`, and it is pure: no `async`, no Effect, so the ratchet is untouched.
  - The sentence must not depend on `home`. `refusalOf(form)` gets no home, and the board and CLI must produce the same string.
  - The CLI may add its usual `KEPT` / `world.kept` suffix. The test compares the part `reservedNameRefusal` returns.

- **On the board, it goes in `refusalOf`** (`packages/setup/src/setup-answers.ts:137`), as its first line, not at `add-from-page.ts:315`.
  - `refusalOf` already runs at `add-from-page.ts:215` (`previewOf`) and `:274` (`addProject`). Both run before `exclusiveAdd` takes the lock and before `ports.projects()` is read.
  - `:315` sits inside `checkAndWrite`, which `:274` has already guarded, so a call there could never fire.
  - This also puts the sentence where `refusalOf`'s sentences are shown, as the ticket's edge asks.

- **In `lingtai add <owner>/<repo>`** (`apps/cli/src/add.ts:379`), the check goes right after `found` is computed and before the `rerun` block at `:386`.
  - Refuse only when `found === undefined`. The ticket's edge says a name already registered "is not refused retroactively", so a rerun or owner repair of an existing project keeps working. That includes `lingtai init --github`, which goes through the same `githubProjectEffect`.
  - Return `{ exit: 1 }` through `world.error`, the way the refusals at `:389-398` do.
  - At `:675` add the same condition (`!rerun && reserved`), failing with `SetupWriteError`. It can't fire while the name comes from the slug, but the ticket asks for it at every `alreadyAdded` site, and it costs a line.

- **In the local path** (`first-project.ts:554`), likewise refuse only when `found === undefined`, returning `{ refused: … ${world.kept} }` like its neighbours.

### The drift test reads the source, not the builders

The paths are built in six packages, some through functions and some inline: `service.ts:347` builds `logs` inside `launchdPlist`, and `conduct.ts:1233` builds `cache` inline. Calling the builders would only check folders someone remembered to call, and the test would have to live in `apps/cli`.

Instead, follow `packages/event-store/unit/on-postgres.test.ts`, which reads the source with `readFileSync`/`readdirSync` from `repoRoot()` (lines 15-18) and sits in `unit/`. The new test goes in `packages/env/unit/`.

- **What it scans:** `apps/*/src` and `packages/*/src` for `join(<stateDir(…) | stateDir | host.stateDir | home>, '<literal>'`. A literal containing a dot is a file, which the ticket puts out of scope, so skip those.
- **What it asserts:** every literal it finds is on the list, and a failure names the file, the line and the folder.
- **What it finds today**, by grep:
  - `browsers`, `cache`, `chats`, `env`, `locks`, `logs`, `repos`, `runs`, `versions`, `worktrees`.
  - Every `home` there is the Lingtai home. For example, `install.ts:89` is `env['LINGTAI_HOME'] ?? join(user, '.lingtai')`.
- **Only this direction.** Don't check that every list entry is found in the scan: `removed` has no builder until #1933.
- **Its known limit:** a path built from a variable not named `home` or `stateDir`, or built with a template string, slips through. Say so in the test's doc comment rather than making the pattern clever.

### Tests

- **`lingtai add` refusals:** in the unit tests beside the existing add-flow ones, cover the GitHub path and the local path.
  - Each listed name in mixed case is refused, and `env-tools` is accepted.
  - "Writes nothing" means: no `applySetup`, no `draftRecipe`, no question asked. The flow's injected `world` ports can record each of these.
- **The board:** `refusalOf({ ...form, project: 'Removed' })` and `previewOf` return the same string that `reservedNameRefusal('Removed')` does.
- **No integration test is needed.** Everything here is a check on a string, plus a source scan that `on-postgres.test.ts` already shows counts as unit.
