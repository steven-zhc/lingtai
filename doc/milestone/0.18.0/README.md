# 0.18.0: drafting tickets on the board

[Discussion draft](0.18-zh.md) (Chinese)

The proposal starts before a ticket exists. Discuss a requirement on the
board, then turn the agreed scope into one or more tickets.

## Design questions

- Where should a project discussion live? On an existing ticket you can
  already choose *Use for the next attempt*, *Add to the ticket* or, when
  available, *Add to this decision*.
- How should the assistant verify code references at a known commit?
  Copilot cannot guarantee a discussion without tools.
- Which questions should the assistant ask before drafting use cases and
  acceptance criteria?
- How should the board publish to GitHub or the local store? The proposal
  gives each ticket a configured kind and `lingtai:hold` by default, with
  dependencies recorded as *blocked by*.
