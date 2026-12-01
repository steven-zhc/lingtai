# Shape for #1581: show a local project's attempt recipe, proved against head

## Where it goes

There are two edits and one new pure function. No ADR changes, and nothing in the conductor changes.

1. **`apps/board/src/lib/recipe.ts:303-306`.** In `recipeOfAttempt`, change `client: GitHubClient` to `client: GitHubClient | null`.
   - The `configHash === null` and `baseSha === null` branches (`recipe.ts:309-312`) stay first and stay as they are.
   - Before `recipeAtSha(client, run.baseSha)` (`recipe.ts:314`), add a third `else if (client === null)` branch. It sets `why` to a sentence saying a local project keeps no recipe in its repository, so there is no base-commit copy to prove against. That sentence must not contain the word "owner" or "lingtai add". It then falls through to the existing head block (`recipe.ts:340-366`).
   - That head block already gives both outcomes the ticket wants. A matching hash returns `of: 'run'` with `at: { head }` and `from: { of: 'same' }`, and does not use `why` (`recipe.ts:346-356`). A different hash returns `of: 'head'` carrying `why` (`recipe.ts:358-365`). An unreadable head prefixes `why` the way `recipe.ts:344` already does.
   - Update the doc comment above the function (`recipe.ts:280-302`). It says `recipeAtSha` "is only ever a *candidate*". Add that a null client means the project has no repository copy to treat as a candidate.

2. **The board's choice, as a pure synchronous function in `recipe.ts`.** For example: `attemptsAskGitHub(project: string, owner: string | null, recipe: Recipe): boolean`, returning `owner !== null || ownerlessRefusal(project, recipe) !== null`.
   - Import `ownerlessRefusal` from `@lingtai/conductor/filter`. `task.ts:4` already imports `githubClientFor` from there, and `ownerless.ts:25` notes that `filter.ts` is the file that owns the sentence (#76).
   - Put it in `recipe.ts` and not in `task.ts`. `attempt-recipe.test.tsx:18` already imports `recipe.ts` in the unit half. `task.ts` would bring in `readProject` and the store just to test one boolean.
   - It must be sync. `effect-ratchet.baseline.json` counts `async` functions in `apps/board`, so a new `async` helper there turns the ratchet red. Don't raise the baseline; that is a blocking finding.

3. **`apps/board/src/lib/task.ts:2098-2103`, `recipesFor`.** Make the choice and then build the client:
   - Move the `head` memo above the client line. `atHead` already memoizes the promise (`task.ts:2101-2102`).
   - When `state.owner === null`, await `atHead()` and use `attemptsAskGitHub(project, state.owner, (await atHead()).recipe)` to decide between `githubClientFor(state)` and `null`. `task.ts:2526` already reads `(await currentRecipe(state)).recipe` for an ownerless project.
   - Reading head here adds no second read. The same promise is what `recipeOfAttempt` awaits later, and `currentRecipe` is this machine's file, not a request (`recipe.ts:7`: *"`currentRecipe` makes no request"*).
   - When `state.owner !== null`, don't read head before building the client. That keeps today's order for GitHub projects.

## The decision the ticket leaves open: an ownerless project whose head won't read

The ticket's test for "local" is `ownerlessRefusal(project, recipe)` (`filter.ts:352-359`). Its recipe is head's: `currentRecipe(state)`, the same document `atHead` returns. So when head can't be read, the board can't tell a local project from an old GitHub project.

**Decision:** in that case, don't fall back to `githubClientFor`. Let `atHead`'s rejection reach the existing `catch` (`task.ts:2104-2106`), so every attempt says *"no recipe could be read for <project>: <head's error>"*.

- **Why:** falling back would print *"no owner recorded — re-run lingtai add to record it"* (`filter.ts:317`) on a local project whose recipe file is broken. The ticket's Want forbids that sentence on a local project's page. The head error is what anyone has to fix first in either case.
- **What this costs:** an old GitHub project with an unreadable recipe loses the re-run-`add` advice until its recipe reads again. The advice comes back on the next render after that.

As a result, the ticket's edge *"head's recipe cannot be read for a local project … with the local reason in front of it"* can't happen through the board, because head failing stops the choice before `recipeOfAttempt` is called. It can still happen inside `recipeOfAttempt` (null client, `atHead` rejecting), so pin it with a unit test there and not with a board test.

## What stays as it is

- Don't change `githubClientForEffect`'s message (`filter.ts:317`). `packages/conductor/unit/filter.test.ts:206-214` pins it. An old GitHub project still reaches it, because `ownerlessRefusal` returns a sentence for it, so `attemptsAskGitHub` returns true.
- Don't use `ownerlessClient` here, although `task.ts:2524-2527` branches on the owner the same way. The client it builds has no `fileAt` (`packages/conductor/src/ownerless.ts:68-75`), and `recipeAtSha` needs only `fileAt`.

## Tests (all unit; nothing here needs `pnpm test:integration`)

In `apps/board/unit/attempt-recipe.test.tsx`:

- **Head matches the run:** `recipeOfAttempt(run, null, atHead)`, with `atHead` hashing to `run.configHash`. Expect `of: 'run'`, `at: { head }`, and no `why` field.
- **Head differs:** same call with a different hash. Expect `of: 'head'`, a `why` that contains the local wording, and no match for `/owner|lingtai add/`.
- **Head rejects:** same call with `atHead` rejecting. Expect `of: 'none'`, with the local reason before *"and the recipe at head could not be read either"*.
- **Nothing in the repository is asked:** pass `null`, not a fake whose `fileAt` throws, which would turn the client back into a candidate (the ticket's Watch out). For a positive proof that nothing reads a git ref, add a case with a fake client whose `fileAt` throws and assert that the `null`-client call never reaches it.
- **The choice:** `attemptsAskGitHub` returns false for owner `null` with `source.tickets: db` and a `repo.remote`. It returns true for owner `null` without `tickets: db`, and true for owner `null` with `tickets: db` and no remote. It returns true for any owner. For the recipe, use the `RECIPE` fixture shape from `apps/board/unit/ask-project-ownerless.test.ts:25-33` passed through `resolveRecipe`.

That `recipesFor` actually skips `githubClientFor` is checked only by the visual check in Done when. `recipesFor` is not exported and reads the store. The unit claim that stands in for it is the `attemptsAskGitHub` false case, plus a one-line branch in `recipesFor` with nothing else in it.
