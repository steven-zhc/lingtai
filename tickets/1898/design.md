The ticket's list is right, but two things in the worktree change the shape: the page has almost no room left under a line budget, and `recipe.ts` refuses one more reason than the ticket names.

## Design note: #1898

### The constraint the ticket doesn't mention: the page is at its line budget

`packages/recipe/unit/plugin-pages.test.ts:149-166` fails `pnpm test` when any `doc/plugins/*.md` page is longer than `_template.md` allows. That limit is *"**no page over 120 lines**"* (`doc/plugins/_template.md:22`). `judge.md` is 116 lines today, so this change can add **four lines net**. A new example block, a four-row causes table and a list of refused reasons add about 20. Plan the cuts first.

The template also tells you what to cut: *"No ADR numbers, no ticket numbers, no history ('since', 'used to', 'no longer')"* and *"say it once"*. The page breaks that rule today, and fixing it is where the room comes from:

- **The *Twelve directions* paragraph (`:25-38`)** gets rewritten, not patched. Drop `#471`, `#472`, the `tickets/471/design.md` link and the "as before #471" history. Keep three facts:
  - the count is eighteen;
  - the built-ins, read off `BUILT_IN_FOR` (`packages/domain/src/failure/respond.ts:972-997`): `red`, `verify-failed` and `acceptance-red` go to `same-worktree`, `base-moved` to `merge-the-base`, `already-done` to `check-the-evidence`;
  - every other reason reaches a person unless a judge is declared, and a `claude-code` judge costs an agent on every arrival.

  Don't hand-list the thirteen `null` reasons in prose: the `when` row already lists all eighteen. Say it once.
- **The `when` row (`:52`)**: the cell becomes the eighteen values in `JudgeWhen.options` order (`packages/domain/src/proposal.ts:27-46`). Delete its trailing sentence, *"The seven after `findings` (`#471`) are asked every time …"*. It is history, and it repeats the lede.
- **The refused reasons go in *What it refuses***, not the lede, because that is where the error example already sits. Add the same short clause to the TL;DR `Refuses` row (`:8`).
- **If you are still over budget**, cut the third example, the `JUDGED` test fixture (`:76-82`), before anything else. It is a fixture, not a recipe a reader writes. The template says real examples and the refusal quoted in the schema's own words are never cut.

Run `pnpm test` with the budget test in mind, not just `pnpm lint`. The 120-line limit is checked by vitest, not oxlint.

### Five reasons are refused, not four

The ticket's *Done when* names `nothing-produced`, `implementer-disagrees`, `cases-disagrees` and `sandbox-refused`. `recipe.ts` also refuses a judge for `environment`, at `:3705-3711`: *"the cases' environment is the operator's, so only a person is ever offered it and nothing judges it"* (0108 §18, #1648). It sits right beside the `sandbox-refused` refusal (`:3712-3720`). Put both on one line: neither may have a judge, because they are the operator's to fix. Leaving `environment` out would give the page a wrong list on the first day.

Quote each refusal from the code, short enough to fit:

- **`nothing-produced`**: *"is a retired reason — an implement that committed nothing is AgentFailed now (0108 §21), redone by rule, so no judge is asked about it"* (`recipe.ts:1279-1281`). Next to it, add the edge's one line: a 0.16 recipe that names it is refused when it resolves.
  - The upgrade page #1900 will write is not in this worktree; only `doc/upgrading-to-0.16.md` exists. If `doc/upgrading-to-0.17.md` exists when you start, link it. If not, write the sentence without a link rather than leave a dead one. No test checks doc links, so a dead link would only show up on the site.
- **`implementer-disagrees` and `cases-disagrees`**: *"is answered by the judge declared at acceptance-red (0108 §25), so a recipe does not declare one for it"* (`recipe.ts:1285-1290`).
- **`sandbox-refused` and `environment`**: the operator's (see above).

The quoted messages carry ADR numbers. That is allowed: it is the schema's own words, which the template keeps. Don't add any ADR or ticket numbers of your own around them. The *superseded citation* test (`plugin-pages.test.ts:195`) checks each block. It will fail if 0108 §21 or §25 is marked superseded, so let it tell you; don't assume.

### The error example for a misspelled `when:`

`NamedJudgeWhen` (`recipe.ts:1272-1292`) is `z.string().superRefine(…).pipe(JudgeWhen)`. A misspelling passes the refine and fails the pipe, so zod's *"Invalid option: expected one of …"* lists **all eighteen** `JudgeWhen` options, in order. That list includes `implementer-disagrees` and `cases-disagrees`, even though both are refused by name. Show it exactly that way.

Build the quoted list from `JudgeWhen.options`, not by hand. The ticket's *Watch out* exists because a hand-copied list goes stale. The `nothing-produced` message is a different message; don't use it here, as the ticket says.

### The `acceptance-red` example and its table

- **Example**: use the ticket's block, without `model:`, under the existing *Examples* heading. Its comment says that with no judge declared, `acceptance-red` is answered as `red` by `same-worktree` and both agents run again (`respond.ts:974-975`: *"where none is declared, as `red` (#1824)"*).
- **Table**: three columns (cause | what it means | what happens), taken from 0108 §25 (`doc/decisions/0108-a-refusal-buys-a-round.md:701-706`), with each cell cut to a few words:
  - `code`: the implementer fixes it;
  - `cases`: the cases agent fixes it;
  - `tooling`: no agent; the line is filed and blocked, counts as neither passed nor failed, and the attempt goes on with it unverified;
  - `flaky`: a timeout or a late answer with nothing saying the line is wrong (no earlier pass needed); the cases run once more, once per attempt.

  Put one sentence under it: a `tooling` answer without its evidence is refused as unreadable (`:715-719`). That is the trap a reader would otherwise walk into, so it stays even under the budget.

### Out of reach and unchanged

- `doc/zh/plugins/judge.md` falls behind; its twin ticket follows.
- No code changes, no seeds, no ADRs.
- `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `pnpm test` cover everything. Nothing here needs `pnpm test:integration`.
