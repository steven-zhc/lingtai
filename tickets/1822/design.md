The verify step reads `textContent`, which is empty for a form field (`packages/verify/src/playwright.ts:68-74`). The runner checks the model's value against that read (`packages/verify/src/run.ts:499-521`). One decision below changes how the runner judges a checkbox. The ticket doesn't make it, and no test would catch it.

## Shape

### 1. The decision the ticket doesn't make: a checkbox's state must match whole, not as a substring

The provenance test is a substring search. `partsInOrder` (`run.ts:187-195`) runs `text.indexOf(p, at)` on the element's text with whitespace removed (`run.ts:509-513`). Today that is right: *"code checks the value is in what that element shows, whitespace aside"* (0132 §2, `doc/decisions/0132-…md:64`). With the new read it goes wrong for a state:

- An unticked box reads `not checked`, which becomes `notchecked` once whitespace is removed.
- If the model answers `checked`, the indexOf finds it, so provenance passes.
- `actual` is then the model's value (`run.ts:523`), so `= checked` passes on an unticked box.

That is the one case this feature exists to catch, and it fails silently.

So the port says what kind of read it made, and the runner uses equality for a state. For example, `Page.shown(ref)` returns `{ text, href, state: boolean }`. When `state` is true, the test is `norm(read.value) === text` and the `href` branch doesn't apply. Every other kind keeps the substring test unchanged:

- A field holding `demo search` still satisfies `contains "demo"`.
- A multiple select's `a, b` still splits on `, ` (`run.ts:511`).

Keep the failure under the existing `provenance:` prefix. Pin with fake-page cases in `packages/verify/unit/run.test.ts`:
- an element with `state: true` and text `not checked` plus a model value `checked` fails with `provenance:`;
- the same element with model value `not checked` passes `= not checked`.

### 2. Rename the port and update the fakes it touches

`textContent` would now be a false name, so rename it in `packages/verify/src/ports.ts:110-111` (e.g. `shown`). Its doc comment states the kind table from the ticket's Edges. Keep the existing reason why it isn't `innerText` (*"CSS `text-transform` changes that"*) for the any-other-element row.

Three fakes implement `Page` and need the rename:
- `packages/verify/unit/run.test.ts:44`
- `packages/verify/unit/translation.test.ts:219`
- `apps/cli/unit/verify-machine.test.ts:35`

`rg -n textContent` finds nothing else outside `apps/site` and `apps/board`, which are DOM code unrelated to this.

### 3. The adapter: one browser call, plus a pure chooser

`playwright.ts` can be imported by the unit suite: `packages/verify/unit/chromium-install.test.ts:14` already imports from it, and `playwright-core` is *"loaded lazily inside an Effect"* (`playwright.ts:2`). So put both halves in that file:

- **`elementFacts(loc)`** is the only function that touches the browser. It makes one `loc.evaluate(el => ({ tag, type, value, checked, selected, text }), undefined, { timeout: 2000 })`:
  - `selected` is the selected options' `text` (`label`?) array;
  - `type` is the **property**, not the attribute, so an `<input>` with no `type` reads `text`;
  - the browser function must be self-contained, because Playwright serialises it.

  If the element is gone, `evaluate` rejects, `pw` maps that to `PageError` (`playwright.ts:22-26`), and the runner reports `ref …: <message>` as it does today (`run.ts:500-502`).
- **`shownOf(facts)`** is pure and exported. It picks the text by kind:
  - the ticket's text-like input types and `textarea` → `value`;
  - `select` → `selected.join(', ')`;
  - checkbox or radio → `checked` / `not checked`, with `state: true`;
  - everything else (`contenteditable`, `<input type=date|submit|…>`) → `text`, as now.

  Test it in a new `packages/verify/unit/shown.test.ts` with plain fact objects. That test is the "fake page" covering the choice that the ticket's Watch out asks for.

The `href` read stays as `playwright.ts:72` has it. Using `evaluate` instead of `inputValue()` means one round trip and one function a red `build` can name. The ticket asks for exactly that.

### 4. The model's side

There are two sentences, one in each prompt:
- In `EXTRACT_SYSTEM` (`run.ts:49-54`), *"Return the value exactly as the page shows it (its visible text, verbatim…)"* gains: a text field's value, a select's chosen option, and `checked` or `not checked` for a checkbox or radio button.
- In `RULES` (`translation.ts:399-413`), add a rule that a ticked/unticked box or radio is `= checked` / `= not checked` (*the remember-me box is ticked* → `check: the remember-me box = checked`).

Pin each with a `toContain` on the phrase `checked` or `not checked` for a checkbox or radio button. Don't pin the whole prompt.

### 5. The ADR

This change builds 0132 §2 as amended. It contradicts nothing. Remove the clause *"and a `check:` reading what a form field shows (§2), where it still reads `textContent` only"* from 0132's *Not built yet* (`doc/decisions/…0132…md:437-439`). Also remove the matching *"a field's value read by a check"* from the status line at `:3`, since it is now built. That is an in-place edit to a topic ADR, per `CLAUDE.md`'s *"A decision that changes is an edit to its topic's ADR"*.

## Edges the ticket leaves to the design

- **A stale page or a read that fails:** handled as in §3. One `evaluate` means there is no half-read state.
- **A retry:** the `last = …; continue` loop (`run.ts:499-521`) already re-snapshots and re-reads. A `state` read changes nothing there.
- **A null value:** `value` can't be null on a field. `text` (`textContent`) can, so map it with `?? ''` as `playwright.ts:73` does now.
- **Restart, two runs at once, pause:** don't apply. The read is per page, inside one use case's context.
- **Cost to later tickets:** the tests assert the `provenance:` prefix and pass/fail only, not the message.

## What checks it

`shown.test.ts` covers the choice by kind, and `run.test.ts` covers the runner (field, select, checkbox pass; plain text unchanged; `checked` against `not checked` refused). Together they stand in for a browser.

The real `evaluate` against Chromium runs only in `packages/verify/integration/` (for example `static-page.test.ts`, whose `:54` text-transform case must stay green). That half takes 803 s and runs after the merge, not in this pass. Before the merge, the unit-level claim is that `shownOf` maps each fact shape to its text.

If the serialised browser function is wrong (for instance it reads `getAttribute('type')`), only the integration half or #1821's UC5 will show it. The evidence would be in UC5's step result for *check that the search field shows "demo"*: its `status` (`passed`) and, if it failed, its `message`.
