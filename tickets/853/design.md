# Design note: #853, the *pass* strings under `apps/*/src`

## Shape

Make one hand commit, or one per app. Keep `doc/cli.json` and `doc/cli.md` in the same commit as the `apps/cli` strings that produce them. Nothing is renamed, so there is no scripted commit and no `.git-blame-ignore-revs` line. The work is the same as in #852 (`tickets/852/design.md`): read each *pass*, decide which of three things it means, and use that note's grep, filtered to drop comments (`… | grep -vE '^[^:]+:[0-9]+:\s*(\*|//|/\*)'`). With that filter and the verdicts removed, `apps/cli/src`, `apps/board/src` and `apps/release/src` give 163 lines. Some of those are keys or the verb, and you keep them.

Comments are out of scope. `service.ts:565`'s *"the mechanism that waits for a pass"* stays.

## Attempt or turn: the CLI cases that are not obvious

The CLI is the one app that talks about the daemon's loop, so *turn* shows up here and almost nowhere on the board or the site. Decide by what the sentence is about:

- **Turn.** A ticket being picked off the queue, or something asked again on every loop:
  - `commands.ts:157`, `--unheld … so the next pass may take it`, becomes *the next turn may take it*. A turn claims a ticket. It is not an attempt until it has been claimed.
  - `subscribers.ts:286`, *"asked again each pass"*, becomes *each turn*. `subscribers.ts:317` and `daemon.ts:519` say that check runs before every loop.
- **Attempt.** Everything that has a branch, rounds, a merge or a drain:
  - `commands.ts:81`/`:487`, *"where a pass lands, or hold every pass"*;
  - `:46`'s *"fix rounds a pass may buy"*;
  - `:226`, *"waits for a pass"*, which is the drain from 0030, the attempt in flight;
  - `:326`, *"the next pass cuts a fresh branch"*.
- **`setup-card.ts:190`**, the group title `'each pass'`. The rows under it are writer, reviewer, checks and trial, which is what one attempt runs, so it becomes `'each attempt'`. #852's note left its two pins to this ticket: `apps/cli/unit/init.test.ts:301` and `apps/cli/unit/setup-card.test.ts:181`.

## The help text is wrapped by hand

The help strings in `commands.ts` are one literal per line, padded so they line up (`commands.ts:81`, `'      where a pass lands, …'`). *attempt* is three characters longer than *pass*. No test checks line width (nothing in `apps/cli/unit` asserts on it), so a reworded line that runs long will pass the gate and look wrong in a terminal.

- Re-wrap by hand so that no help line gets longer than the longest line already in that command's block.
- Keep the flag column aligned.
- Then run `pnpm docs:cli` (`package.json:24`, `node scripts/cli-doc.ts`). The test at `cli-doc.test.ts:24-30` compares both files byte for byte, so never hand-edit either one.

## The board

- **`outgoing.tsx:126` and `:141`.** *next pass from base* becomes *next attempt from base*. The refusal three lines below already says *"The next attempt’s prompt cannot be shown"* (`:131`), so the box ends up saying the same word as its own error.
- **`resolution-copy.ts:9`.** Only the `consequence` changes: *"Continue this attempt from its recorded commit."* **Leave every `title` as it is.** `apps/site/unit/docs.test.ts:252-257` reads this file and asserts `title: '${label}'` for each label `concepts.md` quotes. Renaming a title would break the site's docs test, and `concepts.md` is out of scope (`doc/`).
- **The snapshot.** `task-page.test.tsx.snap:11-12` is the only snapshot under `apps/`. Run `vitest -u` on that one file, and check that the diff changes those two strings and nothing else.

## The site

- **`docs.ts:184-193`.** Leave the whole entry untouched, both notes included (`:187` *"One pass from claim to end"* and `:192` *"The pass page, in Chinese"*), not only the label lines the ticket names. All of it describes the drawing that #854 renames, and rewording half the entry now would leave it out of step with its own file name.
- **Chinese.** That leaves no Chinese string in this diff. `docs.ts:191` is the only CJK *pass* anywhere under `apps/*/src`, so 尝试 first appears in #854.
- **`books-section.tsx:106`.** The label `'Passes'` becomes `'Attempts'`. `r.passes` is a key and stays (`lib/books.ts:38`, `:125`). Change the pin at `books-section.test.tsx:53` to `'Attempts 2'`.
- **`snapshot-board.tsx:188` (`'a-pass'`)** and every `var(--pass)` are colour classes. Keep them.

## Negative pins

The rule in #852's note applies here too. A `not.toContain('…pass…')` on a string this ticket changes goes vacuous: it stays green and checks nothing. List them with:

    grep -rn "not.toContain(.*[Pp]ass\b" apps/*/unit

Move each one you find to the new word.

## Checks

These all reach every pin named above:

- `pnpm typecheck`
- `pnpm lint`
- `pnpm fmt:check`
- `HOME=/nonexistent pnpm test`

`apps/release/integration/build.test.ts` builds the site with Next. It is integration and cannot run here. Nothing in this change touches imports, so it adds no risk there.
