The ticket already gives the full shape of this change. These are the only facts the ticket doesn't state, all checked in this worktree.

- **The new names are all free.** `git grep -E 'ticketStream|TicketStream|TICKET_STREAM|splitTicket' -- packages apps` finds nothing, so no rename collides with an existing name or shadows one.
- **Two of the ticket's counts are low.** The current counts are `workItemStream` 151 (the ticket says 90) and `parseWorkItemStream` 38 (the ticket says 34). The other four match: 9, 8, 5 and 3. Use the Done-when grep to judge completion, not the counts.
- **One replace per name is enough, and the order doesn't matter.** Replacing `workItemStream` with `ticketStream` also turns `workItemStreamsOf` into `ticketStreamsOf`, which is the right answer. It does not touch `parseWorkItemStream` or `isWorkItemStream`, because their `W` is upper case. Every match is one of the six names; the full-token grep finds no seventh.
- **Leave the comments alone.** `packages/domain/src/streams.ts:17`, `:22` and `:46` still say *work item* in prose (`/** \`ticket-{project}-{n}\`, the work item's own stream. */`). Changing that wording is beyond a rename, so leave it as it is and mention it in the commit body.
- **Leave the prefix value alone too.** `streams.ts:13` is `export const WORK_ITEM_STREAM_PREFIX = 'ticket-'`; only the identifier changes.
- **Don't edit `doc/`.** `tickets/382/design.md`, `396.md`, `481.md`, `490.md`, `497.md` and `505.md` use the old names. They record what was decided at the time and fall outside the ticket's `packages apps` scope.
