The ticket leaves one trap that will cost bytes, plus three places it does not name where text is still joined at the call site. Each is decided below.

## Where each builder goes

Each builder sits beside the constants it already uses, and an eval in `apps/cli` can import it through an entry point that already exists. The evals import by package name, never by a `src/` path (`apps/cli/src/triage.ts:29-36` imports from `@lingtai/conductor/triage`).

| Prompt | Builder, file | Reached by |
|---|---|---|
| PR summary | `prSummaryPrompt`, `packages/conductor/src/pr-summary.ts`, beside `BRIEF`/`TOPUP_BRIEF` (`:53`, `:67`) | `packages/conductor/src/index.ts:195`, which already re-exports `joinedSinceSummary` and `parseSummary` from this file |
| Landed ticket's record | `ticketFilePrompt`, `packages/conductor/src/ticket-file.ts`, beside `parseTicketFileAnswer` (`:41`), which `conduct.ts:146` already imports | the same import in `conduct.ts`, plus the conductor index |
| Triage | `triageBrief` stays the builder (`packages/conductor/src/triage.ts:198`) and gains a required `reading: 'served' \| 'checkout'` | `@lingtai/conductor/triage`, unchanged |
| Act, read, look | in `packages/verify/src/run.ts`, each beside its `*_SYSTEM` | `packages/verify/src/index.ts:33`, beside `ACT_SCHEMA`/`EXTRACT_SCHEMA`/`JUDGE_SCHEMA` |
| Seed params | `paramsPrompt` (`packages/verify/src/seed-loop.ts:180`), exported | `packages/verify/src/index.ts:42`, beside `makeSeedPort` |

**Do not name the screenshot builder `judgePrompt`.** That name is already the conductor's judge (`packages/conductor/src/judge-agent.ts:99`, which ADR 0133's Context cites), and the evals import both packages. Use `lookPrompt`, after the step it serves: *"`look:` (ADR 0132 §10): one screenshot of its own, on disk before the call, one question"* (`run.ts:425`).

## The trap: move the expression as it is, never rewrite it as a template

The PR summary is an array joined with `'\n'` whose elements start and end with `\n` themselves (`pr-summary.ts:187-197`). For example, `'\n# The tickets\n'` and the recipe's part `['\n', call.prompt]` each give runs of blank lines that are easy to "tidy" away. `promptVersion` is the length (`pr-summary@${prompt.length}`, `pr-summary.ts:201`; `ticket-file@…`, `conduct.ts:4816`; `triage@…`, `apps/cli/src/triage.ts:1471`). So one dropped newline changes the version the log records.

Move each array or template literal verbatim and turn its free variables into parameters.

**How to prove the bytes did not change, at unit level:** write each whole-text expectation first and run it against the unmoved code, through the fakes that already capture the prompt. Then move the code and keep the same literal for the new function's test. The existing capture points are:

- `packages/conductor/unit/pr-summary.test.ts:127` (`w.prompts.push(request.prompt)`)
- `apps/cli/unit/triage.test.ts:428` and `:900`, where the `RunPrompted` prompt equals what the runtime was handed
- verify's fake model in `packages/verify/unit/run.test.ts`

The landed-record prompt has no cheap fake through `conduct.ts`. Its stand-in is the verbatim move plus a test that fixes the whole text, including all four `null` fallbacks: `'(none)'`, `'(none)'`, `'(there is no note)'`, `'(unreadable)'` (`conduct.ts:4802-4805`).

Nothing here needs `pnpm test:integration`. After it lands, the log shows whether the bytes held: `RunPrompted.data.promptVersion` for the same input is the same `…@N` as before.

## Decisions the ticket does not make

**1. The PR summary's per-ticket text is part of the prompt, so the read splits from the words.** Each ticket's block is built inside an Effect, `describeItem` (`pr-summary.ts:107-140`), after a GitHub read and a `git diff --stat`. The caller keeps both reads. The builder gets, per ticket, `{ ticket, title, mergeCommit, body, stat }`. Here `body` and `stat` are each `{ text } | { unread: reason }`, so the builder owns every word, including:

- `(the body could not be read: …)`
- `(no body)`
- `(the diffstat could not be read: git exited N)`
- `(empty)`

The reason is data: the caught error's message, or `git exited ${code}`.

The builder also takes:
- `at`
- the PR's `resolutions`, so the conflict lines (`:176-182`) are built inside, and only when `at === 'submit'`
- the `outsideMerged` list (`outsideLines`, `:272`, moves inside)
- the current `summary` (`{ title, text } | null`), so `current` (`:183-186`) is built inside
- the recipe's `prompt?`

The early return when there are no items and no outside merges (`:173`) is control flow and stays at the caller.

**2. The seed params retry is a join at the call site too.** This one is not in the ticket. `prompt: again === '' ? basePrompt : \`${basePrompt}\n\n${again}\`` (`seed-loop.ts:286`), with the sentence written at `:312`.

`paramsPrompt` gains an optional `refused?: string`, which is `checked.why`, and owns the sentence *"Your last answer was refused: … Answer again, setting at most one param of each one-of group."* When `refused` is absent the text is today's. That is the only form the eval grades: ADR 0133 §3, *"Where production asks again after an answer it refused, the eval grades the first answer."* So §2's *"A builder that is not exported gets an `export`, and nothing else changes in it"* still holds for everything an eval reads. 0133 is `proposed`, not accepted (its line 3), so no superseding file is needed either way.

`expand(sentence, deps.vars)` (`:278`) stays at the caller: the builder takes the expanded sentence.

**3. The runner has five call-site templates, not three, and all five move.** Besides act (`run.ts:585`), extract (`:673`) and look (`:415`), the same pattern is used at:
- `COUNT_SYSTEM` (`:642`), which is the read a `check … count =` makes
- `PLACE_SYSTEM` (`:777`), for `align`/`space`, #1988

Leaving them would keep two joins in the file the evals for act and read come from. The builders take only what the template uses:

| Builder | Takes | Optional part |
|---|---|---|
| `actPrompt` | `{ instruction, snapshot }` | none |
| `extractPrompt` | `{ description, snapshot, address: string \| null }` | `address` is `page.url()` only when `subjectOf` says `'address'` (`:619`), decided by the caller; `null` gives today's text with no `Page address:` block |
| `countPrompt` | `{ description, snapshot }` | none |
| `placePrompt` | `{ a, b: string \| null, snapshot }` | `b` is `null` for the window |
| `lookPrompt` | `{ question, path }` | none |

`lookPrompt` serves both `look:` and `taken-when:`, through `shoot` (`:398`). The `read: where.path` passed beside it (`:419`) is a call option, not prompt text, so it stays. Where a builder has no optional part, the "every optional part absent" test is the full-input test, and the test says so.

**4. Triage's argument is required, not defaulted.** The caller passes `reading: full ? 'checkout' : 'served'`, using the `full` computed at `apps/cli/src/triage.ts:1362`. The paragraph *"Inspect the checked-out files directly…"* (`:1453-1455`) moves into `triageBrief` after everything it builds today, the recipe's `prompt` included, exactly where `+` puts it now.

It is required so that an eval has to choose one way of reading rather than silently getting `served`. `roundsLeft` is unchanged: the caller still passes `0` for `full`.

**5. Purity.** The landed-record call's `callId` uses `Clock.currentTimeMillis` (`conduct.ts:4807`), and the PR summary's reads go through `ports`. Both stay at the call site. Every builder is a plain function: no `Effect`, no `async`, so `effect-ratchet.baseline.json` can only stay where it is.

## Not decided here, on purpose

`joinedSinceSummary`/`outsideSinceSummary` (`pr-summary.ts:171-172`) choose which items are told. That is selection, not text, and stays at the caller.

The verify prompts carry no `promptVersion` today (nothing under `packages/verify/src` records one). Adding one is a change of behaviour and belongs to the evals.

No seed under `e2e/seeds` changes.
