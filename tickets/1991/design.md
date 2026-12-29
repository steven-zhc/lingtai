---
seeds: []
---

# #1991: the shape

## The non-obvious part: the ticket page has no blocked line to put a link on

The PR body and the page both show the sentence, but the page only shows it as text inside another string.

- **PR body.** It gets structured lines. `pr-description.ts:109` maps `u.blocked` through `blockedWords(b, escapeMarkdown)`. `u.blocked` is `AcceptanceNotPassed.useCases[].blocked: z.array(BlockedLine)` (`action.ts:54`): *"The lines of it a judge read as the tooling's and the attempt went on with (#1826)"*. Add the link there, after the sentence, on the same list item.
- **Ticket page.** It never sees a `BlockedLine`. The sentences reach it inside the build step's evidence string. `verify-action.ts:335` builds `const said = [...hits.values()].flat().map((b) => blockedWords(b))` and joins them into `evidence` (`:340`). The page then prints that string whole: `{g?.evidence ? <pre className="gevidence">{g.evidence}</pre> : null}` (`evidence.tsx:281`). `AcceptanceView` (`acceptance-view.ts`) has no blocked field; it is read from `allure-results/`.

So the page needs new plumbing. Do not parse the `<pre>` text.

- `buildAttempt` already folds the run with the one reducer: `const state = reduceAttempt(run)` (`task.ts:1797`).
- `AttemptState.blockedLines` (`attempt.ts:272`) holds *"The failed lines a judge read as the tooling's … from every route that named one"*.
- Carry `state.blockedLines ?? []` through `presentAttempt` onto `AttemptView`.
- In the build row (`evidence.tsx`, beside `<AcceptanceBlock>` at `:279`), draw one line per blocked line: `blockedWords(b)` and, where the function gives one, `<a href target="_blank" rel="noreferrer">Report it to Lingtai</a>`. That is the same anchor pattern as `on-your-branch.tsx:24` and `page.tsx:170`.
- Leave the `<pre>` alone. The sentence will appear twice in the build row; that is the price of not editing what an old event's evidence says.

Whether a given attempt actually folds lines into `blockedLines` is settled by the log, not by this note. Look for a `StepRedone` or route event whose `data.blockedLines` is non-empty on the run stream; `attempt.ts:716–775` folds those. The page test does not need the log: it hands `StepRows` the `{ useCase, words, link }` lines directly, so it covers the anchor and not the `presentAttempt` mapping; `attempt-tab.tsx` passes only the lines whose use case is still not passed in this attempt's newest, non-stale results, because the reducer accumulates every line ever blocked.

## The function

Put it in `packages/domain/src/blocked-line.ts`, beside `blockedWords`. It is already exported through `index.ts:2`, and both the board and `pr-description.ts` import from there. It is `reportLink(b: BlockedLine, version: string): string | null`. It returns `null` in two cases:

- `b.part === 'seed'`;
- `b.ticket` is set (an old line; `blockedWords` already appends ` — #N` at `:148`).

Nothing branches on the project, so Lingtai's own project gets the link with no extra code.

### Decisions to write down

- **The version.** Import the root `package.json` the same way `apps/cli/src/version.ts:3` does (`import workspace from '../../../package.json' with { type: 'json' }`). `resolveJsonModule` is on in `tsconfig.base.json:7`. `lingtai-version.ts` exports it as `LINGTAI_VERSION`, and callers pass it as the second argument, so `reportLink` stays pure.
- **The base URL.** `LINGTAI_URL` is in `packages/github/src/manifest.ts:42`. If `packages/domain/package.json` does not already depend on `@lingtai/github`, do not add that dependency for one string. Write `https://github.com/steven-zhc/lingtai/issues/new` in domain, and add a line in a github unit test that holds the two equal.
- **The full quote, not the display quote.** The form gets `b.quote` as written, line breaks kept. It does not get `blockedWords`' 200-character, whitespace-collapsed copy (`QUOTE_MAX`, `:90`, `:146–147`); the 20,000-character test only means something against the full quote. In `evidence`, put the quote in a fenced block whose fence is one backtick longer than the longest run of backticks in the quote. Then Markdown inside it stays text once the issue is filed.
- **Home paths.** Replace them by pattern, not with `os.homedir()`. A pure function cannot read the home directory, and the board may run on a different host from the conductor whose path it shows. Rewrite `/Users/<name>/`, `/home/<name>/` and `C:\Users\<name>\` to `~/`.
- **Encoding.** Use `URLSearchParams`, or `encodeURIComponent` per value, and then also encode `(`, `)`, `'`, `!` and `*`. `encodeURIComponent` leaves those alone, and a bare `)` ends a `[Report it to Lingtai](…)` link in the PR body. The link text is fixed; only the address carries the person's words, so `escapeMarkdown` never touches the address.
- **The 6,000-character cap.**
  - Measure the cap on the encoded address, because one emoji is 12 encoded characters.
  - Cut the quote first, then the sentence, and mark each cut with `… (cut)`.
  - Cut by code point (`Array.from`), never with `.slice` on UTF-16 units. `encodeURIComponent` throws `URIError` on a lone surrogate, so a cut through an emoji would throw instead of producing a link.
  - Loop or binary-search on the raw length until the encoded total fits.
- **Fields filled.** Fill `title`, `problem`, `want`, `watch-out` and `evidence` with the ticket's text, plus `template=bug.yml`. Leave `done-when` out of the query rather than sending it empty.
  - The title is a fixed string for each part (`runner` / `translation`). It never contains the use case's name or the sentence.
  - `useCase`, `environment`, `caseKey` and `line` are never in the address. Only `b.sentence`, `b.part`, `b.quote` and the version are.

## Tests

All of these are unit tests; nothing here needs `test:integration`.

- **`packages/domain/unit/blocked-line-words.test.ts`** (it exists) or a new file beside it. Cover:
  - each part;
  - a seed, which gets `null`;
  - a line with `ticket`, which gets `null`;
  - a 20,000-character quote, under the cap and showing the cut mark;
  - an emoji placed right at the cut, which must not throw;
  - Markdown, `#`, `&`, brackets and line breaks, which round-trip through `new URL(link).searchParams.get(...)` unchanged;
  - `)`, which does not appear raw in the address;
  - a `/Users/x/…` path, which comes out as `~/…`.
- **The `bug.yml` check.** It reads `.github/ISSUE_TEMPLATE/bug.yml` from the repo the way `packages/actions/unit/tamper-watch.test.ts:34` reads `doc/tamper-watch.md`, a precedent for a unit test reading a checked-in file. `@lingtai/domain` has no `yaml` dependency (only conductor, env, project, recipe, setup, verify and cli do), so match `^\s+id: (\S+)$` rather than adding one. Fail on any query key except `template` and `title` that is not among those ids.
- **The page.** `apps/board/unit/acceptance-block.test.tsx` exists. Put the new test beside it, against the build row that draws the blocked lines: the anchor is there with `target="_blank"`, and a seed line has no anchor.
- **The PR body.** A `prDescription` test where a use case has a runner line contains `[Report it to Lingtai](https://github.com/steven-zhc/lingtai/issues/new?template=bug.yml&`.

`verify-action.ts:335`'s evidence string stays without the link. The step's evidence is a log; the link belongs only where the ticket put it.
