## Design note for #1556: Ctrl+C in `init` / `add` says what was saved and that a rerun starts over

### 1. Today the machine list writes each answer as it goes, not once at its end

The ticket's first edge says a Ctrl+C in the machine list finds *"nothing of it written yet, since it is written at its end"*. The code does not do that:

- `runSetupList` calls `q.write` inside its per-question loop: `const done = yield* q.write(answer, inForce, ctx, …)` at `packages/setup/src/setup-list.ts:409`, and then pushes `wrote: done.wrote`.
- The store question writes straight to the machine file: `writeStore(ports.machine, ports.path, …)` at `packages/setup/src/machine-list.ts:221`. In `init`, `ports.machine` is `world.machine` (`apps/cli/src/init.ts:446`).
- The list's own `kept` callback is given the entries written so far, while the list is still running: `(input.kept ?? defaultKept)(entries.filter((e) => e.wrote))` at `setup-list.ts:347`.

So after a new ceiling is saved, a Ctrl+C at a *later machine question* (the claude token, `machine-list.ts:363`) has already saved that ceiling.

That conflicts with 0125 §9 (`doc/decisions/0125-setup-is-one-module-two-inputs.md:133`): *"Each list is written once, when it is answered to its end."* Changing when a list writes is out of scope, so **the sentence follows the code**:

- One renderer serves both callers: the machine list's `kept` (`init.ts:494`) and the project list's `kept` (`init.ts:755`).
- The ticket's machine-list edge (`nothing was written`) is then just the zero-entries case.
- Name the gap between the code and 0125 §9 in the PR as a finding; do not fix it. If someone later decides the code is right and the ADR wrong, that is an edit to 0125's own topic file, per `CLAUDE.md`'s *"A decision that changes is an edit to its topic's ADR"*. It is not this diff.
- **Visual check:** after the Ctrl+C, read `~/.lingtai/config.yml` and confirm whether `limits.day_usd` already holds the new value. That settles what the sentence must say.

### 2. One renderer for saved values, next to `machineRows`

The card already joins label and row text in `machineRows` (`packages/setup/src/machine-list.ts:455–486`): `label: q.card?.label ?? e.id` plus `q.row(value)`.

- Put the new function beside it, in `machine-list.ts`. Call it something like `savedPhrases(list, written)`, returning `${q.card.label} ${q.row(e.after)}`.
- **Do not reuse `machineRows` as it is.** On a configured machine it writes `old → new` (`:476–477`), and it adds ` — from <VAR>` for values from the environment. The stop line wants only the new value.
- Add a unit test pinning that, for a changed entry, `savedPhrases`'s text equals the right-hand side of `machineRows`'s `→`. That is how the ticket's "one vocabulary" claim stays true.
- The URL rule is met by the row itself. The store row is `Postgres · ${new URL(value).hostname}` (`machine-list.ts:225–231`), so the phrase is `log Postgres · <host>`. That matches the ticket's "the host at most", and its done-when test (the line has no part of the URL beyond the host) passes through the row.
- Secrets are safe the same way. The claude-token row is only `set` / `skipped` (`machine-list.ts:439`).

### 3. `kept` stays a string; the sentence's two halves get one owner each

`kept: string` is threaded through `question.ts:28,108`, `setup-list.ts:177,195,398`, `first-project.ts:200,280,514,732,751,1271` and `add.ts:64,407,417,444`. Changing its type is churn this ticket does not need. Instead:

- **First half:** a helper in `prompt.ts` next to `stoppedAtQuestion`. It is fed the saved phrases and whether the project list had started:
  - no phrases → `nothing was written`;
  - phrases → `saved <a>, <b>; nothing of the project was written`.
- **Tail:** `stoppedAtQuestion` (`prompt.ts:60–65`) builds it from `command`:
  - `run ${command} again to start over; what was saved is the default`;
  - `run it again …` when there is no `command`.

  `init` passes `command: 'lingtai init'` (`init.ts:757`), so its line reads *run lingtai init again to start over; …*. The ticket's *"run it again"* is read as a template for the command name, because its `add` done-when requires `lingtai add` to be named.
- **`startOver`** keeps coming after the tail, unchanged.
- **`initKept`** (`init.ts:1146–1165`) loses its `kept` texts, including the `startedWithConfig` line the ticket names. It keeps only the `startOver` computation (`!hadConfig && wrote`). On a first run every value counts as saved (0125 §9: *"Taking the system's default for a key that was never written writes it"*), so a first run and a later run go through the same path and both get a true list.
- **`keptNow`** (`init.ts:479–483`) and **`storeKept`** (`init.ts:512–517`) become: phrases from `listed.entries` (or the callback's `written`) plus `startOver`.

The no-terminal refusal also carries `kept` (`question.ts:194`, `setup-list.ts:356,377`). Its frame does not change, as the ticket says, but its last clause becomes the new first half. That is still true, because the refusal never adds the tail.

### 4. Removing `onCancelExit` also removes the "keep failed" branch

The second form at `prompt.ts:286` (`stopped at the question — ${failed.join('; ')}`) and the `said` merge at `:287` both read `beforeCancelExit` (`prompt.ts:73`). Its only producer is `onCancelExit`.

Deleting `onCancelExit` (with `unit/prompt.test.ts:7,68,93`) leaves nothing that can fail a keep. So remove the `Promise.allSettled` block and both branches. The cancel path becomes `console.log(\`\n${stoppedAtQuestion(shape)}\`)`. The ticket's "keep failed: reworded" edge goes away rather than being reworded.

### 5. The other strings use the same tail

Export the tail builder and call it from:

- `init.ts:676–679`, the board refusal: `the board did not start — ${why}. ${tail('lingtai init')}`.
- `keypress.ts:37`, the default `resumeLine`: `tail('lingtai init')`. That default is used at `init.ts:1287`. The printed form at `:60` and `:84` becomes `stopped — nothing further was asked; ${resumeLine}`.
- `first-project.ts:1238`: `tail('lingtai add')`. `liveFirstProjectWorld` is `add`'s, and `init` builds its own (`first-project.ts:1225–1230`).
- `question.ts:31`'s doc comment also says *continues from here*. Reword it, or the grep test fails.

### 6. Tests

- **Grep test:** a unit test that reads `apps/cli/src/**/*.ts` for `continues from here`. Reading repository files from the unit half has precedent: `packages/event-store/unit/on-postgres.test.ts` and `packages/actions/unit/tamper-watch.test.ts`.
- **`unit/stopped-at-question.test.ts`:**
  - rewrite its `stoppedAtQuestion` cases (`:13–25`);
  - replace its `initKept` cases (`:56–107`) with cases for `startOver` alone plus the phrases helper;
  - cover a Postgres entry whose URL has a password: assert only `Postgres · host` appears, never the user, password or path;
  - assert `add` names `lingtai add`.
- **Fake-world test for the project list:** in an existing `init` unit test that cancels at a project question, give the machine list a ceiling different from what is in force, and assert the `kept` handed to the project list.
- **Integration test, edit it without running it:** `apps/cli/integration/init.test.ts:953` asserts the old `the store is kept, SQLite at …` text. Update it, but it cannot run in this pass. The unit claim that stands in for it is the phrases helper's test for a first-run SQLite entry (`log SQLite`).

### 7. Left out, and named in the PR

- **`add --github-auth`:** it writes `github.auth` before any question is asked (`add.ts:226–234`). A later Ctrl+C in `add` then says `Nothing was written and nothing was registered` (`add.ts:64`), which is false in that one case. The ticket decided `add` → *nothing was written*. Leave it and list it as a backlog finding.
- **Old wording in design notes:** `tickets/762/design.md` and `tickets/434/design.md` quote *continues from here*. They are design records, not the public docs the ticket means. List them in the PR and do not edit them. No other page in the repository quotes the line.
