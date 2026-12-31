# Feasibility check of a text-only study

Run by the Chair on 2026-12-30, after review 5. Read-only. No model was called and no ticket was judged. Counts only.

- With packets of ticket text alone, 18 exhausted cases and 585 controls are usable, and all 18 cases pair with a control of the same kind within seven days.
- The 36 packets hold 279,887 characters in total. The median is 6,298 and the longest 20,975. All 36 have a Problem row.
- One case dropped out because its text contains one of the excluded split words. #1722 stays excluded: text alone could now rebuild it, but its number has been shown to the owner.
- Children were found by the split marker in the body and by `TicketSplit` events. Other links between issues were not checked.
- The pairing used kind and nearest claim date without the hash tie-break.
- Review 5's table of passing chances, its upper bounds and its 52% and 30% lost-run figures were recomputed and match.
