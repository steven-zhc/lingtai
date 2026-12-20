The ticket fixes most of the shape. This note covers the four decisions it leaves open: which paragraph goes with which failure, what to say when the list came from a flag, a red only in `cleanup`, and where the text lives so a unit test can pin it.

**Where it goes**

In `tryTheBuild`, after the `failed:` / `not run:` loop and the `nothingDeclared` line (`apps/cli/src/setup-build.ts:331-339`), and before `questionEffect` (`:351`). Log it after `failedChecks`, `failedOther` and `canDrop` are computed (`:344-347`), because the paragraph is chosen from them. Logging it before `questionEffect` is enough to put it ahead of the non-interactive refusal, the `--defaults` fallback and the edit refusals at `:362-371`. None of those strings changes.

**Put the words in one pure function**

Export one pure function from `setup-build.ts`, for example `redTrialLines({ failedChecks, failedOther, canDrop, given })`, that returns the lines. `tryTheBuild` logs whatever it returns. `apps/cli/unit/setup-build.test.ts` then pins each branch without building a world. That is also where the test belongs that says no framework is named: assert the joined text does not match `/django|rails|node|npm|pnpm|python|collectstatic|manage\.py/i`.

**Which paragraph**

The paragraph follows the same rule that sends *edit* somewhere: `to = failedChecks.length > 0 && failedOther.length === 0 ? 'build' : 'install'` (`:358`).

- **`env` or `git` failed**: these fail before any command runs, so no edit to the install or the checks clears them. Say the environment failed first and to fix what the failure names; do not send the person to the install or `--install`.
- **Only the install failed (`failedOther` without `env`/`git`)**: talk about the install. Say nothing about a step before a check, because *edit* goes to the install in this case.
- **Only `failedChecks`**: the check paragraph. The checks are a guess, proposed from the project's files or entered by hand. A red usually means the project needs a step before its checks, and its README or CONTRIBUTING says which. *Edit* is where to add it, before `<first failed check>`.
- **Both empty, so the only red is `cleanup`**: `cleanup` is filtered out of both lists (`:346`). Print no paragraph, because a cleanup that failed is not a step the project is missing. The cost in the question still applies.
- **When `canDrop`**: add one clause saying *drop* is for a check the project does not need, not a way to fix a red one. Never put *drop* forward as the fix.

**Proposed or given**

`at.given.build` and `at.given.install` say whether the list came from a flag. That is the same input `:362-371` uses to refuse *edit*. Use the one for the side the paragraph is about:

- **Not given**: no flag does not mean detected — it may have been typed, so say "a guess, proposed from its files or entered by hand", then "edit it to add …".
- **Given**: "given with `--build`" (or `--install`), then "rerun with `--build` (or `--install`) including it".

Do not tell the person to *edit* when choosing it is refused.

**The cost of *keep***

Add it to both prompts, after the existing words, so the prefix `keep the list as it is, edit it` stays untouched. The cost clause says that keeping a red list starts every ticket's `build` red, and its fix rounds go on a failure that is not the change's. `question.ts:169` appends `[choices]: ` after the prompt, so the clause comes before the bracket. That is expected.

`packages/setup/src/project-list.ts:1693-1695` gets the same clause. `project-list.test.ts:1300` changes with it in the same commit. `trialText` (`:195-196`) and `setup-card.test.ts:89,99` do not change.

**Tests that only need to stay green**

These match the prompt by prefix or by `includes` and need no edit:

- `apps/cli/unit/setup-build.test.ts:618,960`
- `apps/cli/unit/project-askers.test.ts:305,348,371`
- `apps/cli/unit/local-project-list.test.ts:349`

If one of them goes red, the prefix was changed, and that is the thing to fix.

**Checks**

All of this is in the unit half: `pnpm typecheck` and `HOME=/nonexistent pnpm test`. Nothing here needs `pnpm test:integration`.
