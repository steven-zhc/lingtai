# #1783: design note

## Where the change goes

The change is in `apps/cli/src/fix-refusal.ts` and its tests. `verdict.ts` and `output.ts` do not change.

The blocker #1772 has landed in this worktree (merge `44bd72473`). `renderVerdict` (`apps/cli/src/verdict.ts:35-54`) already does what the ticket wants from the renderer:
- It indents the detail through `under` (`output.ts:76-78`).
- It closes on `renderNextColon` (`output.ts:180-182`, `` `next: ${paint.accent(command)}` ``).
- It prints `v.subject ?? v.ticketId` as the subject (`verdict.ts:37`).

So once `subject` and `next` are set correctly, the layout follows.

## Decision 1: one shaping step covers every exit, as in approve

`fixRefusalVerdict` returns from five places:
- `:25` and `:33`, before any ticket is named;
- `:44`, not waiting;
- `:56`, the conductor's refusal;
- `:60-65`, unscheduled.

There is also the accepted return at `:67-70`.

Don't patch each string. Add one exported pure function in `fix-refusal.ts`, for example `forAPerson(answered, { project, issue, ifHead })`, and run every result through it. Model it on `approve.ts:263-275`, whose comment reads *"The conductor's sentence names the stream id; the person knows it as `#n`."*:
- Set `subject: '#' + issue` on every verdict, refused or accepted. Do not set `form: 'sentence'`: the ticket asks for the subject, not approve's one-line form.
- Replace every occurrence of `verdict.ticketId` in `detail` with `#n`. That covers the conductor's own sentences, which put the stream id into the detail (`packages/conductor/src/resolve-wait.ts:196`, `:263`, `:628`, `:653`). Write `:44` as `` `#${issue} is not waiting on a fix decision` `` directly, but keep the replacement anyway for `:56`.
- Keep `ticketId` on the verdict. `verdictJson` (`verdict.ts:60`) emits it and does not emit `subject`, so `--json` keeps `ticketId: "ticket-p-5"`.

`detail` stays a field in `--json`, but its text now says `#n`. That is the same trade approve already made, and the field's name and type do not change.

Run the shaping before `withConductorNote` (`:73`) or after it; the result is the same, because the note is not touched.

## Decision 2: "run it again" becomes `next:`

This is the only command the outcome names today. `:63` says *"…scheduling failed: ${unscheduled}; run it again to schedule it"*.

Change it to:
- **detail:** `the wait was resolved, but scheduling failed: <unscheduled>`
- **next:** `lingtai fix-refusal <project> --issue <n>`, plus ` --if-head <sha>` when the person passed it. The `next:` line repeats the command they ran.
- Keep `extra.unscheduled`. `next` becomes a new `--json` field, the same way approve's unscheduled path adds one (`approve.ts:257`).

Why running it again works:
- `:40-43` admits `approved` with a `grantRef`, which is the state this half-finished grant leaves behind.
- `resolve-wait.ts:236-241` describes the second call as *"not a second resolution, so the owner appends nothing and answers `repeat`"*, and `:269-273` then only asks for the continuation again.

I could not read the log. On a real run, it would show a rerun appending a `ContinueRequested` and no second `WaitResolved` on `ticket-<project>-<n>`.

## Decision 3: the conductor's wording is left alone

Several conductor sentences say *"requeue for a fresh attempt"*, *"Reload this wait…"* or *"Push the saved work…"* (`resolve-wait.ts:377`, `:393`, `:679-694`). They stay as they are, and this change does not build a `next:` from them:
- **They are shared.** These sentences are the conductor's, and approve, redo-step and the board use them too.
- **`reason` can't pick them out.** `stale` comes with two different sentences (`:377` names no command, `:393` says requeue), so `reason` can't tell which sentence came with it.

The same applies to the conductor note's *"lingtai start, or lingtai run"* (`conductor-note.ts:54-55`), which every command that appends shares.

Record it as a backlog finding, not as scope for this ticket: those sentences use `requeue`, which is retired in favour of `start-new-attempt` (`apps/cli/unit/retired-verbs.test.ts:13`).

## Tests

`apps/cli/unit/answer-cli.test.ts:25-32` mocks `fix-refusal.ts` completely. Updating the line-132 expectation therefore only tests the renderer.
- Make the mock return `subject: '#5'`.
- Expect `'✗ refusal fix refused (head-moved) #5\n  the head moved\n'`.
- Leave the `--json` test at `:136-148` unchanged. That is the claim that the fields survived.

The real claim needs a new `apps/cli/unit/fix-refusal.test.ts` that tests `forAPerson` against fixed `Answered` inputs. Use `NO_COLOR=1`, set up the way `verdict.test.ts:7-14` does it, and check:
- A refusal whose detail contains `ticket-p-5` renders `#5` everywhere, and no line contains `ticket-`.
- The unscheduled case closes on `next: lingtai fix-refusal p --issue 5`, with `--if-head` present only when it was given, and the detail no longer says "run it again".
- `verdictJson` still carries `ticketId`, `reason`, `detail` and `unscheduled`.
- No line contains `\x1b`.

`fixRefusalVerdict` itself reads the store and GitHub, so it stays untested at unit level. Nothing here needs `pnpm test:integration`. The unit claim is that every return goes through `forAPerson`, and that is visible in the diff.

## ADR

This follows 0121 §5 as amended (*"a command the outcome names to run is the closing `next:`, flush left"*). It needs no edit to the ADR and no superseding file.
