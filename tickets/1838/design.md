## Shape

**The claim becomes a small module of its own, and both the live session and the integration test's child import it.** Put it in a new `apps/cli/src/seed-claim.ts` that imports only `@lingtai/env/lock` (`packages/env/package.json` exports `"./lock": "./src/lock.ts"`) and `effect`. For example:

```ts
export type ClaimAnswer = { ok: true } | { ok: false; holder: string | null }
export const seedClaim = (locker: Locker, project: string) =>
  (id: string): Effect.Effect<ClaimAnswer, Error, Scope.Scope> => …
```

- It calls `locker.tryLock(key, 'lingtai')` through `Effect.tryPromise`. Do not write a new `async` function, because the ratchet counts them.
- On `ok`, it adds `Effect.addFinalizer(() => release())` with the error ignored, and it never removes a file (`lock.ts:43`: *"Never delete a lock file while anything might hold it"*).
- If `tryLock` throws, fail with an `Error` that names the key and the lock directory and carries the cause. Do not report it as *held*.
- In `seed-branch-live.ts`, `openSession` builds one `createFileLocker()` and sets `claim: seedClaim(locker, name)`.
- The child cannot import `seed-branch-live.ts`. That file pulls in the agent runtime, GitHub, the sandbox and the recipe (`seed-branch-live.ts:10–42`), and `openSession` needs a registered project (`:132–136`). That is why the claim gets its own module.

**The key is `seed:${project}:${id}`, in `lockDir()`'s own root, not under `locks/seed/<project>/`.** `createFileLocker` stores a key at `join(dir, encodeURIComponent(key))` (`lock.ts:253–254`). This key therefore lands at `locks/seed%3Alocallibrary%3Averify-init.lock`, and nothing ever opens the old `locks/seed/<project>/*.lock` files that `takeClaim` wrote with `O_EXCL`.

- Do not do the alternative, `createFileLocker({ dir: join(lockDir(), 'seed', name) })` with the bare id. It would open `verify-init.lock`, which holds `99109\n` and is not a SQLite database, and SQLite would raise an error on it.
- Leave the old directory where it is. The change does not delete it, and the commit says it is now dead and safe to remove by hand.
- Each stamped id leaves `.lock`, `.held` and `.who` behind after release (`lock.ts:255`; `.queue` too if anything ever queued). The ticket already accepts that.

**The port answers the holder.** `SeedSession.claim` becomes `(id) => Effect<ClaimAnswer, Error, Scope>`, the same shape as `LockResult` (`lock.ts:74–77`) without the lock. Rewrite the contract comment at `seed-branch.ts:107–111` to say that the kernel holds the claim, so a dead holder never holds it.

**"Whether it is alive" needs no check: a refusal means the holder is alive.** A kernel lock is held only while its process runs, and `.who` is reported only while `.held` is raised (`lock.ts:57–58`: *"trusted only while `.held` says somebody is there, so a killed holder's name is never reported"*). So every refusal says *running*:

- `verify-init.ts:398`: ``another `verify init` for <project> is running (lingtai pid N on host) — nothing was done``.
- `null` holder: say *"held by a process that did not name itself"*.
- `claimAll` (`seed-branch.ts:277–287`), `cutWorktree` (`:386`) and the `seed write` rename (`:587`) append the same parenthesis.
- `reclaimPending` (`:343`) only needs `ok`. A refusal there means *skip*, as it does now.
- `tryLock` can also answer `'a process waiting in line for it'` (`lock.ts:320`). Nothing calls `queue` on a seed key, so that answer cannot happen here, and no code is needed for it.

**One process claiming an id it already holds behaves as before.** Today `takeClaim` finds its own pid alive and refuses (`seed-branch-live.ts:113–116`). SQLite also refuses a second connection in the same process (`lock.ts:28–29`: *"two connections in one process exclude each other"*). So no call site changes meaning.

## SIGTERM at the two confirms

**`InitParts.confirm` takes the abort signal**: `(message, signal: AbortSignal) => Effect<boolean, unknown>` (`verify-init.ts:139`).

- The live implementation (`:928`) passes the signal to `askConfirm`. Add an optional `signal` parameter to it (`prompt.ts:51`) and pass it into `clack.confirm({ message, initialValue, signal })`.
- The installed `@clack/prompts` 1.7.0 declares `signal?: AbortSignal` in its options. An aborted prompt resolves as a cancel, `answer` (`prompt.ts:38–41`) throws `PromptRefused`, and `:929` maps that to `false`.

**The abort check comes before the `!yes` branch.** Directly after each `parts.confirm` (`:590` and `:599`), add `if (abort.signal.aborted) return interrupted()` (`:392–395`, which returns `spent(130)` and says *"interrupted; nothing was written"*; that is true at both points, because nothing is written before `:608`). Without this, an aborted confirm returns `false`, the command takes `:593–595` and returns **0**, and the existing check at `:606` is never reached. Returning normally closes the scope, which releases the claim and runs `removeOnExit` (`:414`).

**The ticket is wrong about Ctrl+C here.** It says the command should exit 130 *"as Ctrl+C at the question does today"*, but today Ctrl+C at the question exits 0. Clack reads `^C` as a key in raw mode, so no SIGINT is sent, `answer` throws `PromptRefused('cancelled')`, `:929` turns that into `false`, and `:594` returns `spent(0)` (*"nothing was written; the draft above is for copying"*). Leave Ctrl+C as it is: the ticket asks only about SIGTERM and SIGHUP, which reach the listener at `:380–388` and abort the controller.

The unit tests go in `verify-init.test.ts`, one per question. Each passes a fake `confirm` that calls `abort.abort()` on the `parts.abort` it was given and returns `false`. For the replace question (`:599`), the first confirm answers `true` and the recipe already declares the environment. Each test asserts exit 130, that `create` and `changeRecipe` were never called, and that the fake session's claim finalizer ran. Record releases in the fake's finalizer the way it already records `claims` (`seed-branch.test.ts:109–112`).

`interruptible` in `seed-branch.ts:298` takes over SIGTERM the same way, but `seed write` has no confirm of this kind, so it stays as it is. The kernel lock covers any death there.

## Tests and what can be checked before the merge

- **Fakes.** The four fakes return `{ ok: false, holder: … }` for ids in their held set and `{ ok: true }` otherwise. At least one unit test asserts that the `verify init` refusal and the `claimAll` refusal contain the holder string, and one that a `null` holder gives the *did not name itself* wording.
- **Integration.** Add `apps/cli/integration/seed-claim.test.ts`, following `packages/env/integration/two-questions.test.ts:137–146`.
  - Write a `.mjs` into a temporary directory that imports `seed-claim.ts` by file URL.
  - The child builds `createFileLocker({ dir })` with the parent's temporary directory, takes `seed:p:verify-init` inside `Effect.scoped`, prints `held`, and waits forever.
  - Use `spawn`, not `spawnSync`. The parent waits for the `held` line, checks that its own `seedClaim` is refused with a holder containing the child's pid, sends `SIGKILL`, waits for `exit`, and then claims at once and gets `ok`.
  - This file runs only in the integration half (803 s), after the merge. Write it and do not run or wait for it.
  - Before the merge, the checks are these: the unit tests above; the fact that `seedClaim` is a direct pass-through to `tryLock`, whose release on death is `lock.ts`'s own promise (`lock.ts:84`: *"released when the holder dies, with nothing left behind"*); and `git grep -n -E "takeClaim|isAbandoned|isAlive|CLAIM_UNREADABLE_MS|\.reclaim" apps/cli/src` finding nothing.
- **Deletions.** Delete these from `seed-branch-live.ts`, together with the `exclusive`, `readOrNull` and `stat`/`mkdir`/`dirname` imports they alone use: `takeClaim`, `isAbandoned`, `isAlive` and `CLAIM_UNREADABLE_MS` (`:70–127`), and the finalizer at `:229–238`.

## The log, and the ADRs

No event changes. `verify init` *"takes no conductor lock, appends no event"* (`verify-init.ts:16`), so no seq can settle any of this. What settles it is the command's exit code and its line, plus `<lockDir>/seed%3A<project>%3A<id>.who` while `.held` is raised.

The change brings the seed claim in line with ADR 0052 (archived; `lock.ts:21`, *"Rejected: `O_EXCL` and a pid"*), so no ADR needs a superseding file.
