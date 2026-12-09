# Design: #592: bring 0118's conflict prose in line with the code

## Most of this already landed: start from `ed0281a6`

`ed0281a6` (the commit for #591 that removed `ContinueConflict`) already edited `doc/decisions/0118-a-hold-explains-itself.md`. The `Resolution` union, the `TriageAdvice` union, the `MergeConflict` row of the table, the unpushed-work bullet, the `recommendedResolution` bullet and §8's main bullet all say the grant now. `ContinueConflict` appears nowhere in 0118. Run `git show ed0281a6 -- doc/` before you start so you do not redo it. The glossary and `doc/reference.md` were fixed in the same commit.

This ticket is therefore a sweep for the sentences that commit missed. They still say a person *confirms* a conflict, or they leave the conflict out of the grant's criterion. Each one is listed below with the code that disagrees with it.

## What is still wrong in 0118

1. **`:203-205`, the paragraph after the `TriageStatus` block**: *"it never supplies an `onSha` or a conflict's base and head, because a person confirms the exact branch state shown."* The base and the head were `ContinueConflict`'s fields. No `Resolution` carries them now: `GrantFixRound` is `{ onSha, ref }`, at `:231`. Drop *"or a conflict's base and head"*. Keep the `onSha` claim.

2. **`:287-301`, the `GrantFixRound` criterion bullet.** It lists findings, a disagreeing fixer, red build or verification, and a check refusal. It then says *"A reason with no criterion is never offered it."* A conflict is missing from that list, yet the table at `:267` offers `GrantFixRound` on `MergeConflict`. The code gives it a criterion unconditionally, at `packages/domain/src/wait.ts:357-361`:
   > `// A conflict always has a criterion: merge the base, resolve, commit.`

   Add a merge conflict to the "offered for" sentence, and add to the `grantCriterion` enumeration that `MergeConflict` always has one. Its brief is `step: 'merge'` with the paths as detail. Also check that sentence's *"with work preserved on a recorded remote ref"* still holds for the conflict case. The unpushed rule at `:276` drops it the same way for every variant, so it should.

3. **`:308-311`, the no-`Approve` bullet**: *"a conflict needs a confirmed behavior and another build and review."* Change it to say a conflict needs resolving, and then another build and review. Drop the word *confirmed*.

4. **§8's second bullet, `:527-533`**: *"…triage presents the hunks, its proposed behavioral resolution and a question for each hunk … The page lists every hunk with its status and opens only the ones that need the person."* Triage does still list the hunks, and the page does still draw them:
   - the triage prompt is at `packages/conductor/src/triage.ts:118-126` and `:264`;
   - the board groups them as Mechanical and Divergent, with each Divergent hunk's question, at `apps/board/src/app/standing.tsx:164-208`.

   **Keep that, but make it advice**, because nothing a person picks there reaches the grant. The conflict brief is built from the base and the paths alone (`conflictHalf(base, paths)`, `packages/conductor/src/fix.ts:641`). The picks feed the triage draft (`apps/board/src/app/triage-picks.tsx:155-170`). That draft is used by `EditBodyAndRequeue`, which the table does not offer on a conflict. Rewrite the bullet to say:
   - triage lists the hunks and the questions for a person to read;
   - the page also shows the wait's paths and GitHub's compare view (`ConflictEvidence`, `standing.tsx:425-462`). If no compare URL is known, the page shows the two shas instead;
   - the answer is the grant, whose brief tells the agent to stop and ask. The stop-and-ask is `STOP_AND_ASK` in the brief at `fix.ts:677`.

   Do not repeat the compare-link sentence that `ed0281a6` already put in the third bullet (`:540-541`). Move it into this bullet or leave it there, but say it once.

5. **§8's last bullet, past 20 hunks (`:545-547`): keep it.** The grant ticket did not remove it:
   - `MERGE_HUNKS_ONE_BY_ONE = 20` is still at `packages/domain/src/triage.ts:26`;
   - `wait.ts:656-664` still enforces it;
   - the board still prints *"start over from the new base"* (`standing.tsx:205-206`).

   Tidy only its last sentence. *"there is no per-hunk confirmation to supply"* explains the rule by contrast with the old design, and an ADR states the current decision with no history. End it at *"The answer is the same `GrantFixRound`."*, or say what the grant brief carries.

Keep these as they are, because the ticket and the code agree with them:
- §8's first bullet: the wait records only the paths and the two shas, and triage reads both sides from the mirror.
- The `RootCause.ConflictingHunks` line at `:186`.
- *"inside the conflict hunk they are about"* at `:396`. That describes where triage's questions live, and they still live there.

After the edits, check with `grep -n -i "confirm" doc/decisions/0118-a-hold-explains-itself.md`. Every hit left should be about something other than a conflict. One that is not about a conflict is `:373`'s *"could not be confirmed dead"*.

## The guides #564 names

#564 says only *"the pass/operating guides"*. Operator-facing prose was searched for `ContinueConflict`, `confirm`, `merge conflict`, `MergeConflict` and `GrantFixRound`. The only conflict-related passage is `scripts/the-pass.py`'s `choice_p` (`:249-259`, with its Chinese counterpart near `:402-435`).

That paragraph says *Continue fixing current work* is offered *"when there is a fixable refusal and the saved branch is still at its recorded commit."* A conflict is offered the same move, so the paragraph is not wrong. It just does not name the conflict. Add one clause, in both languages, saying that a merge conflict is answered this way: the round merges the new base in and resolves it, and the agent asks if the two sides contradict.

`doc/the-pass.html` and `doc/the-pass.zh.html` are generated from that script, so regenerate them. Do not hand-edit them. Check the header of `scripts/the-pass.py` for how it is invoked.

`doc/operating.md:1441` mentions *"an integration that conflicted"* under `requeue`. That is still true, so leave it. Nothing in `doc/guide.md`, `doc/tutorial.md` or `doc/github.md` describes conflict resolution.

Do not touch these:
- `tickets/558/design.md` and `tickets/579/design.md`. They are per-ticket design notes for code that has since changed, not guides.
- `doc/reference.md:164`'s upcaster row. It names `ContinueConflict` on purpose, as history the upcaster has to read.

The ticket's *nowhere in 0118* is scoped to 0118.

## Checks

The change is docs only, plus a Python string that regenerates HTML:
- `pnpm lint` (`oxlint --deny-warnings`, `package.json:17`) is what the ticket says scans `doc/`. Run it.
- `pnpm fmt:check` covers only `packages/**` and `apps/**` `.ts` and `.tsx` (`package.json:16`). It will be green whatever you write, but run it because the build step does.
- No test reads 0118's prose. `pnpm test` is unaffected, but it is cheap and it is what `build` runs.

Commit as `docs(0118): …`, stating what is now true. Do not write *closes* next to #564: this ticket takes only its conflict half, and #564 stays open for the split half.
