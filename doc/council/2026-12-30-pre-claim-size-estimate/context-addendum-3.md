# Context addendum, version 3 (adds to versions 1 and 2)

Measured by the Chair on 2026-12-30, after all three reviews were frozen. No proposer or first-round reviewer had it. Read-only queries on the event log.

- Reviewer 3 reported that #1118 predicted its own split. **Confirmed in the log:** the body recorded on #1118's `TicketClaimed` holds both "split it at conductor/daemon vs the rest" and "expect to use the split rule". The body recorded for #1242 holds "45 test files".
- 18 first-claim bodies match a loose search for split wording (`split rule|it|this|at`, `split into`). Read one by one, only #1118 states a plan to split its own work. The others use the word differently, or say they came from an earlier split. A plan written in other words would be missed.
- A body is recorded on 951 of 1,355 first claims, from 2026-11-05 onwards. All 20 tickets of addendum 2 have one.
- All 1,619 `RunStarted` events record a `baseSha`. For the 20 tickets of addendum 2 plus #1118 and #1242, the first claim's run and its commit were looked up: 21 of 22 have one, and all 21 commits are present in the local repository. #1722 has no `RunStarted` for its first claim. Commits of other tickets were not checked.
