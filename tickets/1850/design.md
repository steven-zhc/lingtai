No seeds are touched, and the ticket already decides every edge. What it leaves open is how `chooseProject` reaches the facts it matches on, so this note covers that.

## Where it goes

All the new logic goes in `apps/cli/src/pr.ts`, next to `chooseProject` (`pr.ts:500-519`). No other package changes.

**The port is the problem the ticket doesn't mention.** `chooseProject` only sees `registered: () => Effect<readonly string[]>` (`pr.ts:503`). That is a list of names, built by `pr-ports.ts:410-414` (`projects.flatMap((p) => (p.project === null ? [] : [p.project]))`). Matching needs each project's `owner` and `repo.remote`, plus the caller's git facts. `apps/cli/unit/answer-cli.test.ts:13-17` mocks `registeredProjects` to return bare names. If `chooseProject` fell back to a live git lookup by default, that test (and any other `cli.ts` test with several projects) would start spawning `git` in the unit half. 0060 §1 forbids that, and the ticket's own edge says *"the unit tests never spawn `git`"*.

So:

- **`chooseProject(given, ports, command)`**, where `ports` is `{ registered, here }`:
  - `registered` stays as it is today: names only. The refusal text and its list still come from it.
  - `here: (names: readonly string[]) => Effect<readonly string[]>` returns the names, out of the ones handed in, that match the caller's checkout. It never fails: any error inside it becomes `[]`.
- **Export one live `projectPorts`** from `pr.ts`, built from `registeredProjects` (`pr.ts:522`) plus a live `here`. Change the eleven call sites from `registeredProjects` to `projectPorts`. That is mechanical:
  - `cli.ts:393, 410, 421, 439, 457, 476, 492`
  - `seed-branch-live.ts:75`
  - `verify-init.ts:872`
  - `verify.ts:264`
  
  The line numbers in the ticket are stale; these are the ones on this tree. Extend the `answer-cli.test.ts:16` mock to override `projectPorts` with `here: () => Effect.succeed([])`.
- **Order inside `chooseProject`:**
  1. `given` → return it.
  2. `registered()`.
  3. If `length <= 1` → today's rule, without calling `here`. The match step can only return a registered project, so with one registered the answer is the same either way, and no git runs.
  4. `here(projects)`: exactly one match → that project. Two or more → today's refusal text (`pr.ts:516`) with only the matched names in the parentheses. That is the ticket's "naming both" without adding any words (#1842's text stays). None → today's refusal.

## The live `here`, split so most of it is pure

- **`callerDirectory(env = process.env, cwd = process.cwd)`** returns `env.INIT_CWD || cwd()`. It is a pure function and the one place `INIT_CWD` is read. Its unit test stands in for the *"same through `pnpm lingtai`"* checkbox, which can't be checked inside a pass. `pnpm lingtai` is `node apps/cli/src/entry.ts` run from the root `package.json:19`, which is why `cwd` is Lingtai's own checkout.
- **Checkout git port:** given a directory, it returns `{ roots: string[]; origin: string | null } | null`. It runs three commands with `cwd: dir`:
  - `rev-parse --show-toplevel` → a root. If this fails, the whole port returns `null`.
  - `rev-parse --git-common-dir` → a relative path in a main checkout (`.git`) and an absolute one in a linked worktree. Resolve it against `dir`, then take its `dirname` as the second root.
  - `remote get-url origin` → `origin`. If it fails, `origin` is `null` and path matching still runs.
  
  Wrap them with `Effect.try` around `execFileSync`, the same pattern as `verify.ts:273-276`. Don't write an `async` function and don't add an `Effect.run*`: `effect-ratchet.baseline.json` only goes down.
- **Project facts:**
  - `owner` comes from `loadProjectsEffect()` (`ProjectState.owner`, `packages/domain/src/project.ts:26`).
  - `remote` comes from `remoteOf(recipe)` (`packages/recipe/src/settings.ts:465-467`) on `currentRecipeEffect(state)` (`packages/conductor/src/projects.ts:166`). Every caller already does this read for the chosen project.
  - A recipe that fails to load gives `remote: null` for that project only (`Effect.orElseSucceed`), never an error for the command. That project can then only match by URL.
- **`matchCheckout(checkout, facts)`** is a pure function, and the unit tests target it.
  - **Path:** `remote` counts as a path only when `prDestinationOf` (`settings.ts:479-483`) would call it `local`, i.e. it starts with `/` or `~`.
    - Expand `~` with the home directory passed in as an argument.
    - Strip a trailing `/`.
    - Compare by string equality against each of `roots`.
    - Don't use a prefix match: `--show-toplevel` already collapses subdirectories.
    - Don't call `realpath`: `add --local` writes `remote` from `git rev-parse --show-toplevel` (`first-project.ts:537`), which is already git's resolved form.
  - **URL:** parse `origin` with one regex covering the three forms in the ticket, take `o/r` with any `.git` removed, and compare it case-insensitively to `owner/project`. Skip projects with `owner === null`.
  - Never compare a directory's basename.

## The trap next to it: the checkout `verify` runs against

The ticket says `verify` resolves the caller's checkout with `--show-toplevel`. That is true, but it runs in `process.cwd()`, not in `INIT_CWD`:

- `verify.ts:274`: `execFileSync('git', ['rev-parse', '--show-toplevel'], …)` with no `cwd`
- `verify-run.ts:51`: `realVerifyRunParts.checkoutRoot`, same call
- `verify-run.ts:60`: `cwd: () => process.cwd()`

So `pnpm lingtai verify run` from `locallibrary` would choose `locallibrary` through `INIT_CWD` and then run against Lingtai's checkout. Typing `--project` makes the same mismatch happen today; this change lets it happen with no flag at all. Point those three at `callerDirectory()` in this change (`cwd:` on the two `execFileSync` calls, and the `cwd` field). Then the project chosen and the checkout used always come from the same directory.

`seed list` and `seed show` without `--here` are not affected. They read from a worktree cut from Lingtai's mirror (`seed-run.ts:173-196`, through `inSeedWorktree`), and `recipeOf` gets that path as `at`, so its `--show-toplevel` never runs. That is why the first two *Done when* boxes pass whatever happens with the three lines above.

## Notes for the implementer

- `now` (`cli.ts:393`) also calls `chooseProject`, with its project as an optional positional argument, so it gets the new step for free. That doesn't make any argument optional that wasn't already, so it doesn't conflict with *Out of scope*. Leave it alone.
- `pr-names.test.ts` and `pr-local.test.ts` are the existing unit files beside `pr.ts`. Put the `matchCheckout`, `callerDirectory` and `chooseProject`-with-fake-ports tests in a new `apps/cli/unit/choose-project.test.ts`. The case list is the ticket's.
- Everything here can be checked with `pnpm test` and `pnpm typecheck`. Nothing in this shape needs `pnpm test:integration`. The four manual checkboxes (real checkout, `pnpm lingtai`, worktree, GitHub `origin`) are covered at unit level by `callerDirectory` plus `matchCheckout` given each `roots`/`origin` shape. The live git port itself is three `execFileSync` lines and has no unit test.
