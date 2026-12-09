# Shape for #970: step 1 at `/setup/repository`

`/setup/repository/page.tsx` stays a server component at the same path. The ticket covers the screen; this note covers what it leaves open.

## Files

| File | Holds |
|---|---|
| `apps/board/src/app/setup/repository/page.tsx` | Reads the list, renders the screen, and catches every failure. |
| `.../repository/pick-repository.tsx` (`'use client'`) | Tabs, filter, radio, path box, Next. Its props are plain rows and sentences. |
| `.../repository/pick-model.ts` | Pure, no value imports: row filter, `choiceOf(...)`, `nextHref(choice)`, and the shared types. |
| `.../repository/actions.ts` (`'use server'`) | One action, `checkLocalPath(input)`. |
| `packages/setup/src/local-repository.ts` | The local read, as an Effect. |
| `packages/conductor/src/repository-list.ts` | The live list wiring, moved out of the CLI. |

## Move the list wiring, do not copy it

- The board cannot import `liveRepositoryList` from `apps/cli/src/first-project.ts:1240-1263`, and 0125 §2 says *two inputs, no copy*.
- Move it to a new `@lingtai/conductor/repository-list` subpath (add it to `exports` beside `./pick-repository`, `packages/conductor/package.json:12`). It returns an Effect, with no `async`, because `packages/conductor` is ratcheted.
- Make the install link a port. The CLI passes its `liveInstallUrl` (`first-project.ts:1209-1212`, which uses `checkApp` from the CLI). The board passes `offerCreation().installUrl`, the source `ListOptions` names (`list-repositories.ts:159`), already called at `setup/github-app/page.tsx:35`.
- `apps/cli`'s `liveRepositoryList` stays as a one-line `runEffect` around it, so the CLI tests do not move.

## What the page reads

- **Do not reuse `isGhMachine()` here.** It maps a refused `github.auth` to "not gh" (`gh-machine.ts:9-15`). Call `githubAuthKind()` directly, because it has three answers plus a throw (`packages/env/src/index.ts:1577`):
  - `null`: Local only, no GitHub tab.
  - `'app'` or `'gh'`: read the list.
  - A throw: the read-failed screen, with its sentence.
- **Every list failure becomes `{ error: sentence }`, and the page never throws.** That includes `loadAllProjects` failing and `githubApp()` throwing on half a key. Show the sentence and the `owner/repo` box.
- **Wrap the read in `Effect.timeout('20 seconds')`.** `tickets/969/design.md` records that `githubJson` has no timeout, and a hung GitHub would otherwise hold up the Local tab too. Running it with `Effect.runPromise` at the page is fine, since `apps/board` is not in the ratchet (`effect-ratchet.baseline.json`).

Reduce `RepositoryList` to rows on the server:

- **`onboarded !== null` is disabled.** `registered`, `pending` and `unrecorded` are tagged *already added*. `alreadyOnboarded` is at `pick-repository.ts:103` now, not `:243`, and takes a `Picker`, so test `onboarded` directly.
- **`taken` is the fourth case the ticket omits.** It is also never offered (`list-repositories.ts:53-55`). Disable it and tag it with `takenBy`; it does not say *already added*.
- **Sentences beside the list:**
  - `unanswered`, under its own account (`:64-69`).
  - `gaps`, one line each.
  - `more: true`: the list stopped, type `owner/repo` for the rest (`:89`).
  - `installations: []`: not installed yet, with `installUrl` (`:76`).
  - An empty `gh` list: this login can push to nothing.
- **`?requested=1` moves to this screen, on an App machine only**, as `terminal.tsx` does.

## The local path is a server action

The ticket wants the tab and filter in a client component, so the path check must not re-render the page and re-run the list read.

`readLocalRepository(input, { git, stat, home })` in `@lingtai/setup`, with injected ports, is unit-testable with no `git`:

1. Trim the input. Expand only a leading `~` or `~/` with `home`.
2. **Refuse anything not absolute at that point.** `path.resolve` on a relative input would silently use the board's working directory. Otherwise `path.resolve` collapses `..`.
3. Stat first: missing or not a directory gets its sentence. Without this, git's cwd failure reads as "not a repository".
4. Run `rev-parse --show-toplevel`. The result is the **toplevel**, and that is what is shown and put in the URL, as the CLI does (`first-project.ts:499-504`). A failure uses the CLI's *is not a git repository — detail* sentence.
5. Run `branch --show-current` (empty means detached, say so) and `remote get-url origin`, where a failure means no remote, as at `first-project.ts:537-538`.

Use `gitEffect` (`packages/repo/src/git.ts:112`). Run only those read commands. Do not add `git status`, which can run a repository's `core.fsmonitor`.

Under the box, by case:

- **`githubSlugOfRemote` matches** (`ticket-source.ts:23`): the mock's line, *tickets still come from its issues*.
- **Another host:** the remote, then *Lingtai keeps its own tickets* (0125 §4, #964 decision 6). **Strip any userinfo first**, since an `origin` can hold a token.
- **No `origin`:** *no remote — Lingtai keeps its own tickets*, with Next enabled.

**A path already registered does not disable Next.** The recorded answer limits disabling to a path that is missing or not a git repository. Step 2 re-checks.

### The race in the client

- Check on a short debounce, and tag each call with its input.
- Apply a result only if its input still equals the box. Next is disabled while the box differs from the last applied result.
- Catch a rejected action (board restarted, connection lost): show *could not be checked* with Next disabled, never a spinner that stays.

## Next

- Use `/setup/repository/read?repo=<owner/repo>` or `?path=<toplevel>`, built only by `nextHref`, with both values URL-encoded. A path can contain spaces.
- **Do not use `/setup/wizard`.** Its `?repo=` exists for old bookmarks (`setup/wizard/page.tsx:1-6`).
- **#971 is blocked by this ticket, so that route would 404 at merge.** Add a minimal `read/page.tsx` that names the choice and prints the mock's `lingtai add …` line. #971 replaces it.
- A typed value counts as a choice when it matches `^[\w.-]+/[\w.-]+$` and is not a disabled row (case-insensitive). If it does not match, Next stays disabled. Step 2 is the authority, through `parseSlug`.

## What only the build can see

- **The unit stand-in has a hole for this ticket.** `apps/board/unit/client-graph.test.ts` forbids only `node:`, `@lingtai/repo` and `@lingtai/conductor`, and does not walk into packages, so a client value import of `@lingtai/setup` passes it. **Add `@lingtai/setup` to `FORBIDDEN`.** No board source imports it today, and `import type` is skipped by the walk.
- **A `'use server'` module may export only async functions** (`app/actions.ts:74`). Next enforces this at build time and `tsc` does not, so keep the types in `pick-model.ts`.
- **`next.config.ts` should not need changing.** The barrel is already in a board server graph: `installed/route.ts:24` reaches `pick-repository.ts:43`'s value import of `same`. That is a reading of the imports, and only `apps/release/integration/build.test.ts` can confirm it, after the merge.

## Tidying that belongs in this change

- `TerminalScreen` stays, because `/setup/wizard` still renders it. Its `requested` prop becomes dead: remove the prop, its branch and the case at `apps/board/unit/terminal.test.tsx:31`, and test the notice on the new screen.
- `terminal.tsx`'s header says nothing under `setup/` is `'use client'`, and `repository/page.tsx`'s header says it serves the terminal screen. Both become false, so correct them.
- The mock's `.seg` collides with the board's `globals.css:565` (`display: grid`). Scope the new wizard classes under one wrapper; #971 and #972 reuse them.

Tests: `pick-model` (filter, typed slug, disabled match, encoding), `readLocalRepository` with fake ports (every sentence above), and `renderToStaticMarkup` of the client component for the three machines and the read failure, as `terminal.test.tsx` does.
