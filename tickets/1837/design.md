## Design note: #1837, one base-red sentence everywhere

### 1. All the wording lives in `wait-words.ts`

Write the facts once in `packages/domain/src/wait-words.ts` and have every caller use them. Today each of the six places builds its own string, and that is how the route's sentence went stale after #1208 while the release line stayed right.

- **`BASE_RED_WAYS_BACK`**: one exported string for the two ways back, roughly *"taken again by itself once `<base>` moves or the recipe's build command changes"*. Take the base as a parameter, or make it a small function.
  - The "build command changes" half matches `integration.ts:191-192`: `if (action === undefined) return { notRed: 'not-built' }`.
  - The "base moves" half matches `base-red.ts:91`: `found.at === state.red.baseSha ? { held … } : { moved: true }`.
  - `apps/board/src/lib/queued.ts:120` can import it, because the board already imports `@lingtai/domain` (`queued.ts:37`), and `domain/src/index.ts:10` re-exports `wait-words.ts`. Each new line is then a composition, and a later wording change touches one place.
- **`baseFixText(fix: { externalRef: string } | null, base)`**:
  - With a fix ticket: *"fix(base) #N makes `<base>` green"*.
  - With none: *"Lingtai opens a fix(base) ticket for it"*.
- **`baseRedText(because, fix)`**: a second parameter of type `{ externalRef: string } | null`, not a field on `because`. `because` is also the shape of `EscalationBecause.BaseRed`, the stored type `reasonTextOf` switches on (`wait-words.ts:202-204`), and that must not grow a field. The output is the facts (command, base, short sha), then `baseFixText`, then the ways back. It must contain neither `start-new-attempt` nor `make … pass it`.

### 2. The legacy card gets the facts and nothing more

This is the edge the ticket left for us to decide. `reasonTextOf`'s `BaseRed` case is reached only by `ProposedEscalated` waits recorded before #1208. Those tickets are `blocked`, so "comes back by itself" is false for them, and so is "Lingtai opens a fix ticket".

**Decision:** that case gets a private sentence with the facts only: *"base is red: \`cmd\` fails on X at sha before any change"*. No fix ticket, no ways back, no command. Don't add a flag to `baseRedText`: a boolean that flips the meaning of a shared sentence is what made this one go stale.

Tests in `wait-words.test.ts`:
- An escalated `BaseRed` wait's `why` contains the facts.
- It does not contain `start-new-attempt` or `by itself`.

### 3. Where the route's fix number comes from

The `baseIsRed` closure already reads the base state before it runs the check (`conduct.ts:5178-5183`, `let named = yield* baseStateEffect(...)`).

- `named` is read *before* the check, and the check itself updates the state: a recipe command change makes the old red `not-built`, the new command's red is recorded under a first-red key that may already carry a fix ticket. So `named` can be stale.
- On a red answer, read the base state once more, after the check has recorded it, and return `fix: 'red' in after ? after.red.fix : null` beside the other fields. Unread or clear counts as none yet.
- On a genuine first red there is still no number: `proposeBaseFix` hasn't run at that point (`conduct.ts`, *"After the release, so it never waits on this (#1266)"*), so the read finds none. That is the case the ticket wants worded "Lingtai opens one".

In `run-attempt.ts`, add `fix?: { externalRef: string } | null` to the `red` answer type (`run-attempt.ts:976-984`). At `:2089`, pass `asked.red.fix ?? null` to `baseRedText`.

`run-attempt.ts:2073` spreads `...asked.red` into `because`. That is safe only because `because` goes no further than `baseRedText`. All three `Requeued{BaseRed}` causes (`:2074-2082`, `:2690-2700`, and the base-first one at `:2608-2620`) list their fields one by one. Keep them that way: if anyone writes `...asked.red` into a cause, `fix` ends up in the stored event, which is exactly the schema change the ticket forbids.

### 4. The release line reads the base state, once, without retrying

At `conduct.ts:7461-7463`, read `baseStateEffect({ store, project, base: attemptBase(), recipe })` one time and take `fix` from it.

- `unread` or `notRed` counts as no fix ticket, so the line says one is being opened.
- **Do not copy the three-try loop at `:5179-5180`.** That loop protects a decision ("an unread state is not an answer that this is not the fix ticket"). This is only a sentence, so one read and no retry. The release does wait for that one read; what #1266 keeps after the release is `proposeBaseFix`, not this read.
- The `why` passed to `release(why, cause)` is the same text, and that's fine: `cause` is the only structured part and it doesn't change.
- `base-first` releases (`run-attempt.ts:2608`) and re-red releases (`:2690`) take this same branch, so they get the same line with no extra work.

### 5. `proposeBaseFix` when a fix ticket already exists

Split the guard at `base-fix.ts:90`, `if (!('red' in state) || state.red.fix !== null) return`:

- Not red: return silently, as today.
- Red with a fix ticket: call `note(...)` with something like *"base: fix(base) #N is already open to make `<base>` green"*, then return without proposing anything.

A test with `tickets.propose` stubbed to throw proves that nothing is opened.

### 6. Pass-over line, status root and board string

- **Pass-over line** (`base-red.ts:117-122`): replace *"until `<base>` moves"* with the ways-back text. Keep the existing tail exactly as it is (*"offering #F to fix it"* / *"#F … is not in the queue"*): it already names the fix ticket and says whether it is in the queue, which is more than `baseFixText` says.
- **Status root** (`why-nothing-runs.ts:199-203`): `look.held.fix` is set in `base-red.ts:96`, so it is already in hand. Append `baseFixText(look.held.fix, base)` and the ways back. The fallback `base-red` root with no `held` look (`:210` onward) has no fix ticket and no sha to give; leave it alone.
- **Board** (`queued.ts:120`): change it to the shared ways-back wording. Its own comment says no page draws it, so no rendered test is needed; a unit assertion on the map entry is enough.

### Checks

Every claim here can be checked with `pnpm test` and `pnpm typecheck`; none depends on `pnpm test:integration`.

- In `a-base-that-is-red-buys-no-round.test.ts`, the route test seeds a `BaseFixProposed` through the `baseIsRed` stub's `fix`. That test proves the route passes the number through. That `conduct.ts` puts `named.red.fix` into the answer has no unit test, because the closure runs inside `conduct`'s pass; keep that wiring to the single line described in step 3, so a reviewer can verify it by reading it.
- Assert with `toContain` / `not.toContain` on `#N`, the base name, `build command` and `start-new-attempt`, never on whole sentences.
- Update the existing prefix assertions (`wait-words.test.ts:293`, `a-base-that-is-red-buys-no-round.test.ts:93`) only if the prefix wording actually changes.
