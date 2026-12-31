# Context addendum, version 2 (adds to context.md version 1)

Measured by the Chair on 2026-12-30, after all proposals were frozen. **No proposer had it.** Read-only queries on the event log and `ticket_report`, project lingtai.

The issue also names tickets whose attempt "runs out of rounds". Context version 1 did not count them. Query: distinct tickets with a `WaitStarted` whose reason says `refusalFixes`, `newAttempts`, `conflictResolutions` or `stepRedos` "is spent", or whose cause is a `rounds` ceiling.

## Facts

- 20 tickets matched; 18 are in the finished set (16 landed, 2 closed). 16 of the 18 are features.
- Those 18 cost $732 of $9,648 for all finished tickets (7.6%). Median cost $38.58.
- Median diff 1,237 lines, against 366 for all finished tickets. 7 of the 18 were above 1,306 lines.
- Back-test, using only what was known before each claim. 13 of the 18 fall in the test period. Ranking tickets by predicted cost, the simplest method (history of the ticket's kind) caught 4 of 13 in the top 10% (64 flags) and 8 of 13 in the top 20% (127 flags). Ridge regression caught 3 and 6; nearest neighbours 2 and 5. Ranking by predicted lines caught 4 to 5 and 5 to 6.

## Limits

- $732 is the whole cost of these tickets, not the amount a split would have saved. That amount is unknown.
- The association with diff size does not show that size caused the exhaustion. Fix rounds also add lines.
- The match is on reason text, so it can miss or include a few tickets. 13 positives is a small sample.
- Whether a person would have split any of these before claim was not judged.
