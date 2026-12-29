The ticket names three pages. A search finds five, and one of the extra two cites a file that no longer exists.

## Where it goes

Edit one sentence or table cell on each of these five pages. Nothing else in each paragraph changes:

| Page | What it says today |
|---|---|
| `doc/acceptance.md:78` | *A seed's fault is filed as a held bug … any other is filed in Lingtai's repository* |
| `doc/when-it-fails.md:25` | the `tooling:` clause of *A red acceptance*, the first cell only |
| `doc/seeds.md:110` | *a seed's `tooling` failure is filed in your own project as a held `bug`* |
| `doc/plugins/judge.md:78` | the `tooling` row: *the line is filed and blocked* |
| `doc/plugins/verify.md:20` | *the failure is filed as a held `bug` only where it can be …*, citing `packages/conductor/src/tooling-filing.ts:17`, `:302` |

The last two are what the ticket's "any other page" turns up. The file `verify.md` cites is gone from this worktree, so that citation is wrong whatever the sentence says. Replace it with `packages/domain/src/blocked-line.ts:145` (`blockedWords`) and `packages/domain/src/pr-description.ts:112`. Leave the rest of `verify.md:20` alone: the *acceptance passed with lines blocked by tooling* quote at `pr-description.ts:87` is still true (`:98`), and so are the evidence, environment and day's-lock sentences.

None of the Chinese pages (`doc/zh/acceptance.md`, `zh/seeds.md`, `zh/when-it-fails.md`, `zh/plugins/*`) says a tooling fault is filed. A search for `tooling`, `held` and `bug` under `doc/zh` finds no such sentence, so there is no twin to change. The milestone pages (`doc/milestone/0.17.0/acceptance-zh.md`) and the decisions are out of scope.

## What each sentence says

Use the words `blockedWords` writes, quoted from `packages/domain/src/blocked-line.ts:145-153`. Don't paraphrase them. Its doc comment says it is "the sentence a blocked line is written as in the PR and on the page", and `packages/domain/unit/blocked-line-words.test.ts:20-36` pins them:

- Seed: `line N was not checked: the project's seed \`<name>\` failed: "<quote>"`. When no seed name was kept, it says *a seed of the project's*.
- Translation or runner: `line N was not checked. This is a fault in Lingtai, not in your code: "<quote>"`.

So each page says three things:

1. **Which line was not checked**, on the task page and in the PR.
2. **Whose fault it is**: the project's seed, by name, or Lingtai's.
3. **The ticket goes on**: the line counts as blocked, neither passed nor failed, and the ticket lands.

Nothing is filed in either case. Don't write "filed", "opens a ticket" or "held bug" anywhere in these five spots.

Where a page names a fault in Lingtai, add that the line carries a **Report it to Lingtai** link, per #1991:

- In the PR: `pr-description.ts:112`.
- On the task page: `apps/board/src/app/evidence.tsx:293`.
- The link opens Lingtai's bug form already filled in, and nothing is sent until the person submits it. The doc comment on `reportLink` (`blocked-line.ts:190-195`) says: "Nothing is sent: the person reads the form and submits it."
- `reportLink` returns null for a seed, so never offer the link for a seed fault.

The pages differ in length, and the change should keep to each one's register:

- `when-it-fails.md` is a table cell, so give it one sentence for both cases.
- `judge.md:78` is a terse table row: *no agent; the line is not checked and is said as blocked on the task page and PR, counts as neither passed nor failed, and the attempt goes on unverified*.
- `acceptance.md`, `seeds.md` and `verify.md` can carry the quoted words.

## The trap

`apps/site/unit/docs.test.ts:247-266` holds `doc/seeds.md` to 600–800 prose words, to its six `##` headings exactly, and to its four links. `pnpm test` runs it.

The new sentence at `:110` replaces the old one at roughly the same length. Keep the `lingtai seed run … --name <seed> --here` command, as the ticket asks; it is now what the person runs to repair their seed, not what a filed bug carried. Don't add a new paragraph to `seeds.md`.

The other four pages have no word-count test. `apps/site/unit/when-it-fails.test.ts` does not check the acceptance row's text.

## Checking it

Run `git grep -n -i "filed" -- doc/acceptance.md doc/when-it-fails.md doc/seeds.md doc/plugins/` before finishing. It should find nothing about tooling. Then run `pnpm lint`, `pnpm fmt:check` and `HOME=/nonexistent pnpm test`. No code changes, and no seed directory is touched.
