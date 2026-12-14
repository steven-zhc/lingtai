# #1782 — shape

## Where the change goes

Only `apps/cli/src/close.ts` changes, plus one new unit test file. Leave `verdict.ts` and `output.ts` alone: #1772 has already landed them. `renderVerdict` closes on `renderNextColon(v.next)` (`apps/cli/src/verdict.ts:45`), and `refusal` already takes a `next` through its fourth argument (`verdict.ts:92`, `rest: Partial<Verdict> = {}`). That is the same route #1779 used for `approve` (`a4ae55998`, `approve.ts` `noProject`).

There are three edits, each at an existing line.

1. **The blank refusal, `close.ts:47`.** The detail becomes `nothing lifts a close, so say why`. `next` becomes ``lingtai close ${options.project} --issue ${options.issue} "<reason>"``. Use the person's own project and issue rather than `<project>`/`<n>`, because the code already knows both: `options.issue` is a number by the time it gets here (`cli.ts:320`, `integerOption('close', 'issue')`). Precedent: ADR 0121's example closes on `next: lingtai answer lingtai --issue 609 "<choice>"` (`doc/decisions/0121-the-cli-output-and-input-contract.md:293`). `approve` fills them in the same way (``next: `lingtai approve ${options.project} --issue ${options.issue}` ``, `approve.ts:257`). Only the free text stays a placeholder.
2. **The no-project refusal, `close.ts:52`.** The detail becomes `no project named "<project>"` and `next` becomes `lingtai add <owner>/<repo>`. That is word for word what #1779 gave `approve`. Write a local exported `noProject(project): Answered` in `close.ts`. Don't import `approve.ts`'s copy, and don't lift it into `verdict.ts`. #1779's design gives the reason: lifting it edits the blocking ticket's file and touches other commands' tickets. Importing `approve.ts` would also load that command's whole module just to get one string.
3. **The `#n`, `close.ts:77`.** The Evidence lines don't show this, but this is where `ticket-<project>-<n>` reaches a person. `fromOutcome` puts the conductor's `ticketId` on the verdict (`verdict.ts:104`). `renderVerdict` then draws `subject ?? ticketId` in the head line (`verdict.ts:37`, `:42`). So today an accepted close prints `✓ closed ticket-p-5`, and `apps/cli/unit/verdict.test.ts:234` pins exactly that shape for `VERBS.close`. The conductor's refusal sentences also put the stream id in the detail:
   - `close.ts` in conductor: `packages/conductor/src/close.ts:134` (`busy`), `:193` (`already-closed`), `:197` and `:204` (`landed`), `:211` and `:239` (`changed`), `:226` (`wait-moved`);
   - `packages/conductor/src/resolve-wait.ts:627` (`not-blocked`) and `:652` (`stale`).

   Map the `Answered` after `fromOutcome`. Set `subject: `#${options.issue}`` and `detail.replaceAll(ticketId, subject)`. This is the same rewrite `approve.ts:265-276` does (*"The conductor's sentence names the stream id; the person knows it as `#n`."*). Do it for **both** outcomes, not only refusals as `approve` does. `approve`'s accepted verdict already carries its own `subject` (`approve.ts:251`), and `close`'s does not, so leaving accepted out would leave `✓ closed ticket-p-5` in place. Put it in an exported pure function in `close.ts`, for example `asIssue(answered, issue)`, so a test can reach it.

## Decisions the ticket leaves open

**The rewrite happens in the CLI, not in `packages/conductor`.** `closeEffect`'s sentences are also what `apps/cli/unit/verbs-accept-refuse.test.ts:442,459,488` pins, and the board calls the same function. Changing them there would touch another caller and a test this ticket has no reason to move. `replaceAll` is safe: the only other id in those details is a `waitId`, which is a `crypto.randomUUID()` (`packages/conductor/src/conduct.ts:7453`). It cannot contain the stream id.

**Phrases that are not commands stay in the detail.** `reload and read it again`, `read it again` and `Reload and read it again` are instructions to a person on a page, not `lingtai` commands. The `no-github-app` refusal (`close.ts:55-59`) names a config key, a board page and an ADR path, and none of those is a command either. So none of them gets a `next`. The same reasoning applies to `approve.ts:200-204` in #1779.

**The conductor note keeps its commands.** `NO_CONDUCTOR`, `… lingtai start, or lingtai run` (`apps/cli/src/conductor-note.ts:54-55`), and `couldNotTell`'s `; lingtai doctor says` (`conductor-note.ts:89`) both reach `close` through `withConductorNote` (`close.ts:80`). They are a `note`, not the outcome, and every appending command shares them (`conductor-note.ts:5`, *"`requeue`, `close`, `ask`, `end`, …"*). The wording is also what 0121 §5 writes out for the approval (`0121…:166-167`, *"`— it lands when a conductor runs: lingtai start, or lingtai run`"*). Moving them would change other commands and contradict that ADR's text. Out of scope.

**Early CLI refusals carry no `subject`.** The blank refusal and the no-project refusal both fire before any ticket is read. That matches #1779's no-project refusal, so the head line stays `✗ not closed (blank)`. The pinned line at `verdict.test.ts:122` keeps holding.

**`--json`: field names and types stay the same; two values change.** `verdictJson` (`verdict.ts:57-65`) still emits `ticketId` with the stream id, because `subject` never reaches the document. So a script that reads `ticketId` sees no change. What does change:
- `detail` shows `#n` where it showed the stream id, and drops the command;
- the two early refusals gain a `next` string.

This follows #1779's reading of "keeps its fields": names and types, with `detail` being the sentence the text form prints (0121 §5, *"`detail` is the sentence the text form prints"*).

## Tests

Put them in a new `apps/cli/unit/close-outcome.test.ts`. Set and restore `NO_COLOR` the way `verdict.test.ts:7-14` does. Take indents from `under`, never typed spaces.

- **Blank refusal, end to end.** Run `closeVerdict({ project: 'p', issue: 5, reason: '  ' }, () => {})` through `Effect.runPromise`. It refuses at `close.ts:46` before `readProjectEffect`, so no IO happens. Assert:
  - code `2`;
  - lines `✗ not closed (blank)`, then `under(['nothing lifts a close, so say why'])`, then `next: lingtai close p --issue 5 "<reason>"`;
  - `text === stripColour(text)`.
- **`noProject('x')`.** Render it with `VERBS.close.refused`, check its `verdictJson`, and check code `1`.
- **`asIssue` on fixed outcomes.** Build these with `fromOutcome`:
  - an accepted `{ ok: true, ticketId: 'ticket-p-5', detail: 'closed by human:x — …' }`. The head line is `✓ closed #5`.
  - an `already-closed` refusal whose detail holds `ticket-p-5`. The head line is `✗ not closed (already-closed) #5`, the detail reads `#5 is already closed`, and `verdictJson(...).ticketId` is still `ticket-p-5`.

`closeVerdict`'s no-project branch and its conductor branches read the process's own log (`readProjectEffect`, `projectClientEffect`). Under 0060 §1 that is integration. The pure `noProject` and `asIssue` tests stand in for them, and nothing here depends on `pnpm test:integration`.

Update `verdict.test.ts:234` only if you choose to. It tests `renderVerdict` on a hand-built verdict, which is the renderer's behaviour, not `close`'s, and it stays true. No test pins `close.ts:47`'s or `:52`'s old strings (`git grep "nothing lifts a close"` finds only `src/`), so nothing gets deleted.

`close.ts` today has no `paint`, no escape code, no `padEnd`/`.length` and no leading-space literal. Keep it that way: every indent and colour comes through `renderVerdict`.
