The proof's two stop handlers lose their prove-only exceptions, and so does one more block the ticket does not name. After that, `verify init` writes `current.files` on every outcome except Ctrl+C and a first draft that was refused. The decision the ticket leaves open is where the *could not be proven* note gets its reason. That reason is in an `err` line, and `trySeed` does not capture `err` today.

## `verify-seed.ts`: a proof stops like any run

- **Environment exit**, `apps/cli/src/verify-seed.ts:636-642`. `onExit` becomes `died = failure; abort.abort()` with no condition. Its comment goes too: *"a proof's commands are let finish (the deadline bounds them) so that a wrong step is not discarded"*. With `commandsBegun` gone, `wrapShell` (`:718-723`) has nothing left to do and goes back to plain `watchedShell(world)`. Delete `commandsBegun` (`:619`) as well.
- **`onLogLost`**, `:711-717`. It aborts unconditionally, the same as `onShellDown` does above it. Delete the comment *"A proof is five shell calls and no model … it is let finish"*.
- **The third path, which the ticket does not name**: `:820-846`. *"A seeds.log that could not be written, or an environment that ended mid-proof, leaves the run broken, not the answer: a step the proof saw answered wrong is still said"* returns 1 for a proof with `logLost`/`died` set and a `failed` answer. This block is the other half of the same let-finish rule, and it is one of the "paths of its own" that the ticket's Watch out forbids. **Delete it.** A stopped proof then falls through to `reason()` (`:790-815`) and exits 2, the same as a stopped non-proof run. Keeping it would also keep a `did not take:` line on a run that had been stopped, which the init side would then report as a wrong step.

Init's Ctrl+C is not affected by any of this. `trySeedWith` gives the proof its own controller (`apps/cli/src/verify-init.ts:1002-1008`: *"Init's abort reaches it; its abort never reaches init's"*). A proof that aborts itself therefore never sets init's `abort.signal`, and the `interrupted()` checks at `verify-init.ts:600`, `:611` and `:637` still fire only for a person's Ctrl+C. Keep that separation. Do not have the proof's self-abort return 130 and test for that code in init.

## `verify-init.ts`: one exit after the loop

Delete `wrongBefore` (`:585`, `:598`). Replace the four-way `seedLine` chain at `:621-634` with one decision based on what happened last:

| outcome | `seedFiles` | note (`withNote`'s `why`, after *"tried this seed and "*) |
|---|---|---|
| `code === 0` | `current.files` | none |
| the last draft had a printed `did not take:` line (code 1 after `MAX_TRIES`, or a refused redraft) | `current.files` | `a step answered wrong: <printedWrongStep(said)>` |
| anything else (code 2, a stop, the environment did not start) | `current.files` | `it could not be proven: <reason>`, or `it could not be proven` when there is no reason |

- **A refused redraft** writes `current`. That is the draft that was actually tried, not the refused one, so `failure` already describes it.
- **Use `said` from the last round only.** The redraft logic at `:596-599` (a printed wrong step plus a later exit 2 still counts as code 1 and goes back to the agent) stays as it is. It belongs to the retry, which the ticket leaves unchanged.
- **The first draft refused** (`'refused' in seed`, `:575-576`): there are no files, so nothing is written. This is unchanged and is not an "outcome of the proof".
- **The reason.** Today the `said` callback sees only `world.log`, because `trySeedWith` wraps `log` alone (`:995-996`). The reasons are `world.err` lines: `environment failure: <step> — <message>` (`verify-seed.ts:658`, `:794`), `seeds.log could not be written …` (`:806`), `the model did not answer: …` (`:811`), and `the seed was not run: …` (`:861`). Wrap `err` the same way, into a second array or a tagged line, and use the **first failure line** (one that begins like the lines above) with ANSI removed as the reason, never the first `err` line, since the environment's own diagnostics (a held port replaced by another) are printed there too. Use only that line: the gutter tail that follows is multi-line output and does not belong in a `SEED.md` blockquote. When no `err` line was printed (for example, when `trySeed` failed and `Effect.catch` at `:593` turned it into 2), write the note without a reason.
- **`seedLine` wording** follows the table. Each line says how the seed will be written: *proven*, *will be written with a note: a step answered wrong (…)*, or *could not be proven — will be written with a note saying so*. No outcome prints *it was not written*.
- **The step comment at `:580`** (*"A seed lands only once it is proven"*) changes to say that a wrong step goes back to the agent up to `MAX_TRIES` times, and that the last draft lands however the proof ended (0132 §12).

## Tests

**Rewrite or delete** the tests that pin the old rule:

- In `apps/cli/unit/verify-init.test.ts`:
  - `:415` (*never proven is not written*): rewrite as "written with a note naming step 4".
  - `:440` (*answered wrong and then not triable is not written*): rewrite as "written with *could not be proven*". This is the stop-during-the-proof case.
  - `:448` (*a step answered wrong and then an error … not written*): keep the assertion that it is sent back, and change the result to "written with the step's note".
  - `:457`: its expected text changes from *could not be tried* to *could not be proven*.
- In `apps/cli/unit/verify-seed.test.ts`, the two proof tests asserting exit 1 after a lost log (around `:335-349`) or an environment that ended after step 4 (`:352-366`): both now expect 2 and **no** `did not take:` line.
- `:398` (*params call pending … aborts that call and exits 2 at once*) already pins the third Done-when item. Keep it. It still passes once the condition goes away.

**Add** one test for the refused-redraft row: draft 1 answers step 4 wrong, the redraft is refused, and draft 1 is written with step 4's note.

All of these are unit tests through `InitParts.trySeed` / `SeedParts` fakes. Nothing in this shape needs `pnpm test:integration`.

## What the log would settle

`verify init` appends nothing to `events`. Whether a real stop during the proof now reads as *could not be proven* can only be seen in the run's `environment.log` and in the printed `seedLine`. No `seq` can settle it.

No ADR is contradicted. This change brings the code into line with 0132 §12 as amended in `a1d50067b` (`doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md:440-443`).
