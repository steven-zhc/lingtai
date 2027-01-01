## Design note: #2012

**Where the check goes.** The whole change in code is in the dry loop of `apps/cli/src/evals/run.ts:471-489`. It needs no new module and no change to `runCase` or `CaseResult`.

- Today each case's model is the closure at `run.ts:478`: `() => (q) => Effect.sync(() => dryAnswer(job.loaded, c, q.prompt))`. This is the one place where the text sent for each case passes through the runner. Record `q.prompt` there, in a list for that case, and keep the **first** one.
- A case's question is the exact text of its first prompt. Do not normalise it, and do not compare only part of it.
- `placeChecked` asks at most twice, and both tries build the same `placePrompt` from a fresh snapshot (`packages/verify/src/run.ts:925-931`: `for (let tries = 1; tries <= 2; tries++) { const snapshot = yield* page.snapshot() … placePrompt({ a: step.a, b: …, snapshot: snapshot.success })`).
- ADR 0133 §4 says *"The first answer is the one graded."* So the first prompt is the question. The second prompt is the same question asked again, and it adds nothing.
- Key the questions by eval name plus text. `pnpm evals --dry` with no name runs every eval, and one eval's cases are never compared with another's.

**Only under `--dry`.** The same loop also runs as the free check before a paid run (`run.ts:489-494`). A paid run has already dropped the held-out cases (`run.ts:426-430`: `parsed.dry ? asked : asked.filter((c) => !c.heldOut)`), so it could never refuse anything.

- Gate both the count and the refusal on `parsed.dry`. The paid run's output and its tests in `evals-layout.test.ts:521-611` then stay as they are.
- `--dry --held-out` runs only held-out cases, so it never refuses. This is the ticket's edge *"compares only the cases it ran"*.

**Order and output.**

- A fault still returns 1 at once (`run.ts:484`) before anything is compared. That does not change.
- Otherwise every case's line prints first. The comparison needs every case, so a repeat does not stop the run early.
- The count goes **on the existing total line**, not on a line of its own, for example `对 20 / 共 20 · 14 个不同的问题`. The use case says the output *ends with* both numbers. This also keeps `apps/cli/integration/evals-layout.test.ts:32` (`expect(out.join('\n')).toContain('对 20 / 共 20')`) true without editing it. That file is integration, and nothing can run it before the merge.
- After the total line comes one line for each held-out case that repeats. It names the held-out case and **every** ordinary case with the same text. The exit code is 1, even when every case is right.
- Two ordinary cases, or two held-out ones, with the same text only lower the count.

**The unit tests that break, and why 14 can be asserted against the fake.** `evals-layout.test.ts` asserts the last line exactly with `toBe` at `:227, :234, :237, :239, :241, :246`, so those tests change with the new format.

- The fake browser builds each page's snapshot from the case's **expected labels** only (`synthesized`, `evals-layout.test.ts:36-71`). Two cases with the same step descriptions and the same labels therefore give the same prompt in the fake, just as pages that draw the same snapshot do in Chromium.
- Counted from the `case.json` files, the fake gives 11 questions today, which is the ticket's trial figure. After the replacement it gives 14.
- So the `--dry layout` test over the real cases can assert 14. Today's cases would fail that test, because `align-1px-apart`, `align-bottom` and `off-centre-2px` repeat ordinary cases in the fake too. That failure is a useful sign the check works.
- Say in the test that this 14 is the fake's number. Only the owner's `pnpm evals --dry layout` after the merge shows what Chromium draws.
- The three tests the ticket asks for should use synthetic cases through `aligned()` (`:137`), not the real folder:
  - a held-out case with the same `input` as an ordinary one: exit 1, and both names appear on the refusal line;
  - two ordinary cases with the same `input`: exit 0, counted as 1;
  - `--held-out` over that same pair: no refusal.

**The cases test, `apps/cli/unit/evals-layout-cases.test.ts`.**

- `TABLE` (`:118`) and `PAGE_SHA256` (`:33`) lose three rows and gain three. Compute the new hashes from the pages as written.
- Both comments say the rows are *"as they were before the move"*, which becomes false for three of them. Reword the comments; keep the pins.
- Tighten `has nine to eleven faulty pages` (`:255-260`) to exactly ten.
- Add `align/missing-button` to `MISSING` (`:57`).
- Add one assertion for every case in `MISSING`: the quoted text in its `absent` appears nowhere in the page. Build the page text as `names, in each page, every element a label quotes` does (`:293-307`: text with tags stripped, plus every attribute value). Stripped text includes the `<title>`.
  - This is the unit check for *"the word 'Export' is nowhere on the page"*.
  - At `--dry` the grader refuses an `absent` only when a snapshot line starts with it (`evals/layout/grader.ts:53`). That would miss a hidden element or the page title.
  - `missing-element` has `absent: "img"`, with no quotes, so the new assertion checks nothing for it. That is expected.

**The pages.** Copy the form of `cases/align/off-left-2px/page.html`:

- one `<style>` block whose `.p` class already sets `position:absolute` and `margin:0`;
- elements placed with `style="left:…;top:…"`;
- a `<title>`. On `missing-button` the title must not say "Export".

For `search-box-by-what-it-is`, the labels `searchbox "Filter tickets"` and the "Your name" text box need elements whose role Chromium gives as `searchbox` and `textbox`. Which role a given tag produces is exactly what only the owner's post-merge `--dry` can confirm.

**ADRs.** The change does what ADR 0133 §5 decides: *"`--dry` counts the different ones, and refuses a held-out case that repeats an ordinary one."* It contradicts no accepted ADR. It changes no directory under `e2e/seeds`.
