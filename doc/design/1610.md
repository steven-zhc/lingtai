## Design note: #1610 — the failure read under each failing check

The whole change lives in the board. It adds a fold in `apps/board/src/lib/pr-page.ts`, draws the result in `apps/board/src/app/pr-detail.tsx`, adds a few lines to `globals.css`, and adds tests. Nothing in `packages/` changes: #1634 already provides the event and the state.

### What is already true

- **The event and the state.** `PrState.failureRead: PayloadOf<'PrCiFailureRead'> | null` (`packages/domain/src/pr.ts:93`) is set by the `PrCiFailureRead` case (`pr.ts:420-422`). A head move keeps it only for the same head: `failureRead: state.failureRead?.headSha === d.headSha ? state.failureRead : null` (`pr.ts:344`).
- **Each row carries one of two shapes.** The event's own schema (`packages/domain/src/events.ts:2730-2756`) says *"A check is either read (`failure`: …) or unread, with the reason as a value (`unread`): never an absent row and never an empty `failure`"*. `failure.step` and `failure.command` are `nullable()`. `excerpt` and `unread` are `min(1)`.
- **The read is written before the red, with the same checks.** In `packages/conductor/src/pr.ts:725-741` the comment says *"Once per head, **before the red is recorded and the wait answers**"*. `recordPrCiFailureRead({ headSha: target, checks: rows })` is called and then `recordPrChecked({ headSha: target, verdict: 'red', checks: checkRows(checks, …) })`. Both are built from the same `checks` array in the same pass, so a row's `name` and `url` match exactly between the two events.

### The fold: in `checkRows`, not after it

`checkRows` (`pr-page.ts:766-772`) turns `c.url === ''` into `null`. Do the matching inside `checkRows`, on the raw `c.name` and `c.url`, before that conversion. If you match on `PageCheck.url`, every check with an empty URL will fail to match.

Give `checkRows` the read only when its head matches:

```
pr.failureRead !== null && pr.checks !== null && pr.failureRead.headSha === pr.checks.headSha
```

Otherwise pass `null` and every row stays as it is today.

**The decision the ticket does not spell out: attach a read only to a row whose `failing` is true.** Matching by name and URL is not enough on its own. A head can be read red and then turn green with no new commit, for example when someone re-runs the check by hand on GitHub. In that case the log has a `PrChecked` with `verdict: 'green'` and the same `headSha`, appended after the `PrCiFailureRead`. Nothing clears the read in that case: only a head move does (`pr.ts:344`). Without the `failing` gate, a green row would show an old failure under it.

The automatic re-run path cannot cause this, because it returns `'again'` before any read happens (`conductor/src/pr.ts:715-720`). Name that sequence of events in the unit test rather than relying on the reasoning.

If two read rows share the same name and URL, use the first one.

For `PageCheck`, add `readonly failure?: CiFailure` and `readonly unread?: string`. Take the type from `PayloadOf<'PrCiFailureRead'>` or from `CiFailure` (`packages/domain/src/pr-checks.ts:38-44`), and import it as a type only. Leave both fields absent rather than `null`, so that a page with no read gives exactly today's object. Existing `toEqual`s on `checks`, such as `pr-page.test.tsx:291`, then stay green without edits.

This keeps the module's own promise: *"**Nothing here asks the log or the code host**"* (`pr-page.ts:5`).

### Drawing it

The CI section is in the side column (`prp-side`, `pr-detail.tsx:326`), so the excerpt sits in the narrow `minmax(0, 1fr)` track (`globals.css:3318-3319`).

- **The failure.** Under the row's existing content, add a block that contains:
  - the step and command, shown as `step · command`, in mono. Either value may be null; leave out whichever is null.
  - the annotations, one per line, as `path:line message`.
  - the excerpt, in a `<pre>`.
- **The excerpt's width.** Give the `pre` `overflow-x: auto; max-width: 100%`, and give the `li` `min-width: 0`. The comment at `globals.css:1288-1296` explains why both are needed: *"an `auto` column track takes its minimum from its content, so the track was sized to the longest line in the quote before the `pre` was ever given a width to overflow"*. A `max-height` with vertical scroll is fine too, since the excerpt can be up to 4 000 characters.
- **Colour.** `.prp-checks li.failing { color: var(--fail) }` (`globals.css:3381`) would turn the whole excerpt red. Reset the block to ink, and keep `--fail` for the row's name and result only. The style document allows that: *failed* is `--fail` (`doc/design/the-board-style.md:52`), not everything under it.
- **Unread.** Show `not read: <reason>` in `--muted` after the ↗ link, or after the result when `url` is null. Keep the row's `failing` class and result word as they are, so an unread row still reads as failed.
- **Escaping.** Every value is a React text child. No `dangerouslySetInnerHTML` anywhere.
- **The row key.** The row key stays `c.name` (`pr-detail.tsx:384`). That is a pre-existing problem and out of scope here.

### Tests (all in the unit half; nothing here needs `test:integration`)

- **`apps/board/unit/pr-page.test.tsx`.** Fold `PrChecked` red, with one failing row whose `url` is `''` and one with a URL, plus a `PrCiFailureRead` for the same head. Assert that one row has `failure` and the other has `unread`. Then cover:
  - a read for another head: neither field appears;
  - a later `PrChecked` green on the same head: neither field appears (the `failing` gate);
  - a passing row: never gets either field.
- **The render test.** Render `PrDetail` with a hand-built view, the way the existing render tests do. Assert:
  - the excerpt is inside a `pre` under its `li`;
  - the reason is inside the unread row;
  - a `<b>` in the excerpt comes out as `&lt;b&gt;`.
- **No new request.** `apps/board/unit/pr-detail-page.test.tsx:229-248` already pins `m.hostPull` to one call per render. Add a case whose mocked view carries `failure` and `unread` rows and still expects `toHaveBeenCalledTimes(1)`. The view itself is pure, so this test plus the module's lack of IO is the whole claim.
- **What only a person can check.** The `Next` build (`apps/release/integration/build.test.ts`) and the look of the page are the parts no unit test sees. If `pr-page.ts` gains a non-type import from `@lingtai/domain`, a server-only module could reach the client graph. Keep that import type-only.
