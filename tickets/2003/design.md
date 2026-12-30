## Design note: #2003, a `before` picture with a mark on the element a `do:` acted on

### Where it goes

All of it is in `packages/verify`. You change `run.ts` (`doInstruction` and the step loop), `ports.ts` (`Page.picture`), `playwright.ts` (the picture's restore), `result.ts` (`StepOutcome`), `marks.ts` (the `says` words) and `allure.ts`. Nothing outside the package changes shape. The other `picture:` fakes (`apps/cli/unit/evals-layout.test.ts`, `verify-machine.test.ts`, `verify-run-seed.test.ts`) still compile, because the new parameter is optional.

### 1. `Page.picture` gets an option not to put the scroll back

Today `picture` always puts the scroll back. The step's work runs as `taken.pipe(Effect.ensuring(pw(() => page.evaluate(RESTORE)) …))` (`playwright.ts:588`), and the port promises it "puts every scroll position back" (`ports.ts:233-237`). The ticket says an element outside the window "is scrolled to … and the page is not scrolled back". So add `picture(targets, opts?: { restore?: boolean })`, defaulting to `true`, which leaves every #1998 caller as it is. `doInstruction` passes `{ restore: false }`.

- **When `restore` is false**, skip `RESTORE`'s scrolling but still drop `window.__lingtaiScroll` (`picture-scripts.ts:203-204`). Otherwise a later `RESTORE` after a failed `PREPARE` would replay a stale list.
- **Nothing needs building for "not scrolled to".** `PREPARE` already does it: "one already wholly in the window is left alone, because a menu that closes when the page scrolls would be gone for the next step" (`picture-scripts.ts` doc on `PREPARE`). `integration/picture.test.ts:202` already holds it: *an element already wholly in the window is not scrolled to, not even for a moment*.
- **Add one integration case next to `:157`**: with `restore: false`, an element below the fold is scrolled to and stays scrolled. It is written and not run (803 s). The unit test that stands in for it is in §5.

### 2. In `doInstruction`: take the picture, act, then write the marks

The picture goes between `inSnapshot` (`run.ts:659`) and `page.act` (`run.ts:660`), and only when `ref !== null && act.action !== 'scroll'`.

- **`scroll` gets no `before`**, even with a ref. Taking the picture of an element outside the window *is* that scroll (`PREPARE` → `scrollIntoView`), so `before` would show the result of the act. The ticket also lists "the page scrolled" with the acts that have one picture.
- **`tab` and a page key** (`run.ts:631`, `:652-655`) keep `ref === null`, so they are untouched, as the ticket's "act with no element" requires.

Order:

1. `const pic = yield* page.picture([{ ref }], { restore: false }).pipe(Effect.result)`. A `Failure` means no `before` and nothing else changes. This is the opposite of the picture taken after: that one is "evidence the step owes" and makes the step broken (`run.ts:1075`). `before` never does.
2. `if (deps.signal.aborted) return broken('interrupted')`, the same guard as `run.ts:498`. The steps race the abort (`run.ts:1178`), but nothing interrupts the gap between the picture finishing and `act` starting. This check closes it, so the act is not made. The step then reports the way an interrupted step does today (`run.ts:1184-1192`: `broken`, `interrupted`, `screenshot: null`), and `before` is dropped with it.
3. `page.act(...)`.
4. Only now call `marksOf(plan, pic.success)`. **The marks are built after the act on purpose**, because `says` depends on whether the act failed. The plan is `{ targets: [{ name, ref }], says, expected: null, found: null, compared: null }`.

**Retries.** `doInstruction` only goes round again for an answer that never came (`run.ts:641-644`), before any ref exists. At most one try reaches the act, so "the last try's pictures" holds with no extra code.

### 3. How `before` gets to the result, without marks on the picture after

- Add `before?: { png: Uint8Array; marks: Marks }` to `Done` (`run.ts:342`).
- Add `before?: { screenshot: Uint8Array; marks: Marks }` to `StepOutcome` (`result.ts:26-28`).
- In the loop, copy it from **`done`, not `final`**. When the picture after fails, `final` is replaced with a broken step (`run.ts:1076`), and `before` must survive that.
- A `do:` that acted on an element has **no `done.mark`**, so the loop's `marks` (`run.ts:1060-1068`) stays undefined and the picture after has no marks. That is what the ticket asks.

**No element found** uses the path that is already there. Wrap the three no-element returns in `marked(fail(…), noElement(\`Nothing was found for "${instruction}".\`, null))`, the pattern `checkValue` uses at `run.ts:690`:

- `the model did not answer` (`:644`);
- `no element:` (`:658`);
- `ref … is not in the snapshot` (`:659`).

The loop then calls `page.picture([])` and writes marks with no box beside the picture after (`:1061-1068`). So the rule is: the marks belong to `before` when there is one, and to the picture after when there is not. The ticket's two sentences agree under that reading, and it is the reading the code takes.

### 4. The words: a pure helper in `marks.ts`

Add something like `saysAct(action, instruction, value, failed)`, next to `saysReads`:

- **The name** is the instruction minus a leading imperative verb, when that verb belongs to the action: *click/tap/select/choose/press/open* for `click`, *type/enter/fill* for `fill`, and so on. For `fill`, also strip a leading `"<value>" into|in`. When no verb matches, the name is the whole instruction. Instructions are free text: `do: remove "Dune"` (fixture names in `unit/allure.test.ts`) has no click verb, so the fallback is what keeps it honest.
- **The sentences**:
  - `Clicked "the first book".`
  - `Typed "Dune" into "the title".` The value is `act.value`, verbatim.
  - `Pressed "Enter" on "…".`
  - `Hovered over "…".`
  - A failed act: `Clicking "the first book" failed.` The error stays in the step's `message`, where `run.ts:662` already puts it, and does not go into `says`.
- **Tests**: unit-test the ticket's two examples and the fallback.

### 5. `toAllure`

Append two attachments after the existing ones, only when `s.before` is defined: `before` (`image/png`) and `before marks` (`application/json`).

**The names have to differ from `screenshot` and `marks`.** Both readers take the first attachment with an exact name:

- `acceptance-view.ts:143-146`: `find((x) => x?.name === name)`;
- `verify-machine.ts:387`: `a.name === 'screenshot'`.

A second `screenshot` placed first would quietly become the picture after for the board and for `readOf`.

Putting the new attachments last, and only when `before` is there, is what makes "a `do:` with none is byte for byte what it was" hold, including the `newId()` call order. Old results carry neither name, and both readers ignore names they do not know.

### Tests: what stands in for what nothing can run

- **The fake page.** Change the fake in `unit/run.test.ts:104` to log the option, e.g. `picture e1 keep` for `restore: false`.
- **"Not scrolled to" / "not scrolled back".** The unit claim that stands in is the log order `snapshot … → picture e1 keep → act click e1`, with no `seen`, no `act scroll` and no second `picture` before the act. The browser half is `PREPARE`'s, already covered at `integration/picture.test.ts:202`, plus the new not-put-back case from §1.
- **"An act still runs when `before` fails".** Use `pictureFails`: the log still has `act`, the status equals the one in the same run without `pictureFails`, and there is no `before`. A `do:` takes its picture after through `page.screenshot()`, because it has no plan, so `pictureFails` does not touch that picture.
- **A failed act** (`actFails`) keeps `before`, and the marks say it failed.
- **The real-Chromium case** (a click that removes its button) goes in `integration/`. It is written and not run.

### Edges the ticket leaves open, and the decision for each

- **A ref that is gone by the time of the picture**: `picture` answers with no handle within 1 s (`playwright.ts:540-541`), so `before` is a picture with no box, and the act runs and fails on its own. Keep that `before` as it is, because it shows what was there.
- **A picture that does not fit in the window** (an element bigger than the window): `picture` falls back to a whole-page shot (`playwright.ts:568`). Accept that. It is #1998's rule and it is rare for a single element.
- **Time**: there is no event for it. The before/after measurement is each step's `start`/`stop` in the Allure result, which the operator reads.
- **Ratchet**: nothing here needs `async` or `Effect.run*`. Every new call is `.pipe(Effect.result)` inside the existing `Effect.gen`.
- **Seeds**: none change.
- **ADRs**: nothing contradicts ADR 0134 §2.
