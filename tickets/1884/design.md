## The decision the ticket leaves open: a sentence about order becomes a `look:`

The ticket's own example, *"the line containing "A" comes before the line containing "B""*, has no `check:` form to become. A check reads one element and compares its value. The operators are `=`, `!=`, `contains`, `does not contain`, `matches` and `count =` (`packages/verify/src/cases.ts:90`: `'check needs one of =, !=, contains, does not contain, matches, count ='`). The runner sends the model one description and gets back one element: *"You get a description of one thing on the page and an accessibility snapshot where elements carry [ref=eN]"* (`packages/verify/src/run.ts:67`). Nothing compares the positions of two rows.

The form check's prompt sends a layout sentence to `look:`: *"A sentence about how the page LOOKS (colour, layout, whether something is muted) is a `look:`"* (`translation.ts:505`). The ticket keeps that prompt unchanged (Out of scope). So an ordering sentence will become a `look:` like "does the line containing "Loaned Copy" stand above the line containing "Shelf Copy"?". That is correct, and nothing in the translation path needs to change.

Don't steer the cases agent toward a code check of order. The obvious one, `check: the line after the line containing "A" contains "B"`, measures position again: with demo data between the two rows it is false while the claim is true. That is the failure this ticket is about. So the new rule in `CASE_WRITING_RULES` should not read as if every relation between the case's own rows is code. Write it like this:

- Counts and contents are checked over the rows found by their seeded values, e.g. `count =` over *the lines containing "Foundation"*. The runner reads that with one description, so it works as code.
- Order between the case's own rows is said as the sentence the ticket gives. It is fine for that sentence to become a `look:`.

This also tells you what the keep-every-claim sentence in the two change prompts must allow. When the only step for an ordering claim is a position check, it is replaced by the "comes before" sentence, which the form check will turn into a `look:`. Treat that as the expected outcome, not a fallback.

## One more count to reword

The ticket names `translation.ts:481` and `:483`. The rule's last sentence (`:487-488`) also offers a count: *"Where the ticket gives no exact words, check a fragment it does quote, a count, or ask a question about how it looks."* Make it the same kind of count as the other two, *a count of the case's own rows*, so the rule does not contradict itself in the same paragraph. Keep the words *word for word* and *waiting on you* in that paragraph; `translation.test.ts:627-628` pins them.

## Where the sentence goes in the two change prompts

In both prompts the parenthesis *"empty removes it"* is where deleting gets offered (`acceptance-action.ts:487`, `:533`). Put the keep-a-step sentence right next to it, not after `${CASE_WRITING_RULES}`. A reader editing one line should meet the limit at the same point where deletion is offered.

- **Review prompt** (`:486-490`): the replacement is a line in the same edits list, quoting the same ticket sentence.
- **Person's-answer prompt** (`:532-535`): the replacement quotes the answer. The only claims that may go are the ones the answer drops.

## Checks

This is text only, so `pnpm typecheck` and `HOME=/nonexistent pnpm test` cover it. `acceptance-action.test.ts:706` checks that the prompt includes `CASE_WRITING_RULES`, and `translation.test.ts:623` checks that `FORM_RULES` still says *`count = 0`, which is allowed*. Neither depends on the new wording, so no test change is needed. If you want a pin, add one assertion per change prompt that the keep-a-step sentence is there. Don't pin the full wording of `CASE_WRITING_RULES`: every later ticket that rewords it would go red.
