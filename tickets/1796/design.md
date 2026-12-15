## Shape: #1796, `ceiling raise` answers with a verdict

**Where.** All of it goes in `apps/cli/src/ceiling-raise.ts`, plus one row in `VERBS` in `apps/cli/src/verdict.ts:81-95`. `cli.ts` stays as it is: `ceilingRaiseCommand` (`cli.ts:1335-1352`) keeps calling `ceilingRaise({ …, log: (line) => console.log(line) })`, and `apps/cli/unit/ceiling-account-cli.test.ts:9-14` keeps mocking `ceilingRaise: () => Effect.succeed(1 as 0 | 1)`.

**The split.** Add `ceilingRaiseVerdict(o): Effect.Effect<Answered>`. It holds today's body (`:27-63`), but every `o.log(…); return 1/0` becomes a returned `Answered`. `ceilingRaise` becomes the thin wrapper that verdict.ts already names: *"Prints a verdict through `log`, as the wrappers that keep the old signatures do"* (`verdict.ts:119-128`, `logVerdict`). So `ceilingRaise = (o) => ceilingRaiseVerdict(o).pipe(Effect.map((a) => logVerdict(VERBS['ceiling raise'], a, o.log) as 0 | 1))`. The exit codes stay 0 and 1, and the output still goes to stdout through `console.log`.

**Do not route it through `answerWith`** (`cli.ts:170-189`). That helper needs `args.json`, and `ceiling raise` has no `--json` option (`cli.ts:1337` declares `usd` and `noColor` only). Adding one would be a new interface. The ticket's `--json` edge therefore does not apply here: there is no document to keep.

**Verb row:** `'ceiling raise': { accepted: 'ceiling raised', refused: 'ceiling not raised' }`. Adding it widens `keyof typeof VERBS`, which is harmless.

**The decision the ticket leaves open: what goes on the verdict line and what goes under it.**
- `detail` is the command's sentence today, word for word (`verdict.ts:24`: *"The command's own sentence, word for word."*). That covers three cases:
  - **Success:** the `:56-61` sentence, built by the same `usd()` from `:24`. This is what keeps the spend figures unchanged. Both branches for `configuredUsd === undefined` (`:58-60`) stay.
  - **A `RAISE_REFUSALS` refusal:** the domain sentence, untouched. `packages/domain/src/ceiling-lock.ts:135` says it is *"said the same by `lingtai ceiling raise` and the board (#1006)"*, so rewording it here would make the CLI and the board disagree.
  - **An unreadable spend:** the string from `readDaySpendTrusted` (`day-ceiling.ts:176`, `:181`, `:189`) or the `could not read today's spend: …` wrap (`:30`).
- Use the default two-line form, not `form: 'sentence'`. The success sentence already contains ` — ` (`:57`), and the sentence form joins with another one (`verdict.ts:54`), which would give `✓ ceiling raised — today's ceiling raised to … — until midnight; …`. Two lines read cleanly:
  ```
  ✓ ceiling raised
    today's ceiling raised to $40.00 by human:steven — until midnight; the configuration still says $25.00
  ```
  The indent comes from `under` (`verdict.ts:59`, `output.ts:76-78`), not from the command.
- No `subject` and no `ticketId`: there is no ticket, and the figure is already in the detail.
- `reason`:
  - Use the `RaiseRefusal` code (`no-ceiling` / `not-above-spend` / `not-above-ceiling`, `ceiling-lock.ts:133`) for the `:51-53` path. That gives `✗ ceiling not raised (no-ceiling)`.
  - **Leave it out** for the unreadable-spend path (`:32-34`) and the append-failed path (`:47-49`). Neither function names a code (`day-ceiling.ts:157` returns `{ refused: string }`), and `verdict.ts:20` says *"Left out, never `null`, where the function that refused names none."* Do not invent `unreadable`.
- Put nothing in `extra`; nothing reads it without `--json`.

**Edges, decided:**
- **A read that fails:** it is still a refusal and still appends nothing. The only change is that the line now carries `✗`.
- **Null `configuredUsd`:** handled by the existing sentence.
- **Colour:** comes only from `symbol.pass`/`symbol.fail` and `paint.muted` inside `renderVerdict`.
- **Restart, two runs at once, retry:** do not apply. Nothing about the append moves.

**Tests** (`apps/cli/unit/ceiling-raise.test.ts`). Update the pinned strings; do not delete them.
- `:109-111` becomes the two lines above.
- `:129` becomes the `✗ ceiling not raised (no-ceiling)` head, with `RAISE_REFUSALS['no-ceiling']` indented under it.
- The `toContain` assertions (`:47`, `:66`, `:83`, `:101`) can stay.
- Every event-count assertion stays exactly as it is. They are the claim that the behaviour did not move.
- Add one plain-mode case on fixed input: `NO_COLOR=1` saved and restored around it, as `apps/cli/unit/verify-print.test.ts:5,40-41` does. Assert the exact lines contain no `\x1b`, so the same layout prints with no escape codes.

**Related tickets.**
- #1772 (the blocker): I could not read it from here. `renderVerdict` and `logVerdict` already exist (`verdict.ts:38`, `:120`). If #1772 has landed a changed renderer by the time you start, call whatever it exports rather than these names. Write no second renderer either way.
- #1771's list renderer: not needed, since nothing here is a list.

Everything above is checked by `pnpm typecheck` and `HOME=/nonexistent pnpm test`. None of it depends on the integration half.
