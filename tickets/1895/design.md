The rewrite has room for only 71 more words. The page is 729 words and the test at `apps/site/unit/docs.test.ts:289-292` fails it above 800. The way it counts is `proseOf` (`docs.test.ts:125-130`): it drops fenced blocks and HTML comments and splits everything else on whitespace. So every code span, every link and the diagram's alt text at `doc/safety.md:7` count as words, one each. The card at `:20` is 27 words now, so the new card must come in under about 98 words, measured the same way.

That is enough for what *Done when* asks, but only if the card lists things and does not explain them. Do it like this:

- **One card, still headed `**Wrapped.**`, at `:20`.** Do not split it into a *Wrapped* and a *Not wrapped* card. That would be legal, because both stay inside the `<!-- site: cards -->` list, but each card heading costs words and the ticket names one card.
- **Order:**
  1. What is wrapped, as in 0127 §15 (`doc/decisions/0127-what-an-agent-can-reach.md:129-130`): *"Only agents: Claude Code, Codex, and every model Lingtai runs with tools, a seed's shell included."*
  2. One clause for the seed's shell, from 0132 §12 (`doc/decisions/0132-a-ticket-is-accepted-by-cases-written-from-it.md:430-434`): it reaches only this run's declared ports through the proxy, and *"when the environment declares [a `/tcp` port], the commands may reach every port on this machine, and `seeds.log` … say[s] so."*
  3. The not-wrapped list, in 0127's order, with the six names written out as `PATH`, `HOME`, `TMPDIR`, `LANG`, `USER` and `LOGNAME`. 0127 lists them at `:135-136`, and they are `RUNNABLE` at `packages/agent-env/src/index.ts:146`.
  4. The refusal: *"never a `LINGTAI_*` name; one declared is refused when the recipe resolves"* (0127 §15 at `:137-139`; `packages/recipe/src/recipe.ts:82-88`).
- **What to cut first if it runs long:** a clause on why these commands are unwrapped, such as *"so a test can start a database on a local port, and its file access is not contained."* It is worth having because it is the one thing a reader needs to accept the trade. It does not join *What the sandbox does not cover*, which is #1844's.
- **Leave `NODE_USE_ENV_PROXY` off the page.** Since #1888 the shell sets it itself (`packages/sandbox/src/seed-shell.ts:24`), so a reader has nothing to do with it.
- **Do not take words from elsewhere on the page** to make room. The seven sentences pinned at `docs.test.ts:304-315` and the `:56` sentence stay as they are. If the card truly cannot fit, shorten its own wording.

Wording that would mislead:

- Do not write *"the project's environment"*. `:56` already says an agent's environment is *"filtered to a few variables and those your project declares"*, and the new card has to read as its own set: the six names plus what was declared, never the conductor's environment.
- Do not mention `required:` in the card. `required: true` only decides whether a host that cannot sandbox is refused (`:29`, `:52`), and putting it beside the not-wrapped list would suggest it changes that list.
- For the acceptance environment, use whatever name `doc/seeds.md` and `doc/acceptance.md` use for the reader. 0127 calls it a *"verify environment"*. Check this rather than assume either name.

The Chinese page `doc/zh/safety.md` stays untouched. `scripts/zh-status.ts:1-4` reports a translation that is behind *"as a fact about a page, never a failure"*. Its safety test at `docs.test.ts:286-318` reads only `safety.md`, so it does not go red.

How to check it:
- `pnpm test` covers the word count, the H2 list and the pinned sentences. Its word count is the only one to trust, since `wc -w` counts differently from `proseOf`.
- `pnpm fmt:check` and `pnpm lint` cover how the card is formatted.

Nothing here needs `pnpm test:integration`, and no ADR changes: the card is being brought into line with 0127 §15 as it reads now.
