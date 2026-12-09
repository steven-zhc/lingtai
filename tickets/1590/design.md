## Design note for #1590: one PR name in the docs, and the branch named by its commit

**Shape.** This is a text-only change to `doc/glossary.md`, `doc/github.md`, `doc/team.md`, `doc/tutorial.md` and `doc/img/team-flow.svg`. No code or test changes. Three things below are not obvious from the ticket: the team chapter's word cap, a sentence in `team.md` that is now wrong, and the SVG's back arrow.

### Where the printed lines come from (the landed code, not the ADR)

- **The PR's name:** `prName` in `packages/domain/src/pr.ts:687-693`. The doc comment says: *"opened on the host → `PR #5`; the draft → `Next PR`; submitted and not yet opened on a GitHub project → `the PR being submitted`; otherwise `PR 3` (no code host, or opened with `host: 'none'`)."* A local project has no host, so its first PR is `PR 1`.
- **The open-PR line:** `apps/cli/src/pr.ts:203` prints `` `${prName(open, codeHost)}: ${open.status} — ${open.prBranch}` ``. For chapter-garden that gives `PR 1: in-review — lingtai-base-pr-38c5b7e`. The branch name comes from `prBranch`. `packages/domain/src/events.ts:2587` describes it: *"`<branch.personal>-pr-<sha7>` … (a clash takes `-2`, `-3`) … a reader takes the name from this field and never rebuilds it."* That clash suffix is why the page tells readers to copy the name rather than build it.
- **The ended line:** `apps/cli/src/pr.ts:193` prints `` `${prName(ended, codeHost)}: ${ended.status}${by} at ${iso}` ``. With `by` set to ` by git`, the merged example becomes `PR 1: merged by git at 2026-11-24T10:00:00.000Z`. Keep the existing date.
- **Other lines are not quoted.** The page quotes one line of each output, as it does today. Don't add the `Next PR: …` header or the catch-up line under the merged line (`:195`).

### Decision 1: a sentence in `team.md` is now false; replace it

`doc/team.md:77-78` says *"the description `lingtai pr` prints under that line is there to read"*. For a local project the CLI no longer prints a description. `apps/cli/src/pr.ts:211-216` prints this instead:

```
  lingtai-base-pr-38c5b7e is pushed into <checkout>; merge it into main there (Lingtai sees the merge):
    git -C <checkout> switch main
    git -C <checkout> merge --no-ff lingtai-base-pr-38c5b7e
```

Those commands come from `mergeCommands` at `packages/domain/src/pr-wait.ts:104-107`. The description branch (`:217-225`) runs only for a non-local project with no host. A page that promises output the CLI doesn't print is exactly the drift this ticket removes, so it is in scope.

- **Replace `:75-78`.** In about the same number of words, say:
  - the branch name is the one at the end of that line;
  - it is pushed into your checkout;
  - under the line, `lingtai pr` prints the commands that merge it, which are the ones in *Merge it*.
- **Do not paste those three lines into the example block.** `<checkout>` is printed through `shellPath` (absolute path of the recipe's checkout), so it would not match the page's `chapter-garden` character for character.
- **Keep the example to the single line.** Put the "copy the branch name from `lingtai pr`" sentence here, once. The `diff` (`:81`) and `merge` (`:91`) commands then use `lingtai-base-pr-<sha7>`.
- **Use the concrete sha only in the printed line.** `38c5b7e` appears in the printed line and nowhere else on the page.

### Decision 2: the team chapter is 32 words under its cap

`apps/site/unit/docs.test.ts:149` asserts `proseOf(team.md) <= 800`. `proseOf` at `:123-127` counts every word outside code fences, including image alt text. The chapter is at 768 today.

- The alt-text change (`<n>` → `<sha7>`) is word-neutral.
- The rewritten `:75-78` sentence plus the copy-the-name sentence must stay within about +25 words.
- Measure with the same split before committing:

  ```sh
  node -e 'const t=require("fs").readFileSync("doc/team.md","utf8");console.log(t.replace(/```[\s\S]*?```/g,"").trim().split(/\s+/).length)'
  ```

- `tutorial.md` has the same 800 cap at `:270-273`. Its change is the alt text only, so it is word-neutral.

### Decision 3: the SVG label runs into the back arrow, not just its box

The note under box 5 sits below the rect, not inside it:

- The note is at `x=698`, `y=116-148` (`doc/img/team-flow.svg:25`). Box 5 is `y=44-96`.
- The vertical `back` arrow is at `M826 96V208` (`:26`). It runs through the note's rows.
- `lingtai-base-pr-<n>` (19 chars at 12px) ends just short of 826. `lingtai-base-pr-<sha7>` adds three characters and will likely cross the arrow.

Use `<sha7>`, not a concrete sha: the diagram states the rule, and the same goes for the shared alt text in both chapters. Then:

1. Render the SVG (e.g. a headless Chrome screenshot of the file) and check that the third note line ends at least 6px left of the back arrow.
2. If it doesn't, move the arrow right, not the text smaller. Shift the `back` path's x and widen box 5 and the `accent` rect (`:29`, `x=530 width=296`) so the arrow still leaves one and enters the other.
3. Keep everything inside the lane (`x≤854`, `:13`) and the `viewBox` (864).
4. Also check that `A person merges lingtai-base-pr-<sha7>` (`:30`, bold 12px) ends inside the accent rect.

Change `<desc>` (`:3`) to `lingtai-base-pr-<sha7>`. In the drawn text, write it escaped: `&lt;sha7&gt;`. Leave the title, `role`, `aria-labelledby` and the image link text alone. `docs.test.ts:150-152` asserts the link text and the `<svg` tag.

### Glossary and GitHub page

- **Glossary, PR row (`doc/glossary.md:64`):** replace the "two numbers" sentence with the `prName` rule.
  - The one name a person sees: GitHub's once opened (`PR #5`); *Next PR* before submit; *the PR being submitted* until GitHub opens it; `PR 3` with no code host.
  - The branch is `<branch.personal>-pr-<sha7>`, named by the frozen commit.
  - Don't mention `n` at all. Keep the *Not* column as it is.
- **GitHub page (`doc/github.md:277`):** change `<branch.personal>-pr-<n>` to `<branch.personal>-pr-<sha7>`.

### Checks

- There is no ADR conflict: ADR 0131 §10 is the rule being described.
- Nothing here needs `pnpm test:integration`. The unit claims that cover this are:
  - `docs.test.ts`: word caps and the image link;
  - `apps/cli/unit/pr-names.test.ts:128`: the `PR 1: in-review — …` form these examples copy.
- Then run `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck`, `HOME=/nonexistent pnpm test`, the ticket's `git grep`, and the visual check.
