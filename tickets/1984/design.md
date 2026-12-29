I've written the design note for #1984 below. It changes no seed directories, so it has no frontmatter block.

# #1984: the shape

## The decision that isn't obvious: code reads the state, the model only names the element

Changing `shownOf` alone won't turn #1968–#1972 green. In a `check:`, the model returns a value and a ref. Code then checks that the value appears in what the ref shows, and compares **the model's value** with the expected one:

- `packages/verify/src/run.ts:673-676`: `const inElement = el.success.state ? strip(value) === bare : …`
- `run.ts:685`: `if (read.ref !== 'url') actual = read.value`
- `run.ts:686`: `if (compare(step.op, actual, step.expected)) return ok`

The model never sees the expected value (`run.ts:4`: *"The model is never shown the expected value."*). Its instructions tell it to return visible text and mention no state except a checkbox's (`run.ts:69`: *"…and `checked` or `not checked` for a checkbox or radio button"*). On a chip it answers with the label, and that label is what gets compared with `selected`.

So for a **state check**, use the model only for `read.ref`. Keep the `inSnapshot` check (`run.ts:655`). Skip the value-provenance test at `run.ts:664-683`. Set `actual` to the state that code read from the element, and compare that.

Don't fix this by showing the model the expected value or by adding state words to `EXTRACT_SYSTEM`. Either way the model would become the comparer again, which is what ADR 0132 §2's `check:` row rules out (*"the model returns a value and the element it read it from, given the description only; code checks the value…"*, `doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md:64`).

The failed step's `message` would show what the model actually answered in #1968–#1972: either `got "<label>", want = "selected"`, or `provenance: "selected" is not in eN's text …`. The fix doesn't depend on which one it was, because `read.value` is no longer used for a state check.

## When a check is a state check

A check is a state check when all of these hold:

- `op` is `=` or `!=`;
- the expected value, trimmed and lower-cased, is one of `selected`, `not selected`, `pressed`, `not pressed`, `expanded`, `collapsed`;
- **the expected value was not quoted in the step**;
- the element is not a checkbox, radio or select. Those three keep the current branches in `shownOf` (`playwright.ts:69-72`).

**The quote.** The runner never sees the ticket's sentence, only the parsed step. The parser removes the quotes: `expectedValue` returns `{ value: v.slice(1, -1) }` (`packages/verify/src/cases.ts:69`). So the check step (`cases.ts:23`) needs a `quoted: boolean`, set in `parseCheck` (`cases.ts:137`).

The translation rules already have the habit this relies on: a word the sentence quotes is written quoted (`translation.ts:502-503`: *"the button says "Yes"" is `check: the confirmation button = "Yes"`*). So `= "Selected"` stays text, and `= selected` reads the state. Translations already stored as `= selected` are unquoted, so they become state checks when they are parsed again, with no new translation. That covers the stored-translation edge.

## Where each piece goes

**`ElementFacts` (`playwright.ts:30`).** It gains the raw ARIA attribute values: `aria-current`, `aria-selected`, `aria-pressed` and `aria-expanded`, each `string | null`. It holds one record for the element itself, then the ancestors inside the same control (nearest first), then the first descendant that has any of the attributes.

- `elementFacts` (`playwright.ts:44`) only collects the values.
- `shownOf` (`playwright.ts:68`) decides which record to use. This keeps the "nearest one" rule inside a pure function that unit tests can reach.
- The walk up the tree stops at the first ancestor that is itself a control (a `button`, an `a`, or an element with a `role`), and includes that ancestor.

Only one claim can't be tested at unit level: that the `evaluate` callback collects the attributes correctly. That needs a real DOM, which means `pnpm test:integration` after the merge. The unit stand-in is `shownOf` over hand-built facts, covering self, ancestor, descendant and none.

**`shownOf` returns the state next to the text.** Keep `{ text, state }` and add `aria: { selected?, pressed?, expanded? }`, already resolved:

- `aria-current` with any value except `false` gives *selected*. `aria-selected="true"` also gives *selected*. If either attribute is declared true, the result is selected. If one is declared false and none is true, it is *not selected*.
- An empty `aria-current=""` counts as false. WAI-ARIA says *"If the attribute is not present or its value is an empty string … the default value of false applies."* This is a decision; write it in the test name.
- `aria-pressed`: `true` gives *pressed* and `false` gives *not pressed*. `mixed` is reported as `mixed`, so it never equals either word.
- `aria-expanded`: `true` gives *expanded* and `false` gives *collapsed*.
- An attribute that isn't present is absent from `aria`. It is never treated as the negative.

`shownOf` can't know the expected value, so it doesn't choose between text and state. The runner chooses.

**`Page.shown` (`ports.ts:153`).** It returns the new field, and its comment (`ports.ts:147-152`) names the states. The implementation at `playwright.ts:247-252` passes the field through. The fakes that implement `shown` are in `packages/verify/unit/run.test.ts` and `translation.test.ts`, and `pnpm typecheck` will list any others. Give them `aria: {}`; don't make the field optional.

**The runner (`run.ts:654-686`).** Branch before the provenance block:

1. Map the expected word to its family: selected, pressed or expanded.
2. If `el.success.aria[family]` is missing, fail with `failReading`: `` `ref ${ref} declares no ${family} state` ``, plus `snapshotLine`.
3. Otherwise set `actual` to the resolved word and call `compare`, whose `=` and `!=` already match the whole string (`run.ts:136-142`). Because the comparison is whole, `selected` never matches `not selected`.

A failure goes through the same `continue` as the rest. Retry, a failed read (`run.ts:659-662`) and a stale page all work as they do now.

**`RULES` (`translation.ts:507-508`).** Add a line next to the checkbox rule. It names the six words, with an example: *"the first chip is selected" is `check: the first chip = selected`*. It also says that a state word the sentence quotes is written quoted. `badTranslation` (`translation.ts:462-473`) refuses only yes/no, so it already accepts these words. The required test pins that, with one quoted and one unquoted case.

**ADR 0132 §2's `check:` row (`0132…md:64`).** Extend the list that ends *"`checked` or `not checked` for a checkbox or radio button"* with the states and the rule about quoted values. This is an edit to the topic's ADR, as `CLAUDE.md` describes for `doc/decisions/`. It adds to the row and contradicts nothing in it.

## Tests that cover the ticket's trap

- A state check with `= selected` against an element whose resolved state is *not selected* goes red, and so does the reverse.
- A check with `= "Selected"` against a chip whose label is `Selected` and which has no ARIA attribute stays a text check and passes.
- A check with `= selected` against an element with no attribute goes red with *declares no selected state*. It is not read as *not selected*.
