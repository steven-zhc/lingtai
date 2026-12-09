The section goes in `doc/design/the-board-style.md` between *Page titles* (which ends just before line 109) and *The bar's icons* (`## The bar's icons`, line 109). It is that one file and nothing else. `pnpm fmt:check` does not cover Markdown: its globs are `packages/**/*.ts`, `apps/**/*.ts{,x}`, `vitest.config.ts` and `doc/events.json` (`package.json:17`). So the four checks are only a witness that nothing else moved.

**What the section points to.** Link the mock as `[task-page-panels.html](../../doc/design/task-page-panels.html)`. It is in this worktree and was added in `0f39f0eea` (*docs(design): the task page's panels and the Landed row each have a mock*). Point to the sections that already carry the sizes instead of repeating them:
- The panel's border and radius are *Cards and panels*: "one radius, `--radius: 3px`" and "`1px solid var(--rule)`, never a shadow" (lines 57–60). Name the variables and say "as *Cards and panels*". Don't write `3px` again.
- A figure's name and each ticket column's head are "a section heading" (*Section headings*, line 47: "One rule for the heading over a lane, a block or a panel"). Don't write 11px, 600 or upper case again.
- The tag in *Where it is*'s heading is the state tag that *Page titles* already describes: "11px mono 600, `--radius`, coloured by state" (line 98). Say "a state tag" and stop there.

What has no home elsewhere is written out in full in this section: `--surface`, the full column width, 12px between panels, `--surface-2` for inner dividers, a `--rule` line above a closing row, and the no-empty-panel rule.

**The decision the ticket doesn't make: `--fs-lg` against *Type*.** *Type*'s table says `--fs-lg` is "a card's own large title" and `--fs-2xl` is "a large figure inside a panel" (`the-board-style.md:35`, `:37`). Read on its own, "the figure is `--fs-lg` mono" looks like it breaks the ticket's own edge ("must not contradict … *Type*"). The ticket and the mock both say `--fs-lg`: `task-page-panels.html:37` has `.fig { font:16px var(--mono); margin-top:3px; }`. Follow them and keep `--fs-lg`. Don't edit the *Type* table; widening its "for" column is a change to a section this ticket doesn't own. Instead, add one clause that places the rule inside *Type*:
- the figures panel is a row of equal small figures, not one panel's single large figure;
- `--fs-2xl` stays the size for the single large figure.

Phrase it as what the size is for, not as an exception. That keeps the reading consistent without adding a sixth row to a table the first paragraph tells people to argue in.

**Equal columns, one per figure.** The mock's grid is `repeat(4,minmax(0,1fr))` (`task-page-panels.html:31`), because the mock shows four figures. The rule is "one column per figure", not "four columns". Write the rule and leave the mock's number out.

**Voice and length.** Write 120–200 words in the present tense, using the document's habits: a bold lead sentence for the rule ("**Under the title and its facts line, every block of a task page is a panel**"), then short declarative sentences. Don't use bullets unless the neighbouring sections do; *Page titles* and *Cards and panels* are prose. Mention no ticket numbers. The neighbouring sections cite `#80`-style numbers only for why a rule exists, and the ticket says no history. "In every state" carries the cross-state point without saying how the page looked before.

**If #1515 or #1513 lands first.** Neither has landed in this worktree: `git log --grep='1515\|1513'` returns nothing. So write from the ticket's list and the mock. If either has landed by the time you work, open its diff to the task page's CSS in `apps/board/src/app/globals.css`. Where a value differs from the list, write what the code says and name the difference in the PR description. Don't touch the CSS.

Nothing on the edges list applies: no reads, processes, state or log. No ADR covers the board's style; it is a design page whose status line says "decided 2026-11-25" (`the-board-style.md:3`), so editing it in place is the right shape.
