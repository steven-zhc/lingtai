# #1597 design note: the git port retries by kind, inside `gitEffect`

Read this beside the ticket and the answer between its markers. The ticket's line numbers moved when #1688 and #1599 landed. Where this note cites a different line, this note's line is the current one.

## 1. The loop goes inside `gitEffect`, behind a spawn seam

`gitEffect` (`packages/repo/src/git.ts:164-218`) calls `execFile` directly, and no unit test can spawn git (CLAUDE.md: *"a spawned `node` is still a process"*). The Done-when tests therefore need a seam. Split the function into three parts:

- **`spawnGit(args, invocation, options)`** is today's `Effect.callback` body. The canceller at `:207-215` stays as it is. Its error callback calls an exported pure function, `failureOf(err, stdout, stderr, callerSignal)`, which builds the `RepoFailed` fields. Test `failureOf` on synthetic error objects.
- **`gitWith(spawn)(args, options)`** holds the loop. Each try runs `tokenFor`, then `gitInvocation`, then `spawn`. That keeps the ticket's rule that *"the token is resolved once per try before the spawn"*.
- **`gitEffect = gitWith(spawnGit)`**. Export `gitWith` from `git.ts` but not from `index.ts`, so tests can reach it and callers cannot.

Decide whether to loop when the effect runs, not when it is built:

```
safeToRepeat(args) && !(yield* InsideRetry) && !(yield* holdsMirrorPermit)
```

- When that is true, call `retryPort(once, gitSeenOf, gitSpent)` (the `spent` overload, `packages/env/src/retry.ts:77-81`), so the error type stays `RepoFailed`.
- When it is false, run `once` as today.
- `safeToRepeat` reads the caller's `args`. It never reads `invocation.args`, which starts with `-c core.hooksPath=/dev/null` whenever a token source was given (`git.ts:85`).
- Keep `Effect.withSpan('repo.git')` (`git.ts:217`) around the whole call.
- For the retry line, copy `gh.ts:150-152`: `Effect.provideService(OnRetry, (line) => outer({ ...line, path: operation }))`.

## 2. What `RepoFailed` carries, and what `failureOf` sets

These fields are new on `RepoFailed` (`git.ts:130-147`), and all are optional:

| field | set from |
|---|---|
| `killed` | Node's `err.killed`, and also `err.code === 'ABORT_ERR'` (our abort, or `maxBuffer`, per the answer) |
| `signal` | `err.signal` (`'SIGKILL'`, …), or null |
| `errno` | `err.code` when it is a **string** (`ENOENT`, `EAGAIN`). The numeric `code` stays in `exitCode`, as at `git.ts:189-193` |
| `timedOut` | true when `options.signal?.reason` is a `DOMException` named `TimeoutError` |
| `tokenFailed` | set by `tokenFor`'s `fail` (`git.ts:104-110`) |
| `kind`, `row`, `repair`, `retries`, `cause` | set only on the spent failure (§4) |

`gitEffect` has no timer of its own (`git.ts:174-181`), and no caller passes it `AbortSignal.timeout` today. A grep for `AbortSignal.timeout` finds no git call. So `timedOut` is real but has no producer yet, and the Done-when's *"killed or timed out"* is answered by `killed` plus `signal`. Do not add a timer to `gitEffect`; the ticket does not ask for one.

## 3. `gitSeenOf`, export it from `git.ts`

Rules, in this order:

1. `tokenFailed` → `null`. This is D2: the token port's own failure leaves git's loop at once.
2. `options.signal?.aborted` → `null`. Once the caller's signal is aborted, every later try fails at once, so another try buys nothing. A fiber interrupt already stops `retryPort` before `seenOf` runs (1595 note §5).
3. `typeof exitCode === 'number' && stderr !== undefined && stderr.trim() === ''` → `null`. This is the answer's second point: `diff --cached --quiet`, `cat-file -e`, `merge-base --is-ancestor`, and `rev-parse -q`/`symbolic-ref -q` leave unchanged, with no D3 fields. `landedAlready`'s `exitCode === 1` test (`integrate.ts:646`) and the `MERGE_HEAD` probe (`conduct.ts:4308`) keep working.
4. Otherwise → `{ port: 'git', killed, exitCode, errno, timedOut, text: stderr ?? detail }`.

Notes on rule 4:

- The `?? detail` matches `network.ts:26`. It is needed because every test fake builds a `RepoFailed` with `detail` only (`integrate.test.ts:99`, `land-unreachable.test.ts:32`). Without the fallback, those fakes stop reading as `unreachable`.
- `killed` is set only from Node's own kill. A death by an outside signal has `signal` set and `killed` false, so no flag goes into `PortSeen` and it reads as `unknown`: one more try, as the answer says.

**Cost of the answer's rule.** A read that answers *absent* with text on stderr is classified `unknown` and costs one more try: 2 s in the daemon, 1 s on the board. The clearest case is `refShaEffect` (`packages/repo/src/mirror.ts:45`): `rev-parse --verify <ref>^{commit}` with no `--quiet` prints `fatal: Needed a single revision` for a missing ref, and the board task page reads it (`apps/board/src/lib/task.ts:2487`). Add `--quiet` there. Its failure already becomes `null` (`mirror.ts:48`), and `refShaStrictEffect` (`:57`) already spells it that way. Do not chase every such read in this ticket.

## 4. The spent failure (D3)

`gitSpent(last, failure)` returns `new RepoFailed({ ...last, ...failure, cause: last, detail })`. Follow how `GitHubFailed` takes `cause` (`packages/github/src/app.ts:104`, `:113`):

- `portFailureOf` reads the four fields on the error itself (`packages/domain/src/failure/port.ts:307-309`).
- `detail` is `last.detail` with ` (after N tries)` appended when N = `retries + 1` > 1. That is the suffix `retryUnreachable` writes (`network.ts:30`). `classify` already allows for it (`classify.ts:118`: *"No `$` anchor: `retryUnreachable` appends ` (after N tries)`"*; `failure-classify.test.ts:143`). The lane's refusal sentence for a spent fetch then reads as before (`attribution.test.ts:175`).
- `classify` at `integrate.ts:678` and `conduct.ts:4127` reads `stderr ?? detail`, which is copied, so it answers as it did.

## 5. `SAFE_TO_REPEAT`: one exported value in `git.ts`

Shape it as `{ any: ReadonlySet<string>; forms: ReadonlyArray<(args) => boolean> }`, plus `safeToRepeat(args)`.

- **`any`**: the ticket's fifteen subcommands, matched on `args[0]`.
- **`forms`**: each one exact.
  - `reset --hard <rev>` and `reset --mixed <rev>`: length 3, and the rev does not start with `-`.
  - `clean` with `args[1]` matching `/^-f+d$/` and the rest only `-e <pattern>` pairs. That covers `-fd` (`kept-run-port.ts:123`) and `-ffd`.
  - `update-ref --no-deref HEAD <hex sha>`: length 4 (`:240`).
  - `checkout -- .`: exactly (`:245`).

The tests import `SAFE_TO_REPEAT`. Read each restore and clean argv off `kept-run-port.ts` as test data:

- `reset -q -- <path>` (`:71`) does not match;
- `reset --hard HEAD` (`:121`) matches;
- `add -A` (`:69`) does not match.

## 6. D2: an `InsideRetry` flag, set by `pushSettled` and by one helper

- **The flag:** `InsideRetry`, a `Context.Reference<boolean>` defaulting to `false`, exported from `git.ts`. The pattern is `mirror-lock.ts:42`.
- **Where #1688's function sets it:** `pushSettled` (`network.ts:45-56`) wraps its inner `Effect.gen` (the push and `settle`) in `Effect.provideService(InsideRetry, true)`. That one place covers:
  - `staleLeaseSettled`'s `ls-remote` (`network.ts:73`), called from `conduct.ts:3179` and `:4122`;
  - `landedAlready`'s `fetch` and `merge-base` (`integrate.ts:643-647`), which run inside `settle` (`:663-671`);
  - `armAlone` (`conduct.ts:3193`).
- **Why the flag is still read at run time:** the conductor's `gitHere` reaches `gitEffect` through `repo.git` (`packages/conductor/src/live.ts:40`), so the flag has to be read when the effect runs.
- **The permit:** export `holdsMirrorPermit: Effect<boolean>` from `mirror-lock.ts` as `Held` with any token where `!released` (the check at `:54`, for any key). Do not export `Held` itself.
  - Under it, `ensureMirror`'s `rev-parse --git-dir` and `fetch` (`worktree.ts:137`, `:146`) and every `gitAskedMirror` (`conduct.ts:2558`) run once.
- **The caller-side helper:** export `retryGit(effect)` = `retryPort(Effect.provideService(effect, InsideRetry, true), gitSeenOf, gitSpent)`.
  - `integrate.ts:461` becomes `retryGit(mirrorWrite(mirror, at([...fetch], mirror)))`.
  - The permit is taken and released inside each try, and the wait holds none (`retry.ts:20-21`).
  - The flag stops a nested loop even if the permit check were ever bypassed.
- **`retryUnreachable` stays**, with `pushSettled` as its only caller. Its docblock (`network.ts:6-15`) now says so, and `:10`'s *"Wrap the permit"* advice moves to `retryGit`. `classify.ts:118` and `doc.ts:34` name `retryUnreachable` correctly for the push and stay as they are.

## 7. The two callers that stop wrapping

- **`integrate.ts:461`** uses `retryGit` (§6). It uses neither `retryPort` directly nor `retryUnreachable`.
- **`options.unreachableWaits` (`integrate.ts:122-127`):** every unit test passes two zero waits (`integrate.test.ts:326`, `land-unreachable.test.ts:54`, `conduct-what-a-claim-leaves.test.ts:183` and others), and `integrate()` is a promise.
  - When the option is given, provide it as `RetryPolicy` around the fetch: `Duration.fromInput` each entry.
  - When it is absent, the fetch takes the context's policy.
  - `integrate.test.ts:424`'s *"3 fetches"* then still holds, and the default lane fetch gets four tries (2 / 10 / 30 s) instead of three (10 / 30 s).
  - Update the docblock to say the waits bound both the fetch and the push.
- **`apps/cli/src/pr-ports.ts:292`** becomes `answered(run)`. `fetch` is on the list and holds no permit, so `gitEffect` loops on its own.
  - The PR conductor's `READ_MS` (`packages/conductor/src/pr.ts:1448`, `:1484-1486`) stays outside and bounds the whole loop.
  - Reword `packages/conductor/src/pr-git.ts:61`: the port now retries the fetch itself.
- Drop the `retryUnreachable` imports at `integrate.ts:80` and `pr-ports.ts:32`.

## 8. The board policy

The ticket names `git()` (`git.ts:224-226`). Give that face the board policy with:

```
gitWith(spawnGit)(args, options).pipe(Effect.provideService(RetryPolicy, BOARD_RETRY_POLICY))
```

Export the body as `boardGitWith(spawn)` so the Done-when test runs it with a fake spawn under `TestClock`: three tries and 3 s of waiting. The face itself stays one `Effect.runPromise`, so the ratchet does not move.

The board reaches `gitEffect` through other routes that would otherwise wait 42 s. This uses the pattern the #1596 note §5 used: provide the policy where the board calls, not inside the shared function.

- **The other promise faces kept for the board:** `refSha` (`mirror.ts:69`) and `mirrorBranchSha` (`:87`). Their only callers are in `apps/board`; check with a grep before changing them.
- **Board call sites of Effects:**
  - `apps/board/src/lib/why-read.ts:67`;
  - `apps/board/src/app/setup/repository/actions.ts:30`;
  - `readLocalTarget` at `apps/board/src/app/setup/repository/read/page.tsx:50`, `read/actions.ts:56` and `:117`. It reaches `gitIn`, `packages/conductor/src/add-from-page.ts:62`.
  - Each wraps the effect with `Effect.provideService(RetryPolicy, BOARD_RETRY_POLICY)`, as `read/page.tsx:36` already does for `ghLoginHere`.

## 9. Checks

- Every Done-when item is a unit test, built on `gitWith(fakeSpawn)`, `failureOf`, `gitSeenOf`, `SAFE_TO_REPEAT` and `retryGit`, under `TestClock`:
  - the answer's kill cases: Node's kill is tried once; an outside signal is killed once and then answers after 1 retry; killed twice is spent as `unknown` with `retries: 1`;
  - `reset --mixed` killed by an outside signal is retried;
  - `ENOENT` (`git-missing`, `port.ts:210-217`) fails at once;
  - D2 is checked three ways: under `InsideRetry`, under a held permit, and with `tokenFailed`.
- **The permit test:** fork fiber A running `retryGit(mirrorWrite(p, failingOnce))`, adjust the clock into the first wait, then show that fiber B's `mirrorWrite(p, …)` completes before A's second try.
- **What no unit test reaches:** real `execFile` producing `killed`, `signal` and string `code`. `failureOf` on the shapes Node documents stands in for it. Nothing here needs `pnpm test:integration`.
- **No log evidence yet:** no event records a git retry. The proof in the log would be a run-log `RetryLine` with `port: 'git'`, but no host provides `OnRetry` for git yet; the only providers are in `packages/github`. So behaviour is settled by the unit tests alone.
- **Ratchet:** no new `async` and no new `Effect.run*`.
- **ADRs:** no ADR edit. 0108 §24 already carries the loop, the bound and D2.
