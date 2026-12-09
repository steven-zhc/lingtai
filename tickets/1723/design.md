SHAs survive the trip to `main`: the #1715 rename commit `dd5c449d2` sits in `.git-blame-ignore-revs` and is an ancestor of `main`. I have enough for the note.

## The shape of #1723

### Commit 1: renames only

- **Build the move list when you commit, not from the ticket's count.** Use `ls doc/design | grep -E '^[0-9]+\.md$'`. This worktree holds 1258 such files, not 1254, because `steven-zhc/studio` is ahead of the `main` the ticket counted. `1.0.md` does not match and stays where it is. `doc/design/zh/` is not touched, because the pattern only matches the top level. Make each `tickets/<n>/` and then `git mv`. `e2e/cases/` is gone after the five moves, since git keeps no empty directories.
- **This ticket's own note.** Before the move, check whether this attempt's note sits at `doc/design/<n>.md` or at `tickets/1723/design.md`. The conducting recipe could not be read from here, so I can't tell which.
  - If it is at `doc/design/<n>.md`, leave it out of both commits. A fix round reruns `implement`, and `file-brief` reads the recorded design locator again at its start: `const answer = yield* deps.read({ path: design.locator })` (`packages/actions/src/file-brief-action.ts:171`). A missing file there is `did-not-finish` with *"the design was not read back from …"* (`:172-176`). Moving the note would stop this ticket's own fix round.
  - That leaves one straggler. The ticket's *Attempts in flight* edge already allows it ("move any such straggler in the same way afterwards"). Say so in the PR body.
  - What settles where the note landed is the `locator` on the `design` step's keep result in this attempt's events.
- Changes come from `git mv` only, so content is unchanged and `git show --stat -M` shows only renames.

### Commit 2: hand edits

This commit has four parts, and the ticket's grep only sees the first.

1. **Inbound paths.** Rewrite the lines the grep finds outside the two kept directories:
   - code comments, e.g. `apps/cli/src/agents.ts:144`, `packages/setup/src/project-list.ts:2`, `packages/recipe/src/write.ts:96`;
   - `doc/operating.md:1308`, `doc/reference.md:1627`, `doc/plugins/judge.md:36`, `doc/zh/plugins/judge.md:22`, `doc/milestone/later/acp-beyond-implement.md:66`;
   - `doc/decisions/0118/Hold.dc.html:377`;
   - 122 non-numeric files under `doc/design/` that cite notes.

   A citation like `doc/design/<n>.md §1` becomes `tickets/<n>/design.md §1`. A markdown link is recomputed relative to its own file, e.g. `../design/<n>.md` from `doc/plugins/` becomes `../../tickets/<n>/design.md`.

2. **Outbound relative links inside the moved notes.** The ticket's grep cannot see these. 143 notes carry relative links, and every one changes depth when the note moves:
   - 81 point at a sibling note, e.g. `[1502.md](1502.md)` in `1014.md:3`, which must become `../1502/design.md`;
   - others go to `../decisions/…`, `../README.md`, `../reference.md`, or a sibling non-note like `task-page-panels.html` (`1516.md`), which becomes `../../doc/design/task-page-panels.html`.

   **Rule:** rewrite a link only if it resolved from the note's old location, and point it at the same target from the new one. Leave a link that was already dead exactly as it is. Examples: `img/sandbox.svg` (`1187.md`; there is no `doc/design/img/`), `doc/decisions-archive/…` written repo-relative (`373.md`), and regex text the scan mistakes for links (`1001.md`'s `?!\w*With$`). Fixing old dead links is not this ticket's job. Use a throwaway script and don't commit it. It should resolve every link before and after, and report zero links that resolved before and don't now, across all tracked `.md` and `.html`.

3. **Test fixtures that match the grep.** Follow #1722's precedent in `959877b92` (*"test: no old cases path literal under packages or apps"*).
   - A fixture that stands for "a ticket's note or cases" becomes `tickets/<n>/design.md` or `tickets/<n>/cases.md`. Examples: `packages/conductor/unit/pr-summary.test.ts:275`, `packages/domain/unit/pr-description-acceptance.test.ts:29`, `packages/conductor/unit/verify-flaky-port.test.ts:8`, `packages/conductor/unit/keep-port.test.ts:25`, `packages/recipe/unit/plugin.test.ts:1163`.
   - A fixture whose point is "a path recorded before the folder" becomes `old/…`, as #1722 did, rather than keeping the literal. Check each in context, e.g. `packages/actions/unit/file-action.test.ts:241` and `packages/actions/unit/file-brief-action.test.ts:352-365`.
   - `packages/domain/unit/implement-outcome-cases.test.ts:13` tests that `70.md` is *not* `7.md`. Keep that near-miss under the new layout (`tickets/70/cases.md` against `tickets/7/cases.md`).
   - Fixtures are not recorded events, so the *Recorded events* edge doesn't protect them.

   `doc/plugins/file-brief.md:84` and its `zh` twin show a `file: doc/design/<n>.md` recipe line. Change only the path. Rewriting the retired `file:` example belongs to #1722's docs, not here.

4. **`.git-blame-ignore-revs`.** Add commit 1's full SHA with a `#1723 … (scripted)` comment, as `dd5c449d2` (#1715) has. It has to go in commit 2, because commit 1 can't contain its own SHA. The SHA survives landing: the merge lane uses `git merge --no-ff` (`packages/actions/src/merge-action.ts:47`), and `dd5c449d2` is an ancestor of `main` today.

### What does not change

- **The site needs no code change.** `doc/design/` isn't published. `unpublished()` lists it with GitHub links (`apps/site/src/lib/docs.ts:376-378`), so the moved notes simply drop off that list. A link from a published page that now climbs out of `doc/` goes to GitHub: `if (rel.startsWith('../')) return GITHUB_BLOB + …` (`docs.ts:543`). `apps/site/unit/docs.test.ts` doesn't name a numeric note.
- **Seeds.** `e2e/cases/<n>.md` names `e2e/seeds/…` only in prose. Seeds come from `verify.seeds`, which is relative to the repository (`apps/cli/src/seed-branch.ts:167`), not to the cases file, so the move doesn't affect them.
- **The kept directories.** Links from `doc/decisions-archive/` and `doc/experiments/` into `doc/design/<n>.md` become dead links. The ticket's rule keeps those directories unchanged, so this is accepted rather than an oversight. Say so in the PR body.

### Verification

- Everything is checkable in this pass: `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck`, `HOME=/nonexistent pnpm test`, the ticket's grep, and the link script from part 2.
- Nothing here needs `pnpm test:integration`. No integration file reads a note's path; `apps/release/integration/build.test.ts` builds the site, and the site needs no change.
- Run `pnpm test` across commit 1 as well. A move that leaves fixtures pointing at the old paths is still green, because fixtures don't touch the filesystem. That is what qualifies commit 1 for the ignore-revs line under CLAUDE.md's *green across it* rule.
