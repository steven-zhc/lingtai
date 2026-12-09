> **History.** Board addresses in this note (`/task/<id>`, `/pr/…`, `/recipe/…`, `?project=`) are the ones that existed when it was written; they no longer resolve. The current forms are in [1502.md](../1502/design.md).

Most of this is in the ticket already. These are the few points it leaves for you to work out, checked against this worktree.

**Where the moved lines are now.** #885 moved several of the `app/task/[id]/page.tsx` strings out of that file:
- *this run's own, proved by the hash it recorded*, *Not this run's recipe … the next run gets*, and *this run's* (`recipe.of === 'run'`) are at `apps/board/src/app/attempt-tab.tsx:242`, `:249` and `:328`.
- *This run predates the prompt being recorded* is at `attempt-tab.tsx:154`.
- *This id is not a work item, so there is no ticket behind it.* is at `apps/board/src/app/ticket-tab.tsx:100`.
- `standing.tsx`'s *nothing to approve — this run recorded no sha* is at `:1191` now, not `:985`.

Find the rest by their text too; most line numbers have moved.

**`git grep` will still find comments, and that is fine.** These lines are comments and stay as they are: `actions.ts:614`, `:619`, `attempt-tab.tsx:222-223`, `standing.tsx:504`, `:515`, `page.tsx:408`, `rail.tsx:168`, `board.ts:1124`, `diff.ts:21`, `progress.ts:357`, `:483`, `recipe.ts:77`, `:221`, `task.ts:281-296` and `globals.css:2388`. Check each hit by hand rather than writing a filter.

**Removing the version caption.** Removing `<p className="outver">` (`outgoing.tsx:156`) leaves the `.outver` rule at `apps/board/src/app/globals.css:1820` with nothing using it. Delete the rule and the comment above it (`:1817-1819`). That comment says *"the field a reader would check is shown"*, citing 0032 §5, which would no longer be true. Also replace the comment at `outgoing.tsx:151-155`, which makes the same claim. It should say the version is in `.outname`'s `title`, because the glossary says *"An internal version is not a caption … its version string is in its fields"* (`doc/glossary.md:64-65`).

This does not contradict an accepted ADR. 0032 §5 (`doc/decisions-archive/0032-the-page-is-organised-by-attempt.md:87-93`) requires that *"the version names the edit"* in `promptVersion`, so that the log does not lie. It does not require the version to be shown as a caption. No superseding ADR is needed.

**The test at `apps/board/unit/outgoing.test.tsx:143-148`.** Keep the test's name and its reduced render. Change two assertions:
- `'attempt 3 only'` becomes `'Attempt 3 only'`.
- The `<p class="outver">` assertion becomes a check that the head (`before`) contains `title="${VIEW.version}"` on the `outname` span.

Add `expect(html).not.toContain('class="outver"')` so the caption cannot come back without a test failing. `title` is an attribute, so `renderToStaticMarkup` escapes the version. If `VIEW.version` contains `+` or `@`, neither is escaped, so the plain string will match.

**Capital A, and only at the start of the word.** In a template, change the literal and leave the expression alone (``Send Attempt ${attempt} from base``). `outgoing.tsx:141`'s *next attempt from base* is not in the table and does not name one numbered attempt, so it stays lower case.

**Checks.** Everything here is covered by the unit tests. `pnpm test` together with `pnpm fmt:check` covers both the snapshot changes in `task-page.test.tsx` and the CSS deletion. No integration test needs to run.
