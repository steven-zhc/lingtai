## Where it goes

The fix touches three files under `packages/verify`, plus one new port method. No seed directory changes, so the note has no frontmatter.

**1. One classifier for the subject, in `cases.ts`.** Export one function, `subjectOf(description): 'page' | 'address' | 'thing'`. The parser, the runner and the tests all call it, so it is the only place that decides what a check reads. The address test goes **first**, after quoted text is stripped (a quoted label such as `the line of "URL"` is a thing), and matches the head noun (`the address`, `the URL`, `this tab's address`) or `address|url of the page|tab`. The page test matches the **whole** description: `the page`, `this page`, `the whole page`, `the page now open`, `the page shown`, ignoring case and with optional trailing punctuation. The order matters because the address form already in use says "page": `check: the address of the page now open matches /pr/2$` appears in `packages/verify/test/1547.md:17`, `doc/experiments/022/1547.md:17` and six lines of `doc/design/zh/acceptance-guide.md:460-494`. A loose page test that ran first would send those to the page text and break every one of them. Add a unit test that pins `the address of the page now open` to `'address'`.

**2. The refusal goes in `parseStep`, not in the translator's prompt alone.** `badTranslation` already passes every translated line through `parseStep` (`translation.ts:465`, `const parsed = parseStep(line, m[1]!, m[2]!.trim())`). A refusal placed in the check branch of `parseStep` (`cases.ts:103-117`, beside `count = needs a non-negative integer`) therefore covers the translator's output and a hand-written `cases.md` line in one place. The rule: if `subjectOf` returns `'page'` and the op is anything other than `contains` or `does not contain`, return `{ reason }`. The reason says to name a thing on the page, or use `contains`/`does not contain`. That is the ticket's edge, enforced in code. The `RULES` edit (`translation.ts:475-497`) only gives the model the reason ahead of time: one line saying `the page` takes `contains`/`does not contain` only and is read by code, and that the address is a check subject only when the sentence names it. Line 482's "(an element, a line, an address)" becomes "(an element, a line, the page, the address)".

What this costs: a cases file that already holds `check: the page = …` stops parsing. Its line lands in `refusals` (`cases.ts:210`/`:277`) instead of running and reading the URL. That is intended, since the old result was wrong either way. No case in this repository is written that way; the only `check: the page …` in the tree is the quoted evidence in `doc/milestone/0.17.0/acceptance-zh.md:139,760`.

**3. A new port method: `Page.text(): Effect<string, PageError>`** in `ports.ts:136-158`. The Playwright side evaluates `document.body.innerText`. The fake in `unit/run.test.ts:37-69` gets a `text?: string` option, and its call is recorded in `log` so a test can see the read happened. Do not reuse `shown`. Its doc comment explains why it uses `textContent`: "anything else its `textContent` (not `innerText`: CSS `text-transform` changes that)" (`ports.ts:146-147`). The page needs the opposite choice, and the ticket names `innerText`. `innerText` drops hidden nodes, and that is what makes `contains` mean *visible*. It also applies `text-transform`. That fits 0132 §2's "the expected value is the page's own words, … case and punctuation as shown" (ADR `0132…md:91-92`). Put that reason in the new method's doc comment so nobody "fixes" it back to `textContent`.

**4. The runner branches before the extractor.** At the top of `checkValue` (`run.ts:517`), if `subjectOf(step.description) === 'page'`:
- read `page.text()` **once**, outside the two-try loop;
- a `PageError` returns `broken(…)`, the same way a failed snapshot does (`run.ts:522`);
- otherwise return `compare(step.op, text, step.expected)` (`run.ts:125-141`, which already collapses whitespace through `norm`).

Do not retry. The loop at `run.ts:520` exists because the model can misread, and code reading the DOM does not. The current page is whatever `page` is bound to now, so a tab the page opened is already handled by `act`'s `tab` and needs no work here. On red, do not print the whole page. For `contains`, write *the page's text does not contain "X"*. For `does not contain`, quote about 80 characters around the first match, so the reader sees where it appeared. Use `failReading` with the location `the page`, matching how `the address` is passed at `run.ts:588`.

For every other description, the extractor path stays as it is, with two changes:
- The `Page address: ${page.url()}` line in the prompt (`run.ts:525`) is included **only** when `subjectOf` returns `'address'`. A model that is not shown the address cannot offer it.
- At `run.ts:547`, before `isAddress`: if `read.ref === 'url'` and the subject is not `'address'`, set `last = fail('misread: …')` and `continue`. That uses the second try like the other provenance failures at `:544`, `:549` and `:555`, and the final message names the misread.

`EXTRACT_SYSTEM`'s third line (`run.ts:68`, "When the description asks for the page's address, return it with ref "url".") becomes "Only when the description names the address or the URL, return the address with ref "url"; never for any other description." The test at `run.test.ts:963` keeps passing. Add one assertion on the new sentence.

## Tests (unit, `unit/run.test.ts` and `unit/parse-cases.test.ts`)

The four `Done when` boxes, plus the trap in `Watch out`, each as a test. Every page-check test asserts `prompts.length === 0` from `modelOf` (`run.test.ts:79-89`): that is the claim that no model was called.
- `the page contains "2 of 3 copies available"` against text where that line is broken across whitespace: **green**.
- The same against text without it: **red**.
- `the page does not contain "Overdue"` against text that contains it: **red**. This is the test `Watch out` asks for, and it carries the regression. The page's `url` must not contain "Overdue" and must not equal the text, so the test fails if the old read-the-address path ever comes back.
- `the line of "X" contains …` answered with `ref: 'url'`: the step fails, the message says `misread`, and `prompts.length === 2`.
- `run.test.ts:366` and `:458` stay green unchanged. They are the address-still-reads cases, and their descriptions (`the address of the page now open`, `the address`) exercise the classifier's order.
- One prompt assertion: for a non-address check, the prompt does not contain `Page address:`.
- `parseStep`: `the page = "x"`, `the page matches x` and `the page count = 1` are refused with the reason; `the page contains "x"` parses.

Everything above runs under `pnpm test`; none of it needs `pnpm test:integration`. The Playwright `text()` body is one `evaluate` call. Its only check is the integration half (803 s, out of reach here). The unit stand-in is the fake's `text` option together with the runner tests above. Keep the real method to that one line so there is nothing in it to get wrong.

## Edges not in the ticket, decided

- **A read that fails:** `broken`, never `failed`. It is the environment, not the verdict, the same as `run.ts:522`.
- **Retry:** none for a page check, as above. The misread `url` answer spends one of the two model tries.
- **Null or unknown:** an empty `body` (blank page) gives `''`. `contains` is red, which is right. `does not contain` is green, and 0132 §2's anchor rule (`0132…md:87-90`, "a positive check on the same page comes before it") is what guards that case. Enforcing the anchor is the next ticket and out of scope here, so do not add a guard for it.
- **Restart:** the daemon loads `packages/verify` at start, so the fix reaches acceptance runs only after `lingtai restart` (#1858). The PR body says so. Whether a run used the new code shows on the step in Allure: a page check with no model call in its step record. The run's `ConductorStarted` commit says which code the daemon was running.

No ADR is contradicted. This builds 0132 §2 as amended in `054e169e3`, and the 0132 table row at line 64 already says "(or is the page's address, only when the description names the address)", so 0132 needs no edit.
