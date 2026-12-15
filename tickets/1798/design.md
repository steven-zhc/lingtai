Design note: #1798 — the `init` Board block and its two failure lines

**Where it goes.** All the changes are in `apps/cli/src/init.ts:990-1020` and `apps/cli/src/credentials-step.ts:150-156`. `output.ts` doesn't change: `section()` (`output.ts:81`, *"A heading and its lines, indented under it"*) and `symbol.fail()` (`output.ts:62-66`, *"The ADR's symbols (0121 §2)"*) already exist. Don't add a helper. #1771's list renderer isn't needed here because the Board block is sentences, not a list of things.

**Build the Board block's lines first, then print once.** Today two branches each call `world.log(heading('Board'))` and then print loose lines (`init.ts:1001-1008`, `init.ts:1011-1019`). Instead, collect the lines in a `string[]` across both branches. At the end, print `world.log(section('Board', lines))` when `!cardDrawn` and there is at least one line.

When `cardDrawn` is true, today's code prints no heading. The only lines that reach the terminal on that path are the refusal (`init.ts:1012`) and *"the board keeps running in this terminal…"* (`init.ts:1014-1016`; the comment says *"Said on the card's paths too"*). Keep them as top-level lines after the card: no heading, no indent. Where they sit relative to the card belongs to the setup card's ticket (the ticket's **Watch out**), so this ticket doesn't wrap them in a section of their own. `needBoard`, `boardSoFar()` and `world.boardAt(port)` stay exactly as they are, in the same order. Only the printing changes.

**The decision the ticket leaves open: drop `paint.muted` from the Board prose.** The ticket's Done when asks for *"every colour from `paint`/`symbol` with 0121 §2's meaning"*. 0121 §2's table gives `muted` exactly one meaning: *"ids, clocks, hashes, and the area tag on a thing to fix"*. Four sentences use it today:
- *"no board was started"* (`init.ts:1006`)
- *"the board was already running at …"* (`init.ts:1005`, `init.ts:1019`)
- *"the board keeps running in this terminal…"* (`init.ts:1015`)

None of them is an id, a clock or a hash, so the shape is plain text for all four. Leave the URL plain inside the sentence as well. A URL isn't on §2's list, and colouring part of a line is beyond this ticket.

**Failures: the glyph is red, the words are not.** Write `` `${symbol.fail()} the board did not start — ${started.refused}` `` and `` `${symbol.fail()} ${NAME[runtime]} could not be set up: … — run \`${TOKEN_COMMAND[runtime]}\`` ``. That matches the pattern the CLI already uses, for example `backlog.ts:292`, `backlog.ts:309` and `attach.ts:104`: `` `${symbol.fail()} one key at a time — …` ``, with plain text after the glyph. In §2, `fail` is the hue for the ✗ glyph, not for a whole sentence. Wrapping the text in `paint.fail` as well would break that rule a second way.

**The credentials line keeps its stream.** It goes through `world.log` (`credentials-step.ts:152`), which is stdout. Today's code doesn't print it to stderr, so it isn't drawn with `paintOn(process.stderr)`. Exit codes and `stopped ? Effect.fail(err)` (`credentials-step.ts:150`) stay as they are.

**Tests.** `apps/cli/unit/init.test.ts` and `apps/cli/unit/credentials-step.test.ts` pin these strings (both files match `Board|could not be set up`). Update those assertions to the new layout rather than deleting them:
- With `!cardDrawn`, the Board section prints `Board` followed by two-space-indented lines.
- On the card path, the lines appear with no heading.
- Each failure line starts with `✗ `.

For the plain-mode check the ticket asks for, run the same fixed input with colour off and assert there is no `\x1b[` and that the text is otherwise identical. Pass the `ink` argument or use `stripColour` (`output.ts:14`); don't read the environment. Everything here can be checked with `pnpm test` and `pnpm typecheck`, and nothing needs `pnpm test:integration`.

No ADR is contradicted. The change brings `init` into line with 0121 §1–§2 as they stand.
