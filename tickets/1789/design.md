## Shape of #1789

Three edits in `apps/cli/src/board.ts`, all in rendering, and their tests in `apps/cli/unit/board-cli.test.ts` and `apps/cli/unit/board.test.ts`. No other file changes. Every check here is a unit test. Nothing needs `pnpm test:integration`: `apps/cli/integration/board.test.ts` pins none of these strings. `integration/service.test.ts:1963` and `:1996` do assert `held by ${HOLDER}`, but that is `service.ts:1095`'s own refusal, which belongs to another ticket.

### 1. `board status` (`board.ts:558-565`): `section`, keeping the `string[]` return

`section()` returns one joined string (`output.ts:81-83`). `renderBoardStatus` returns `string[]`, and the caller logs it line by line: `for (const line of renderBoardStatus(...)) log(line)` (`board.ts:812`).

Keep that contract. Return `section(`board on ${s.port}`, keyValues([...])).split('\n')`. This is the same move #1788 made in `ticket.ts`: `return section(project, table(...)).split('\n')` (commit `995e8d615`). Then `board.ts:812` does not change. Drop `heading` from the import only if nothing else in `board.ts` uses it.

**The existing test is the proof that the output already looks right.** `board-cli.test.ts:122-130` pins today's five lines exactly (`'board on 17820'`, `'  serving     board on 17820 pid 500 on mac'`, …). It must pass with **no edit**. `under()` adds the same two columns the hand-written `.map((line) => `  ${line}`)` did (`output.ts:76-78`). If that test needs changing, the layout has moved, and that is wrong.

The file already sets `NO_COLOR=1` (`board-cli.test.ts:24-31`). Add one assertion there that the rendered lines hold no `\x1b`. That is the "Done when" item for plain mode.

### 2. The holder (`board.ts:616`): a key/value fact at column 0, drawn for stderr

The decision the ticket leaves open is where the fact sits. The refusal has no heading, so it is not a section. `under()` would indent a body with nothing above it. The rule this command already states is `// The first line of a refusal carries the mark; the lines that explain it follow plainly.` (`board.ts:596`). The next line in the same refusal, `the port is …` (`sayWhereThePortIsSet`, `board.ts:603`), is already at column 0.

So draw the holder as a one-pair block, with no indent:

```ts
error(keyValues([['held by', taken.holder ?? 'a holder that has not named itself']], paintOn(process.stderr))[0])
```

`error` adds no ✗ here, because `refused` is already true (`board.ts:597-600`).

Pass `paintOn(process.stderr)`. Per `output.ts:68`, the palette is "`paint` for stdout, `paintOn(process.stderr)` for a line written there". The default `paint` would decide colour from stdout's TTY for a line written to stderr.

`symbol.fail()` at `board.ts:598` has the same stdout/stderr mismatch, and it predates this ticket. Leave it alone. It is not one of the three lines.

`keyValues` puts two spaces after the key (`output.ts:88`). So update `board.test.ts:169` from `held by board on …` to `held by  board on ${PORT} pid 41 on mac`. Keep its `err[0]` assertion (`:168`) unchanged: the first line of the refusal does not move.

### 3. The sentence (`board.ts:752-754`): one `error()` call

Join it into a single template:

`${kept.unread}. Nothing was signalled: a board the supervisor keeps comes back in thirty seconds, and a signal sent without knowing that leaves two of them racing for the port`

It is a long line, and that is correct. 0121 §4: "A line is never wrapped by the command." No unit test pins this sentence today. The only "thirty seconds" in `board.test.ts` is in comments (`:8`, `:206`). Add one in the `lingtai board stop` describe:
- `keeper` answers `{ unread }`.
- Exit is `1`.
- `w.signalled` is `[]`.
- `w.err` has exactly one line, starting `✗ ` and ending `racing for the port`.

### Restart

`board restart` reaches these lines only through the same `start()`/`stop()` closures. Nothing restart-specific changes. Confirm this by reading the restart branch of `boardCommand` before finishing. If restart has a copy of either refusal, it gets the same edit.

### Not touched

- `boardStatusJson` (`board.ts:569-588`) and its test at `board-cli.test.ts:156`.
- Every exit code, and which stream each line goes to.
- `init.ts:1366`, which carries its own copy of "a board is already on … — held by …". It is `init`'s line and has its own ticket.
