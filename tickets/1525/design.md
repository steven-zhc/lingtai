I've read enough to write it. The main things the ticket leaves open or gets slightly wrong:

- `SetupInput.kept`
- the list's `ctx.log` buffer
- where team → solo is actually refused
- how `entries` reach a test through `githubProjectEffect`
- that ADR 0125 now settles `github.auth` on Ctrl+C

# #1525: the shape

I read this at `a24335d8a`. #1527, #1528, #1529, #1530 and #1531 are merged here, so the runner (`packages/setup/src/setup-list.ts:162`), the list (`packages/setup/src/project-list.ts:518`), the askers (`apps/cli/src/project-askers.ts:113`) and the trial port (`project-askers.ts:364`) all exist. Nothing calls `projectList(` yet; the only caller of `runSetupList(` in `apps/cli/src` is the machine list (`init.ts:474`, `machine-askers.ts:273`, `:291`). `tickets/1525/design.md` §1, §4 and §6 still hold. This note covers what changed under them and what they leave open.

## 1. One function, three parts, in `add-github.ts`

Rename `askBeforeGithubAddEffect` (`add-github.ts:274`) to `githubProjectAnswersEffect`, and `AskedBeforeAdd` (`:234`) to `GithubAnswers`. Rewrite the body from `:427` down. Everything above that line stays as it is: the `--base` refusal, the `--land`/`--main` conflict, the auth election with the `github` entry, the `gh` access check and the App check (`:286-419`).

It takes one new parameter, `kept: string`. That is `ADD_KEPT` on `add` and `world.project.kept` on `init`, computed by the caller, `githubProjectEffect`, which already makes this choice at `add.ts:398` (`entry.command === 'add' ? ADD_KEPT : world.project.kept`). Today the function hard-codes `kept: ADD_KEPT` (`add-github.ts:600`), so `init --github` refuses with `add`'s sentence. Passing `kept` in fixes that as a side effect.

**Before the walk:**
- `draftRecipe(repo)` (`:429`).
- `runtimes`, probed once (`:496`).
- `ref` (`:498-499`), the reader (`:500`) and `proposeSetup` (`:502-513`), all unchanged.
- The `extends` line (`:486-493`) stays where it is.
- The seeds: on a new recipe, `env.plantAt` and `steps.end` (`:470-477`). `branch.main` is no longer seeded. The `branch` entry writes it, and its default is the default-branch port. The whole of the `seedBase` block (`:455-467`) goes.

**The walk.** `projectContext({ start: onDisk, buildFlags, flags, ports, kept, seeds })` (`project-list.ts:247`), then `runSetupList(projectList(ports), input, ctx)` once.

**After the walk:**
1. A refusal prints and returns 1.
2. If `ctx.pending` is not empty, run `onDisk.set(ctx.pending)` once. A refusal prints `${message}. ${kept}` and returns 1. With nothing pending, `set` is skipped, as `writeOrRefuse` does today (`recipe-flow.ts:182`), so `changes()` stays `[]`.
3. Make the branch from `ctx.answers.make`. That is the code at `:615-624` unchanged, reading `ctx.answers.make` instead of `recipeResult.make`.
4. Run `deps.claudeToken` over `previewSetup(…, answers)` (`:626-634`), unchanged.
5. Return the result.

`githubProjectEffect` keeps everything it does after the call (`add.ts:360-409`), apart from the hand-off in §4. `add.ts:368`'s `asked.answers.changes.length === 0` works as before, because `answers.changes` is `onDisk.changes()` after the single set.

## 2. The ports

`ProjectPorts` (`project-list.ts:176-206`), built once after `proposeSetup`:

| port | value |
|---|---|
| `project`, `local`, `checkout` | `repo`, `false`, `null` |
| `knownLogin` | `ghLogin` (`:357`, `:370`) |
| `hostname` | `hostname()` |
| `defaultBranch` | `ghDefaultBranch` when known (`:369`). Otherwise the memoized read (`:441-445`), **without** `Effect.result`'s null mapping, so the failure reaches the list. With `reach === undefined` it fails with today's cause half: `no GitHub App is configured here yet — the App is created after these questions, or pass --github-auth gh` |
| `branchExists`, `commitsOnlyIn` | the two closures at `:535-567`, moved as they are |
| `reader` | the reader from `:500` |
| `runtimes` | `Effect.succeed(runtimes)` |
| `history` | `deps.history` |
| `proposal` | the proposal from `:502` |
| `codexText` | `Effect.try(() => codexTextConfig() !== undefined)`. The list already reads a failure as false (`project-list.ts:849`), which is `recipe-flow.ts:559-565`'s rule |
| `onPath` | an Effect over `toolOnPath` (`recipe-flow.ts:65`, exported). Today's GitHub path checks PATH through it (`recipe-flow.ts:622`), so leaving it out would drop a line people see now |
| `trial` | only when `reach !== undefined && ref !== null` (today's condition, `:575`): `liveTrialPort(world, { project: repo, owner, repo, token })`. `token` is the Effect at `:585-592`. When it is absent, the list logs `NO_CHECKOUT_LINE` itself (`project-list.ts:1119`) |

**The default-branch wording.** The list already wraps a port failure as *"could not read the repository's default branch — ${error}. Pass --main <branch>"* (`project-list.ts:373-384`). So the port fails with the cause half only, and the list's sentence is the refusal. Do not edit the list's wrapper: it is #1531's, and the Edges rule *"the read's own sentence is the refusal, never an absent value"* is met. Pin the sentence in a unit test, because it replaces `add-github.ts:460-464`'s *"`<path>` does not exist: …"* sentence.

## 3. The runner's input, and two traps in it

```ts
{ interactive: deps.interactive(), defaults: flags['defaults'] !== undefined, flags,
  askers, log, kept: () => ({ kept }) }
```

- **`kept` must be passed, and it is a function.** `SetupInput.kept` is `(written) => { kept; startOver? }` (`setup-list.ts:125`), not a string. The ticket's *"`input.kept` is `ADD_KEPT`"* is `ctx.kept`, which is the string. Leaving `input.kept` out falls through to `defaultKept` (`setup-list.ts:146-155`). That would say *"what was answered above is kept (writer, kinds…)"* on a Ctrl+C, because `append` marks every entry with a pending change as `wrote: true` (`project-list.ts:315-317`). That sentence is false here: nothing has been written.
- **`ctx.log` is a buffer nobody prints.** The entries push onto `ctx.log` (`project-list.ts:707`, `:791`, `:934`, `:991`, `:1001`, `:1066`, `:1116-1119`, `:1176`). The runner never prints it, and the tests read it as an array (`packages/setup/unit/project-list.test.ts:356`, `:665`). Today those lines print as they happen, ahead of the next prompt (for example `setup-build.ts:101`).
  - Wrap each asker in `projectAskers(world)` so it first prints `ctx.log` from a cursor, then asks. After the walk, print the rest.
  - Never splice the array. It is pushed onto, the same discipline `pending` has (`project-list.ts:9-10`).
  - Without this, every hint arrives after the last question.
- `askers` is `projectAskers(world)` (`project-askers.ts:113`), over the same `world` built at `:431-435`. `log` is `console.log`, the same as `world.log`.

## 4. The hand-off: `withoutProjectFlags`

- **Where it goes.** Put `withoutProjectFlags(flags): Record<string, string>` in `wizard-options.ts`, in place of `HANDED_OFF_FLAGS` (`wizard-options.ts:55-60`). That constant's comment says *"#1525 deletes this with its two readers"*, and its two readers are the loop (`add-github.ts:606`) and `deferRecipeFlags` (`first-project.ts:524-525`).
- **What it removes.** The same set: `PROJECT_FLAGS` minus `defaults`. It returns a copy and never mutates.
- **Where it is used:**
  - `add.ts:408`: `const handed = { ...withoutProjectFlags(flags), ...(asked?.githubAuth === undefined ? {} : { 'github-auth': asked.githubAuth }) }`.
  - `add.ts:219`: `chooseFirstProjectEffect(world.project, holdsBack ? withoutProjectFlags(flags) : flags, buildFlags)`.
- **What else goes:**
  - `chooseFirstProjectEffect` loses its fourth parameter (`first-project.ts:442-447`).
  - `runGithubBranch(world, flags, …)` takes `flags` directly (`:522-527`).
  - The refusals at `first-project.ts:1430` and `:1463` stay, word for word. `init --project github` with no slug reaches them through `init.ts:832`, which never strips anything.
- **The rule.** This goes in the **same commit** as the loop's deletion. `add.ts:219` is the second hand-off: a bare `add --agent codex` that picks a repository goes back through `githubProjectEffect`, and today it relies on `holdsBack` plus `deferRecipeFlags`.

The token reads `flags` after the walk (`:633`). Today it already sees every flag except the stripped ones, and `askTokenFor` filters to its own entry (`machine-askers.ts:271`). So keeping the flags it now sees changes nothing.

## 5. What the return carries, and where it comes from

`GithubAnswers` keeps `trial`, `hints`, `runtimes`, `answers`, `githubAuth`, `leftBehind` and `reach`, so `add.ts` and the card do not change. It gains `entries: readonly Entry[]`. Each field comes from:

- `answers`: `{ project: repo, changes: onDisk.changes(), said: SAID }` (`recipe-flow.ts:62`, `:773`).
- `trial`: `ctx.answers.trial` (`project-list.ts:1117-1173`), or `{ trial: 'not-run', because: 'no checks' }` where the entry did not apply.
- `hints`: `priceHints(summariseRecipe(resolveSource(onDisk.text()…).recipe).models, fetchedRates())`, today's read (`recipe-flow.ts:736-745`). Export `fetchedRates` (`recipe-flow.ts:146`). Skip it when `text()` is null.
- `leftBehind`: from a new pure function `changedOf(start, answers): RecipeChanged` beside `changedLeftBehind` (`recipe-flow.ts:204`).
  - `mode`: `start`'s mode, against `answers.mode`, with `start`'s `branch.personal` and `branch.main`. This is what `recipe-flow.ts:334-344` reads.
  - `branch`: `start`'s `branch.personal` against `answers.branch.name`, with `made: answers.make !== undefined`, `madeFrom: answers.make.from` and `commits: answers.branch.onlyIn`. This is what `recipe-flow.ts:482-493` reads; the list already computes `onlyIn` (`project-list.ts:704-711`).
  - Give it a unit test of its own.
- `entries`: from the `ListResult`. `GithubProjectDone` (`add.ts:296`) gains `entries?` so that the end-to-end tests can assert `[e.id, e.asked]` through `githubProjectEffect` for both `{ command: 'add' }` and `{ command: 'init' }`. No other reader uses it.

## 6. Two edges the ticket words loosely

- **Team → solo is not refused at `draft.set`.** `RecipeDraft.set` *"Applies `changes` in memory … Never writes"* (`packages/project/src/draft.ts:41`). The PR and draft read is in `changeRecipe` (`change.ts:178-191`), which `applySetup` calls (`packages/setup/src/apply-setup.ts:92`) from `addWithSetup` (`add.ts:405`), before the registration.
  - That still meets *"before anything is made"*: on GitHub, `make-branch` applies only in team mode (`project-list.ts:733-736`), so a run that switches to solo has no `make`.
  - Add no new read. Test it by asserting that a team → solo rerun over a store with an open PR refuses with `modeSwitchMessage`'s words (`change.ts:78`) and records no `createRef`.
- **Ctrl+C and `github.auth`.** ADR 0125 as amended at `doc/decisions/0125-setup-is-one-module-two-inputs.md:137-139` decides this: *"a Ctrl+C in the project list keeps the machine answers already written (`github.auth` included) and writes no recipe, makes no branch and registers nothing."*
  - The gap in `tickets/1525/design.md` §5, and the earlier answer that limited the interrupt test because of it, both predate that amendment.
  - So the interrupt test asserts the `Done when` in full, including the surviving `github.auth`.
  - No backlog entry is owed. The commit body should say it is the ADR's rule, not a gap.

## 7. What stays, though the ticket lists it to delete

- **`RecipeAt.defaultBranch` and `history`** (`recipe-flow.ts:85`, `:97`) still have a caller, `runLocalBranch` (`first-project.ts:1182`, `:1213`), so they stay for #1526.
- **`RecipeAt.team`** (`recipe-flow.ts:125`) loses its only caller, because the local path passes none (`first-project.ts:1169-1220`). It goes with `askRecipeEffect` in #1526; this ticket does not edit `recipe-flow.ts`'s body.
- **`trialDraft`** stays in `recipe-flow.ts` for the local path. On this path it is gone because `askRecipeEffect` is: the trial port's `viewWithMake` (`project-askers.ts:98-110`) is its replacement.
- **Imports.** `add-github.ts` imports nothing from `recipe-flow.ts` except `ADD_KEPT`, `ENV_PLANT_AT`, `SAID`, `changedLeftBehind`, `priceHints` and `fetchedRates`, and no `askRecipeEffect`.
- **The ratchet.** `run` (`add-github.ts:517`) goes, with its two ports (`:574`, `:596`). `Effect.runPromiseWith` is not counted, so the baseline does not move. Every new port is an Effect, and `toolOnPath` is wrapped with `lift`, not run.

## 8. Tests

- **`add-github-gh.test.ts` already has the world** (`:21-35`): `ProjectFiles` provided, `applySetup` over `createMemoryEventStore()`.
- **No unit test drives `githubProjectEffect` today.** Write the end-to-end tests against it, with `AddWorld` (`add.ts:61-88`), a `FirstProjectWorld` whose `github.add` is the real `addWithSetup` over the memory store, and a fake client that records `createRef`/`createBranch`.
- **The interrupt test.** Script `deps.ask` to return `Effect.interrupt` at the kinds prompt; the `kinds` asker reaches it through `world.ask`, so no asker override is needed. Then assert:
  - no recipe in the files port;
  - no `createBranch`;
  - no event of type `ProjectConfigured` in the store;
  - `github.auth` still in the fake machine file.
- **Rewrite `add-github.test.ts`, `add-github-gh.test.ts` and `team.test.ts`, and the GitHub cases of `recipe-flow.test.ts`,** against `entries` and the written recipe. Delete any case that asserts `askRecipe`'s order where the list's order differs; do not adapt it.
- **Rerun `add-from-page-equals-add.test.ts`** (7 cases), and change it only where the walk changed.
- **`init`.** `apps/cli/integration/init.test.ts` drives `init --github` through real git and is out of reach in a pass. The unit claim that stands in for it is the `{ command: 'init' }` call of `githubProjectEffect`, with `world.project.kept`, asserting the same `entries.map(e => [e.id, e.asked])` as `add`. `init.ts:803` makes the same call with nothing else in between that the list reads.

## 9. Commits

Earlier answers allowed several passes, but #1527–9 have landed, so this is one slice. If it needs two commits, the first is `withoutProjectFlags` plus the `chooseFirstProjectEffect` signature, with the loop still in place (green on its own). The second is the rewrite, the loop's deletion and the tests. Never the loop's deletion without the helper already in.
