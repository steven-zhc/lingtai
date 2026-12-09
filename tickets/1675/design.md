I've traced the full shape. The ticket predates the `#1674` merge that is now in this worktree, and that changes what is left to do in a way that isn't visible from the ticket. Writing the note.

---

# #1675 — where the change goes

## The ticket's line numbers have moved, and #1674 already did half the work

The ticket cites `conduct.ts:3857–3859` and `:6767`; `#1674` is merged in this worktree (`c8128291b`), so those are now `conduct.ts:4004–4011` (the composed sentence) and `conduct.ts:7012–7016` (the merge question). More importantly, **the text the ticket asks you to "build" is already built.** In `askTheAgent`, `conduct.ts:4004-4011` composes the unreadable reply's `raw`:

```
the "<named>" judge's answer was not readable as one cause: <unreadSentence> <both()> (<spent>):\n<shown>
```

- `<named>` is which judge; `unreadSentence` (`judge-agent.ts:507-516`) is which failure — `it was not valid JSON (<detail with position>)` / `it held more than one different cause…` / `it did not fit the answer's shape at \`<path>\`` — the three `#1674` made distinct (`judge-agent.ts:498-502`);
- `both(...)` appends both tries' *reasons* when the second ask also failed;
- `bothShown()` is the answers themselves: `first answer:` then `second answer:` where the second ask also failed, each through `shown`, which cuts at 2000 characters and says `(cut)` where it did. (Before #1675 only the second answer was shown, silently cut.)

So the "which judge / which failure / which rule / both tries / raw @ 2000" content the ticket's **Want** lists is present in `UnreadableReply.raw` once `bothShown()` carries both answers (`route.ts:51`; the reply becomes `Escalated{because: UnreadableReply}` at `routing.ts:144`). **Do not re-derive it.** #1675 is two narrow changes on top of it.

## What #1608 actually is, and what still borrows the merge question

#1608's wait sentence — *"…the judge's answer could not be read: …"* — is `reasonTextOf`'s `UnreadableReply` case (`wait-words.ts:206`), reached via `ProposedEscalated` carrying the arriving `ReviewFindings` proposal (`wait-words.ts:282-287`). It is **not** the sibling `AnswerUnreadable` tag (`wait-words.ts:454-466`), whose wording is *"the `proposed` step's own judge answer could not be read at all: …"*. The guard you add must key on `ProposedEscalated` + `because._tag === 'UnreadableReply'`.

The merge question is wrapped on at `conduct.ts:7012-7016` because `judged` is true (`conduct.ts:7001`): for this reason `stopped === null` (the router sent the pass to a person), and `onOrigin !== null` (the commit was published). The same `!held && judged && onOrigin !== null` guards the **signoff** `StepEnded` appended at `conduct.ts:7047-7071`.

**The non-obvious part: on the board the "Merge … anyway?" is not text — it is the Approve control.** The board suppresses `standing.question` whenever a diagnosis is present (`standing.tsx:1261`), so it never prints the merge sentence; the merge-anyway offer reaches it as the signoff's `requested.question` driving `awaiting_sha`/Approve (the signoff appended at `7047`, comment `7017-7045`). So removing the offer means **not appending that signoff**, not just changing a string. The literal "Merge … anyway?" text is seen only in the GitHub comment (`conduct.ts:7084`, which posts `question`) and the `log()` line (`7096`).

### Change 1 — stop borrowing the offer

Make `judged` false for the unreadable-judge-answer reason, so both `7012` (question falls to the `said_.line` else-branch) and `7047` (no signoff, no Approve control) turn off together:

```
const judged = (stopped === null || stopped.ending.ending === 'refused')
  && !(reason._tag === 'ProposedEscalated' && reason.because._tag === 'UnreadableReply')
```

This also delivers the ticket's **refused-readable-answer** edge for free: the `refused` branch of `conduct.ts:4009` (*"answered X, which a judge at findings may not answer"*) is the *same* `UnreadableReply`, so it keeps its own sentence and likewise stops borrowing the merge question — exactly what the edge asks.

Decision you must make consciously, not by accident: the sibling `AnswerUnreadable` **WaitReason tag** at `step: 'proposed' | 'merge'` (`wait-words.ts:454-466`) is a *different* mechanism (the step's own answer, no arriving proposal) and also lands `judged === true`. The ticket's evidence and `Done when` are the findings judge (`UnreadableReply`) only; scope the guard to `UnreadableReply` and leave `AnswerUnreadable` alone unless you deliberately decide it's the same bug — don't fold it in silently.

### Change 2 — the GitHub comment needs the raw as a real code block

Flipping `judged` alone gives GitHub `said_.line`, and that is the actual corruption in #1608: the `ReviewFindings` path runs the reason through `said(…, 400)` (`wait-words.ts:282-287`), which whitespace-collapses and truncates to 400 chars (`wait-words.ts:80-84`) — that is why #1608's ` ```json ` fence became one-line soup and "looked like a judgement." The raw **cannot** travel through `said_.line`.

The two surviving readers already diverge, and you should let them:

- **Board** reads `waitWords(reason)` and renders `diagnosis.raw` (= the un-collapsed `UnreadableReply.raw`) separately, in `<pre className="sraw">` via `RawEvidence`, explicitly *"Never markdown"* (`standing.tsx:2516-2528`, reached at `1692-1696`). It shows the full reason, both answers and `(cut)` once the Approve control is gone, and that control goes because `allowedResolutions` no longer offers `Approve` for a `ReviewFindings` hold whose `because` is `UnreadableReply` (`wait.ts`), not only because the signoff is not appended (without that, the card would draw *nothing to approve — this attempt recorded no commit to continue from*).
- **CLI** does **not** print the raw text, by its own design (`status.ts:361`: raw output is *kept on the log and the card rather than printed*). `status.ts:656` reduces `diagnosis.raw` to the boolean `raw`, `:934` prints the shortened `words.line` (which still names the judge and the failure kind), and `:1047` exports the boolean. Showing the judge's text there is a change to every raw diagnosis, not this ticket's; an operator who needs the answer reads the card or the GitHub comment. (`diagnosis.raw` is set from the un-collapsed `reason.because.raw` at `wait-words.ts:286`.)
- **GitHub** gets only the single `question` string. For this case, compose it from `reason.because.raw` with the raw inside a ` ``` ` fence (so GitHub renders the JSON as a code block, "never rendered as markdown"), rather than the `Merge … anyway? ${said(...,400)}` wrap. `reason.because.raw` is already fenceless and 2000-capped, so wrapping the whole block in one fence under a `${subjectOf(pass)} is waiting on you.` line is the simplest correct shape. The fence is as many backticks as the longest run in the text plus one (at least three), so the judge's characters are shown exactly as the parser rejected them. Do **not** push the ` ``` ` fence back into `because.raw` itself — the board's `<pre>` would then print literal backticks, and old waits on the log (drawn as-they-were per the ticket) would too.

## Edges the ticket leaves to you, decided

- **Old waits on the log**: untouched. `because.raw` and the `UnreadableReply` schema (`route.ts:51`) are unchanged — no new field, no upcast — so Change 1/2 are read-time only and old `WaitStarted`s draw as they always did. Keeping the schema fixed is *why* the fence lives in the GitHub `question` and not in `because.raw`.
- **A stale page**: refreshes to the new draw; nothing persisted depends on the old wording. (`question` is only ever GitHub + `log()`.)
- **Docs**: `tickets/1257/design.md:28` quotes *"…was not readable as one cause"* and the refused sentence. You are **not** changing those sentences (`conduct.ts:4008-4009`, `judge-agent.ts` wording are untouched), so the quote stays valid and `pnpm lint` stays green — no doc edit. If you do reword `askTheAgent`'s sentence, update that line.

## The test, and the one claim a pass cannot settle

`Done when` wants a unit test on #1608's recorded text. Two seams:

1. The *content* ("findings judge", "not valid JSON at …1005", raw in a block) is produced by `causeIn` → `notJson` → `unreadSentence` on #1608's raw answer (`judge-agent.ts:523-556` shifts the parser's `position N` by the brace offset). The exact offset — the ticket's "1005" — is settled by `notJson` running on #1608's *actual* recorded answer, which is behaviour on the log I cannot read. **Derive it in the test from the recorded answer; do not hardcode "1005" from the ticket.** The code emits *"position N"*, not *"character N"* — the ticket's "character" is paraphrase; don't rename `unreadSentence` to match it.
2. The *routing* ("question is not Merge … anyway?", no signoff appended) is the `conduct.ts:7001/7012/7047` guard, exercised in the conduct suite alongside the existing approval path (`packages/conductor/unit/conduct-asks-for-approval.test.ts`); the sentence/`diagnosis.raw` half belongs in `packages/domain/unit/wait-words.test.ts`.

`pnpm typecheck` and `HOME=/nonexistent pnpm test` cover all of this (unit). No integration leg is involved.
