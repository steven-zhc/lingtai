---

## Where it goes

Everything is in `packages/verify/src/translation.ts`, and the test goes in `packages/verify/unit/translation.test.ts`. Nothing else needs to change.

**The two forms already exist on this branch.** #1988 has landed here:
- `parseCheck` handles `align` and `same space` before it looks for an operator (`cases.ts:161`: *"Neither place form has an operator, so both are taken before one is looked for (#1988)"*).
- `RULES` already lists both forms (`translation.ts:498–499`).

So this ticket only adds the words around those forms and one refusal. Do not add a step kind, and do not touch `cases.ts`. The one exception: you may export `ALIGN_FORM` and `SPACE_FORM` (`cases.ts:95–96`, currently private) so the refusal can quote them instead of retyping them.

## The refusal

Put it in `badTranslation` (`translation.ts:462`), next to the yes/no rule.

**It applies to `step.kind === 'check'` only.**
- `align` and `space` are the forms the refusal points to, so they must pass.
- `style` (`cases.ts:25`, `:238`: *"a computed style of one element on the page"*) is code reading a computed value, not text, so leave it alone.
- `look:` is the one exception, covered below.

**Strip quoted text before matching.** Use the same strip `subjectOf` uses (`cases.ts:85`): `description.replace(/"[^"]*"|\u201c[^\u201d]*\u201d|`[^`]*`/g, ' ')`. Its comment already gives the reason: *"Quoted text is a label on the page and never the subject"*. This is what keeps `the line of "Upcoming Copy" does not contain "Overdue"` and a label like `"Left edge"` accepted. Check the description, and check `expected` only when `step.quoted` is absent. A quoted expected value is literal page text, as the yes/no rule already treats it at `translation.ts:469`.

**Match a closed list of words, outside quotes, case-insensitive:**

| Pattern | Comes from |
|---|---|
| a number followed by `px`, `pixel` or `pixels` | #1865, #1868 |
| `left`, `right`, `top` or `bottom` followed by `edge` or `edges` | #1864, #1866 |
| `border` or `borders` | #1867 |
| `horizontal rule` or `horizontal rules` | #1867 |
| `computed` | #1867 |
| `aligned`, `lines up`, `margin`, `padding` | the same mistake in other words |

Bare `edge` and bare `line` are never on the list (the ticket's Watch out). Keep the list as a named constant so the next false refusal is a one-line change.

**The reason the refusal gives** is what the rewrite prompt works from, so it must name what to write instead. It says, in effect:
- *where something sits is read by code*, then `ALIGN_FORM` and `SPACE_FORM`;
- a drawn line or box is a `look:`;
- an exact pixel amount or font size is not a case.

**Decision: a `look:` whose question contains a pixel amount is also refused**, with the same reason. That means the pixel pattern only, not the other words. A `look:` never fails a case (0132, `doc/decisions/0132…md:67`: *"never, until §9 says otherwise"*), so `look: is the content 16 pixels from the edge?` would be a silent green. That is the opposite of *sent back before the run*. Alignment words in a `look:` are left to the prompt. *Does one line run under the title?* is the ticket's own good `look:`, and a regex can't tell it from an alignment question.

## Stored translations are untouched without trying

`badTranslation` has one caller, `readTranslation` (`translation.ts:415`), which only sees a new answer. Stored entries go through `entryStep` and `resolve` (`translation.ts:198`, `:218`), which call `parseStep` and never the form check. Do not add the refusal there.

## The prompts

**`RULES` (`translation.ts:494`):**
- In the bullet at `:514`, change *(colour, layout, whether something is muted)* to colour, muted, bold, and a drawn line or box.
- Add a bullet for where something sits:
  - *starts where X starts* becomes `align`;
  - *N px on both sides*, or the same N on the left and the right, becomes `same space … in the window`;
  - a single number with nothing to line up with is refused, with a reason saying to name what it lines up with or leave the number out.
- The translator never sees the ticket, so the rest of the ticket's "only a number" ladder (finding what it lines up with) belongs to the case writer, not here.

**`CASE_WRITING_RULES` (`translation.ts:479`):**
- Add a position rule with one bad example (*the left edge of the title = the left edge of the logo*) and one good one (*the title and the logo line up on the left*), plus the ticket's ladder for a ticket that gives only a number.
- Qualify the last sentence. *"…or ask a question about how it looks"* must not apply to position: name what it lines up with instead.
- This constant is also in the two line-rewrite prompts, so the refusal reason and the rule say the same thing.

## Tests

Use `readTranslation` the way `describe('readTranslation')` already does (`translation.test.ts:154`). In one `it` per failure:
- refuse a text `check:` for each of the three distinct failure texts (#1864 and #1866 share one, as do #1865 and #1868);
- accept `check: the line of "Upcoming Copy" does not contain "Overdue"`;
- accept `check: align left of the ticket's title and the logo in the bar`;
- accept `check: same space left and right of the content in the window`;
- refuse a `look:` that contains `16 pixels`.

Pin the prompt words with `toMatch`, as `describe('the writing rules (#1880)')` does (`:628`). Assert that `RULES` no longer holds `layout` inside the `look:` bullet. All of this is unit-level; nothing here needs `pnpm test:integration`.
