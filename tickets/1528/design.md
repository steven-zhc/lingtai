# #1528: shape

`tickets/1525/design.md` is not in this worktree (`ls tickets/1525/design.md` finds nothing; #1527 brings it). Work from the ticket and from ADR 0125 §1, *"Every setup question, default and check is in it once"* (`doc/decisions/0125-setup-is-one-module-two-inputs.md:31-32`).

## The decision the ticket does not show: two names already exist in `@lingtai/setup`

`packages/setup/src/index.ts` re-exports every file with `export *`. Two of the names this ticket moves are already exported from the package, and their wording is different:

- **`personalRefusal`** is at `packages/setup/src/personal-branch.ts:35`, with the signature `(name, main)`. It is the board's check, used by `setup-answers.ts:144` and `conductor/src/add-from-page.ts:388`. Its sentences are *"`<name> <why>`"* and *"`<name>` is the main branch — the personal branch must be a different one"*. The CLI's version (`apps/cli/src/team.ts:89`) takes `(name, main, fallback)` and says *"git refuses … — use `<safe>`?"* and *"… is the same branch as …, ignoring case — name a different one for your own work"*. If a second `personalRefusal` goes into `project-checks.ts`, `export *` makes the name ambiguous and `pnpm typecheck` fails. The two can't be merged either: the refusal text must move word for word, and new wording is out of scope.
  **Decision:** the CLI's check moves as **`personalBranchRefusal(name, main, fallback)`**, beside `madeSafe`. Leave `personal-branch.ts` alone. Don't touch `personalFix` either: it is a different algorithm from `madeSafe`, so the two can't share code. Two wordings for the personal branch are a fact today, and this ticket must not change words. Joining them is a backlog entry, not this ticket.
- **`GITHUB_LOGIN`** is already at `packages/setup/src/setup-answers.ts:39`, as the same regex as `team.ts:20` (its comment: *"(the CLI's `GITHUB_LOGIN`)"*). **Decision:** delete `team.ts:20`. `loginRefusal` in `project-checks.ts` imports `GITHUB_LOGIN` from `./setup-answers.ts`. Don't move the regex a second time, and change that comment to name `loginRefusal`.

## Second copies the Evidence table does not list

"No check exists in two places" also covers these. Each one becomes a call:

- **`recipe-flow.ts:410-411`**: a `--login` flag is checked inline with `GITHUB_LOGIN.test` and gets the same sentence plus `. ${askKept}`. Use `loginRefusal(given)` and keep appending the kept suffix at the call site.
- **`recipe-flow.ts:423-428`**: the team-mode `--main` check over `team.branchExists` repeats `:357-362`'s two sentences plus `. ${askKept}`. Both sites call `branchOnGithubRefusal(answer, detected, branchExists)`. That function returns `Effect.succeed(null)` when `answer === detected`, which is the skip both sites make today (`answer === mainBranch` at `:355`, `teamMain !== mainBranch` at `:423`). The caller adds the kept suffix where it adds one now. Keep `team === undefined` (`:355`) at the call site: it says whether a port exists at all, which is not part of the check.
- **`landing.ts:323-324`** parses the budget a second time after `parseBudget` has accepted it. Use the number `parseBudget` returned.
- **`noRuntimesSignedInRefusal`** (`agents.ts:51`) uses `whyMissing`, and `first-project.ts:97` imports it. If `whyMissing` moves alone, it ends up defined twice or imported from the app. So it moves to `project-checks.ts` too. Export `whyMissing` as well, because `agents.ts:220` still logs it for each signed-out runtime.

## Shapes

- **`runtimeRefusal(answer, { signedIn, runtimes, kept, orNone })`** is pure and returns `string | null`. Today the closure returns `Effect.succeed` (`agents.ts:230-239`) but does no IO, so the caller wraps it. `signedIn` is the list that has already been filtered (`agents.ts:218`, without the implement-only agents), and `choiceList` is built from it in that order. `orNone: true` stands for both halves of today's reviewer call (`agents.ts:319`): it accepts `'none'`, and it appends `', or none'` to every refusal. That way #1529's descriptor gets the whole check, not one half with the `'none'` branch left at the caller.
- **`leftoverRefusal(steps, signedIn, editedInPlace, fullyReplaced, keptRuntimes)`** returns `{ refused: string | null; log: string[] }`. Today it logs and then refuses (`agents.ts:111-130`), so `log` holds the lines from before the first refusal, in the order they occur. The caller (`agents.ts:363`) logs every line and then returns the refusal, which keeps the output order. `steps` is what `at.draft.get(['steps'])` returns (`unknown`); the null and non-object guard at `:95` moves inside the function.
- **`sourceClashRefusal({ given, project, history, current, kept })`** returns the sentence at `source.ts:117-121`, or `null` when `history` is empty, `given` is `null`, or `given === current`. The log line at `:123-127` stays in `source.ts` and imports `DIFFERENT_SOURCE_CLASH`. Change three imports at the same time: `apps/cli/unit/plain-output.test.ts:20` (an import, not an assertion, and that file is not on the no-change list), the comment at `packages/setup/src/propose-setup.ts:228`, and `landing.ts:39`, which takes `ROUNDS_RETIRED` from `@lingtai/setup` directly. Only `init.ts:172` and `first-project.ts:118` go through the `wizard-options.ts` re-export, as the ticket says.
- **`wallRefusal`** is pure, with `try/catch` around `parseDuration`. Import it from `@lingtai/recipe/duration`, the subpath `setup-answers.ts:31` already uses, not from the package root.
- **`wholeNumberRefusal`** replaces the two identical lambdas at `landing.ts:258` and `:276`.

All of these are pure except `branchOnGithubRefusal`. It returns `Effect<string | null>` and maps `'unreadable'` to *"could not read whether `<answer>` exists on GitHub"*, never to `null`. Nothing here adds `async` or `Effect.run*`, so `packages/domain/unit/effect-ratchet.baseline.json` cannot go up.

## What checks it

Everything is unit level. `packages/setup/unit/project-checks.test.ts` asserts each sentence exactly. That includes the `orNone` suffix, the `'unreadable'` branch (the shape `team.test.ts:135` already uses), the `answer === detected` skip, and a leftover with one logged line before the refusal. The unchanged cli tests show that today's outcomes survive. No part of this shape depends on `pnpm test:integration`.
