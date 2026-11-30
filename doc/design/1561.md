# #1561 — shape

Two separate fixes in `apps/cli`, one commit each, each with its own unit test. No ADR is touched. 0121 §10 (no signal listener, `steps.ts:99`) still holds.

## 1. `4mu`: one CSI rule in `echoLine`, between the two masks

**Where.** Add a named constant next to `TOKEN_RUN` (`claude-token.ts:31`). It matches a whole ECMA-48 CSI:

- the introducer: `ESC [` or the one-byte C1 `\u009b`;
- any parameter bytes, `0x30–0x3F`. That range already contains `<`, `=`, `>` and `?`, so a private prefix needs no special case;
- any intermediate bytes, `0x20–0x2F`;
- one final byte, `0x40–0x7E`.

It runs inside `clean` (`claude-token.ts:49–53`):

```
maskTokens( stripVT( stripCsi( maskTokens(s) ) ).replace(C0, '') )
```

**Order.** It goes after the first `maskTokens` and before `stripVTControlCharacters`, so `stripVTControlCharacters` still removes OSC and the other forms the ticket's Edges list says it already strips. Reuse the existing `// oxlint-disable-next-line no-control-regex` (`claude-token.ts:51`).

**Why masking first matters.** This is the decision the Watch-out row is asking about. The CSI's final byte can be a letter, so `\u001b[sk-ant-oat01-…` parses as `CSI s` and would eat the token's first `s`. Because the first mask runs before any stripping, the token is already `sk-ant-oat01-…(hidden)` by then. The worst case is a damaged *mask* (`k-ant-oat01-…(hidden)`), never visible token text. A CSI cannot start inside a token, because `TOKEN_RUN` (`claude-token.ts:31`) has no `ESC`.

So the claim the test pins is: **no character of the token survives**. Do not pin an exact string for that adjacent-`s` case. For the ticket's case, a token beside `\u001b[>4m` / `\u001b[<u`, the exact output is `sk-ant-oat01-…(hidden)`.

**What does not change:**
- **Token capture.** It reads the raw line (`claude-token.ts:119`, `text.matchAll(TOKEN_RUN)`), before `echoLine`. Stripping decides only what is shown, which `claude-token.ts:44–45` already states: *"It decides what is shown, never what is captured."*
- **Sequences split across chunks.** Lines are cut only on `\n` after the chunks are joined (`claude-token.ts:124–128`), so a sequence split between chunks is joined again before `echoLine` sees it.
- **A line of nothing but control sequences.** It already returns `null` through `if (key === '') return null` (`claude-token.ts:67`). That needs a test, not code.

**Tests** go in `unit/claude-token.test.ts`:
- the two strings from the ticket's Done when;
- `\u001b[?2004l`, `\u001b[2K`, `\u001b[1;2H` and an OSC title, each leaving no text;
- a token wrapped in `\u001b[>4m … \u001b[<u`, still masked.

## 2. The spinner: reproduce it with real `ora` on a modelled screen, not a fake `Spinner`

**Why a fake `Spinner` cannot reproduce it.** A fake `Spinner` (`steps.ts:28–32`, as in `fakeSpinner` at `unit/steps.test.ts:10`) only records start, message and clear. `doctorProgress` already balances those (`steps.ts:113–125`: one `start` while `spinner === null`, then `clear` sets it back to `null`). A test at that level would pass before the fix too. The leftover frame is a fact about the terminal, so the test has to drive real `ora` (9.4.1, `apps/cli/package.json:31`).

**How the test is built.** Pass `spinner: () => oraSpinner(fakeStderr)` through `doctorProgress`'s existing `how.spinner` parameter (`steps.ts:105`, used at `:117`). `fakeStderr` is one side of a small screen model:
- a lines array plus a cursor;
- `write` handles `\n` and `\r`;
- `cursorTo`, `moveCursor` and `clearLine` are methods, because `ora` calls them as methods (`ora/index.js:360–367`), not as escape bytes;
- it has `isTTY: true` and `columns`.

The assertion is the screen after `clear()`, not the calls made. There is no process and no filesystem, so it is unit under 0060 §1. Use fake timers for `ora`'s interval (`ora/index.js:545`).

**What `ora` already handles.** While it spins, `ora` 9 hooks `write` on its own stream and on `process.stdout` and `process.stderr` (when they are TTYs). It clears the frame before any write it sees and redraws below it (`ora/index.js:381–455`). So *"a line written to stdout while the frame was live"* is handled when the write goes through those objects. The two cases to try are:

1. a write through `fakeStderr` (a write `ora` hooks), which should leave nothing;
2. a write that reaches the same screen through a writer `ora` did not hook, such as a second fake stream sharing the screen.

Case 2 should leave exactly the first frame. If only case 2 reproduces it, the PR names which real writer is outside the hook.

**Why it is always the first frame.** During the `Node` step, the live reach runs `probeSeaBuild` and `probeBunVersion` (`doctor.ts:4455–4456`). Both are `spawnSync` calls (`sea-build.ts:59`, up to 30 s; `bun-version.ts:14`, up to 15 s). They block the event loop, so `ora` cannot redraw. The frame drawn synchronously at `start` (`ora/index.js:544`) is the only one on screen for that whole window. That is why the leftover is always `⠋ … Node · 0 done`: whatever moved the cursor did it during the `Node` step.

Inside that window, any byte that reaches the terminal without going through `ora` leaves this frame behind. Two such sources to rule in or out:
- **Typed keys echoed by the terminal.** `discardStdin` is deliberately off (`steps.ts:35–41`), so keystrokes echo while the event loop is blocked.
- **Output from another process** writing to an inherited fd.

**Which fix follows.**
- **Case 1 reproduces it** (an in-process path): the fix goes in `doctorProgress`/`oraSpinner` as the ticket says.
- **Only case 2 reproduces it** (a writer `ora` cannot see): no `clear()` can find a line whose position it was never told about. The fix then keeps the frame from being live while nothing can redraw it. For example, start the spinner only once the blocking `Node` step has ended, or redraw before and after it. That is still inside `doctorProgress`'s contract; do not guess at a cursor save/restore, which scrolling breaks.
- **Neither reproduces it**: ship no fix. The PR lists what was tried, as the ticket says.

**Two cheap ways to narrow it.** Both are for the PR or the visual check, not the build:
- **`lingtai doctor` alone.** It uses the same `doctorProgress` (`cli.ts:114`). If `lingtai doctor` on a terminal leaves no frame but `add` does, the cause is in what `add` ran before (`claude setup-token`'s child inherits stderr, `claude-token.ts:95`).
- **Typing.** Pressing Enter during the `Node` step shows whether echoed input is enough.

**Doctor throws.** A report that throws still reaches `clear` through `Effect.ensuring` (`setup-end.ts:31–33`). The test for that case can run `doctorProgress` on its own, without `liveSetupDoctorEffect`, which imports `doctor.ts` dynamically (`setup-end.ts:26–28`).

## Checks

Everything here is unit-level: `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck`, `HOME=/nonexistent pnpm test`. Nothing in this change needs `pnpm test:integration`. The real-terminal visual check in the ticket's Done when is the person's to run, and the screen model above stands in for it at the unit level.
