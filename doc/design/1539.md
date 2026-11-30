# Design note for #1539: chapter 12, *Setting up the agents*

## Two facts the ticket gets wrong in this worktree

**1. #1541 has landed, so the Claude section takes the ticket's "if #1541 has landed" branch.**
- `git merge-base --is-ancestor b53536d17 HEAD` succeeds. `b53536d17` is *Merge branch 'agent/1541'*.
- `claudeTokenRow` (`apps/cli/src/doctor.ts:3465-3485`) now returns `status: named ? 'fail' : 'ok'` when the token is unset.
- Its comment says: *"Unset fails only where a sandboxed project names `claude-code` among `runtimesOf` — the attempts' runtimes. `discuss.agent` and `triage.agent` are not in it."*

So the chapter says that `claude: long-lived token` fails when a sandboxed project's attempts run `claude-code` and no token is set. Don't say it fails whenever Claude is named anywhere: a project that uses Claude only for `discuss` or triage does not fail. The ticket's citation `doctor.ts:3459-3473` is out of date; cite `:3465`.

**2. Giving `solo.md` a *Next* turns an existing unit test red, and that test has to change in this diff.**
- `apps/site/unit/docs.test.ts:228-237`, *"solo is chapter 11 … ends without a Next"*, asserts `headingsOf(body).some((h) => h.depth === 2 && h.text === 'Next')).toBe(false)`.
- Flip it so it asserts a `## Next` heading and `toContain('(agents.md)')`, the same way the safety test at `:195-226` asserts `'Next'` and `'(solo.md)'`.
- Then add a `describe('agents is chapter 12, setting up the agents')` block beside it, holding the new chapter to its claims:
  - `proseOf(body)` is between 600 and 800 words.
  - The depth-2 headings are exactly the four agent names, in the order Claude Code, Codex, GitHub Copilot, Antigravity, with no `Next`. This is the "ends without a Next" rule `solo.md` had until now.
  - The body contains each refusal and limit verbatim: `implement`, `unpriced`, `never sandboxed`, `github_pat_`, `ghp_`, `Copilot Requests`, `claude: long-lived token`, `copilot: token`.

  That last check stops a later trim from dropping a limit, which is the ticket's *"cut the prose, never a limit or a refusal"*. #1387's safety test does the same with `for (const limit of [...])`.

## Where each edit goes

- **`doc/agents.md`: the chapter.**
  - The opening paragraph carries the one sentence about `agent ✓`. Base it on `apps/cli/src/setup-card.ts:151-155`: the card shows sign-in only, and `lingtai doctor` is where a missing sandbox token appears. This is the answer the chapter's first screen gives (0112 §14).
  - Then one `##` per agent. Each has the same four parts as bold lead-ins inside the section, not `###` headings: *Install and sign in*, *Sandboxed*, *Where it may be named*, *Check it*. Headings would push the agent names out of the depth-2 list the test reads, and each section would cost words.
  - Copilot and Antigravity each open with a sentence saying they run only as `agent:` at `implement` and are unpriced. Link `reference.md#where-each-agent-may-be-named` for that; don't restate it. Write the anchor from the heading text, and check it by hand against `doc/reference.md:1869`.
  - The last line links `requirements.md` and `reference.md`, with no `## Next`.
- **`doc/requirements.md`.**
  - Keep the `### Tokens for a sandboxed run` heading, so `tutorial.md:26`, `safety.md:37` and the `[below]` links in rows `:104-105` still land.
  - Replace the two bullets and the `lingtai token` sentence under it with one line linking `agents.md`.
  - The paragraph after the bullets, starting *"`lingtai doctor` reports sign-in through `runtime: signed in` …"*, is reference about doctor checks, not steps. It stays.
  - In rows `:104` and `:105`, the *None* cell becomes `claude: long-lived token` and `copilot: token`.
- **`apps/site/src/lib/docs.ts`.**
  - Add `{ n: 12, part: 'Fit it to your project', file: 'agents.md' }` to `BOOK` (`:141-153`).
  - Add `'agents'` to `PUBLIC_SLUGS` (`:74-93`).
  - The `book` section's note `'Eleven chapters, read in order. Start at 1.'` (`:184`) becomes *Twelve*. The ticket doesn't name it, but it is the same fact as the ADR sentence.
- **`doc/decisions/0112-the-site-projects-the-repository.md` §13.**
  - Add row 12 under *Fit it to your project*.
  - *"eleven chapters in four parts"* becomes *twelve*.
  - This is an edit in place, not a superseding file. The repository's `CLAUDE.md` says *"A decision that changes is an edit to its topic's ADR, not a new file beside it"*, and `docs.ts:132` says *"A chapter ticket adds its own row here"*.
- **`doc/solo.md`.** Append `## Next` followed by `[Setting up the agents](agents.md)`.

## Decisions made here

- **The token procedure moves as steps, not as the implementation details.** The chapter keeps the commands and the facts a person acts on:
  - `lingtai token claude` / `lingtai token copilot`;
  - the `LINGTAI_*` variable wins over the file;
  - the Copilot token is fine-grained, owned by your own account, with only *Copilot Requests*, and a classic token is refused;
  - only the token's shape is checked, not its permission or expiry.

  It drops what the run's own configuration directory receives (the `CLAUDE.md`/`skills/`/`agents/` copies). Point that sentence at `cli.md#lingtai-token` rather than carrying it, since the chapter can't hold it under 800 words.
- **Codex's *Sandboxed* part is one line: no extra token.** Then it links `safety.md` for the *"Codex's login is readable to a Codex run"* limit rather than restating it, because that fact belongs to the safety chapter (0112 §15).
- **Antigravity's *Check it* part says doctor has no check for it** (`requirements.md:107`, *None*). To check it, sign in with `agy acp --login` in a GUI Terminal session. Don't make up a probe.
- **The GitHub menu names wait for the day a person checks them** (*Done when* item 7). Write GitHub's path in the words `requirements.md` uses today, and leave the check unticked for a person to make. An agent can't make it.

## Checks

- `apps/site/unit/docs.test.ts:46-54` already fails if a `BOOK` row has no file on disk.
- `:624-628` requires `BOOK` numbers to rise and to match the `book` section, so row 12 must come last.
- Anchors are checked in two ways:
  - run `grep -rn "requirements.md#tokens-for-a-sandboxed-run" doc/` and confirm it still hits all three sources;
  - check `agents.md`'s own outbound links by eye against the target headings.
- Everything checkable runs in the unit half: `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck`, `HOME=/nonexistent pnpm test`. Nothing here needs `pnpm test:integration`.
