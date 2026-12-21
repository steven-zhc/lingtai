Shape for #1897: a rewrite of one section and a redraw of one diagram, kept within the word budget, with *Check again* described as narrowly as the code supports

**Where it goes.** Replace `## CI waits` and `## Check again` (`doc/team.md:44-65`) with one section. No other page links to either heading: a search of the `.md`, `.ts` and `.tsx` files for `team.md#`, `#check-again` and `#ci-waits` finds nothing outside the ADRs. So the new heading is free to choose, for example `## When CI is red`. Keep the opening paragraph of *CI waits* (draft PR, no workflow means no CI step, `pr.ci.required` only narrows, green tops up the summary and marks it ready). The red branch follows it as one paragraph, then the *Check again* paragraph and the `lingtai pr retry` block. Say "at most two a PR" once, as a limit and not as a numbered sequence.

**Word budget: the alt text counts.** `proseOf` (`apps/site/unit/docs.test.ts:125-130`) strips only code fences and `<!-- -->` comments. The `![…](img/pr-flow.svg)` alt text at `:42` is about 70 words of the 759. The page has roughly 40 words of headroom, and the merge drops one heading and the *never reruns* sentences. Cut the alt text to the flow's beats and spend the words in the section. Do not add a test for the new wording: the chapter-4 test (`docs.test.ts:162-171`) checks the word count and the `team-flow.svg` link, and a sentence-level assertion would go red on every later copy edit.

**What *Check again* still does, from the code and not the ticket's item 5.** It never re-runs anything:
- The re-run is once per head and is recorded *"refused or not, so a sweep never re-runs (or retries a refused re-run) on the same head"* (`packages/conductor/src/pr.ts:1005-1006`).
- The failure is read once per head (`pr.ts:1021`, gated on `failureRead.headSha`).
- `serveRetry` *"pushes nothing"* (`pr.ts:1373-1374`).

So *Check again* reads the checks on the same head again and walks back into `openPrFix`, nothing more. The page gives it two cases:

1. **Opening the pr-fix failed.** A failed look or create *"still waits on `ci-red`, with the failure in the detail … *Check again* (`lingtai pr retry`) walks `ci` again and lands here"* (`pr.ts:1043-1047`, `5801fc1cd`). Here *Check again* alone is the fix.
2. **Lingtai has stopped and the PR waits on you.** That is a third red after two pr-fixes (`prFixLimitSentence`, `packages/domain/src/pr-fix.ts:156-157`), a re-run that was refused (the detail's *"not re-run: …"*, `pr.ts:1037-1038`), or a failure that could not be read. If you judge it flaky, re-run the job on GitHub yourself, then choose *Check again*. Otherwise open a pr-fix from the PR's page.

Do not write that *Check again* re-reads a log that could not be read. On the same head the read is not repeated. `openPrFix` names *"a log that could not be read"* as a reason, not a retry (`pr.ts:775-777`), so a second *Check again* gets the same answer. The ticket's item 5 claims more than this. If the implementer doubts it, the log settles it: the PR's stream should have one `PrCiFailureRead` per `headSha` across a `PrRetryRequested`-style retry (whatever the pending `retry` records, `pr.ts:1384`), and one `PrCiRerun` per head, with `refused` set when the re-run was refused.

**Credentials sentence.** Under the App, re-running and reading logs needs `Actions: write`. This is `REQUIRED_PERMISSIONS` in `packages/github/src/app.ts:552`, and `lingtai add` refuses an installation that lacks it, by name (`packages/conductor/src/onboard.ts:220-226`). Under `gh`, the `repo` scope already allows it (0131 §6.5). One sentence is enough. How to approve it on an existing 0.16 installation is #1900's page, so don't write it here.

**The diagram.** `doc/img/pr-flow.svg` is hand-written. No script in the repo names it, unlike `team-flow` and `the-pass`. Edit it directly:
- **The red frame.** Rewrite the inner rows of `checks failed` (`pr-flow.svg:18-19`, rows at `:42-45`). Today they are two person arrows (`mp`) from You. Make them Lingtai's own arrows (`m`):
  - Lingtai → GitHub: *re-run the failed jobs once*
  - GitHub → Lingtai: *green: flaky, the PR goes on*
  - a Lingtai self-loop (the `M… h34v18h-31` shape at `:38`/`:62`): *still red: read why*
  - Lingtai → GitHub: *open a pr-fix with the failure (at most two)*
  - one dashed `mp` row Lingtai → You: *then it waits on you*, with a second line *re-run first, then Check again* (Check again re-runs nothing and does not lift the limit of two)
- **The rest of the drawing.** The frame grows by about two rows (42px a row). Shift every `y` below it, both frames and the four lifelines `:22-25`, by that amount, and raise `viewBox` height (now `822`) to match.
- **The description.** Keep `<desc>` word-for-word the same as the markdown alt text, as it is today. They are one sentence in two places.
- **Leave alone:** `team-flow.svg`, `pr-flow-zh.svg` and the Chinese page.

**Checks.** `pnpm fmt:check`, `pnpm lint` (it scans `doc/`), `pnpm typecheck` and `pnpm test`. The word bounds are in `docs.test.ts:162-171`, which is in the unit half. Nothing here needs `pnpm test:integration`.

**ADR.** This agrees with 0131 §6 as revised and contradicts no accepted ADR. No ADR file changes.
