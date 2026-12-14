# #1779 — shape

## Where the change goes

There is one call site. It is `apps/cli/src/approve.ts:192`:

```ts
return refusal(1, 'no-project', `no project named "${options.project}" — run lingtai add <owner>/<repo> first`)
```

This becomes a refusal whose detail is `no project named "<project>"` and whose `next` is `lingtai add <owner>/<repo>`. `refusal`'s fourth argument already takes it (`apps/cli/src/verdict.ts:92`, `rest: Partial<Verdict> = {}`). Don't touch `verdict.ts` or `output.ts`. #1772 has already landed them (`44bd72473 Merge branch 'agent/1772'`). `renderVerdict` already closes on `renderNextColon(v.next)` (`verdict.ts:45`). That function draws `next: ${paint.accent(command)}` flush left (`output.ts:173`, *"The closing `next:` of a command that is not `init`/`add`/`doctor`: flush left, the command in accent (0121 §5)"*). The detail is indented by `under` (`verdict.ts:54`, `output.ts:76`).

Put the refusal in a small exported pure function in `approve.ts`, for example `noProject(project: string): Answered`, and call it at line 192. The reason is the test (see *What stands in for the check* below).

## Decisions the ticket leaves open

**The same string appears in six other files. Leave every one of them alone.** `git grep "lingtai add <owner>/<repo> first"` finds it in `ask.ts:53`, `close.ts:52`, `start-new-attempt.ts:73`, `backlog.ts:335`, `run.ts:384`, `status.ts:475` and `ticket.ts:167`. The obvious move is a shared `noProjectRefusal` in `verdict.ts`, but that edits the blocking ticket's file. It would also change other commands, which *Out of scope* rules out ("each has its own ticket from the same audit"). The helper stays local to `approve.ts`. A later ticket can lift it if a second command wants it.

**The commands in `followApproval`'s sentences stay where they are.** They are:
- `lingtai status says when it lands` (`approve.ts:85`)
- `lingtai doctor says` (`approve.ts:95`, `approve.ts:101`)
- `it lands when a conductor runs: lingtai start, or lingtai run` (`approve.ts:108`)

They look like the Want's "every command the outcome names", but ADR 0121 §5 writes those sentences out word for word as the approval's outcome: *"`— <holder> is continuing it; lingtai status says when it lands` when it has not by then, and `— it lands when a conductor runs: lingtai start, or lingtai run` when no conductor holds the lock"* (`doc/decisions/0121-the-cli-output-and-input-contract.md:165-167`). Moving them into `next:` would contradict an accepted ADR. The ticket's Evidence names only line 192. If those sentences should change, that is an edit to 0121 in its own ticket (this repo edits a topic's ADR in place, per `doc/README.md` and CLAUDE.md), not part of this layout fix. Same for `held again` (`approve.ts:139-150`), which already carries `next: lingtai status <project>` (`approve.ts:152`).

**The `no-github-app` refusal is not a command.** At `approve.ts:200-204` it names a config key, a board page and an ADR path. None of those is a command to run, so it has no `next` and stays as it is.

**Don't add `subject: #n` to the no-project refusal.** Today the head line is `✗ not approved (no-project)` with no subject. `subject ?? ticketId` (`verdict.ts:37`) is undefined at that point because no ticket was read. So no stream id ever shows here, and the `#n` half of the Want is already true. The `#n` rewrite at `approve.ts:260-271` (*"The conductor's sentence names the stream id; the person knows it as `#n`."*) covers the conductor's refusals and is unchanged. The no-github-app refusal doesn't carry a subject either, and adding one to only one of the two early refusals would make them inconsistent.

**`--json`: the field names and types stay; the `detail` value changes and a `next` field appears.** `verdictJson` (`verdict.ts:57-65`) builds the document from the same `Verdict`, so `detail` loses its `— run …` tail and `next` becomes a string. Read "keeps its fields" as names and types, the way the accepted `unscheduled` verdict does at `approve.ts:250-252` (`next` present, `detail` a sentence). Keeping the old `detail` in JSON only would need a JSON-only override, and that belongs to the renderer.

## What stands in for the check

You can't unit-test `approveVerdict`'s no-project branch end to end. It calls `readProjectEffect(options.project)` with no store (`approve.ts:190`), which reads the process's own log (`packages/project/src/state.ts:80`). That is the filesystem or a database, so it is integration under 0060 §1.

What stands in is the exported `noProject` builder, tested in `apps/cli/unit/approve-outcome.test.ts`, which already imports from `../src/approve.ts` at line 12. Two tests, both on fixed input:

1. **Rendered with `NO_COLOR=1`.** Set and restore it as `apps/cli/unit/verdict.test.ts:7-13` does. Pass the result to `renderVerdict(VERBS['approve'].refused, …)` and assert:
   - the lines are `✗ not approved (no-project)`, then `under(['no project named "x"'])`, then `next: lingtai add <owner>/<repo>`;
   - `text === stripColour(text)` (the pattern at `verdict.test.ts:113-115`).

   Take the indent from `under` rather than typing two spaces, so the test follows `output.ts` if it changes.
2. **`verdictJson`.** Assert it gives `outcome: 'refused'`, `reason: 'no-project'`, the new `detail`, and `next`, and that the exit code is `1`.

Nothing pins the old string today: the `git grep` above finds it only in `src/`. So no test needs updating, and nothing is deleted.

Everything else in the Done-when list is already met: `approve.ts` contains no `paint`, no escape codes, no `padEnd`/`.length`, and no leading-space literals. The only colour and indent come through `renderVerdict`. `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `HOME=/nonexistent pnpm test` cover the whole change. No part of it depends on `pnpm test:integration`.
