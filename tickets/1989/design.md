## Design: #1989, a tooling line is blocked straight from the judge's answer and opens no ticket

### Where it goes

Three places change, and one file is removed.

**1. The record is built in `@lingtai/domain`, as a pure function.** Add `blockedOf(...)` to `packages/domain/src/blocked-line.ts`. It takes the judge's `ToolingEvidence`, the material line it was shown (`step`, `useCase`, `caseKey`, `stepIndex`, `seedLog`) and the environment, and returns a `BlockedLine`. The record fields are the ones `fileTooling` puts together today (`tooling-filing.ts:290-301`). The seed's name keeps today's rule: `seedAtFault(seedLog, quote) ?? seedOfStep(sentence)` (`tooling-filing.ts:300`). So `seedAtFault` (`tooling-filing.ts:147-155`) moves into `blocked-line.ts` along with its `collapse`. Its tests move from `conductor/unit/tooling-filing.test.ts:356-371` to a domain unit test.

**2. `conduct.ts` maps the lines instead of filing them.** `fileToolingLines` (`conduct.ts:4369-4403`) becomes a plain `judged.lines.map(...)` that sets `blocked: blockedOf(...)` on every `tooling` line. It no longer uses `Effect.result`, `runLog.note`, `options.client` or the repository. The call at `conduct.ts:4358` stays where it is, and the import at `:441` goes.

**3. `linesReply` loses its first rule.** Delete `proposed-route.ts:322-326` (*"it could not be filed, so a person is asked"*) and the first point of its doc comment (`:290-291`).

**The file to delete** is `tooling-filing.ts`, with its test file `conductor/unit/tooling-filing.test.ts`. Everything else in it is used by nothing outside it, as far as I found: `isSameFailure`, `toolingBody`, `seedBody`, `toolingTitle`, `isLingtai`/`LINGTAI_REPOSITORY`, the retry constants and the `ToolingLine` type. A search for `isLingtai|LINGTAI_REPOSITORY` hits only that file and its test.

### The decision the ticket's *Watch out* turns on

The ticket says the line "must always carry its `blocked` record". The guarantee comes from the judge's validation, not from the route.

- **`shown` is always defined for a `tooling` line that gets this far.** `toolingOf` refuses a line the judge was not shown: *"it is not a line the judge was shown, so there is no evidence to quote"* (`judge-agent.ts:652`). `readLines` keeps only answers that pass it (`judge-agent.ts:689-696`). Neither the `shown === undefined` early return nor the `l.tooling === undefined` early return at `conduct.ts:4381` can now leave a `tooling` line without `blocked`.
  - Keep the guard so the types still narrow, but make it throw (a defect), not return the line unchanged.
  - A unit test should assert that every `tooling` line coming out of `judge()` carries `blocked`.
- **No `tooling`-without-`blocked` branch replaces the deleted rule in `linesReply`.** Rule 3 already keys on the cause, not the record: `const blocked = lines.some((l) => l.cause === 'tooling')` (`proposed-route.ts:355`).
- **The `linesReply` test** for the *Done when* item: a `tooling` line with no `blocked` and no other lines picks `rerun-blocked` (or `land-not-passed` where that is offered), never `hand-to-person`.

### Shape of `BlockedLine`

In `packages/domain/src/blocked-line.ts`, make `ticket`, `url` and `lingtaiIssue` `.optional()`, keeping `.nullable()` on the first two.

- New records omit all three.
- Old events still parse through every schema that embeds `BlockedLine`, since all of them reference this one schema: `events.ts:1468` and `:1968`, `routing.ts:115`, `run-codec.ts:153`, `action.ts:54`.
- Rewrite the doc comment at `blocked-line.ts:3-16`. It says *"the line was filed"* and describes `ticket`/`lingtaiIssue`.
- **Snapshots (0124):** the change only widens the schema and does not change the fold's output, so a cached `stream_snapshots` row still parses. No reducer-version bump is needed.

The fold's two collection points stay as they are: `attempt.ts:732` and `:772` take `l.blocked` wherever it is present. A continuation or restart keeps getting the lines from `lineRound` and `RouteDecided`, as the ticket says.

### `blockedWords`

The words depend on `part` alone. `lingtaiIssue` is no longer read, so an old record with `lingtaiIssue: true` gets the new wording too.

- `translation` / `runner`: `line N was not checked. This is a fault in Lingtai, not in your code: "<quote>"`
- `seed`: `line N was not checked: the project's seed \`x\` failed: "<quote>"`, or `a seed of the project's` where `seed` is absent or empty (today's test at `blocked-line-words.test.ts:25`).
- **An old record with `ticket !== null`** gets ` — #<ticket>` appended, as now (`blocked-line.ts:93`).

**The quote.** `blockedWords` collapses whitespace, because a newline would break the `- ` list items in both the PR (`pr-description.ts:99`) and the build evidence (`verify-action.ts:356`). It also cuts the quote to a fixed length, around 200 characters, with `…`. The stored quote can be up to `TRIAGE_TEXT_MAX = 1200` long (`triage.ts:46`, `judge-agent.ts:660`) and stays whole in the record.

**Markdown escaping is the PR's job, not `blockedWords`'s.** The build evidence is shown on the page as text, and escapes would show there as backslashes. So `blockedWords(b, quote = (q) => q)` takes a formatter that is applied to the quote only. `pr-description.ts:99` passes one that escapes the characters that matter inside a list item (`` ` * _ [ ] < > \ ``). The PR test is a quote containing a backtick, a `*` and a newline, which still comes out as one list line that renders literally.

### The ticket page

As far as I found, the page sees blocked lines only through the build step's evidence string (`verify-action.ts:335` and `:353-357`). No component under `apps/board/src` reads `BlockedLine`: searching `acceptance-view.ts`, `evidence.tsx` and `attempt-tab.tsx` for `blocked` finds no acceptance use. So the page's unit test goes on `verify-action-blocked.test.ts`, asserting the new sentence in `evidence`. The PR's test goes on `pr-description-acceptance.test.ts`; its fixture at `:102-103` still uses the old `ticket`/`lingtaiIssue` and should keep one old line, to cover the *old line with a ticket* case.

### Tests that change because the schema changed

Fixtures that set `lingtaiIssue: false` still compile and need no change: `run-attempt.test.ts:5006`, `:5241`, `:5777`; `a-judge-answers-acceptance-red-by-line.test.ts:310`, `:512`; `blocked-lines-are-the-attempts.test.ts:31`; `verify-action-blocked.test.ts:65`.

Any test that injects a `client` and expects `createIssue`/`comment` for a `tooling` line now has to expect neither. Use that file for the *Done when* item's test, one `tooling` line per part, and assert:

- the fake client's `createIssue`, `comment` and `listOpenIssues` are never called;
- the attempt lands.

### ADRs

Edit `0108 §25` in place. `doc/decisions/` is one ADR per topic, edited when the decision changes (CLAUDE.md: *"A decision that changes is an edit to its topic's ADR, not a new file beside it"*), so no superseding file is needed.

- Replace the bullet *"A `tooling` line is filed, and the attempt goes on"* (`0108-a-refusal-buys-a-round.md:720-728`) with this ticket's rule.
- Change *"lists each blocked line beside its ticket"* (`:730-732`) to the new wording.
- Rewrite the *Built (#1826)* paragraph's filing sentences (`:824-831`) to say the record is made from the answer and nothing is filed.
- Add `amended 2026-12-29` to the status line.
- In 0132, replace *"Lingtai then files it as a held `bug` in the project, naming the seed"* (`0132-…md:457-459`) with *"the line is blocked and the PR and the page name the seed"*.

### What only the log can settle

Whether a live attempt actually landed with a blocked line and no filing shows on that attempt's `RouteDecided`: `reply.lines[].blocked` is present with no `ticket` key, and no `hand-to-person` follows it. Nothing in the integration half is needed. Every claim above is covered at the unit level: `blockToolingLines` (`attempt-steps.ts`, called by `conduct.ts`'s `fileToolingLines`) is tested for every part and for the throw on a line the judge was not shown, with no ticket client anywhere in its signature, and the `linesReply` test holds that no line goes to a person for want of a filing. The wiring in `conduct.ts` is the one call to it; no test runs a whole `conduct` pass with a `tooling` answer.
