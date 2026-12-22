The ticket already decides almost everything. This note covers four things it leaves open: the order of the checks, where the usage error is raised, how the *changed since* error gets mapped, and which tests to extend. No directory under `e2e/seeds` changes: nothing in `e2e/seeds/ticket` mentions `edit`.

## Where the branch goes in `ticketEdit`

Today the editor check is the first line of `ticketEdit` (`apps/cli/src/ticket.ts:888–891`). Add a `flagged` test above it: `title`, `append` or `bodyFile` is defined. When `flagged` is false, run today's code exactly as it is. When it is true, call a new `ticketEditFromFlags` in the same file. Keep it an Effect, never `async`: the ratchet counts `async` functions (CLAUDE.md, *"Never raise a number in `effect-ratchet.baseline.json`"*).

The flag path runs in this order:

1. `pickProject` (`ticket.ts:893`) and then `resolveDbRecipe` (`ticket.ts:897`). These are the same calls the editor path makes, so the `tickets-on-github` refusal still comes before everything else (Done when, 8).
2. Pure checks: the title is empty or only whitespace; `--append` is empty or only whitespace. These come after step 1 even though `ticket new` makes its title check before `pickProject` (`ticket.ts:700`). The ticket's Done when needs the GitHub refusal to come first.
3. Read the body source. For `-`, copy `ticket.ts:720–731`, including the TTY refusal; the message names `--body-file -` instead of `--body -`. For a path, call `reading.readFile ?? defaultReadFile`. Read before `ticketsFor` opens the store, so that an unreadable file is refused before anything is touched. The refusal names the path: `could not read --body-file <path> — <why>`.
4. `ticketsFor` → `getIssue`, with the refusal unchanged (`ticket.ts:901–906`). Skip `titleAndLabelsRoundTrip` and `listBlockedBy`: links are out of scope and there is no form.
5. Build `next = { title, labels: ticket.labels.map(l => l.name), body }`. `body` is `ticket.body` (the row's own bytes) unless `--append` or `--body-file` was given. `--title` is `trim()`ed, as the form's title is.
6. No change: if `next.title === ticket.title && next.body === ticket.body`, print `no change — nothing written` and return 0. This also covers a `--body-file` that is identical to the current body once trimmed.
7. `updateFields(issue, expected, next)`, with `expected` built exactly as at `ticket.ts:974`.
8. Success: `✓ updated #<n> — <fields>`. `<fields>` lists only what actually differs, so `title`, `body`, or `title, body`, as `ticket.ts:965–968` computes it.

## `--append` with `--body-file` is refused in the declaration (exit 2)

"Usage error" in this CLI means `refuse` in `cli.ts:872`: *"A refusal: the sentence, then exit 2."* `ticket.ts`'s own `refuse` (`ticket.ts:215`) only logs, and its callers return 1.

So refuse the pair inside the new `edit` handler in `cli.ts`, before `runners.ticket` is called. The sentence should be the edit usage line. `ticketEdit` also refuses the pair itself and returns 1, because it is exported and a direct caller must not be able to write with both. That check is one `if` and it runs before any IO.

## The declaration

Split `edit` out of `ticketNumbered` (`cli.ts:962–977`). `close` keeps that function, with its type narrowed to `'close'`. The new `ticketEditCommand` declares `number`, `project`, `noColor`, `title: optionalText('title')`, `append: optionalText('append')` and `bodyFile: optionalText('body-file')`. It keeps the same `<n>` check and the same refusal sentence. Register it where `ticketNumbered('edit')` sits now (`cli.ts:1029`).

Make these changes:

- **`TicketRequest`** (`cli.ts:606–619`): add `append?` and `bodyFile?`. `title?` already exists for `new`, so reuse it and widen the doc comment to cover `edit`.
- **The runner's `case 'edit'`** (`cli.ts:775–776`): pass `title`, `append` and `bodyFile` through, using the same conditional spread that `case 'new'` uses (`cli.ts:767–774`).
- **`TICKET_USAGE`** (`cli.ts:955–957`): keep the edit entry on one line. `five-commands-cli.test.ts:131` asserts exactly four usage lines.
- **The usage block in `commands.ts:211–212`**: add a line for `lingtai ticket edit <n> [--project <p>] [--title <t>] [--append <text> | --body-file <path|->]`. Its description should say that it opens no editor, that `--append` adds one paragraph, and that an attempt already running keeps the body it was claimed with (#1291, #1292).

## Mapping *changed since it was read*

`updateFields` fails with a plain `new Error(\`#${number} changed since this form was opened\`)` (`packages/conductor/src/db-tickets.ts:571`). `attempt` (`ticket.ts:43–50`) flattens every failure to `.message`, so the flag path cannot tell this failure apart from any other by type.

Export a small class from `db-tickets.ts` (for example `FieldsChanged extends Error`) and construct it with the **same message**. The editor path and `ticket.test.ts:726–755` see exactly the same text, which matches the ticket's *"`db-tickets.ts` keeps its message"*. The flag path matches the class with `Effect.catch` / `instanceof` on the `updateFields` call, not through `attempt`, and refuses with `#<n> changed since it was read`. Every other failure falls through to `why`.

Matching on the message string would also work, but it would break silently the day someone rewords line 571. The class does not.

## `readFile` seam

Add `readFile?: (path: string) => Effect.Effect<string, Error>` to `TicketReading` (`ticket.ts:78–86`), beside `stdin`, with a doc line in the same style. The default is a module-level `const defaultReadFile = (path: string) => Effect.tryPromise({ try: () => readFile(path, 'utf8'), catch: asError })` (`asError` is at `ticket.ts:52`). It returns an Effect and is not an `async` function. The body is `trimEnd()`ed after reading, as at `ticket.ts:747`.

## Tests (all unit, `pnpm test`)

Nothing here depends on `pnpm test:integration`.

- **`apps/cli/unit/ticket.test.ts`**: build on the existing helpers (`fakeEdit` at `:154`, `dbTickets(freshSql(), 'p')` as at `:727`). Give each flag test a `fakeEdit` and assert that it was never called. Set `env: {}` in at least one of them to prove that a missing editor does not matter.
- **The `--title` byte test**: seed a body with trailing whitespace (`'x\n\n  '`) and a label containing a comma, then assert that both are byte-identical after the write.
- **The race test**: copy the shape of `:726–755`, with `updateBody` landing between the read and the write, and assert *changed since it was read*.
- **`apps/cli/unit/five-commands-cli.test.ts`**: next to *carries the flag form of ticket new* (`:109–113`), add a case where `['ticket','edit','4','--title','t','--append','a']` reaches the runner as `{ verb: 'edit', issue: 4, title: 't', append: 'a' }`. This is Done when, 4. Add a second case for `--append` with `--body-file`: exit 2 and `r.seen` empty.
