## Design note for #1560: the setup card's `next` row is built by the same function as the NEXT block's first-ticket step

### Where it goes

There is one builder, in `apps/cli/src/next-steps.ts`. Rename `ticketStep` (`next-steps.ts:36`) to `firstTicketStep(source: TicketSource): NextStep | null` and export it. The `for` words (`'its first ticket'`) move inside the function, because both callers use those words. Then make `addSteps` call it on **both** branches:
- The GitHub branch already calls it (`next-steps.ts:97`).
- The db branch has its own copy of the command at `next-steps.ts:90–91`: `lingtai ticket new --project ${shellWord(source.project)}`. Replace that copy with `firstTicketStep(source)`, overriding only `for` to keep `'…, in another terminal'`.

After this, the first-ticket command is written once. `hereSteps` (`next-steps.ts:118`) keeps its own `for` words ("a ticket for it"). Let it pass them in as a second argument that defaults to `'its first ticket'`; don't fork the function to do it.

**The trap: "the first step `addSteps` returns" does not mean `addSteps(...)[0]`.** For db tickets that element is `lingtai board` (`next-steps.ts:88`). The card must take `firstTicketStep`, never index into the list. Write a test that fails if it does: on a db project, the card's row must not be `lingtai board`.

### What the card row carries

The card row is `step.command` verbatim, and nothing else:
- `SetupCardFacts.next` stays a `string` (`setup-card.ts:69`).
- It is still drawn under *each attempt* (`setup-card.ts:210`).
- The row keeps the `open '<url>'` form and the `shellWord` quoting, as the ticket's Edges ask ("`shellWord` quotes it … as the NEXT block does").
- `for` stays on the NEXT block only. Two consequences:
  - The several-forms case loses "then assign it to <login>" on the card. That is acceptable, because the NEXT block still says it when it is drawn.
  - The *Done when* visual check means copying the URL inside the quotes. The card does not print a bare URL.

When `firstTicketStep` returns null, leave `next` out of the facts entirely (`...(step === null ? {} : { next: step.command })`). An empty or invented row is wrong. Null happens when the slug is unknown on GitHub tickets, or when `tickets` is null.

The `result.card.team === undefined ? {} :` gate goes away at all three sites. The source now comes from fields every card has: `tickets`, `kinds` and `takes` exist on `CardRecipe` whatever the mode (`setup-card.ts:35–46`). In particular, `takes` is described there as *"whatever the mode: what the first-ticket step assigns"*, and `issueTakeOf` returns `mine` for team (`setup-card.ts:52`). So a solo card gets the row with no extra branch.

### The three call sites

1. **GitHub add: `githubProjectEffect`, `add.ts:526–569`.** This one path also draws `init --github`'s card, since `init.ts:797–824` calls the same function and takes `done.closing`. Today `closing` is assembled after `printSetupEndEffect`, at `add.ts:562–569`. Build it once *before* the print, right after `forms` is read (`add.ts:528`). Derive the card's `next` from that object and return the same object as `closing`. Then the card and the NEXT block cannot disagree.
2. **Local add: `add.ts:283–298`.** Build the `{ project, tickets, kinds, slug: null, takes }` source once and pass it to both the card and `closeOn` (`add.ts:314–319`). Note that `closeOn`'s source today omits `takes`, so add it. With `slug: null`, GitHub tickets give no row and db tickets give `lingtai ticket new --project <name>`.
3. **Local init: `init.ts:859–863`.** Use the same construction from `chosen.card` with `slug: null`. Its closing block stays `localInitSteps` (`init.ts:987`), whose step is the bare `lingtai ticket new`, so the card row (`--project <name>`) and the NEXT line will differ slightly there. Both commands work. Leave `localInitSteps` alone; unifying it is not this ticket.

Do not move this logic into `printSetupEndEffect`. It stays an input to the card, so doctor's path (`setup-end.ts:67`) needs no change. The *doctor failed* criterion is then a test that hands `printSetupEndEffect` a doctor with `toFix.failed: true` and `next` set. It asserts two things about the output:
- the card contains the row;
- `fix` is doctor's command.

### Tests that move

- `next-steps.test.ts`: covers `firstTicketStep` directly for one form with a login, several forms, no forms, db, and slug null.
- `setup-card.test.ts:83`: fixes `next: 'lingtai start'`, which is not a value the card can be given any more. Use a real step there.
- `add.test.ts` and `add-github*.test.ts`: wherever they assert the old sentence.
- `init-golden.fixture.json` and `init-golden.test.ts`: regenerate the golden only for the row that changed. Check the diff is that row and nothing else.

### Left as it is, on purpose

The same sentence also lives in `apps/board/src/app/setup/repository/added/added-card.tsx`, with its own test in `apps/board/unit/added-card.test.tsx`. It also appears in `doc/milestone/0.16.0/team-mode/{add-project,cli-add}.html`. The board's page is out of scope, and the milestone pages are a record of that milestone. The *Done when* checks only `add.ts` and `init.ts`, so a `git grep` will still find these copies afterwards.

No ADR is contradicted. 0121 §1 ("one list of `{ command, for }` per path", quoted at `next-steps.ts:2`) still holds, because the card reads one entry of that list's builder.
