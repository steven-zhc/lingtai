Shape for #1892. Strip the copied title in code, where the cases agent's answer becomes `cases`. Also add one sentence to the prompt. Leave the fix-round path and the parser alone.

## Where it goes

There are exactly two places where the cases agent's whole answer becomes the file that gets committed. Both are in `packages/actions/src/acceptance-action.ts`:

- `:1587`: `let cases = casesTextOf(one.answer.document ?? '')`, the first answer.
- `:1675`: `const casesTwo = casesTextOf(two.answer.document ?? '')`, the answer after a send-back.

Both feed the text that `deps.keep({ path, document: cases, … })` commits at `:1762-1766`.

Add a small pure helper, for example `withoutExampleTitle(cases, exampleText)`, and wrap both call sites with it. It works like this:

- **The example's title:** the first non-blank line of `example.text`, but only if it starts with `# ` and not `## `. If the example has no such line, the helper does nothing.
- **What it drops:** if the first non-blank line of `cases`, trimmed, equals that title, drop it and the blank lines straight after it. Nothing else changes.

The title comes from the same `example` value the prompt was built from (`:853-869`). Both cases are already resolved there: the project's own (`deps.example()`, `own: true`) and Lingtai's built-in (`deps.template()`, `own: false`). So the project's own example is covered without extra work, and so is a project example with a different title. That is the trap in the ticket's Watch out row.

**The order is the decision that isn't obvious from the ticket.** The strip has to happen before `parseAgainst`, `checkCases`, `coverCases` and the send-back prompt, not at `keep`. Translation entries are keyed by line number: `sentenceAt` maps `st.line → sentence` (`:922-926`), and `checkCases` asks about `allSentenceLines(parsed.useCases)` (`:1609`). If line 1 were dropped only at `keep`, every committed line would move up by one and no longer match the steps file written beside it (`also: [{ path: stepsPath, document: writeSteps(entries) }]`, `:1766`).

Also add one sentence to `acceptanceText`'s `## The format` section, after both branches at `:290-292`. It should say that the example's own `# ` title line is not part of the format, and that the cases start at their first `## ` use case. That covers a heading that is copied but not identical, which the code strip won't catch. The test pins only that sentence, with `toContain`, never the whole prompt (the ticket's cost edge).

## What it does not touch

- **The parser.** `parseCases` keeps taking the first `# ` line as the title and carrying on (`packages/verify/src/cases.ts:216-218`: `if (trimmed.startsWith('# ')) { if (title === null) title = …; return }`). Files that have already landed still parse.
- **The fix-round review path.** It edits the file as it stands, one line at a time, through `applyEdits` (`packages/actions/src/case-review.ts:94-117`, which splices `e.now` into existing lines). It is never shown the example. Its prompt is `casesReviewText(i, now, …)` or `casesAnsweredText(i, now, section)` (`acceptance-action.ts:1141-1144`), and `example` appears nowhere in this file outside `:136-292` and `:853-872`.
  - So a landed file that already has the line keeps it through a round (edge 1).
  - A round has no example to copy the line from (edge 2), and every edit has to quote a ticket sentence (`case-review.ts:103-110`).
  - Don't add a strip there: it would rewrite a person's or a landed file, which is out of scope.

## Tests (`packages/actions/unit/acceptance-action.test.ts`)

The existing fixtures use `template: () => Effect.succeed('THE TEMPLATE')` (`:115`, `:407`, `:429`, `:597`, `:847`). That text has no `# ` line, so the helper does nothing and those tests don't move. Add:

1. **The helper on its own.**
   - It drops the matching title, including the blank line after it.
   - It leaves a `# ` line alone when it doesn't match.
   - It leaves `## ` alone.
   - It does nothing when the example has no title.
2. **The built-in example, through the action.** Use a template whose first line is `# Example cases`, and a fake runtime whose answer starts with `# Example cases`. The document passed to `keep` doesn't start with that line, and the `line` keys in the steps file match the committed text.
3. **A project's own example.** Use `example: () => Effect.succeed('# Our cases\n…')` and the same check. Also check that `# Example cases` is not stripped when the project's own title is different: only the example the agent was actually shown counts.
4. **The prompt sentence**, pinned with `toContain`.

Everything here is unit-level and nothing depends on `pnpm test:integration`. The build step's checks (`pnpm fmt:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`) cover it. The helper is pure and adds no `async` and no `Effect.run*`, so the effect-ratchet baseline doesn't change.
