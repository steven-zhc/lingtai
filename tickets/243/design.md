# #243: finishing on `agent/243`

## Where to start

The work is already committed at `ea728d7` on local branch `agent/243`, one commit on `f3735bf`. It's already in this repository, so you don't need to fetch it. This worktree's `HEAD` is `1f66993`. The only thing that commit adds on top of `f3735bf` is `scripts/deploy-site.sh`, and `ea728d7` doesn't touch that file. So `git cherry-pick ea728d7` onto `HEAD` applies cleanly, and everything below is small fixes on top of it. Leave `6b0807c` (`tickets/243/design.md`) behind: it's the previous attempt's design note, and this document replaces it.

Don't redesign anything the ticket lists under *Confirmed correct*. All four review findings still hold on `ea728d7`, and I checked each one against the tree.

## 1. Test the first hop, recipe → `call`

`apps/cli/src/discuss.ts:315` builds `call` inline inside `answerDiscussion`, and no unit test reaches that function. `apps/cli/unit/discuss-ask.test.ts` only pins the second hop, `call → RunRequest` through `discussionAsk` (`:248–262`).

Extract the `callFor(discuss: Discuss)` the ticket sketches into the same file. Replace line 315 with a call to it, and add the two assertions (a value written in the recipe, and `DISCUSS_DEFAULTS`) to `discuss-ask.test.ts` or to a new file in `apps/cli/unit/`. `callFor` is pure, so the test is unit by 0060 §1.

**Put `callFor` in `@lingtai/recipe`, beside `DISCUSS_DEFAULTS` (`packages/recipe/src/recipe.ts:2761`), rather than in `apps/cli`.** This is the decision the ticket leaves open, and it's settled by finding 3. `packages/conductor/src/discuss.ts:493–498` currently rebuilds the same mapping by hand from `DISCUSS_DEFAULTS`. That's a second copy of recipe → call, and it would drift from the first. With one exported `callFor`, both the CLI and any test build `call` the same way. It also carries the `model === undefined ? {} : { model }` spread that `:495` does today. The ticket's expected value `{ model: undefined, … }` uses `toEqual`, which treats a missing key and an `undefined` key as equal, so either form passes.

## 2. Make `HoldOptions.call` required, and expect a type error in the integration tests

`packages/conductor/src/discuss.ts:457–463` makes `call?` optional for "a test, `lingtai ask`". `lingtai ask` never reaches `holdDiscussion`: the only production caller is `apps/cli/src/discuss.ts:375`. Make the field required and delete the fallback at `:493–498` along with its `DISCUSS_DEFAULTS`/`parseDuration` import (`:65`), if nothing else in that file uses it.

**The trap:** `packages/conductor/integration/discuss.test.ts` calls `holdDiscussion` without `call` at `:70`, `:96`, `:128` and `:165`. `packages/conductor/tsconfig.json` includes `integration`, so `pnpm typecheck` goes red on all four. Pass `call` at each site: `callFor(DISCUSS_DEFAULTS)` if you followed §1, or the `CALL` constant that `unit/discuss.test.ts:39` already uses. **Fix them so they typecheck and don't run them**, because they belong to the integration half.

## 3. The board sentence

In `apps/board/src/lib/recipe.ts:833–834`, the budget is per **round**, and `MAX_READ_ROUNDS` is `4` (`packages/conductor/src/discuss.ts:103`). So one question can take up to 5 rounds and still produce one answer. Change the sentence to say `per round`, and state the question's ceiling in terms of rounds, not answers. Leave the comment at `:829–830` alone, since it's already correct.

## 4. The stale comment

`packages/agent/src/runtimes.ts:16–17` explains why `RuntimeId` is imported as a value by pointing at `createToollessRuntime`, which this commit deletes. Delete the comment. `:75–76` and `:87` still use `RuntimeId`, but `:76` uses it only as a type, so whether the import can become `import type` depends on whether anything left uses `RuntimeId` at runtime. Let `tsc` decide; don't guess.

## Checks

- `pnpm typecheck` covers the integration test files (see §2), so it's the check that catches a `holdDiscussion` call site you missed.
- `pnpm test` is what the build step runs. The new `callFor` assertions are what stands in for "reaches the call": to see them fail, change `callFor` to read `runtime.limits` and run them.
- Don't add a test that goes from a recipe file on disk through to `ask`. That test belongs in the integration half, and `resolve.test.ts` already pins that the YAML resolves.
- Commit message: one line in the house style. If the body mentions #243, don't put `close`, `fixes` or `resolves` anywhere near the number.
