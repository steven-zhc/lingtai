# #1544: what the change looks like

## Where the three-way answer lives

Add one pure function beside `remoteOf` in `packages/recipe/src/settings.ts:436`. It returns one of three answers:

```
prDestinationOf(recipe): { kind: 'github' } | { kind: 'remote'; url } | { kind: 'local'; checkout }
```

It works like this:
- `remoteOf(recipe) === null` gives `github`. This is the same test `prHostOf` uses (`packages/conductor/src/pr.ts:248`: *"`github` where the recipe names no remote of its own, `none` for any other"*).
- A remote that starts with `/` or `~` gives `local`.
- Anything else gives `remote`.

It goes in `@lingtai/recipe` because both the board and the CLI need it, and both already import `remoteOf` from there. Today the local-path rule is written out twice, in the same words:
- `apps/board/src/lib/pr-board.ts:741-744`, under the comment *"A local project's checkout is `repo.remote`, a path"*.
- `apps/cli/src/pr.ts:108-111`.

Make both `localCheckout`s call the new function, so there is one rule. Leave `prHostOf` exactly as it is. Every place that changes *what is done* (`pr.ts:411`, `apps/cli/src/pr.ts:199`) keeps asking `prHostOf`. Only the words ask `prDestinationOf`.

## The merge commands are domain code, next to the wait's commands

The page and the CLI must print the same commands. Put them in one pure function, exported from `packages/domain/src/pr-wait.ts`:

```
mergeCommands(state, checkout) →
  [`git -C <p> switch <main>`, `git -C <p> merge --no-ff <prBranch>`]
```

Here `<p>` goes through the file's own `shellPath` (`pr-wait.ts:65-70`, *"quoted unless plain, keeping a leading `~/` live"*).
- `/path/comic-local` comes out unchanged.
- A `~/…` path is printed as recorded, with nothing expanded.

Take `<main>` from `state.main ?? 'main'` and the branch from `state.prBranch`, as `commandsFor` does at `pr-wait.ts:75-76`. The domain package does not import the recipe, so the board and the CLI read the checkout through `prDestinationOf` and pass it in.

## Each surface

**Draft card, `pr-board.ts:401`.** Choose the submit sentence by kind:
- `github`: exactly today's words.
- `remote`: exactly today's words, unchanged: another remote URL reads as it does today.
- `local`: *brings main in, builds, pushes the PR branch into your checkout, writes the summary* — no CI and no draft PR.

`prBoard` already has `recipe` in scope; it reads `localCheckout(recipe)` at `pr-board.ts:558`.

**`open` step label, `pr-board.ts:173`.** `STEP_LABELS` is a constant, and the page reads it at `pr-page.ts:592`. Do not change the constant. In `stepRows`, when the kind is `local`, put a different label on the `open` row: something like *Push the branch into your checkout*. The row is still drawn *done*, because `PrOpened { host: 'none' }` recorded it. The chips on the card (`pr-board.ts:276-281`, *no CI* / *ready — yours*) say nothing about GitHub, so they stay as they are.

**CI and Ready rows, and the checks head.** These are `pr-page.ts:596-605` and `pr-page.ts:957-958`. For `local`, give a reason of their own:
- CI: *there is no CI: the PR is a branch in your checkout*.
- Ready: *nothing to mark ready: merge the branch into main*.

`UNFOLLOWED_WHY` (`pr-board.ts:251`) and the *yours to do on this remote* sentence stay for `remote`.

**Push row, `pr-page.ts:665`.** For `local` only, add *into `<checkout>`*. GitHub and `remote` read as today.

**Do panel for an in-review PR, `pr-page.ts:866-868`.** For `local`, set `doNote` to one sentence: the PR is `<prBranch>` in your checkout, and Lingtai sees the merge itself. Then draw the two commands. The panel already has a renderer for printed commands, `view.wait.byHand` (`apps/board/src/app/pr-detail.tsx:335-338`), but `wait` is the *waiting* box: it has a `word` and a `detail` (`pr-page.ts:318-323`). Reusing it would draw an in-review PR as stopped.

So add a field to `PrPageView`, `merge: readonly string[] | null`, drawn as the same `<pre>`. It is null on every project but a local one. Also include it in the panel's *has anything* test at `pr-detail.tsx:202-204`. Otherwise #1553's *"Do is drawn only when it holds something"* hides it.

**Page's wait commands, `pr-page.ts:812`.** These pass `checkout: null` today, while the card passes `localCheckout(recipe)` (`pr-board.ts:558`). So a waiting local PR's page prints bare `git` and its card prints `git -C`. Pass the checkout from the destination. A GitHub project gets null either way, so its words do not change. For a local project the commands are local-only (no `origin`, no push) and end with `git -C <checkout> switch <main>`, so the PR branch is not left checked out in the destination checkout, where a later pr-fix landing would be refused as `base-checked-out`.

**Summary heading, `pr-detail.tsx:304`.** It is fixed JSX today, so a `prPage` unit test cannot see it. Move the words into `PageSummary` as a `heading` field set in `prPage`:
- `github`: today's string.
- `remote`: exactly today's heading, *Summary — the PR's description on GitHub*, unchanged.
- `local`: *Summary — what this PR holds*.

The JSX only renders it.

**Summary notes, `pr-page.ts:882-888`.** For `local`, write no *paste* note at all, owed or not: there is nowhere to paste it. `remote` keeps both of today's sentences.

**History, `history.ts:529-532`.** `summarise` has no recipe. Its context, `LineContext` (`history.ts:115`), already carries optional fields given by the callers that have them (*"`branch` … when the caller has one to give"*). Add `prGoes?: 'github' | 'remote' | 'local'`:
- `prPage` passes it at `pr-page.ts:963`.
- The task page, `task.ts:2286`, passes nothing and reads as today.
- `PrOpened` with `host: 'none'` and `prGoes === 'local'` says the branch is pushed into your checkout, for you to merge into main, and that Lingtai sees the merge.
- Every other case keeps *open it by hand, it is not followed*.

Use the kind, not the path, so the sentence needs no recipe text.

**`lingtai pr`, `apps/cli/src/pr.ts:199-209`.** The condition stays `prHostOf(recipe) === 'none'`. Inside it:
- `local`: push one line saying the branch is in the checkout and is merged into main, then the indented `mergeCommands(open, checkout)`. Do not call `world.describe`, and leave `description` null, which the JSON at `pr.ts:238` carries.
- `remote`: exactly today's code.

*`lingtai pr summary` still prints it* means the `--file` path. That is the one that prints the description (`pr.ts:490-493`). Without `--file`, the command prints the summary text (`pr.ts:482-483`). Neither changes. The test is that `--file` on a local project still prints `# title` and the body.

## `Closes`: the ticket source is passed in as data, not as a section variant

Add a required `ticketsAreIssues: boolean` to `DescribedPr` (`packages/domain/src/pr-description.ts:17`). `ticketsSection` uses `isGithubTicket(t.ticket)` at lines 38 and 44. Change both uses to `pr.ticketsAreIssues && isGithubTicket(t.ticket)`.

Make it **required** so the type checker finds every caller. There are two:
- **`describePr`, `packages/conductor/src/pr.ts:384`.** It must read `ticketSourceOf(yield* ports.recipe(project)) === 'github'`. `ports.recipe` is already a port (`pr.ts:409`).
- **`generatedBody`, `apps/board/src/lib/pr-page.ts:735`.** It gains a third argument, which `prPage` gives as `ticketsOnGitHub(recipe)` (`pr-page.ts:54`).

Dropping the `#` from the list line as well (`pr-description.ts:44`) is a decision, not a requirement of the ticket. For database tickets the list writes the title, or the bare id when the title is empty. The reason is the ticket's own Out-of-scope reason: on a GitHub remote, `(#1)` autolinks to an unrelated issue just as `Closes #1` would.

With `ticketsAreIssues: true`, every byte is today's, because the predicate reduces to the old one. Pin it with a fixture whose expected body is written out literally in the test (summary, list, `Closes #…`, footer), not derived from the function.

**Cost to the hash.** `pushDescription` compares `descriptionHash(described)` with `state.descriptionPushed` (`pr.ts:413-414`), and only on `prHostOf === 'github'` with `descriptionOwed` (`pr.ts:408-411`):
- A GitHub project with GitHub tickets: same hash, so nothing is pushed.
- A local or other remote: returns at `:411`.
- A GitHub remote with database tickets: the hash changes. The next serve that finds the description owed pushes it once, without the wrong `Closes`. That is the fix, not a regression.

`PrDescriptionPushed.bodyHash` is the field that would show it on the log.

## The catch-up line comes first, and decides the scope

Before anything else, write the `prPage` unit test over a local stream ending `PrMerged`, `PrCaughtUp`. The code says the line is drawn:
- History is `events.map(summarise)` with no filter (`pr-page.ts:962-968`).
- `PrCaughtUp` has a sentence (`history.ts:550-553`).
- The event goes onto the PR's own stream through `recordPrCaughtUp` (`packages/conductor/src/pr-sync.ts:417`).
- The page reads that stream with `readPrEvents` (`apps/board/src/lib/prs.ts:592`).

If the test is green, say in the PR that the gap was the page not refreshing, and change nothing for it. If it is red, the filter is between `prs.ts:592` and `pr-page.ts:963`, and fixing it is in this ticket.

Only the log settles which happened in acceptance round 3. Look for a `PrCaughtUp` on comic-local's PR 1 stream with `mainSha` starting `e2243c7`, and compare its time with when the page was loaded.

## Tests and checks

- Every new case gets its own fixture: a recipe with `repo.remote: '/path/comic-local'` and `source.tickets` set to the database. Put them beside the GitHub cases in:
  - `unit/pr-page.test.tsx`
  - `unit/pr-board.test.tsx`
  - the CLI's `pr` tests
  - the domain `pr-description` test
- Do not edit an existing GitHub assertion. If one goes red, the GitHub wording has moved, and that is the bug.
- Add a `remote` fixture (`git@gitlab.com:…`) asserting today's *open the pull request by hand* words. That pins the third branch.
- Everything above is pure and checked in the unit half.
- Nothing here needs `pnpm test:integration`. The one thing it would add is the Next build: `pr-detail.tsx` now reads a field instead of a string, and a server-only import into a `"use client"` file would only be caught there. Keep `prDestinationOf` free of IO and import it in `pr-page.ts`, not in the client component.

Nothing here contradicts ADR 0131 §10. It decided that a non-GitHub remote is *pushed … unfollowed, and is Merged when git finds its head on `main`*, and this change only puts that into the words.
