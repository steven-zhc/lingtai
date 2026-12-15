## Design note: #1797 (`account lift` answers with a verdict)

### Where it goes

Everything stays in `apps/cli/src/account-lift.ts` and its test, plus one small change to `apps/cli/src/output.ts`. `cli.ts:1458-1470` does not change. It already passes only `account` and `noColor` and lets `liftAccount` return the exit code.

### The three lines today

- **Usage refusal.** `account-lift.ts:26-30` sends it to `log`, which defaults to `console.log` (`:23`), and returns `2` (`:31`). Nothing else in the options can reach stderr: `AccountLiftOptions` has only `store` and `log` (`:13-17`).
- **Not limited.** `:38`, `${parsed.data} is not at its ${limit} — nothing to lift`, exit 0.
- **Lifted.** `:40`, `${parsed.data}'s ${limit} lifted by ${by} — projects that use it take work again at the next look`, exit 0.

### Decisions

**1. Usage errors get their own sink.** Add `err?: (line: string) => void` to `AccountLiftOptions`, defaulting to `console.error`, next to `log`. The `:26-30` sentence is written through `err`, with `✗ ` in front and the wording unchanged. The exit stays 2. Tests collect `err` the same way they collect `log` today (`account-lift.test.ts:10-13`). Do not have the test spy on `console.error`.

**2. The `✗` on stderr is coloured by stderr's own capability, and the colour still comes from `output.ts`.**
- `symbol` in `output.ts:62-66` always uses `paint`, which asks stdout. The comment on `Ink` at `output.ts:68` names the right palette for this line: *"`paint` for stdout, `paintOn(process.stderr)` for a line written there."*
- `colour.ts:125-128` gives the reason: `paintOn` is *"for a line written to stderr, whose own capability decides."*
- So give `symbol`'s three functions an optional `ink: Ink = paint`, the same parameter `heading`, `section` and `thing` already take (`output.ts:71`, `:81`, `:110`). Call `symbol.fail(paintOn(process.stderr))`.
- Existing callers keep the default, so no other command's output changes. That keeps this inside "any other command" being out of scope.
- `cli.ts:1971`'s `symbol.fail()` on stderr (added in `17821b73d`) asks the wrong stream. It is not this ticket's to fix.

**3. Both exit-0 outcomes take `✓`.**
- 0121 §2's table gives `✓ | pass | passed`. §1 says *"A command that has nothing to say says so in one line and exits 0."*
- "Not at its limit" is a successful answer with exit 0, so it is `✓ codex is not at its usage limit — nothing to lift`, wording unchanged.
- `✗` would contradict the exit code. `●` means *"waiting on you, and nothing else"*, which is also wrong.
- The lifted line becomes `✓ ` plus the `:40` sentence.
- Each outcome stays one line, with no `next:`, because neither names a command to run. This follows the pause/resume closing lines in `project-pause.ts:82` and `:101`.

**4. Rendering is separate from the Effect, and that is what gets tested.**
- Export one pure function that maps an outcome to its line. Its input: `{ kind: 'unknown', given: string | undefined } | { kind: 'not-limited' | 'lifted', account, limit, by }`. It takes an `ink` parameter.
- `liftAccount` calls this function and only chooses `log` or `err`.
- Test it on fixed input, with `NO_COLOR` set and restored, the way `project-pause-render.test.ts:16-23` does. Assert exact lines with no escape codes. This covers the ticket's "plain mode" Done-when item.
- Nothing here depends on the live log or the machine. The memory store is enough for the Effect-level tests.

**5. Existing tests are updated, not deleted.**
- `account-lift.test.ts:24-25` and `:47-48` read the refusal from `out`. They must now read the `err` collector and also assert that `out` is empty, which pins the stdout/stderr split.
- `:33`'s `toEqual` gains the `✓ ` prefix.
- `:44` and `:58` use `toContain`, so they keep passing. Leave them as they are.
- The appended-event assertions (`:34`, `:45`, `:59`) stay as they are. They are what shows "no event moves".

### Edges this ticket doesn't settle, decided here

- **`--json`.** Doesn't apply. `account lift` declares no `--json` flag (`cli.ts:1460`), so no document is involved. Do not add one; that would be a new interface, not layout.
- **The thrown path.** `:35`'s `could not lift … — <message>` reaches `printedBy` at `cli.ts:1467-1470` and goes to stderr with exit 1 and no glyph. This is 0121 §5's *"a handler that threw"*, not a verdict, and the ticket's Fix and Evidence name only `account-lift.ts`. Leave it alone. A missing `✗` on that line belongs in the audit's backlog.
- **Narrow terminals.** Each outcome is one sentence and the command never wraps it, so there is no table to fold and no measuring to do.
- **Null/unknown account.** The `undefined` and the unknown-name wordings at `:28-29` both survive unchanged, apart from the `✗` and the stream.

### Checks

`pnpm typecheck` and `HOME=/nonexistent pnpm test` cover everything here. No part of this needs `pnpm test:integration`.
