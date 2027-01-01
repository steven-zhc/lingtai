# Board

Read [the bar](../../doc/design/the-bar.md) and [ADR 0126](../../doc/decisions/0126-a-stop-is-a-lock-and-an-unlock.md) before changing health or controls.

- The conductor-lock holder is the projection writer. The board reads projections and appends control events; it does not repair projection tables.
- Health considers connection failures, projection lag, the daemon beacon, the lock and sandbox state. Show a fault and a useful action where there is one. Some faults have no command.
- Waiting owns attention. The bar frames the page and its row holds the project filter and health. The footer holds spend, projection state and home; home also shows the landed count.
- A chip takes space. Judge the whole row when adding one. Spend warns at 80% of the daily ceiling.
- The lock banner can show pauses, budget and rate limits. The setup pause chip shows its reason and Resume.
- The Landed column's count opens history. Use ⌘K on Mac and Ctrl+K elsewhere for search.
- The Queued column combines event-log cards with the configured ticket source. Other columns begin with event-log state and may include live context (ADR 0111).
