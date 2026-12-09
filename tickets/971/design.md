# #971 — design note

> **History.** Board addresses in this note (`/task/<id>`, `/pr/…`, `/recipe/…`, `?project=`) are the ones that existed when it was written; they no longer resolve. The current forms are in [1502.md](../1502/design.md).

## Three premises in the ticket that the code contradicts

**`wizard-page.ts` has a user.** `packages/conductor/src/wizard.ts:60` imports `CHECKING_STEPS` and `nothingChecks` from it and uses both at `:138-139`.
- Move those two into `wizard.ts`, then delete the file and its test.
- Remove the `./wizard-page` export (`packages/conductor/package.json:46`).
- Fix the path in `doc/plugins/human.md:56`.
- If the deleted file held any `async`, lower `packages/conductor` in the ratchet baseline. The test goes red below baseline as well as above it (`effect-ratchet.test.ts`, the `n < base` branch).

**A local directory whose origin is on GitHub cannot be written as `github`.**
- `proposeSetup` proposes `github` for it (`propose-setup.ts:209-230`).
- The registration is `owner: null` (`onboard.ts:647`), and `ownerlessRefusal` then refuses every pass: *"has no owner and its recipe does not say source.tickets: db"* (`filter.ts:262-265`).
- `askTickets` refuses the same answer (`source.ts:136-143`), and #977 says *"never `github` on a project with no owner"*.

The decision: the form's value for a local target is `db`. The line's sentence says the origin is on GitHub and that a local directory cannot take its issues yet (#977). *change* shows `github` disabled with that reason.

Put this in one small function in `@lingtai/setup` that #977 can delete. Do not change `proposeSetup`, because `propose-setup.test.ts:44` pins that gap on purpose. The alternative of showing `github` and writing `db` would break *the preview is the writer's output*.

**The mock's values are not the target.** Use it for layout only. Where they differ, the Proposal wins:

| Line | Mock (`add-repository.html:976-1009`) | Real value |
|---|---|---|
| held by | `agent:hold` | null (`propose-setup.ts:72`) |
| wall | `1h` | `2h` (`:76`) |
| `repo.github`, `end: [{close: issue}]` | shown | not what is written |
| `proposed: []` | printed | not written |

On the last row: on an absent file, `lingtai add` writes no `steps.proposed` for *No* (`landing.ts:199`, `answers.ts:113-117`), and the done-when compares against that. *Yes* is `landingChanges({land:'hold'}, [], [])`.

## Where it goes

The shape copies #970 (`pick-model.ts`, `view.ts`, `pick-repository.tsx`, `actions.ts`).

**`apps/board/src/app/setup/repository/read/`** replaces today's stub (`read/page.tsx:1-4`):
- `page.tsx` is the server read.
- `read-model.ts` holds plain types.
- `setup-form.tsx` is the client form.
- `actions.ts` holds two actions, `previewAdd` and `addRepository`.

**Client boundary.** The client file takes types only from `@lingtai/setup` and `@lingtai/recipe` (`setup/src/index.ts:1-5`). The only thing that sees a violation is the Next build, which is integration and out of reach here. The unit stand-in is a test in `apps/board/unit` asserting that every `@lingtai/*` import in `setup-form.tsx` and `read-model.ts` is `import type`.

**`packages/setup/src/setup-answers.ts`** (new, pure) is the heart of the change: form answers in, `Answers` (`apply-setup.ts:32`) out. The actions take form answers and build the changes on the server. They never accept a `RecipeChange[]` from the page.

Move these into `@lingtai/setup` so the CLI imports them back and nothing is copied (0125 §2):
- `SAID` and `ENV_PLANT_AT` (`recipe-flow.ts:86`, `:63`).
- The `steps.end` actions (`add-github.ts:350-356`), beside `DEFAULT_END`, which holds only their sentences.
- `parseKinds` (`source.ts:163`).
- `LINGTAI_BASE` (`first-project.ts:102`).

**Order and omissions must match `askRecipe`, because the comparison is on text.** The order is seeds, agents, install and checks, tickets, kinds, then the absent-file `source.tickets` fallback (`recipe-flow.ts:302-387`), then landing and limits.
- Seeds differ by input: `add-github.ts:347-357` and `first-project.ts:812-821`.
- A limit is written only when it differs from the default (`landing.ts:240-245`).
- A writer whose runtime has no turn ceiling gets `unboundedTurnsChange` (`agents.ts:356-363`).
- Add `turnsChange` and `restartsChange` to `recipe/src/answers.ts`. Nothing writes those two today.

**`packages/conductor/src/add-from-page.ts`** (new, exported from `package.json`) holds the IO, because conductor already depends on `@lingtai/setup` and on env (`apply-setup.ts:12-15`). It has two Effects.

*`proposalFor(target)`* builds the `ProposalReaders`.
- `liveGithubReader`, `defaultBranchOf` and `liveSetupReader` live in `apps/cli` (`add-github.ts:92`, `:64`; `first-project.ts:1254`), which the board cannot import. Move them, leaving the CLI calling the moved versions.
- The GitHub reader goes in `@lingtai/setup`, taking a built client, since setup has no `@lingtai/env`.
- `packages/setup` and `packages/conductor` are at their ratchet baselines, so write the moved code with `.then` chains and no `async` keyword. Lower `apps/cli` by what left it. **Do not raise any baseline.**
- `apps/board` is not counted (`effect-ratchet.test.ts`, `PACKAGES`), so `Effect.runPromise` in the actions is fine.
- Time-box the read as `page.tsx:38` does. `askRuntimes` spawns processes, and a failure is already a `known: false` line.

*`addProject(target, answers)`* is the check, then `applySetup` with a `register` Effect.

| Target | What `register` does |
|---|---|
| GitHub | `add({ slug }, collectLog)` with no `base`, so the recipe decides (`onboard.ts:498`) |
| Local | Make or verify the base, then `resolveLocalRecipe`, then `addLocal` (`onboard.ts:634`) |

## Decisions that are not obvious

**A local project's base is `lingtai-base`, not the checked-out branch** (`first-project.ts:627`, 0104 §15). Pass it as the `defaultBranch` reader's answer. `Proposal.base` on a local target is *"the one the caller already worked out"* (`propose-setup.ts:62`).
- `first-project.ts:633-656` and `:784-801` both decide and make that branch. Extract them as Effects over the git port, and have the CLI call them.
- On the page, make the branch **inside `register`**, after the recipe is written. A refused write then leaves no branch, and a retry finds the branch already there.
- The name is `basename(toplevel)` and the remote is the toplevel itself (`first-project.ts:508-509`). Take both from `readLocalRepository`, re-run on the server, never from the query string.

**Live preview is a server action, not client code.** `setRecipe` and `previewSetup` need node.
- `previewAdd` returns `{ text, ceiling }` or `{ refused }`.
- `text` is `previewSetup(diskFiles target, answers)`. It reads any recipe already on disk, so a retry previews the real result.
- `ceiling` is `attemptCeiling` over `ceilingOf(resolveSource(text))`, as `apps/board/src/lib/recipe.ts:899` does. The sentence therefore cannot disagree with the YAML, and the client imports nothing from conductor.
- Debounce it, and drop any response older than the latest request.

**Already added uses `alreadyAdded` over `loadAllProjects()`** (`apply-setup.ts:136`, `projects.ts:62`), the same call the CLI makes (`first-project.ts:1304`). It reads the streams, not a projection, so a double-click sees the first Add. Check on render, showing the sentence instead of the form, and again first thing in `addRepository`. Unlike `add.ts:187`, the page does no owner repair, which stays in the terminal.

**Refusal sentences copy `add.ts:360-367`.**
- `SetupWriteError`: its message alone.
- A declined or thrown registration: `add`'s collected log or the error, then `keptSentence(path)`.
- An empty agent or base still lets Add be pressed, and is refused by name before any write (`agents.ts:210`, `add-github.ts:342-344`).

**Unticked checks need a command.** `skipped` has only `{script, why}` (`detect-setup.ts:49`, `:195`), but the mock shows `npm run dev`. Add `run` to it at detection and update the tests. A ticked one is written as `{ name: script, run }`.

**Smaller decisions:**
- `stack` writes no recipe key, so its *change* moves focus to install and checks.
- The turns dial is disabled and reads *unbounded* for a writer without a turn ceiling. The page passes that per runtime, since `everyRuntime` is server-only.
- With history in the log, the ticket line is locked (`source.ts:119-133`).

**Step 3 does not exist yet, and #972 is blocked by this ticket.** Add a stub at `/setup/repository/added?project=`, the same way `read/page.tsx` stubbed step 2, naming the project and recipe path. #972 replaces it.

## ADR

Turns, restarts, held-by and end are lines the terminal does not ask about, and the ticket requires them. That strains 0125 §2: *"neither asks a question the other does not"*. Do not add CLI questions here. Under this pass's append-only rule, the answer is a superseding file rather than an edit to 0125, but CLAUDE.md says a changed decision is an edit to its topic's ADR. Name the conflict in the summary and leave the choice to a person. Neither is in this diff.

## The test

Put it in `apps/cli/unit/`, the only place that can see both `askRecipe` and `@lingtai/setup`. `recipe-flow.test.ts:20-24` already drives `askRecipe` through `applySetup` over fake files.

Use a chapter-garden-shaped reader, run `askRecipe` with `--defaults`, and run the same answers through `setup-answers`. Compare the two written files byte for byte, comments included. Registration is a no-op `Effect.void`.

`addProject`'s branches get unit tests with fakes: already added, refused write, failed registration then retry, and the local `db` rule.
