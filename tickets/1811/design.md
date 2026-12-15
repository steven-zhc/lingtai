# #1811 — the shape

**Where it goes:** only `makeWhoWrote` in `packages/conductor/src/keep-port.ts:146-157` and its tests in `packages/conductor/unit/keep-port.test.ts:96-136`. Nothing else changes:

- The return type stays as it is: the four tags `nobody | ours | a-person | unreadable` in `packages/actions/src/acceptance-action.ts:67-71`.
- The three callers in `acceptance-action.ts` stay as they are.
- The one place it is built stays as it is: `conduct.ts:5064`, `makeWhoWrote(gitAskedEffect, String(options.issue))`.
- `isAcceptanceSubject` (`keep-port.ts:132-136`) stays as it is. Its comment, *"One predicate, so `makeWhoWrote` and `changedFilesBesidesOurs` cannot disagree about it"*, is why the walk must call it rather than match on its own.

## The sequence: three git calls, not four

Today the code asks `ls-tree --name-only HEAD -- path` (`:148`), then `log -1 --format=%s -- path` (`:151`).

**Decision: replace the first call with `ls-tree HEAD -- path`, without `--name-only`.** Its output answers whether the path is in `HEAD`, as the empty check at `:149` does today, and also gives `HEAD`'s blob id. The ticket's extra call is then only the second `ls-tree`, and the cost stays what the ticket's Edges priced.

1. `ls-tree HEAD -- path`
   - Fails → `unreadable`.
   - Empty → `nobody`.
   - Otherwise take the blob id from the line `<mode> SP blob SP <oid> TAB <path>`.
2. `log --format=%H%x00%s -- path`
   - Fails → `unreadable`.
   - Empty → `nobody`. This keeps the existing *"nobody where the path has no history"* test (`keep-port.test.ts:104-106`).
   - Walk the lines newest first. Split each line on the first `\0` and take the first sha whose subject passes `isAcceptanceSubject(subject, issue)`. Trim the subject the way `:153` trims today: the `ours` test at `:119-121` feeds a trailing `\n`.
   - No line passes → the subject rule as today: `isAcceptanceSubject` on the first line's subject. That can only answer `a-person`, because no line passed, so write it as that and say why in a comment.
3. `ls-tree <sha> -- path`
   - Fails → `unreadable`.
   - Same blob id as step 1 → `ours`.
   - Different, or empty (that commit's tree lacks the path) → `a-person`.

**Compare the oid field, not the whole line.** A mode change alone (`100644` → `100755`) is not a change to the cases, and the ticket's Want is about content.

## Walking the log, not `-1`

Do not add `--first-parent` or any other history flag. The ticket's Edges say the reference is *"the last acceptance-subject commit reachable from `HEAD`"*. Plain `git log -- path` follows the parent that left the file unchanged across a merge, which is what a base merge needs. The trade-off: a person who reverts to the text of an older Lingtai commit, not the latest one, reads as `a-person`. That is what the ticket's `, round N` rule asks for.

Reading the whole log for one path costs one process. `whoWrote` runs at most twice per cases action (ticket Edges), so there is no need to page it.

## Rewriting the tests

**The existing fake cannot express this ticket.** `fakeGit` in `keep-port.test.ts:23-30` answers by `args[0]` alone. Both `ls-tree` calls would get the same answer, so the blobs always match, and a test of "different blob" cannot be written with it. For the `makeWhoWrote` describe block, write a fake keyed on the tree-ish: `args[1]`, which is `HEAD` or the sha. Leave the shared `fakeGit` alone, because the `makeKeep` tests above use it.

Rewrite the existing tests at `:104-128`. Feed them `%H\0%s` lines; their subject-only `log` answers no longer parse. Each keeps what it claims:

- `nobody` where `HEAD` lacks the path;
- `unreadable` on a failure from each of the three calls (today only two are tested);
- a person on another ticket's subject (`#59`).

New cases, matching the Done-when items:

- **Drop and restore, from #1809:** log lines, newest first:
  - `aed…\0test(acceptance): restore #58's cases, which …`
  - `248…\0test(acceptance): drop the browser cases …`
  - `647…\0test(acceptance): the cases for #58`

  `HEAD` and `647` have the same blob → `ours`.
- **Implementer subject with changed content:** the same log, but `HEAD`'s blob differs from `647`'s → `a-person`.
- **A person's edit after Lingtai's commit** → `a-person`.
- **A person's revert of a round edit:** newest first, a person's commit, then `…the cases for #58, round 2` (blob B), then `…the cases for #58` (blob A). `HEAD` is A → `a-person`, because the reference is the round commit.
- **The argv test** (`:129-135`) is rewritten to the three calls in order:
  - `['ls-tree', 'HEAD', '--', PATH]`
  - `['log', '--format=%H%x00%s', '--', PATH]`
  - `['ls-tree', <sha>, '--', PATH]`

  Make sure the fake returns a passing subject, or the third call never happens.

Rewrite the doc comment at `:139-142`. It says *"the last commit that touched it, by its subject"*, which stops being true. Say instead: the content at `HEAD` against Lingtai's last cases commit, and the subject rule only where there is no such commit.

## What checks it

The unit tests above are the only check, because the fake answers what real git would. No integration test exercises `makeWhoWrote` against real git: `step-matrix.test.ts:234` and `acceptance-action.test.ts:107,524,678` inject a fake `whoWrote`. Nothing therefore needs `pnpm test:integration`, which takes 803 seconds and is out of reach in a pass.

Whether the #1809 fix holds in a real attempt is for the log to show. On the next attempt where an implementer commit touches the cases, look at the acceptance action's outcome after a red `verify:`. It should be a cases agent dispatched, not the `keptAsItIs()` / *"a person wrote them"* branch at `acceptance-action.ts:544-555`.

No accepted ADR is contradicted. #1714's rule that a person's cases stand is kept as it is. Only what counts as "a person's" is narrowed.
