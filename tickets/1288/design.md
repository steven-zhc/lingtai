# #1288: design note

## The grouping goes back to #1284's, and the move comes from the same lookup

The person's answer settles it: undo #1287's grouping, then add `yourMove`. Today every site in `problemsOf` reads `answeredBy: alwaysYou(kind) ? 'you' : 'system'` (`packages/domain/src/problems.ts:211`, `:221`, `:233`). #1287 (`f93da502`) deleted the who-answered machinery. Its parent still has that machinery, and the diff is small enough to restore by hand. Read it with `git show 60daea75:packages/domain/src/problems.ts`:

- `Answers` and the `answers` map, filled in the `Answer` branch next to `splits` (the parent's `:164`, `:171`).
- `finalOf` (`:146-148`): *"The wait's deciding resolution: the last `WaitResolved` kept, else the reduce's first."*
- `answerOf` (`:150-151`).
- The three call sites, including the route's `handed` rule (`:233-234`: an escalation or `hand-to-person` with no wait is `you`).

Restore the code only. Do **not** `git revert` `f93da502`. That commit also edited `doc/design/handled-for-you.html` and the 0123 row, and those are handled below.

Then derive `yourMove` from the same `finalOf` call that decides `answeredBy`. Do not add a second lookup. `answerOf` should return both values, so the two can never disagree:

- **`answeredBy: 'system'`**: the key is absent. Write it as a conditional spread, not `yourMove: undefined`. The projector stores `JSON.stringify(problemsOf(...))` (`packages/projector/src/ticket-report.ts:386`). JSON cannot hold `undefined`, so the only way to store "absent" is to leave the key out.
- **`you`, with no deciding resolution** (an open wait, or a `handed` route with no wait): `null`.
- **`you`, final `by` is a person**: the resolution `_tag`, as a plain `string`. `Raised.Answer.resolution` is already a string (`:61`), and a tag the board does not know falls through to *you decided*.
- **`you`, final `by` is `'triage'`**: the string `'triage'`. This only happens for `asked`/`setup`, because `alwaysYou` forces them to `you` whoever answered (`:144`). Recording the triage's own tag would make the row say *→ you answered* about a question the person never saw. Lower-case `'triage'` is not a `Resolution` tag (`packages/domain/src/wait.ts:321-336`), so it cannot be mistaken for one.

Type it on `Problem` as `readonly yourMove?: string | null`. Update the `answeredBy` doc comment (`:69`) and the module header (`:11-13`, *"grouped by its kind … whoever answered it"*) back to the who-finally-answered wording. `ce2c8737` changed both to describe #1287's rule.

## 0123 is edited, not superseded

0123 is in `doc/decisions/`, so it gets edited in place (CLAUDE.md: *"A decision that changes is an edit to its topic's ADR"*). Two edits:

1. **The `problems` row** (`doc/decisions/0123-the-report-counts-what-the-log-holds.md:60`): put back the who-finally-answered text that `f93da502` replaced. That is the `-` line in that commit's diff. Add `yourMove` to it: the final resolution's tag for a `you` problem, `'triage'` where triage answered an always-you kind, `null` while open.
2. **§7's handled bullet** (`:227`): put back *"by who finally answered them"*. Add that a NEEDED YOU row reads *what went wrong → what you did*.

Also restore the Rules line in `doc/design/handled-for-you.html` that `f93da502` changed (the `-` line at `@@ -14443`). That file is the design source `handled.ts:4-5` calls frozen.

## `report().handled` gains one list, and its totals are not recomputed

Leave `Handled.kinds` and `days` as they are (`packages/conductor/src/report.ts:204-213`, `:581-597`). They already count `system`/`you` per kind off `answeredBy`, so restoring the grouping restores #1284's figures with no change here.

Add one field: `needed: { kind: string; move: string | null; count: number }[]`, built from `raised.filter(p => p.answeredBy === 'you')`.

- Key on the raw tag, not on the verb. The CLI spreads `Report` into `--json` (`:497-500`), and data belongs there, not English.
- A stored problem that has no `yourMove` key (anything saved before the rebuild) is keyed `'unknown'`, kept apart from `null`. Before the rebuild it must not read *waiting on you*.
- Order: `PROBLEM_KINDS` order, then count descending.

The unit test the ticket asks for: per kind, the sum of `needed` equals `kinds[k].you`. Assert that equality directly; it is the "totals unchanged" claim. Per the answer, the baseline for that claim is #1284's grouping, not today's.

## One copy module: `handled.ts` absorbs `handled-copy.ts`

`apps/board/src/lib/handled.ts` is the module that stays. Its header says it is the design's frozen wording (`:1-5`), and its colours obey 0123 §7: *"amber never appears on `/report`"* (`:7-10`). Delete `handled-copy.ts`. Move `handled-card.tsx` and `handled-today.ts:3,42` onto `handledRow` (`problem`→`wrong`, `action`→`did`, `hint`→`hover`).

This is a visible change on the home card, and it is meant to be. The two copies disagree today:

- `review-restarted`: *auto-restarted* vs *auto-started over*.
- `stopped`: different wording and different colour.
- `build`: `--signal` vs `--s5`.
- `too-big`: `--warn` vs `--s6`.

The ticket asks for one copy, and the frozen one wins.

Two things to handle in the move:

- **`more.hint` on the home card**: `handledRow('other')` has no `did`, so drop the arrow when `did` is absent rather than printing *→ undefined*.
- **`handled-today.test.tsx`**: it will move with the words. That is expected.

Add a `MOVES` table beside `HANDLED_ROWS`, keyed by tag, giving `{ verb, hover }`:

- The ticket's verb table, plus `'triage'` → *Lingtai answered* (hover: *Triage answered it before it reached you; it is counted here because only you are meant to answer this kind*).
- `null` → *waiting on you*.
- A `moveRow(tag)` fallback → *you decided* with no hover, for `'unknown'` and any tag not named.
- `StartNewAttempt`/`EditBodyAndStartNewAttempt` share a row, and so do `AnswerQuestions`/`AnswerQuestion`.

Because tags merge into shared verbs, the panel folds `needed` by **verb** before drawing. Two tags with one verb are one row, and its count is their sum. Re-sort after folding: count descending within a kind, *waiting on you* last whatever its count, and *you decided* just before it.

Per-kind `Approve` hovers: `conflict`, `build`, `base-moved` and `disputed` get an `approveHover` on their `HANDLED_ROWS` entry, worded in the voice of that kind's existing hover. `review-fixed` takes the ticket's sentence. Every other kind uses the generic one. **Do not touch `wrong`, `did`, `hover` or `colour` on any existing row** (*"The kind wording stays frozen"*).

## The panel

`rows('you')` (`apps/board/src/app/report/panels.tsx:581-613`) currently draws one row per kind from `handled.kinds`. For the `you` group, draw it from the folded `needed` instead: one `<tr>` per (kind, verb), `wrong → verb`, with the move's hover. Reuse the `ar`/`d` spans the system rows use (`:596-599`) so the arrow looks the same. Every row's link stays `href(kind, 'you')`; the ticket defines no move filter.

Leave the tick strip and day stacks alone. They count by group (`:560-575`), and the strip is out of scope.

In the drill-down (`:836-847`), a `you` row currently shows nothing after `wrong`. Give it ` → ${moveRow(p.yourMove ?? (p.yourMove === null ? null : 'unknown')).verb}`. The LATEST list (`:757-774`) currently says *needed you*: show the verb there too, for the same reason. Then the `'Lingtai'`/`'you'` cell at `:847` is accurate again without any change.

## Edges this note decides

- **A read that fails, two runs at once, retry, pause, restart halfway**: none apply. `problemsOf` is pure, it runs on every save of the one projection writer (CLAUDE.md, 0100 §13), and the board only reads.
- **Before the rebuild**: stored problems carry #1287's grouping and no `yourMove`. Every NEEDED YOU row reads *→ you decided* (`'unknown'`), and most person-approved problems are still under AUTO-FIXED. Both are corrected by `lingtai projection rebuild ticket_report`, which needs the daemon drained (it takes the conductor lock, per `ce2c8737`'s note in `tickets/1287/design.md`). The implementing agent cannot run it. Say in the commit body that the operator must run it after the merge and restart.
- **What settles the regrouping on the real log**: for each problem, the `WaitResolved` with that `waitId`: its `by` and `resolution._tag`. That is the event to read when checking that the 34 *AI review found problems* are `Approve` by a person (#1250, #1258, #1274).

## Tests

All of these are unit tests, and none needs `pnpm test:integration`.

**`packages/domain/unit/problems.test.ts`**: `f93da502` flipped about ten cases to `system` and deleted *"the last resolution decides"*. Restore them from `git show f93da502 -- packages/domain/unit/problems.test.ts` (the `-` lines). Then add:

- the ticket's three `yourMove` cases;
- `FixRefusal` then `Approve` gives `'Approve'`;
- an `asked` wait answered by triage gives `'triage'`.

**`packages/projector/unit/__snapshots__/ticket-report-rebuild.test.ts.snap`**: it changed in `f93da502`, so expect it to move again. Update it with `-u` and read the diff: only `answeredBy` and the new `yourMove` key should change. Do the same for `packages/projector/unit/ticket-report.test.ts`.

**`packages/conductor/unit/report.test.ts`**: add the `needed` test, including a hand-built problem with no `yourMove` key, which must land in `'unknown'`.

**`apps/board/unit/handled-panel.test.tsx`**: one test that a `you` row renders `→ you approved` and that two tags sharing a verb render as one row.

All new code is synchronous, so `effect-ratchet.baseline.json` is not touched.
