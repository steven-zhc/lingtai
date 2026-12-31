# Feasibility check of protocol version 1

Run by the Chair on 2026-12-30, after the designer had finished. Read-only log queries and local Git lookups. No model was called and no ticket was judged. Counts only; case numbers are held back.

| Rule for proving the code existed before the claim | Usable exhausted cases | Usable controls | Pairs within seven days |
|---|---|---|---|
| Version 1: an earlier run started from an identical tree | 1 | 49 | 1 |
| Other test: the starting commit's SHA appears in any event before the claim | 18 | 536 | 18 |

- **Version 1 cannot run.** Its own floor is six exhausted items labelled YES, and it leaves one item.
- Under the other test, the SHA of the 18 cases was first recorded by `IntegrationSucceeded` (17) or `BaseChecked` (1). That shows the commit existed before the claim. It does not show it was the newest code at that moment.
- One more case drops out in both rows because its text contains one of the excluded split words. Split children were taken from `TicketSplit` events only, not from issue links.
- The counts used the Chair's query for exhaustion, not the protocol's recursive search. The pairing followed kind and nearest date without the hash tie-break.
- The designer's passing chances were recomputed and match: 81.18% and 45.83% for the good agent, 5.03% and 1.00% for the poor one. With the same good agent but false flags at 5% or 10% of NO items instead of 2%, the chance falls to 47% and 14%.
