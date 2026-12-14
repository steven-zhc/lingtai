## Design: #1773: the setup card draws through `keyValues`, and add's refusals carry ✗

### What 0121 says, and where to read it

The rules this ticket enforces are not in this worktree's copy of 0121. `f4d6fa947`, `8047fba82` and `c274a4e4b` are not ancestors of `HEAD` (`git merge-base --is-ancestor c274a4e4b HEAD` fails), and no branch contains them. Read the rule with `git show c274a4e4b:doc/decisions/0121-the-cli-output-and-input-contract.md`, §1:

> **Indentation has two levels and no third.** … Every command builds these through `apps/cli/src/output.ts` (`heading`, `section`, `keyValues`, `table` and the list of things), and no command writes its own leading spaces or paints its own colour.

Do not copy that text into `doc/decisions/0121-…` as part of this ticket. The amendment lands with its own commits, and nothing in this change contradicts an ADR.

### 1. `drawGroups` (`setup-card.ts:174-184`): one `keyValues` call, sliced back into groups

The decision that matters: **keep one value column across every group**. Do not call `keyValues` once per group.

- **Why:** the doc comment at `setup-card.ts:171-172` says *"The column is the widest label of the groups handed in, plus two"*. `unit/setup-card.test.ts:149` (*"draws a changed row as old → new in the same column as the others"*) checks that a row in *each attempt* lines up with a row in *tickets*. A `keyValues` call per group would line each group up on its own and change the card's shape. The ticket's Watch out says to keep the shape and change only how it is built.
- **How to build it:**
  - Expand every row into pairs: `[label, value]`, then one `['', paint.muted(note)]` per note.
  - Call `keyValues` once over all the pairs.
  - Slice the returned lines back by each group's pair count.
  - Each group is then `g.title` followed by `under(slice)`, with a blank line between groups as today.
- **Why plain-mode output does not change:** `keyValues` (`output.ts:86-88`) emits `pad(key, keyWidth) + '  ' + value`, and `under` (`output.ts:76-78`) adds two columns. So a value starts at `2 + widest + 2`, which is today's `2 + column` (`:175`, `:180`). A note row with an empty key starts at the same column as today's `' '.repeat(2 + column)` (`:181`).
  - The tests that pin plain lines at `:137`, `:149` and `:195-209` should stay green unchanged.
  - Only where the escape codes sit changes: the padding is now inside `muted`. `:124` compares the coloured list against the coloured card, and both come from this one function.
- **Notes as their own rows:** the key stays empty, not a word like `note`. The note keeps today's `muted`. That makes it a row of the block rather than a hand-built third indent. An empty key is what `keyValues` already pads.
- **Group titles stay plain**, so use `under`, not `section`. `section` (`output.ts:81-83`) would paint each title `accent`. 0121 §1's card is *"a lowercase `muted` label and a plain value per row"* and says nothing about colouring the group titles, so changing them is a change of shape this ticket does not ask for.
- **`previewLines` (`:245-247`) needs no change of its own.** It calls `drawGroups`, so the list and the card stay one drawing (0125 §9, quoted at `:162`).

### 2. `'?'` (`setup-card.ts:156`): words, not a glyph

`did-not-start` becomes `${r.id} did not start`, with no glyph.

- **Why not a glyph:**
  - 0121 §2's glyphs each mean one thing.
  - `✗` would say the runtime failed, but `runtimes.ts:54-56` says a runtime that does not start *"is worded as `did-not-start`, never as signed out: a probe that cannot be read is not told to sign in (#735)"*.
  - `!` is *"`--verbose` only"*.
- **Precedent for the wording:** `packages/setup/unit/project-list.test.ts:958` already has `codex did not start, so whether it is signed in cannot be read`.
- **Spacing:** keep the two-space join (`:157`), so the row reads `claude ✓  codex did not start`.
- **Leave the other states alone:** `signed-in` stays `✓`, and every other state stays `✗`. `RuntimeFound.state` is typed `AuthState` (`runtimes.ts:20`) and is never `undefined`, so there is no null case to decide here.

### 3. `first-project.ts:656`

Replace it with `world.log(keyValues([['tickets', `db — ${proposal.tickets.because}`]])[0]!)`.

- The line stays flush left, as today, because it is not under a section.
- What changes: the label is `muted`, the value is plain (today the whole line is muted), and the hand-counted run of spaces after `tickets` becomes the two that `keyValues` writes.
- No unit or integration test pins that string. `grep 'tickets  \+db'` over `apps/cli/unit`, `apps/cli/integration` and `packages/setup/unit` finds nothing.
- `first-project.ts` also runs for `init`, which is intended: `init`'s own ticket is blocked on this one.

### 4. The two refusals (`add.ts:499`, `:544`): the mark belongs to the stream that prints it

Only these two lines, as the ticket's Fix row says.

- **Why not the other `world.error` refusals:** most of them come from `chooseFirstProjectEffect` and the setup package, which `init` shares. At least one string in `packages/setup/src/project-list.ts` already contains `✗` or `paint.fail`, so adding a mark everywhere could print `✗ ✗`.

The non-obvious part is **which ink draws the `✗`**. `world.error` goes to one of two places (`add.ts:713-715`):

- **Wizard frame open:** `liveFrame.refuse` writes to **stdout** and paints the whole line with `paint.fail` (`prompt.ts:190-198`).
- **Frame closed:** `console.error` writes to **stderr**.

So `symbol.fail()` (stdout's `coloured()`, `output.ts:64`) at the call site is wrong in both cases:

- **Frame open:** `inkOn` closes every span with a full reset, `\e[0m` (`colour.ts:71`), so the rest of the line after the `✗` would lose `refuse`'s red.
- **Frame closed:** `lingtai add … 2>log` from a terminal would write escape codes into the log. That breaks the ticket's plain-mode edge (*"a pipe"*), and `output.ts:68` says stderr's own palette is `paintOn(process.stderr)`.

**Shape:**

- Add an optional `fail?: (line: string) => void` to `AddWorld` (`add.ts:84-88`).
- **Live version:** `if (!liveFrame.refuse(`✗ ${line}`)) console.error(`${paintOn(process.stderr).fail('✗')} ${line}`)`. Inside the frame the `✗` is plain text, because `refuse` paints it.
- At `:499` and `:544`, call `(world.fail ?? ((l) => world.error(`✗ ${l}`)))(…)`. The fallback keeps the existing fake worlds in the unit tests compiling, and they then see a plain `✗`.
- Exit codes stay as they are (`return { exit: 1 }` at `:500` and `:545`).
- The frame-open path writes to stdout, as every refusal there does today. That is not a change.

### Tests (unit only)

1. **Plain mode** (the ticket's *Done when*): in `unit/setup-card.test.ts`, render one card with runtimes covering all three marks and at least one row with notes.
   - Render it under `vi.stubEnv('FORCE_COLOR', '1')` and again under `vi.stubEnv('NO_COLOR', '1')`. `coloured()` reads the environment on every call (`colour.ts:57-66`), so stubbing works.
   - Assert the `NO_COLOR` output contains no `\x1b` and equals `stripColour` of the coloured output.
   - Pin the agents row (`… did not start`) and a note line sitting at the value column.
2. **The two refusals:** in `unit/add.test.ts`, add a fake world that records `error` and drive the `:499` and `:544` paths. Assert the line starts with `✗ ` and that the exit code is 1.

Nothing here reads the log or needs `pnpm test:integration`. These are pure renderers on fixed input, and the claims above stand on `pnpm typecheck` and `HOME=/nonexistent pnpm test`.
