# Design note: #1576

## Where it goes

Everything changes inside `packages/repo/src/git.ts`. No caller changes. `gitHere` (`packages/conductor/src/conduct.ts:2443`), `restoreAfterReview` and the setup trial (`apps/cli/src/add-github.ts:606`) keep passing `token` as they do now. They stop paying for it because `gitEffect` decides whether to run the source.

## Split the token step out of `gitEffect`, so a unit test can reach it

Today the token is resolved inline, in `gitEffect`'s generator (`git.ts:123-131`), and the same Effect then spawns `git` (`git.ts:134` onward). Testing it through `gitEffect` means spawning `git` and running a real `git rev-parse`. By 0060 §1 that is an integration test: *"the `git` binary, any OS process"*. Nothing runs that half inside a pass. So the first two `Done when` boxes must be met in the unit half:

- **Export `tokenFor(args, source): Effect<string | undefined, RepoFailed>`.** It holds the existing three-way resolution (`Effect.isEffect` checked first, then a function, then a string, same order and same `mapError`/`catch`). It runs that resolution only when `REMOTE_SUBCOMMANDS.has(args[0])`, and otherwise returns `Effect.succeed(undefined)` without touching the source. `gitEffect` calls it in place of lines 123-131. A failed fetch keeps the operation name `git <args[0]>`, so pass `fail` in (or build it from `args`) so that `RepoFailed.operation` stays the same.
- **Unit tests on `tokenFor`, no spawn.** Use an `Effect.sync` source that bumps a counter, and also an `Effect.fail` source. Run `rev-parse`, `status`, `reset` and `['--version']`, and assert the counter stays 0 and the result is `undefined`. Run `fetch`, `push`, `clone` and `ls-remote`, and assert the counter is 1 per call. Also cover a function source for one remote case, since the `() => Promise` branch (`git.ts:22`) is still a real input.
- `REMOTE_SUBCOMMANDS` is a module-level `ReadonlySet<string>` with the seven names in the ticket. Export it only if the test needs it; the tests should name subcommands literally.

## `gitInvocation` takes the two facts separately

Change the signature to `gitInvocation(args, { guarded: boolean, token: string | undefined }, baseEnv)`, or two positional parameters if you prefer. In `gitEffect`, `guarded` is `options.token !== undefined` and `token` is what `tokenFor` returned.

- `guarded` prepends `-c core.hooksPath=/dev/null` (`git.ts:63`).
- A truthy `token` adds the three `GIT_CONFIG_*` keys (`git.ts:59-62`). Keep the existing truthiness test there, so a source that resolves to `''` still adds no header.

**Decision: a string `''` is a given source, so it gets the guard.** Today `it.each([undefined, ''])` (`packages/repo/unit/git.test.ts:21`) pins *"leaves a call without a token (`''`) unchanged"*, which means no guard for `''`. That case comes apart: `undefined` keeps no guard and no header, while a given `''` gets the guard and no header. No production caller passes `token: ''` (a `rg "token: ''"` over `packages` and `apps` finds none). The rule is the ticket's own: *"prepended whenever `options.token !== undefined`"*. Rewrite that test to match rather than delete it. The `['worktree', 'prune']` case at `:22` becomes the ticket's last edge: guarded, with no `GIT_CONFIG_COUNT`.

Update the doc comment at `git.ts:44-49`. It says *"A call that carries a token also runs with `core.hooksPath=/dev/null`"*. It should now say the guard follows a token *source* being given, and give the reason: the conductor's local `commit`/`checkout`/`merge` through `gitHere` rely on it. Also update the comment at `git.ts:121-122` (*"Resolved here, per invocation … that is the whole point of accepting a function"*). It is still per invocation, but only for remote subcommands.

## `args[0]`, and the hole it leaves

`args[0]` is the subcommand only when no global option comes before it. Today no production caller puts one there. The only leading `-` calls outside tests are `['--version']` (`packages/repo/src/mirror.ts:186`, `conduct.ts:2505`), and `--version` should get no token anyway.

A future `['-C', dir, 'fetch']` would run with no token. It would fail loudly, not silently: `GIT_TERMINAL_PROMPT=0` (`git.ts:66`) makes git refuse to prompt, so an unauthenticated private fetch exits non-zero. Do not add option-skipping parsing for a case nobody writes. Do put one sentence beside `REMOTE_SUBCOMMANDS` saying the subcommand must be `args[0]`.

## What stays as it is

- The span attribute `git.subcommand` (`git.ts:180`) is unchanged.
- `RepoFailed.command` is still the caller's `args`, without the prefix (`git.ts:89`).
- `LC_ALL=C` and `GIT_TERMINAL_PROMPT=0` are still set on every call (#1029).
- #1597 wraps a retry around the token fetch. After this change that fetch is `tokenFor`'s remote branch, which gives #1597 one place to wrap. Keep the resolution in that one function, not spread back across `gitEffect`.

## Checks

The unit tests above stand in for the restore path. `pnpm typecheck`, `HOME=/nonexistent pnpm test`, `pnpm lint` and `pnpm fmt:check` cover them. `tokenFor` is an Effect and there is no new `async` function or `Effect.run*`, so the counts in `effect-ratchet.baseline.json` cannot rise.

What only the log can confirm is the Foundry case itself: on a replay of a review whose restore runs under the `gh` login, the review's `RunSpent` is recorded and no `ReviewEmpty` follows. Nothing in a pass can check that. The `tokenFor` counter test is the claim that stands in for it.
