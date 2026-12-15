# #1805 — verify: the shape

The ticket's line numbers are out of date in this worktree. Use these instead: `commands.ts:621` (`effect: 'reads'`), `verify-print.ts:71-113`, `verify.ts:468-509`, `verify-init.ts:409-412` / `:422-424` / `:478-480` / `:546` / `:558`, and `verify-install.ts:8-27`.

## 1. `verify-print.ts`: change `linesFor` and nothing else, and keep `plainPrint` as it is

Today a terminal check decides both the layout and the colour:

- `verify-print.ts:74`: `const layout = (): boolean => stream.isTTY === true`
- `:78-79`: `tone = (ink) => (text) => layout() ? ink(text) : text`
- The header comment (`:11-14`) says the same thing: *"**layout** … only when the stream is a terminal … **colour** only on such a terminal, and only when `coloured()` agrees"*.

0121 §3 forbids this: *"plain output is the same text with no escape codes — not a different layout … it is decided in `coloured()` … and no command decides it for itself."*

So in `linesFor`:

- `layout` is always `true`.
- Every ink is `paintOn(stream)` with no wrapper. `paintOn` → `inkOn` → `coloured(stream)` (`packages/env/src/colour.ts:69-71`, `:57-66`).
- The `gutter` and `closing` always draw.
- Rewrite the header comment to match.

One behaviour follows from this and is intended: `FORCE_COLOR` on a pipe now colours, because `coloured()` returns early on `FORCE_COLOR` (`colour.ts:61-62`). In `unit/verify-print.test.ts`, *"writes no escape and no layout to a pipe, even with FORCE_COLOR set"* (`:71-78`) and *"writes nothing extra to a stream that is not a terminal"* (`:33-38`) pin the old rule. Rewrite them to the new one; do not delete them:

- `{isTTY:false}` with no `FORCE_COLOR` gives the gutter and the blank line, with no escape codes.
- `FORCE_COLOR` gives escape codes on a pipe.

The colour-off test that *Done when* asks for goes here: the same input through `linesFor({isTTY:true})` under `NO_COLOR`, and through `linesFor({isTTY:false})`, gives identical strings.

**`plainPrint` / `plainLines` (`:55-66`) stay the identity. This is where `seed run` (and `seed write`) can break without anyone noticing.**

- `seed-branch-live.ts:347-355` builds a world with **no `print`**, so it gets `plainPrint`.
- It finds the log by `line.startsWith('seeds.log: ')`.
- That line is written by `verify-seed.ts:818` as `po.closing(\`seeds.log: …\`, true)`.
- If `plainPrint` drew the layout, `closing(…, true)` would put `\n` in front, the match would fail, and `seedsLog` would stay `null`. No test fails when that happens.

The rule to record: a world with no `print` is a world that parses what it is given, not a person's plain mode. `printOf({})` returning `plainPrint` (test `:25-30`) stays.

The layout now also appears on a pipe for `seed run` and for `seed write`/`merge`/`drop` (`seed-branch.ts:715`, `:794`, `:1046`), because they use the same `livePrint()`. That is 0121 §3 applied to the shared helper. It is not scope creep; mention it in the commit body. Nothing in the repository parses their stdout from outside the process:

- The conductor's acceptance goes through `verify-machine.ts`, which is *"`verify.ts` with the printing taken out"* (`verify-machine.ts:5`).
- The one parser inside the process is the one above.

## 2. `Lines` carries an `Ink`, so `output.ts` can draw with the stream's palette

`table`, `keyValues`, `symbol.*`, `heading`, `section` and `renderNextColon` all take `ink: Ink` (`output.ts:63-71`, `:130-134`, `:180`). `Ink` has six keys, `held` among them; `Lines` has five and no `held`.

Add `readonly ink: Ink` to `Lines`:

- `linesFor` sets it to `paintOn(stream)`.
- `plainLines` sets it to an all-identity `Ink`.

Do not build a second palette. `paintOn` already returns exactly `Ink`'s shape (`colour.ts:129-138`).

## 3. `verify run`: one order, a results table, and `next:`

**The results.** Replace the loop at `verify.ts:470-480` with a single call:

```
output.table(['', 'status', 'use case', 'message'], rows, { columns, ink: po.ink })
```

- The first cell of a row is `symbol.pass(ink)` for `passed`, `symbol.fail(ink)` for `failed` and `broken`, and `''` for `skipped` (`packages/verify/src/run.ts:414`) or anything else.
- The status word stays plain text, because §3 says the glyph and the word carry the meaning.
- The message is the last column, so it is never padded (`output.ts:146-150`).
- A long message makes the table wider than `columns`, which turns it into key/value blocks (§4). That is intended.
- Every write in this ticket keeps the stream it has today. The results, the closing block and `next:` stay on stdout (`world.log`), and the environment-failure lines stay on stderr (`world.err`).

**Width.** `VerifyWorld` gains `columns?: number`:

- The live world (`verify.ts:58`) sets it to `process.stdout.columns`.
- Test worlds leave it out, which `table` treats as a redirected stream that is never folded.

Do not read `process.stdout` inside `verifyRun`.

**One order.** `:494-506` currently prints in two orders, chosen by `po.layout`. The comment at `:494-495` says: *"On a terminal … one closing block … off one the order is today's"*. Keep the terminal order only:

1. `said()`, `goneSaid()`
2. the spend line as `closing(…, true)`
3. `closing('results: <path>')`
4. `renderNextColon(\`npx allure serve ${path}\`, po.ink)`

Delete the `if (!po.layout)` branches.

The `interrupted — results so far in …` line (`:484`) is not a verdict. Leave it alone.

## 4. `verify init`: use `output.ts` for the try and the writes; leave the prompts and the YAML alone

**The facts of the try.** Turn the facts the try collects (`:409`, `:412`, and `portsLine`, `:292-295`) into `[key, value]` pairs instead of strings: `started`, `ports`, `reset`. Draw them with `keyValues(…, po.ink)` under `section('tried', …)`.

**The seed verdict.** Draw it as a line led by `symbol.pass`/`symbol.fail`:

- `✓ seed <name> took`
- `✗ seed <name> did not take — it will be written with a note saying so`

Both come from `:478-480`.

**The try failure** (`:422-424`). Put `symbol.fail(pe.ink)` before `try N: <step> failed — …`. The gutter under it stays.

**The writes.** `wrote <path>` (`:558`) becomes `✓ wrote <path>`. `left alone, it exists:` is neither a pass nor a fail, so it gets no glyph. The recipe line at `:546` also gets `✓`.

**Untouched:**

- The `stringify` draft (`:488`, `:500`). It is YAML a person copies, and indenting it would break the copy.
- The confirm prompts.
- Every refusal's wording and exit code.

## 5. `verify install`: a heading and the verdict on stdout, the download's progress on stderr

`verifyInstallWith(installer, out = say)` (`verify-install.ts:10-13`) sends everything to stderr (`:8`).

Change its signature to take a world `{ log, err, ink }`:

- `ensureChromium(installer, err)` keeps the download's progress lines on stderr.
- `log` prints `heading('verify install', ink)`, then one verdict:
  - downloaded: `✓ Chromium <rev> installed in <path>`
  - already there: `✓ Chromium <rev> is already installed in <path> (PLAYWRIGHT_BROWSERS_PATH)` (the bracket only when exported, as today)
  - failure: `✗ <message>`

The verdict lines are indented under the heading with `under()`. The exit codes 0 and 2 do not change.

`verifyInstall` (`:30-38`) builds the live world: `log` writes to stdout, `err` to stderr, and `ink` is `paint`, since stdout is where the glyphs now go.

No unit test calls `verifyInstallWith` today. Add `unit/verify-install.test.ts`:

- a fake `ChromiumInstaller`;
- the three verdicts;
- an assertion that a failure line is on `log` and not on `err`.

## 6. `effect: 'changes'` and `doc/cli.md`

- `commands.ts:621` becomes `'changes'`. `help.ts:164` then prints *"changes state — it is not read-only"*.
- Regenerate the docs with `pnpm docs:cli` (`package.json:26`). `apps/cli/unit/cli-doc.test.ts` fails on a stale `doc/cli.md`, so the regenerated file belongs in the same commit.
- No `--json` path exists to remove. The ticket's own evidence says no verify verb takes `--json`.

## Tests

- Update the tests that pin the old strings. They are in `unit/verify-seed.test.ts`, `unit/seed-run.test.ts` and `unit/verify-look.test.ts`, each of which mentions `results: ` or `allure serve`; grep them.
- Those tests run with no `print`, so they see `plainPrint`. Only lines whose words changed need editing (`next:`, the table, `✓ wrote`); the layout does not reach them.
- The renderer claims (table, `next:`, colour on and off) go through `linesFor` with `NO_COLOR` or `FORCE_COLOR` set, the way `verify-print.test.ts` already saves and restores the environment.
- Everything here can be checked with `pnpm test`. No claim depends on `pnpm test:integration`.
