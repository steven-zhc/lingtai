## Design note for #1708: forward `verify` and `snapshotWriter` through `runQueue`

**The check from the ticket's Watch out row turns up exactly one more dropped key: `snapshotWriter`. Forward it in the same change.**

### What `common` carries, compared with `ScheduleOptions`

The host's `CommonPassOptions` (`apps/cli/src/conduct.ts:223-243`) declares these keys:

- `project`, `client`, `runtime`, `token`, `merge`, `hookBinary`
- `sandbox`, `verify`, `prompt`, `promptVersion`, `log`, `remote`
- `personalBranch`, `snapshotWriter`

Both branches fill them: `:305-323` (no owner) and `:358-386` (GitHub). `runQueue` is handed `{ ...common, discovery, … }` at `apps/cli/src/conduct.ts:659-660`.

`ScheduleOptions` (`packages/conductor/src/schedule.ts:49`) declares every one of those keys except two, and both `runOnce` calls (`schedule.ts:331`, `:394`) forward every key it declares. The two that never reach `runOnce`:

- **`verify`**: the subject of the ticket.
- **`snapshotWriter`**:
  - The host sets it at `apps/cli/src/conduct.ts:321` and `:383`: `...(options.snapshotWriter ? { snapshotWriter: options.snapshotWriter } : {})`.
  - `runOnce` accepts it at `packages/conductor/src/conduct.ts:656`, documented as *"Where the pass offers snapshots of what it read (0124 §5). Given only inside the daemon, which holds one writer for its lifetime"*.
  - `runOnce` uses it at `conduct.ts:931`: `const ticketSnapshots = { snapshots: controlSnapshots, writer: options.snapshotWriter }`.
  - `schedule.ts` never mentions it. So today a queue-taken ticket's reads are never offered to the daemon's writer. Only the direct `runOnce` calls (`apps/cli/src/conduct.ts:488`, `:645`) offer them.
  - Nothing throws when it is missing, which is why nobody noticed. It only means the snapshot cache is not refreshed.

`snapshotWriter` passes the ticket's own test for "forward it too": it is a one-line pass-through, and its types match. The host's `Pick<SnapshotWriter, 'offer'>` fits `runOnce`'s `{ offer(snapshot: Snapshot): void }`.

Forwarding it does not conflict with any ADR. 0124 makes a snapshot a disposable cache, so a queue pass that now offers one only adds what the daemon was always meant to offer. The PR names both keys: `verify`, the one that throws, and `snapshotWriter`, the one that silently skipped the cache.

### Where the change goes

- **`ScheduleOptions`:** add both fields beside `sandbox` (`schedule.ts:59-60`), typed as `RunOnceOptions['verify']` and `RunOnceOptions['snapshotWriter']`. Typing them off `RunOnceOptions`, as `sandbox` does, keeps one source of truth.
- **Both `runOnce` literals (`:331`, `:394`):** forward both fields with the same `...(x === undefined ? {} : { x })` form as `:337` and `:400`. A key whose value is absent therefore stays absent. That matters because the step's deps include `verify` only when `options.verify` is set (`conduct.ts:4817`), and the by-name refusal at `packages/actions/src/from-recipe.ts:574` depends on that.
- **Host:** no change. `common` already sets both keys, and the spread at `apps/cli/src/conduct.ts:660` now lands on fields that exist.

### The test

`schedule.ts:42` imports `runOnce` directly, so the only way to see what `runQueue` passes is the `vi.mock('../src/conduct.ts', …)` pattern the existing schedule tests use. Three files already do it:

- `packages/conductor/unit/schedule-pause.test.ts:42`
- `schedule-locked.test.ts:32`
- `schedule-slots.test.ts:40`

Write a new `packages/conductor/unit/schedule-forwards.test.ts` that copies `schedule-locked.test.ts`'s scaffold:

- the mocked `selectRunnable`;
- the mocked `@lingtai/recipe/settings`;
- `createMemoryEventStore()`;
- a client with one open issue.

Then:

- The mocked `runOnce` records the options it receives and returns an ended result.
- Call `runQueue` with `max: 1`, a fake `verify` and a fake `snapshotWriter`.
- Assert identity with `toBe` on both. Identity is the claim the `locked` edge relies on: the same closure `verifyMachineFor(name, locked)` built.
- Assert that a call given neither has `'verify' in opts === false`.
- If the scaffold allows, run the same assertions with `slots: { set: createSlots(), limit: 1, started }`, which `schedule-locked.test.ts` already passes through `extra`. The ticket only requires the one-at-a-time path, but the detached path is the one the daemon runs.

This unit test stands in for the end-to-end claim: a queue pass with `verify: web` at `build` gets past `build`. Nothing inside a pass can check that, and `pnpm test:integration` does not cover it either. The log settles it after the operator puts `acceptance` back and restarts: the first queue-taken ticket's `build` step ends without the `no verify lane was supplied to actionsFromRecipe` reason seen on #1694. `lingtai status --json` shows that on the `build` step's outcome.
