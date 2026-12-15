**Design note for #1806: `run` closes on `next:`, and the runtime line goes through `keyValues`**

Two lines in `apps/cli/src/run.ts` change. Nothing in `output.ts` changes, and no other command does. One decision isn't obvious from the ticket: which command `next:` names. That comes first.

### 1. `run.ts:777`: `next:` names the command the wait offers, not a re-run

Today the held branch prints this at `run.ts:776-777`:

```
log(`${symbol.signal()} held at ${…} — ${result.ticketId} is waiting on you`)
log(`nothing was merged. Re-run without --no-merge to merge it.`)
```

Turning that prose into `next: lingtai run <project> --issue <n>` would pass on advice the code itself says is wrong. `apps/cli/src/approve.ts:7-10`:

> The counterpart to `lingtai run --once --no-merge`. Without it that flag is half a feature: the only other way to finish a held run is to run it again without the flag, which starts a new run with a new worktree and a new diff — so the thing that lands is not the thing anyone looked at.

`run.ts:739-748` agrees. A nominated `run --issue n` continues the held run only when `isOwed(row)` says so, and a row is owed only after an approval (`run.ts:688-690`: *"`approve` appends a request and whoever holds the conductor lock continues the run"*). Without `approve`, a re-run starts over.

**Not every held run can be approved.** `ok: 'held'` is also a question, a crash, an exhausted budget or an empty result, and what each offers is `allowedResolutions`' answer for that wait, not a property of the kind of stop: a question offers `AnswerQuestions` and no approval; a budget with nothing standing offers neither; a sixth person ask is recorded as `AskLimit` (`limitedReason`, `ticket.ts:110`) and offers no answer; and an `AgentCrashed` that carries a standing wait (`standingFor`) delegates `allowedResolutions` and `continuationOf` to that wait, so a crashed fix round whose approvable wait stands is still approvable. `heldLines` reads the wait **as the ticket recorded it** (`conduct.ts` reads it back off the ticket's own waits after the hold, so the limit fold has been applied) and asks `allowedResolutions`: `Approve` → `lingtai approve`, else `AnswerQuestions` → `lingtai answer`, else `lingtai status <project>` (also the answer when no wait came back).

Where approval is offered, the line becomes `renderNextColon(\`lingtai approve ${options.project} --issue ${options.issue}\`)` (`output.ts:180`). Some notes:

- `options.issue` is always defined here, because the queue branch returns at `run.ts:735`.
- The usage is `lingtai approve <project> --issue <n>` (`approve.ts:4`).
- Keep `nothing was merged` as a line of its own. It is a fact the `● held at …` line doesn't state, and 0121 §1 says *"Each line is one fact."*

Only a printed string changes. No event, no write and no exit code moves (`return 0` at `:778` stays). Approval followed by landing is already `approve`'s own `next:` (0121 §2: *"— it lands when a conductor runs: lingtai start, or lingtai run"*), so `run` doesn't need to say it.

If the reviewer reads *"change nothing else"* as "keep the re-run advice", point them to `approve.ts:7-10`. Naming the re-run in `next:` would turn a sentence into a command people copy and paste.

The queue path (`run.ts:729-731`) prints a count and no advice, so it doesn't change.

### 2. `run.ts:241`: the runtime line through `keyValues`

`statedBeforeDispatch` (`run.ts:231`) returns `string[]`. Only `lines[0]` changes. It becomes the one-pair output of `keyValues([['runtime', <the same value text after "runtime: ">]], ink)` (`output.ts:86`):

- **The key is `runtime` with no colon.** `keyValues` draws `${ink.muted(pad(key))}  ${value}`, so the plain text reads `runtime  claude-code — lingtai holds no key …`.
- **The other lines stay prose.** `an attempt …`, `not in that sentence: …` and `also not in it: …` (`:243-266`) are sentences, not one value each, and the ticket scopes the fix to `:241`.

`statedBeforeDispatch` takes a new last parameter, `ink: Ink = paint`, and passes it to `keyValues`. **Leave both call sites as they are** (`run.ts:532`, `:562`). `unit/run-before-dispatch.test.ts:137` finds the call by `source.indexOf('statedBeforeDispatch(resolved.recipe)')`, and a second argument would make it return −1, which fails the test. `paint` is the right default anyway: `log` is `console.log` (`run.ts:347`), which writes to stdout.

### Tests (unit only; nothing here needs `pnpm test:integration`)

- **`unit/run-before-dispatch.test.ts:81`** pins `toContain('runtime: claude-code')`. Update it, don't delete it: call `statedBeforeDispatch(recipe, plain)`, where `plain = paintOn({ isTTY: false })` (the pattern in `unit/projects-section.test.ts:8`). Assert:
  - `lines[0]` starts with `runtime  claude-code — `;
  - `lines.join('\n')` contains no `\x1b`.
- **The held branch.** Nothing pins `:777` today (no test matches `Re-run without`). The cheapest test on fixed input is to move the two held lines and the `next:` into a pure exported helper in `run.ts`, for example `heldLines(project, issue, result, ink = paint): string[]`. Have `:776-777` log its lines, and test it with `plain`:
  - the exact three lines, ending `next: lingtai approve <project> --issue <n>`;
  - no escape codes.
  
  `unit/run-continuing.test.ts` already drives `run()` through a fake `RunWorld` and could cover it end to end instead. That test uses the default `paint`, though, so it can't make the colour-off claim.
- `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `HOME=/nonexistent pnpm test` are the whole check. No part of the shape depends on the log.

### Not touched

- `symbol.pass/fail/signal` at `:769`, `:776`, `:782`, `:730` already follow 0121 §2.
- `--json`: `run` has none.
- `output.ts` and #1771's list renderer: there is no list here.

This shape contradicts no accepted ADR.
