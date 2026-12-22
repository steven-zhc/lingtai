---
ticket: 1836
title: lingtai ticket edit takes --title, --append and --body-file, and opens no
  editor when one is given
kind: feature
mode: brief
attempts: 1
spend:
  reported: 1.523343
  estimated: 0
  unpriced: 2
files:
  - apps/cli/src/cli.ts
  - apps/cli/src/commands.ts
  - apps/cli/src/ticket.ts
  - apps/cli/unit/five-commands-cli.test.ts
  - apps/cli/unit/ticket.test.ts
  - doc/cli.json
  - doc/cli.md
  - packages/conductor/src/db-tickets.ts
  - tickets/1836/design.md
landed: 2026-12-18
domain:
  - ticket edit command
  - ticketEdit
  - ticketEditFromFlags
  - TicketEditOptions
  - TicketReading
  - TicketRequest
  - runners.ticket
  - TICKET_USAGE
  - ticket usage block (commands.ts)
  - updateFields
  - FieldsChanged error
  - tickets table
summary: '`lingtai ticket edit` gained `--title`, `--append` and `--body-file`
  (with `-` reading stdin), so db-source tickets can be changed from a script
  without an editor; with none of the flags the editor path is unchanged. The
  flags write through the existing `updateFields` guard, a race is reported as
  "changed since it was read" via a new error class, and `--append` with
  `--body-file` is refused as a usage error.'
---

# #1836 lingtai ticket edit takes --title, --append and --body-file, and opens no editor when one is given

- [design.md](design.md)
