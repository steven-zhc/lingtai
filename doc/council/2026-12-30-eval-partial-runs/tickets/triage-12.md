raw: Draft 13 of the layout tickets: small changes after the re-check of draft 12. Copy `tickets/draft-12/` to `tickets/draft-13/` and edit there; same worktree and limits. Only what is below changes. Keep each to a line or two, and no body longer than it is now: cut something for it.

**Accepted**

1. L4, failures. Add: a call that reached its own $0.50 (`out-of-usd`, `packages/agent/src/claude-code.ts:394`) or was cancelled is not tried again. The first of these interrupts the run like a service error. After the second service error the recording model answers no further ask in this command, so production's own second ask cannot spend or hide it; calls already out are waited for and counted before the result is saved. A `misfit` gets no second try from us, and production may still ask again, as it does.
2. L4, `notRun`. Say what each word covers: `page` is a page operation that failed, `measurement` is `seen`, `window` or `unstyled`, `case` is a label that fits no line or an expectation that does not hold, `service` is the two failed calls. Only the case that stopped the run has one. The cap and Ctrl+C belong to no case: give the result one field for them beside `ended`, such as `stoppedBy: 'case' | 'cap' | 'ctrl-c' | null`, and let L5 and L7 read it.
3. L4, writing. A lost call record and a result that cannot be written are two things. Lost record: as now. **The result or the report cannot be written anywhere**: the report is printed on the screen, which says that nothing was saved, and the command exits 1. A test for each. In L5 the same holds after both the repository and this machine refuse.
4. L5, names. One sentence on where a held-out case may be named: in the JSON, by `--dry`, and where the command refuses before it starts over a file the person changed, since that person already has it open. Nowhere else, error text included.
5. L6 and L8, which `live.json`. Both read **the one in HEAD**, at the start of a run and at adoption, never the working tree's. L6's text says what the file held, and would then see one that a failed commit left behind. An unreadable one is not the same as none: the comparison and the advice say *cannot tell*, and `--adopt <run>` still works, since it replaces the file, but only for a run that was itself run beside the same one or adopted before; say which in the message. Everything is checked against HEAD before a file is written. *Nothing to commit* means that what would be written is what HEAD has.
6. L8, tests: the first adoption whose commit fails, and then the same command again; the same for `--adopt none`.
7. `plan.md`, A: keep "a few fixed inputs to hash it with", and add that the entry also gives the text production builds from each. Then it is wording. E has to be agreed before L8, F before L6.

**Not taken**

- Waiting for reserved money to come free before the cap ends a run: a run costs $0.05 and the cap is $5. It may stop early.
- Keeping failed records in memory to recover them: the result has the answer, the items and the cost.

Say in L4 that `result.json` keeps the first answer of each run and not production's second, whose text is only in the call's record.

Return as `worker_done`: for each of the 7 the file and line, the body lengths, and a unified diff from draft 12 to draft 13 saved as `tickets/draft-13.diff`.
