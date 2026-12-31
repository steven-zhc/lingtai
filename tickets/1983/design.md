## Design note for #1983: `count =` counts elements by ref

### Where it goes

All of the change is in `packages/verify/src/run.ts`, in `checkValue` (`run.ts:541`). `count =` gets its own branch inside the existing two-try loop (`run.ts:559`, `for (let tries = 1; tries <= 2; tries++)`). The branch takes its own snapshot each try and makes its own `ask(...)` call with the same `callLine(step), tries` id. That keeps the call count and the call ids as they are now. The branch never reaches the `inElement` block (`run.ts:604–628`) and never calls `page.shown`. The thing counted is a ref that is in the snapshot, not text, so nothing needs to read the element.

### Decision 1: a separate prompt and schema

Add `COUNT_SYSTEM` and `COUNT_SCHEMA` next to `EXTRACT_SYSTEM`/`EXTRACT_SCHEMA` (`run.ts:66–82`). Do not add a field to the extract schema.

- **Schema:** `{ refs: string[], reason: string }`. There is no `found` and no `value`. An empty `refs` means "none on the page". Any answer that is a number would be the model counting, and ADR 0132 §2 says *"code counts it"*.
- **The other operators stay byte-for-byte the same.** `run.test.ts:488` asserts on `EXTRACT_SYSTEM`'s wording, and the ticket wants those tests unchanged.
- **Prompt content:** ask for the ref of every element that is one of the things described, once each, the outermost element of each thing, and an empty list when there are none. Like today, the expected number is never in the prompt (`run.ts:562`: *"The expected value is not in this prompt: the model reads, code compares."*).
- **Address:** leave out the address/`url` rule. A `"url"` in `refs` is then just a ref that is not in the snapshot.
- **Parsing:** add a parser `asRefs` next to `asRead` (`run.ts:205`). If the answer is not an array of strings, the result is `the model did not answer` and the try is spent, as at `run.ts:571–574`.

### Decision 2: what code does with the refs

1. Check every ref with `inSnapshot` (`run.ts:265`). At the first one missing, fail the try with the existing wording `ref ${ref} is not in the snapshot` (`run.ts:601`) and go round again. Never drop it and count the rest.
2. Drop repeats with a `Set` after validating, and count what is left.
3. Compare with `compare('count =', String(n), step.expected)`, and change `compare`'s `case 'count ='` (`run.ts:138`, today `a.split(', ').filter(Boolean).length === Number(expected)`) to numeric equality. This removes the comma split, which is the cause of "an item with a comma counts twice".
   - `compare` must stay exhaustive over `CheckOp` (`cases.ts:10`), or typecheck fails.
   - No other path reaches the count case. The page subject refuses `count =` at parse time (`cases.ts:131`, test at `parse-cases.test.ts:15`).
4. **On a red:** the message is `found N, want count = M`, followed by each found element's `snapshotLine` (`run.ts:268`).
   - When N < M, add one sentence: only elements with text or a name (a `title`, a label) are in the snapshot.
   - Use `fail`, not `failReading`. `failReading`'s `readFrom` is one element (`run.ts:273`, *"A failure that names the element the value was read from"*), and a count has none or many.
5. **Retry:** a wrong count is a failed try and gets a second try on a fresh snapshot, exactly as a failed compare does today (`run.ts:631`). The second result is final.

### What goes away

The `count = 0` special case at `run.ts:577–579` goes away. An empty `refs` list is now how "nothing found" arrives, and it goes through the same compare (`0 === 0`). Keep its pass message `nothing found: ${reason}`, because the existing `count = 0` test asserts that the step carries the reason (`run.test.ts:497–499`).

### Tests

The tests that change are `run.test.ts:491–516` (`describe('count = 0')`). They are tests of the count operator, so rewriting them does not break the rule that other operators' tests stay unchanged.

- Their fixtures use the old `{found, value, ref}` shape and need the new schema.
- In the `it.each` at `:502`, the `'count = "1"'` row no longer fails with `/^not found:/`. Move it into the new count tests as "found 0, want 1". The other three rows stay as they are.
- The fake page's snapshot is the constant `SNAP` (`run.test.ts:26`), and other tests depend on its three refs. Add an optional `snapshot` to `PageOpts` (`run.test.ts:28`), defaulting to `SNAP`, rather than editing `SNAP`. Then a test can hand in the three `generic "round N: …" [ref=e5..e7]` lines from the ticket, with `elements` holding no text for them.
- Add one test in the style of `SECRET-EXPECTED` (`run.test.ts:342`): the count prompt does not contain the expected number.

### ADR 0132

The `check:` row and the *"A group of things"* bullet are in `doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md:64` and `:77–78`.

- Edit them in place. The bullet already says *"the model returns the group, code counts it"*, so this change carries that decision out and does not contradict it. This repository edits ADRs from 0100 onward rather than superseding them (CLAUDE.md: *"A decision that changes is an edit to its topic's ADR"*).
- In the row, the sentence *"`count = 0` passes when the model finds nothing"* becomes: the model returns the refs, code checks they are in the snapshot, drops repeats and counts.
- Add that an element with neither text nor a name is not in the snapshot and so is not counted, and that the remedy is to give it a `title` or a label.

### Checks

Everything the ticket asks for is covered at unit level with the fake model and fake page. The claim that a `title`-only element gets a ref comes from the Playwright test of 2026-12-29 quoted in the ticket. The fake snapshot stands in for it, and nothing in this change needs `pnpm test:integration`.
