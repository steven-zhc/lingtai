# #1543 design note: let go of the held run log on a terminal state or a newer run

## Where it goes

The fix touches two files, and nothing on the server changes.

- **`apps/board/src/app/run-log.tsx`.** Three changes here:
  - `heldRun` (`:343-345`) gains `state: StandingView['state']` and `newest: string | null`.
  - `FollowedLog` (`:386-419`) gains the same two props and passes them to both calls of `heldRun`: the one in the effect at `:398-400` and the one in the render at `:403`.
  - Rewrite the doc comment at `:333-342`. Its last sentence, *"A different run starting replaces it; nothing else does"*, becomes false.
- **`apps/board/src/app/standing.tsx:1383-1386`.** Pass `state={standing.state}` and `newest={standing.runId}` next to `running={following}`.

`standing.runId` already holds "the newest run id the server knows". You don't need a new field. `standingOf` sets it as `runId: run?.runId ?? null` (`apps/board/src/lib/task.ts:1388`). Here `run` is *"The attempt the state names, or the last one there was"* (`task.ts:1291-1294`), and the runs come in claim order (`task.ts:2203-2227`). So a newer claim shows up there as soon as the page has read it, whatever state that claim's run is in now.

`logBelow`, `openFor`, `RawRunLog` and `useLogTail` stay as they are.

## The rule, in order

```
heldRun(held, running, state, newest):
  state ∈ {landed, satisfied, closed}           → null
  running !== null                              → running        (today)
  held !== null && newest !== null && newest !== held → newest
  otherwise                                     → held           (today, #152)
```

These are the decisions the ticket leaves open:

1. **The terminal check comes first, before `running`.** A terminal state never comes with a non-null `running`, because `following` is null unless the state is `running` (`standing.tsx:1158`). Putting the check first keeps the rule from depending on that.
2. **A page that holds nothing does not start holding the newest run.** Under the ticket's literal wording (*"the newest run when that differs from the held one"*), a held value of null would differ from any blocked run's id. Every blocked page would then get a raw-log section on first load, which is a visible change nobody asked for. Today a reload shows no held log because `useState(running)` starts from null (`run-log.tsx:397`), and that stays true. The hold is only for a reader who was there when the run ended.
3. **If `newest` is null, the held log is kept.** An unknown run is not a newer one.
4. **`approved` and `queued` are not terminal.** After a requeue, `queued` still names the last run (`task.ts:1292-1294`), which is the held run, so the log stays until the new attempt's claim is read. That claim either renders as `running`, which is today's replacement, or has already ended by the time it is read, which is the newest-run branch. The ticket's "even before it is `running`" means the second case. No state lets the page learn of a new run before it is claimed.
5. **Compute `shown` in the render, not only in the effect.** The render that says *landed* has to draw no log in that same render. It must not draw one more frame of the old log while the effect catches up. The call at `:403` already runs during the render; it just needs the two new arguments.

What follows from these, with no extra code:
- When `shown` moves to a newer run, the reader's open state closes, because `openFor(opened, shown)` is per run (`run-log.tsx:408`). The saved scroll position is ignored too, since `place` is keyed by run (`run-log.tsx:485`). The new run's log starts closed, below the refusal. That is right: it is a different file.
- On a disconnect or reconnect, the next render's `state` and `newest` decide, by the same rule.

## Tests, and one that cannot be written as the ticket asks

**`heldRun` has no unit tests today.** The ticket says "its unit tests (#152) are extended", but no test file mentions `heldRun` or `logBelow`. Write new ones, in `apps/board/unit/said-last.test.tsx` next to the `tailRule` and `openFor` tests (`:36-46`). Cover these cases:
- held run with state `landed`, `satisfied` or `closed` → null
- held run with a different `newest` → the newest
- held run, state blocked, `newest` the same as held → the held run (#152)
- held null, blocked, `newest` set → null (decision 2)
- running set → running
- `newest` null → the held run

**The render test in *Done when* ("held run 1, re-renders as landed") cannot be written in this suite.** The unit project has no DOM, and the app has no jsdom (`apps/board/unit/attempt.test.tsx:89-96`). `renderToStaticMarkup` renders once and runs no effects, so there is no way to get `held` set to run 1 into the render. A static render of a landed `Standing` with `runId: 'run-1'` draws no *run log* section on today's code as well, so it pins only the prop wiring and not the fix.

`attempt.test.tsx:94-95` gives the policy for this: *"A test that reimplemented the rule beside the rule would assert its own copy and pass with `latch.tsx` reverted, which is worse than the gap it covers."*

So the wiring is tested in two halves, in `apps/board/unit/standing.test.tsx`:
- A static render of `Standing` in state `landed` with a spy around `FollowedLog` asserts it was handed `ticket: 'landed'` and `newest` as the run id. Dropping `ticket={standing.state}` from `Standing` fails it.
- A static render seeds `held` from `running`, which is the one way into "held run 1" without effects. `FollowedLog running={run-1} ticket="landed"` draws no *The run log* section, and the same with `ticket="running"` draws one, so the assertion is not vacuous. Dropping the terminal rule from `heldRun` fails it.
- The `heldRun` tests carry the rule itself.
- The transition between two renders, with a stopped log held and the page then re-rendering as landed, is only checked by the comic-solo visual check.
- Do not add jsdom or a test renderer to get the test the ticket describes: that would change `package.json` and the lockfile for a single test.

**What the visual check should look for.** The run after the answer must be the same run. The run id on the `TicketContinued` that resumes it should match `reason.run.runId` on the wait it answered (`conduct.ts:1608`), so it is the terminal-state branch that drops the log. If those ids differ on comic-solo, the newest-run branch is the one being exercised, and the check says nothing about the terminal-state branch.

## Not touched

This changes no ADR: 0034's *a run that landed has no log* is what the change brings the page in line with. It adds no IO, so the effect ratchet does not move. `pnpm typecheck` and `HOME=/nonexistent pnpm test` cover all of it, and nothing here needs the integration half.
