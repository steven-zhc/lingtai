---
(no seeds)
---

Delete the frontmatter above: this ticket touches nothing under `e2e/seeds`. The note starts here.

## Shape

Three files carry the change. Nothing in `packages/verify` changes.

**1. `packages/domain/src/blocked-line.ts`**
- Add `seedOfStep(step): string | null` next to `sentenceOfStep` (`:37-40`), using the same regex (`/^given: (\S+) (.*)$/s`). It returns the step's own seed.
- Add `seed: z.string().optional()` to `BlockedLine` (`:18-34`). Use `.optional()`, not `.nullable()`: older events have no such key, and they have to parse as before.
- `blockedWords` (`:83-86`) gets one new branch, placed before the `line … blocked by tooling` branch. It applies when `part === 'seed' && !lingtaiIssue`:
  - with a name: ``line N blocked by the project's seed `<seed>` — #T``
  - with no name: `line N blocked by a seed of the project's — #T`. This covers older events, and a filing that found no name.
  - Translation and runner lines go through the existing two branches unchanged.

**2. `packages/conductor/src/tooling-filing.ts`**
- `ToolingLine` (`:55-70`) gets `readonly seedLog: string | null`. It does not get a step field. `l.sentence` is already the whole step: `conduct.ts` passes `sentence: shown.step`. So the step's seed is `seedOfStep(l.sentence)`, and the sentence for the try command is `sentenceOfStep(l.sentence)[1]`. Neither gets its own field.
- Add a pure function `seedAtFault(log, quote): string | null`:
  1. Collapse whitespace in both `log` and `quote`, using `collapse` (`:46`).
  2. Find the **last** place the quote occurs. A seed is called more than once — a `run`, then `taken-if` again, with params re-logged at `seed-loop.ts:344` — and the latest call is the one that answered.
  3. In the collapsed text before that position, take the last match of `\[(\S+) (?:run|taken-if)\] \$ `.
  4. Return the captured name, or `null` if any step finds nothing.
- Why this works: `[<label>] $ <command>` is written at `seed-loop.ts:343`. Everything after it is unprefixed until the next call: the command's output (`:350`), the `exit code` and `answer` lines (`:354-360`), and refusal messages (`:231`). So the nearest `$` above the quote is the call that produced it. That is also true when the quote is the `[book taken-if] answer: …` line itself.
- Add `seedBody(l, attempt, seedsDir)` next to `toolingBody`. `toolingBody` stays as it is, byte for byte, for translation and runner.
- The `options.recipe` already passed in to `fileTooling` gives the seeds directory: `recipe.verify?.seeds ?? DEFAULT_SEEDS`, which is how `packages/recipe/src/settings.ts:217` resolves it.
- `fileTooling` picks the body by `l.part`. It computes the name once, as `seedAtFault(l.seedLog ?? '', l.quote) ?? seedOfStep(l.sentence)`, and puts it on the returned `BlockedLine` as `seed` (left out when it is null).
- The search in `fileTooling` (`isSameFailure`) and the marker do not change.

**3. `packages/conductor/src/conduct.ts:4360-4370`**
- Add `seedLog: shown.seedLog` to the object built in `fileToolingLines`. `shown.seedLog` is declared at `attempt-steps.ts:412`.

## Decisions the ticket leaves open

- **The try command also takes `--env`.** `lingtai seed run` requires `--env` "when the recipe has more than one environment" (`apps/cli/src/commands.ts:657`). The line already carries `environment`, so the command is `lingtai seed run '<sentence>' --name <step's seed> --env <environment> --here`, with `--env` left out when `environment` is `''`.
  - `--here` is always there: without it `seed run` cuts a worktree from the base branch as pushed and runs the unchanged seed, so a repaired local seed would never be tried. `--name` and `--env` values are single-quoted unless they hold only plain characters, so an environment `web local` stays one argument.
  - Follow the CLI's usage order, sentence first (`commands.ts:656`), rather than the ticket's `--name … "<sentence>"` order.
  - Quote the sentence with single quotes, escaping `'` as `'\''`. A cases sentence can contain `"`, `$` or a backtick, and a double-quoted copy would break when pasted.
  - Put the command in a fenced block, not inline code. Inline backticks break if the sentence contains a backtick.
- **Same seed, or a different one.** When the seed at fault equals the step's seed, the body names it once. When they differ, Fix says "the seed at fault is `book`; it runs in the chain of `bookinstance`, which is the seed the command names".
- **No seed at all.** If `seedOfStep` is null too (a step not of the `given:` form), the body says *a seed of the project's* and points at the seeds directory and the `seeds.log` in place of `<seeds>/<name>/`. It still writes the try command, with no `--name`, so the CLI picks the seed by its model call (`commands.ts:657`). Filing never fails on this.
- **What the seed body keeps.** It keeps `evidenceRows` (`:72-80`) unchanged and in the same position, and the same `keyMarker`. `isSameFailure` decides by the `` Tooling part: `seed` `` row and the collapsed quote (`:189-199`). Both bodies carry both, so an old-body ticket matches a new filing and the reverse. Test this one way: build a body with the current `toolingBody` and assert `isSameFailure` is true for a matching seed `ToolingLine`, and false when the part differs.
- **The title.** `toolingTitle` and `fix(seed): …` stay as they are (#1841).

## Tests (unit, `packages/conductor/unit/` and `packages/domain/unit/`)

- **Chain test.** Build a log from the ticket's Express excerpt: `book`'s `[book taken-if] $` line, followed by unprefixed output that holds the quote. Feed it the step `given: bookinstance …`. Expect:
  - the body names `book` and `<seeds>/book/`;
  - the fenced command says `--name bookinstance` with the sentence that follows the seed name;
  - Done-when contains no `pnpm`.
- **Cut-log test.** Only output, no `$` line: falls back to `bookinstance`. With the step `do: open /` as well: *a seed of the project's*.
- **Whitespace test.** A quote that differs from the log only in newlines or runs of spaces still finds the seed.
- **Translation and runner test.** Their bodies equal the output of today's `toolingBody`.
- **`blockedWords` tests.** The three seed cases (with a name, a seed line with no `seed` key, and `lingtaiIssue` false), plus one unchanged translation case.
- **Old-text tests.** Existing tests that pin the old seed body's text get rewritten once. That rewrite is the whole cost to later tickets.

None of this needs `pnpm test:integration`. Every claim above is a pure function over strings, so `pnpm typecheck` and `HOME=/nonexistent pnpm test` cover it.

## Not an ADR conflict

0108 §25 (cited at `blocked-line.ts:4`) decides that a tooling line is filed and the attempt goes on. This changes only the words of the body and the PR line. No superseding file is needed.
