Nothing in the ticket needs a decision from a person, and the change goes exactly where the ticket says. This note covers three things the ticket leaves implicit.

**Where it goes.** The change touches three places:
- `.github/workflows/release.yml:213`: drop `--first-parent` from `git log --first-parent --merges --format=%s "$PREV..${{ github.ref_name }}"`.
- The comment at `release.yml:204–207`: it still credits #776 for *"The merge lane lands without a pull request"*. It should also say the step reads every merge in the range, because a team project's landings reach `main` behind a PR merge's second parent.
- `apps/release/src/tickets-changed.ts`: the header at `:2–4` and the doc comment at `:13`.

`ticketOfLandingSubject` (`packages/repo/src/landing-subject.ts:13`) does not change.

**The `:13` comment also misdescribes the order.** Today it reads *"Ticket numbers from first-parent subjects: anchored, deduplicated, in first-landing order."* `landedTickets` keeps the first time each number appears in its input (`tickets-changed.ts:15–19`). `git log`'s default output is newest first, so "first-landing order" was never accurate, and it is even less accurate once every merge in the range is read. Rewrite it as "in the order of the input lines", which is what the ticket's *Order* edge says. No test may assert any other order.

**Leave the *Decisions changed* step alone.** Its `git log --first-parent --no-merges` (`release.yml:225`) and its comment at `:218–219` stay as they are. That comment says *"the ones inside an agent branch are already in the tickets section (#777)"*, and it only becomes true after this change, so it needs no edit. The ADR commits made on the personal branch are a separate ticket under *Out of scope*. `apps/release/src/decisions-changed.ts:3` and `:13` also say "first-parent", and they are correct for that step: do not change them in this ticket.

**Nothing pins the workflow command.** `git grep` finds no test that reads `release.yml` or asserts `--first-parent`. So the unit test covering this is the extended `apps/release/unit/tickets-changed.test.ts` case from *Done when*. Put the three subjects from *Watch out* between two landing subjects and assert the result is exactly those two numbers, in input order.

The 273 count is a manual check, run with the tags available locally:

```
git log --merges --format=%s v0.15.0..v0.16.0 > /tmp/l.txt
```

Then feed the lines to `landedTickets`. Nothing in `pnpm test` or `pnpm test:integration` checks this; it can only be checked by hand. It writes outside the repository and changes no file in the worktree.

No ADR is affected: none owns the release notes, and #776 and #777 are tickets, not decisions under `doc/decisions/`. No `async` function or `Effect.run*` is added, so `effect-ratchet.baseline.json` does not change.
