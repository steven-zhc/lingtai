Design note for #1841: building the title from `expected`

**Where it goes.** Add one exported pure function, `toolingTitle(part, expected): string`, in `packages/conductor/src/tooling-filing.ts`, next to `toolingBody`. `toolingBody` is the existing exported pure helper (`tooling-filing.ts:83`: *"The body of the held bug ticket: the house shape, written to be worked from."*). Replace the template literal in `createIssue` (`tooling-filing.ts:226–229`) with a call to it. Nothing else in `fileTooling` changes. `isSameFailure` (`tooling-filing.ts:162–172`) and `evidenceRows` (`:72–80`) are untouched, and so is the marker appended at `:230`. Because the title is computed from `l` alone, each retry in `tries` builds the same string.

**Order of operations. This is the decision the ticket leaves implicit, and the order matters:**

1. Collapse whitespace (keep the existing `/\s+/g` → `' '`) and trim.
2. Take the first sentence: everything up to the first `. ` / `? ` / `! `.
3. If `fix(<part>): ` plus that sentence is still over 80, cut it before the first clause joiner. Split on `, so `, `, or `, `, but ` and `; `. Joiners are applied only when the sentence is over budget, so a short sentence keeps its whole meaning.
4. Lower-case the first letter only when the first word matches `^[A-Z][a-z]+$` once trailing `'s`/punctuation is removed. `URL`, `make.ts` and `` `taken-if` `` don't match, so they keep their case.
5. If the result is still over 80, cut at the last space inside the budget.
6. Finally, strip trailing `.,;:` and whitespace.

Step 3 must come before step 5. #1832 shows why. Its full `expected` cut by word alone ends `…on the admit worktree,` at exactly 80 characters, with a trailing comma. Cutting at the clause first gives the ticket's own example. Step 6 must run after step 5, because a word cut can end on a comma.

**The titles the tests pin.** I counted these by hand; the implementing agent should let the test confirm them.

- #1832 (`part: 'seed'`): `fix(seed): the seed's make step and its taken check agree on the admit worktree`, which is 79 characters.
- #1833 (`part: 'seed'`, the `expected` quoted in the ticket's Edges): the clause before `, or ` is still 109 characters, so the word cut applies. The result is `fix(seed): the attempt seed makes the red build step with the given evidence on`, which is 79 characters.

  It ends on "on". That is a whole word, so it meets the ticket's rule. Don't add stop-word trimming to avoid it: the ticket asks for a cut at the last whole word, and a person reading the title still gets the meaning.

**Tests.** Add them to `packages/conductor/unit/tooling-filing.test.ts`, which already gathers `createIssue` inputs in `created` (`:41–46`):

- Exact-title assertions for the two cases above.
- An acronym case (`expected: 'URL …'`) and a backticked identifier case. Both keep their case.
- A short `expected` that ends in a full stop and loses it.
- A check that every title is at most 80 characters.
- One assertion that the title of the ticket `fileTooling` opens equals `toolingTitle(l.part, l.expected)`.

Leave the existing search, comment and retry tests unedited.

**Nothing here needs the integration half.** The function is pure and every claim is checked by a unit test, so `pnpm test` and `pnpm typecheck` are the whole verification.
